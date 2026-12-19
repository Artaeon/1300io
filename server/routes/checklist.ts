import { Router } from 'express';
import prisma from '../lib/prisma';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticateToken, authorizeRoles } from '../middleware/auth';
import { createAuditEntry, getAuditContext } from '../audit';
import {
  createCategorySchema,
  updateCategorySchema,
  createItemSchema,
  updateItemSchema,
  idParamSchema,
  validateBody,
  validateParams,
} from '../schemas';
import type { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { httpError } from '../lib/inspectionLifecycle';

const router = Router();

type CreateCategory = z.infer<typeof createCategorySchema>;
type UpdateCategory = z.infer<typeof updateCategorySchema>;
type CreateItem = z.infer<typeof createItemSchema>;
type UpdateItem = z.infer<typeof updateItemSchema>;
type IdParam = z.infer<typeof idParamSchema>;

// Unanswered questions in the frozen checklist have no result FK yet.
// Check them explicitly before removing any item from the catalog.
async function removeItems(tx: Prisma.TransactionClient, ids: number[]) {
  if (!ids.length) return;
  const draft = await tx.$queryRaw<{ id: number }[]>`
    SELECT d.id FROM "Inspection" d,
      LATERAL jsonb_array_elements(d.checklist) category,
      LATERAL jsonb_array_elements(category->'items') item
    WHERE d.status = 'DRAFT' AND (item->>'id')::int = ANY(${ids}::int[]) LIMIT 1
  `;
  const used = await tx.inspectionResult.findFirst({ where: { checklist_item_id: { in: ids } } });
  if (draft.length || used) {
    throw httpError(409, 'Dieser Prüfpunkt wird bereits in einer Begehung verwendet.');
  }
  await tx.checklistItem.deleteMany({ where: { id: { in: ids } } });
  const properties = await tx.property.findMany({
    where: { excludedItemIds: { hasSome: ids } }, select: { id: true, excludedItemIds: true },
  });
  for (const property of properties) {
    await tx.property.update({
      where: { id: property.id },
      data: { excludedItemIds: property.excludedItemIds.filter(id => !ids.includes(id)) },
    });
  }
}

router.get(
  '/categories',
  authenticateToken,
  asyncHandler(async (_req, res) => {
    const categories = await prisma.checklistCategory.findMany({
      orderBy: { sort_order: 'asc' },
      include: { items: { orderBy: { sort_order: 'asc' } } },
    });
    res.json(categories);
  }),
);

router.post(
  '/categories',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER'),
  validateBody(createCategorySchema),
  asyncHandler(async (req, res) => {
    const { name, sort_order } = req.validatedBody as CreateCategory;
    const category = await prisma.checklistCategory.create({
      data: { name, sort_order: sort_order ?? 0 },
    });
    await createAuditEntry({
      action: 'CREATE',
      entityType: 'ChecklistCategory',
      entityId: category.id,
      ...getAuditContext(req),
      newData: category,
    });
    res.status(201).json(category);
  }),
);

router.put(
  '/categories/:id',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER'),
  validateParams(idParamSchema),
  validateBody(updateCategorySchema),
  asyncHandler(async (req, res) => {
    const { id } = req.validatedParams as IdParam;
    const category = await prisma.checklistCategory.findUnique({ where: { id } });
    if (!category) {
      res.status(404).json({ error: 'Category not found' });
      return;
    }

    const updated = await prisma.checklistCategory.update({
      where: { id },
      data: req.validatedBody as UpdateCategory,
    });
    await createAuditEntry({
      action: 'UPDATE',
      entityType: 'ChecklistCategory',
      entityId: updated.id,
      ...getAuditContext(req),
      previousData: category,
      newData: updated,
    });
    res.json(updated);
  }),
);

router.delete(
  '/categories/:id',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER'),
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.validatedParams as IdParam;
    const category = await prisma.checklistCategory.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!category) {
      res.status(404).json({ error: 'Category not found' });
      return;
    }

    await prisma.$transaction(async tx => {
      await tx.$executeRaw`LOCK TABLE "ChecklistCategory", "ChecklistItem" IN SHARE ROW EXCLUSIVE MODE`;
      const items = await tx.checklistItem.findMany({ where: { category_id: id }, select: { id: true } });
      await removeItems(tx, items.map(item => item.id));
      await tx.checklistCategory.delete({ where: { id } });
    });

    await createAuditEntry({
      action: 'DELETE',
      entityType: 'ChecklistCategory',
      entityId: id,
      ...getAuditContext(req),
      previousData: category,
    });
    res.json({ message: 'Category deleted' });
  }),
);

router.post(
  '/items',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER'),
  validateBody(createItemSchema),
  asyncHandler(async (req, res) => {
    const { text, category_id, sort_order } = req.validatedBody as CreateItem;

    const category = await prisma.checklistCategory.findUnique({ where: { id: category_id } });
    if (!category) {
      res.status(404).json({ error: 'Category not found' });
      return;
    }

    const item = await prisma.checklistItem.create({
      data: { text, category_id, sort_order: sort_order ?? 0 },
    });
    await createAuditEntry({
      action: 'CREATE',
      entityType: 'ChecklistItem',
      entityId: item.id,
      ...getAuditContext(req),
      newData: item,
    });
    res.status(201).json(item);
  }),
);

router.put(
  '/items/:id',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER'),
  validateParams(idParamSchema),
  validateBody(updateItemSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.validatedParams as IdParam;
    const item = await prisma.checklistItem.findUnique({ where: { id } });
    if (!item) {
      res.status(404).json({ error: 'Item not found' });
      return;
    }

    const updated = await prisma.checklistItem.update({
      where: { id },
      data: req.validatedBody as UpdateItem,
    });
    await createAuditEntry({
      action: 'UPDATE',
      entityType: 'ChecklistItem',
      entityId: updated.id,
      ...getAuditContext(req),
      previousData: item,
      newData: updated,
    });
    res.json(updated);
  }),
);

router.delete(
  '/items/:id',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER'),
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.validatedParams as IdParam;
    const item = await prisma.checklistItem.findUnique({ where: { id } });
    if (!item) {
      res.status(404).json({ error: 'Item not found' });
      return;
    }

    await prisma.$transaction(async tx => {
      await tx.$executeRaw`LOCK TABLE "ChecklistItem" IN SHARE ROW EXCLUSIVE MODE`;
      await removeItems(tx, [id]);
    });
    await createAuditEntry({
      action: 'DELETE',
      entityType: 'ChecklistItem',
      entityId: id,
      ...getAuditContext(req),
      previousData: item,
    });
    res.json({ message: 'Item deleted' });
  }),
);

export default router;
