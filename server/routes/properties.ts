import { Router } from 'express';
import QRCode from 'qrcode';
import prisma from '../lib/prisma';
import { asyncHandler } from '../middleware/errorHandler';
import {
  authenticateToken,
  authorizeRoles,
  injectOrgFilter,
  canAccessOrg,
} from '../middleware/auth';
import { createAuditEntry, getAuditContext } from '../audit';
import { config } from '../config';
import {
  createPropertySchema,
  updatePropertySchema,
  idParamSchema,
  validateBody,
  validateParams,
} from '../schemas';
import type { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { checklistOf, httpError } from '../lib/inspectionLifecycle';

const router = Router();

type CreateProperty = z.infer<typeof createPropertySchema>;
type UpdateProperty = z.infer<typeof updatePropertySchema>;
type IdParam = z.infer<typeof idParamSchema>;

async function checkExclusions(ids?: number[]) {
  if (!ids?.length) return;
  const [selected, total] = await prisma.$transaction([
    prisma.checklistItem.count({ where: { id: { in: ids } } }),
    prisma.checklistItem.count(),
  ]);
  if (selected !== ids.length || selected === total) {
    throw httpError(400, 'Mindestens ein gültiger Prüfpunkt muss übrig bleiben.');
  }
}

router.get(
  '/',
  authenticateToken,
  injectOrgFilter,
  asyncHandler(async (req, res) => {
    const page = Math.max(1, parseInt(String(req.query.page ?? ''), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? ''), 10) || 20));
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    // Allowed sort keys — whitelist guards against injection via any
    // unexpected query-param content.
    const sortKey = ((): 'createdAt' | 'address' | 'owner_name' | 'units_count' => {
      const v = String(req.query.sort ?? 'createdAt');
      if (v === 'address' || v === 'owner_name' || v === 'units_count' || v === 'createdAt') return v;
      return 'createdAt';
    })();
    const sortDir = String(req.query.dir ?? 'desc') === 'asc' ? 'asc' : 'desc';

    const where: Prisma.PropertyWhereInput = {
      ...(req.orgFilter ?? {}),
      ...(search
        ? {
            OR: [
              { address: { contains: search, mode: 'insensitive' } },
              { owner_name: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const oneYearAgo = new Date();
    oneYearAgo.setUTCFullYear(oneYearAgo.getUTCFullYear() - 1);
    const completed = { status: 'COMPLETED' };
    const recent = { ...completed, ended_at: { gt: oneYearAgo } };
    const filters = {
      due: { inspections: { none: completed } },
      valid: { inspections: { some: recent } },
      expired: { inspections: { some: completed, none: recent } },
      draft: { inspections: { some: { status: 'DRAFT' } } },
      defects: { defects: { some: { status: 'OPEN' } } },
    };
    const status = String(req.query.status ?? '');
    const selected = Object.hasOwn(filters, status) ? status as keyof typeof filters : null;
    const count = (filter: Prisma.PropertyWhereInput) => prisma.property.count({ where: { ...where, ...filter } });
    // Filter in SQL before applying page boundaries. Counts describe the whole
    // search, so each filter chip can be selected without a second round-trip.
    const [due, valid, expired, draft, defects, properties] = await prisma.$transaction([
      count(filters.due), count(filters.valid), count(filters.expired),
      count(filters.draft), count(filters.defects),
      prisma.property.findMany({
        where: selected ? { ...where, ...filters[selected] } : where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ [sortKey]: sortDir }, { id: sortDir }],
        include: {
          _count: { select: { defects: { where: { status: 'OPEN' } } } },
          inspections: {
            where: completed,
            orderBy: [{ ended_at: 'desc' }, { id: 'desc' }],
            take: 1,
            select: { id: true, ended_at: true, inspector_name: true },
          },
        },
      }),
    ], { isolationLevel: 'RepeatableRead' });
    const drafts = await prisma.inspection.findMany({
      where: { property_id: { in: properties.map(p => p.id) }, status: 'DRAFT' },
      distinct: ['property_id'],
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { property_id: true, id: true },
    });
    const draftIds = new Map(drafts.map(row => [row.property_id, row.id]));
    const data = properties.map(({ inspections, _count, ...property }) => ({
      ...property, lastInspection: inspections[0] ?? null, openDefectCount: _count.defects,
      draftId: draftIds.get(property.id) ?? null,
    }));
    const counts = { due, valid, expired, draft, defects };
    const unfilteredTotal = due + valid + expired;
    const total = selected ? counts[selected] : unfilteredTotal;
    res.json({
      data, counts, total, unfilteredTotal,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      sort: sortKey,
      dir: sortDir,
    });
  }),
);

router.post(
  '/',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER'),
  validateBody(createPropertySchema),
  asyncHandler(async (req, res) => {
    const { address, owner_name, units_count, excludedItemIds } = req.validatedBody as CreateProperty;
    await checkExclusions(excludedItemIds);
    const property = await prisma.property.create({
      data: {
        address,
        owner_name,
        units_count,
        excludedItemIds,
        organizationId: req.user?.organizationId ?? null,
      },
    });
    await createAuditEntry({
      action: 'CREATE',
      entityType: 'Property',
      entityId: property.id,
      ...getAuditContext(req),
      newData: property,
    });
    res.status(201).json(property);
  }),
);

router.get(
  '/:id',
  authenticateToken,
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.validatedParams as IdParam;
    const property = await prisma.property.findUnique({ where: { id } });
    if (!property || !canAccessOrg(req.user, property.organizationId)) {
      res.status(404).json({ error: 'Property not found' });
      return;
    }
    res.json(property);
  }),
);

