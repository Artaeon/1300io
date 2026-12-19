import { Router } from 'express';
import prisma from '../lib/prisma';
import logger from '../logger';
import { scopedImages } from '../lib/photos';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticateToken, authorizeRoles, canAccessOrg } from '../middleware/auth';
import { createAuditEntry, getAuditContext } from '../audit';
import {
  createInspectionSchema,
  inspectionResultSchema,
  idParamSchema,
  validateBody,
  validateParams,
} from '../schemas';
import type { z } from 'zod';
import {
  activeChecklist, applyDefects, checklistOf, httpError, lockDraft,
  propertySnapshot, validateAnswers, validateResolutions,
} from '../lib/inspectionLifecycle';

const router = Router();

type CreateInspection = z.infer<typeof createInspectionSchema>;
type InspectionResult = z.infer<typeof inspectionResultSchema>;
type IdParam = z.infer<typeof idParamSchema>;

async function loadInspectionWithOrg(id: number) {
  return prisma.inspection.findUnique({
    where: { id },
    include: { property: { select: { organizationId: true } } },
  });
}

router.get(
  '/history',
  authenticateToken,
  asyncHandler(async (req, res) => {
    const page = Math.max(1, parseInt(String(req.query.page ?? ''), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? ''), 10) || 10));

    const isSuperAdmin = req.user?.role === 'ADMIN' && !req.user.organizationId;
    const propertyId = req.query.propertyId === undefined ? undefined : Number(req.query.propertyId);
    if (propertyId !== undefined && (!Number.isInteger(propertyId) || propertyId <= 0 || propertyId > 2147483647)) {
      throw httpError(400, 'Invalid property ID');
    }
    const where = {
      status: 'COMPLETED',
      property_id: propertyId,
      ...(isSuperAdmin
        ? {}
        : { property: { organizationId: req.user?.organizationId ?? null } }),
    };

    const [total, inspections] = await Promise.all([
      prisma.inspection.count({ where }),
      prisma.inspection.findMany({
        where,
        orderBy: [{ ended_at: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, property_id: true, inspector_name: true, date: true, ended_at: true,
          status: true, createdAt: true, updatedAt: true, propertySnapshot: true,
          property: { select: { id: true, address: true } },
        },
      }),
    ]);

    const data = inspections.map(({ propertySnapshot, property, ...row }) => ({
      ...row,
      property: { ...property, address: (propertySnapshot as { address: string } | null)?.address ?? property.address },
    }));
    res.json({ data, total, page, limit, totalPages: Math.ceil(total / limit) });
  }),
);

router.post(
  '/',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER', 'INSPECTOR'),
  validateBody(createInspectionSchema),
  asyncHandler(async (req, res) => {
    const { propertyId, inspectorName } = req.validatedBody as CreateInspection;

    const inspection = await prisma.$transaction(async tx => {
      const property = await tx.property.findUnique({ where: { id: propertyId } });
      if (!property || !canAccessOrg(req.user, property.organizationId)) {
        throw httpError(404, 'Property not found');
      }
      const excludedItemIds = property.excludedItemIds;
      const checklist = await activeChecklist(tx, excludedItemIds);
      if (!checklist.length) throw httpError(409, 'Keine Prüfpunkte für dieses Objekt vorhanden.');
      const draft = await tx.inspection.create({
        data: { property_id: propertyId, inspector_name: inspectorName, excludedItemIds, checklist },
      });
      await createAuditEntry({
        action: 'CREATE', entityType: 'Inspection', entityId: draft.id,
        ...getAuditContext(req), newData: draft,
      }, tx);
      return draft;
    });
    res.status(201).json(inspection);
  }),
);

router.get(
  '/:id',
  authenticateToken,
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.validatedParams as IdParam;
    const inspection = await prisma.inspection.findUnique({
      where: { id },
      include: { results: true, property: { select: { organizationId: true } } },
    });
    if (!inspection || !canAccessOrg(req.user, inspection.property?.organizationId)) {
      res.status(404).json({ error: 'Inspection not found' });
      return;
    }
    const { property: _p, ...rest } = inspection;
    res.json(rest);
  }),
);

router.get(
  '/:id/results',
  authenticateToken,
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.validatedParams as IdParam;
    const inspection = await loadInspectionWithOrg(id);
    if (!inspection || !canAccessOrg(req.user, inspection.property?.organizationId)) {
      res.status(404).json({ error: 'Inspection not found' });
      return;
    }

    const results = await prisma.inspectionResult.findMany({
      where: { inspection_id: id },
    });
    res.json(results);
  }),
);