router.put(
  '/:id',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER'),
  validateParams(idParamSchema),
  validateBody(updatePropertySchema),
  asyncHandler(async (req, res) => {
    const { id } = req.validatedParams as IdParam;
    const property = await prisma.property.findUnique({ where: { id } });
    if (!property || !canAccessOrg(req.user, property.organizationId)) {
      res.status(404).json({ error: 'Property not found' });
      return;
    }

    await checkExclusions((req.validatedBody as UpdateProperty).excludedItemIds);
    const updated = await prisma.property.update({
      where: { id },
      data: req.validatedBody as UpdateProperty,
    });

    await createAuditEntry({
      action: 'UPDATE',
      entityType: 'Property',
      entityId: updated.id,
      ...getAuditContext(req),
      previousData: property,
      newData: updated,
    });
    res.json(updated);
  }),
);

router.delete(
  '/:id',
  authenticateToken,
  authorizeRoles('ADMIN'),
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.validatedParams as IdParam;
    const property = await prisma.property.findUnique({ where: { id } });
    if (!property || !canAccessOrg(req.user, property.organizationId)) {
      res.status(404).json({ error: 'Property not found' });
      return;
    }

    const removed = await prisma.property.deleteMany({
      where: { id, inspections: { none: {} } },
    });
    if (!removed.count) {
      throw httpError(409, 'Objekte mit Entwürfen oder Prüfberichten können nicht gelöscht werden.');
    }

    await createAuditEntry({
      action: 'DELETE',
      entityType: 'Property',
      entityId: id,
      ...getAuditContext(req),
      previousData: property,
    });
    res.json({ message: 'Property deleted' });
  }),
);

router.get(
  '/:id/draft-inspection',
  authenticateToken,
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.validatedParams as IdParam;
    const property = await prisma.property.findUnique({
      where: { id },
      select: { organizationId: true },
    });
    if (!property || !canAccessOrg(req.user, property.organizationId)) {
      res.json(null);
      return;
    }
    const draft = await prisma.inspection.findFirst({
      where: { property_id: id, status: 'DRAFT' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    res.json(draft);
  }),
);

router.get(
  '/:id/qr',
  authenticateToken,
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.validatedParams as IdParam;
    const property = await prisma.property.findUnique({ where: { id } });
    if (!property || !canAccessOrg(req.user, property.organizationId)) {
      res.status(404).json({ error: 'Property not found' });
      return;
    }

    const baseUrl = config.frontendUrl || `${req.protocol}://${req.get('host')}`;
    const inspectionUrl = `${baseUrl}/inspection/new/${property.id}`;

    const qrDataUrl = await QRCode.toDataURL(inspectionUrl, {
      width: 300,
      margin: 2,
      color: { dark: '#1c1c1e' },
    });

    res.json({ qr: qrDataUrl, url: inspectionUrl });
  }),
);

router.get(
  '/:id/defects',
  authenticateToken,
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.validatedParams as IdParam;
    const property = await prisma.property.findUnique({ where: { id } });
    if (!property || !canAccessOrg(req.user, property.organizationId)) {
      res.status(404).json({ error: 'Property not found' });
      return;
    }

    const defects = await prisma.defectTracking.findMany({
      where: { property_id: id },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: {
        checklist_item: { include: { category: true } },
        first_found_result: {
          include: { inspection: { select: { id: true, date: true, inspector_name: true } } },
        },
        resolved_result: {
          include: { inspection: { select: { id: true, date: true, inspector_name: true } } },
        },
      },
    });

    // A changed category label must not reclassify past findings.
    const origins = await prisma.inspection.findMany({
      where: { property_id: id, id: { in: [...new Set(defects.map(d => d.first_found_result.inspection_id))] } },
      select: { id: true, checklist: true },
    });
    const labels = new Map(origins.flatMap(origin =>
      checklistOf(origin).flatMap(category => category.items.map(item => [
        `${origin.id}:${item.id}`, { category: category.name, text: item.text },
      ] as const)),
    ));
    for (const defect of defects) {
      const label = labels.get(`${defect.first_found_result.inspection_id}:${defect.checklist_item_id}`);
      if (label) {
        defect.checklist_item.text = label.text;
        defect.checklist_item.category.name = label.category;
      }
    }
    res.json(defects);
  }),
);

export default router;