router.post(
  '/:id/results',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER', 'INSPECTOR'),
  validateParams(idParamSchema),
  validateBody(inspectionResultSchema),
  asyncHandler(async (req, res) => {
    const inspectionId = (req.validatedParams as IdParam).id;
    const body = req.validatedBody as InspectionResult;
    const { checklistItemId, status, comment, photoUrl, resolvedDefectIds } = body;
    const findings = body.findings ?? (status === 'DEFECT'
      ? [{ comment: comment ?? null, photoUrl: photoUrl ?? null }]
      : []);

    const { result, isNew } = await prisma.$transaction(async tx => {
      const draft = await lockDraft(tx, inspectionId, req.user);
      if (draft.status !== 'DRAFT') throw httpError(400, 'Cannot modify a completed inspection');
      if (!checklistOf(draft).some(category => category.items.some(item => item.id === checklistItemId))) {
        throw httpError(400, 'Prüfpunkt gehört nicht zu dieser Begehung.');
      }
      if (resolvedDefectIds.length || (status === 'DEFECT' && !findings.length)) {
        const open = await tx.defectTracking.findMany({
          where: { property_id: draft.property_id, checklist_item_id: checklistItemId, status: 'OPEN' },
          select: { id: true },
        });
        validateResolutions(resolvedDefectIds, open.map(item => item.id), status, findings.length);
      }
      const where = { inspection_id: inspectionId, checklist_item_id: checklistItemId };
      const previous = await tx.inspectionResult.findMany({
        where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      });
      // Pre-migration races could leave duplicate draft rows. Only an explicit
      // new answer supersedes those duplicates, retaining their audit trail.
      const [existing, ...stale] = previous;
      if (stale.length) {
        await tx.inspectionResult.deleteMany({ where: { id: { in: stale.map(item => item.id) } } });
      }
      const data = {
        status, comment: comment ?? null, photo_url: photoUrl ?? null,
        findings, resolvedDefectIds,
      };
      const images = await scopedImages(tx, [photoUrl, ...findings.map(f => f.photoUrl)], draft.property_id, req.user);
      const saved = existing
        ? await tx.inspectionResult.update({
            where: { id: existing.id }, data: { ...data, images: { set: images } },
          })
        : await tx.inspectionResult.create({
            data: { ...where, ...data, images: { connect: images } },
          });
      await createAuditEntry({
        action: existing ? 'UPDATE' : 'CREATE',
        entityType: 'InspectionResult', entityId: saved.id, ...getAuditContext(req),
        previousData: stale.length ? previous : existing, newData: saved,
      }, tx);
      return { result: saved, isNew: !existing };
    });
    res.status(isNew ? 201 : 200).json(result);
  }),
);

router.get(
  '/:id/validate',
  authenticateToken,
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const inspectionId = (req.validatedParams as IdParam).id;
    const inspection = await loadInspectionWithOrg(inspectionId);
    if (!inspection || !canAccessOrg(req.user, inspection.property?.organizationId)) {
      res.status(404).json({ error: 'Inspection not found' });
      return;
    }

    const answers = await prisma.inspectionResult.findMany({
      where: { inspection_id: inspectionId },
    });
    res.json(validateAnswers(checklistOf(inspection), answers));
  }),
);

router.post(
  '/:id/complete',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER', 'INSPECTOR'),
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const inspectionId = (req.validatedParams as IdParam).id;

    const inspection = await prisma.$transaction(async tx => {
      const draft = await lockDraft(tx, inspectionId, req.user);
      if (draft.status !== 'DRAFT') throw httpError(400, 'Inspection is already completed');
      const results = await tx.inspectionResult.findMany({ where: { inspection_id: inspectionId } });
      if (!validateAnswers(checklistOf(draft), results).isComplete) {
        throw httpError(409, 'Bitte alle Prüfpunkte genau einmal beantworten.');
      }

      await applyDefects(tx, draft.property_id, results);
      const property = await tx.property.findUniqueOrThrow({ where: { id: draft.property_id } });
      if (!canAccessOrg(req.user, property.organizationId)) throw httpError(404, 'Property not found');
      const data = { status: 'COMPLETED', ended_at: new Date(), propertySnapshot: propertySnapshot(property) };
      const completed = await tx.inspection.update({
        where: { id: inspectionId }, data, include: { property: true },
      });
      await createAuditEntry({
        action: 'UPDATE', entityType: 'Inspection', entityId: inspectionId,
        ...getAuditContext(req), previousData: { status: 'DRAFT' }, newData: data,
      }, tx);
      return completed;
    }, { timeout: 15000 });
    logger.info('Inspection completed', { inspectionId, requestId: req.id });
    res.json(inspection);
  }),
);

// Delete a DRAFT inspection. Completed inspections are part of the
// audit trail and must not be deletable via this endpoint — a 409
// response makes that constraint explicit.
router.delete(
  '/:id',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER', 'INSPECTOR'),
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const inspectionId = (req.validatedParams as IdParam).id;

    await prisma.$transaction(async tx => {
      const draft = await lockDraft(tx, inspectionId, req.user);
      if (draft.status !== 'DRAFT') throw httpError(409, 'Only draft inspections can be deleted');
      await tx.inspectionResult.deleteMany({ where: { inspection_id: inspectionId } });
      await tx.inspection.delete({ where: { id: inspectionId } });
      await createAuditEntry({
        action: 'DELETE', entityType: 'Inspection', entityId: inspectionId,
        ...getAuditContext(req), previousData: { status: draft.status, propertyId: draft.property_id },
      }, tx);
    });
    logger.info('Draft inspection deleted', { inspectionId, requestId: req.id });
    res.json({ message: 'Draft deleted' });
  }),
);

export default router;
