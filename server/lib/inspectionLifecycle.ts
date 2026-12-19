import type { Inspection, InspectionResult, Prisma, Property } from '@prisma/client';
import type { JwtUser } from '../middleware/auth';
import { canAccessOrg } from '../middleware/auth';
import type { z } from 'zod';
import type { findingSchema } from '../schemas';

export type Checklist = Array<{
  id: number;
  name: string;
  items: Array<{ id: number; text: string; category_id: number }>;
}>;
export type Finding = z.infer<typeof findingSchema>;

export function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

export function propertySnapshot({ address, owner_name, units_count }: Property) {
  return { address, owner_name, units_count };
}

export async function activeChecklist(tx: Prisma.TransactionClient, excluded: number[]) {
  // Snapshot creation and catalog deletion must not interleave. Shared
  // locks are compatible with other inspectors starting visits.
  await tx.$executeRaw`LOCK TABLE "ChecklistCategory", "ChecklistItem" IN SHARE MODE`;
  const categories = await tx.checklistCategory.findMany({
    orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      name: true,
      items: {
        where: { id: { notIn: excluded } },
        orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
        select: { id: true, text: true, category_id: true },
      },
    },
  });
  return categories.filter(category => category.items.length);
}

// Use one lock order for result writes, completion and discarding a draft.
// A concurrent save must observe a committed completion before proceeding.
export async function lockDraft(tx: Prisma.TransactionClient, id: number, user?: JwtUser) {
  await tx.$queryRaw`SELECT id FROM "Inspection" WHERE id = ${id} FOR UPDATE`;
  const draft = await tx.inspection.findUnique({ where: { id }, include: { property: true } });
  if (!draft || !canAccessOrg(user, draft.property.organizationId)) {
    throw httpError(404, 'Inspection not found');
  }
  return draft;
}

export function checklistOf(inspection: Pick<Inspection, 'checklist'>) {
  return (inspection.checklist ?? []) as Checklist;
}

export function validateAnswers(checklist: Checklist, answers: InspectionResult[]) {
  const items = checklist.flatMap(category => category.items);
  // An empty new finding can be auto-saved while typing but must never
  // become an actionable defect until the inspector adds some evidence.
  const answeredIds = new Set(answers
    .filter(answer => findingsOf(answer).every(f => f.comment?.trim() || f.location?.trim() || f.photoUrl))
    .map(answer => answer.checklist_item_id));
  const skippedItems = items.filter(item => !answeredIds.has(item.id));
  const answeredCount = items.length - skippedItems.length;
  return {
    isComplete: items.length > 0 && !skippedItems.length && answers.length === items.length,
    totalItems: items.length,
    answeredCount,
    skippedCount: skippedItems.length,
    skippedItems: skippedItems.map(({ id, text }) => ({ id, text })),
  };
}

// A null legacy findings list represents one observation. An explicit []
// represents a re-check with previously recorded defects still open.
export function findingsOf(answer: InspectionResult): Finding[] {
  if (answer.status !== 'DEFECT') return [];
  return (answer.findings as Finding[] | null) ?? [{ comment: answer.comment, photoUrl: answer.photo_url }];
}

export function validateResolutions(
  requested: number[], open: number[], status: string, newCount: number,
) {
  const remaining = open.filter(id => !requested.includes(id));
  if (remaining.length + requested.length !== open.length) {
    throw httpError(409, 'Die gewählten Mängel sind an diesem Prüfpunkt nicht mehr offen.');
  }
  if (status === 'DEFECT' && !remaining.length && !newCount) {
    throw httpError(409, 'Bitte einen Mangel erfassen oder den Status ändern.');
  }
  return remaining;
}

export async function applyDefects(
  tx: Prisma.TransactionClient, propertyId: number, answers: InspectionResult[],
) {
  // Lock the property so completions of distinct drafts never race on its open list.
  await tx.$queryRaw`SELECT id FROM "Property" WHERE id = ${propertyId} FOR UPDATE`;
  const existing = await tx.defectTracking.findMany({
    where: { property_id: propertyId, status: 'OPEN' },
    select: { id: true, checklist_item_id: true },
    orderBy: { id: 'asc' },
  });
  const additions: Prisma.DefectTrackingCreateManyInput[] = [];
  for (const answer of answers) {
    const item = answer.checklist_item_id;
    const open = existing.filter(row => row.checklist_item_id === item).map(row => row.id);
    const findings = findingsOf(answer);
    const carriedDefectIds = validateResolutions(answer.resolvedDefectIds, open, answer.status, findings.length);
    if (carriedDefectIds.length) {
      await tx.inspectionResult.update({
        where: { id: answer.id }, data: { carriedDefectIds },
      });
    }
    if (answer.resolvedDefectIds.length) {
      await tx.defectTracking.updateMany({
        where: { id: { in: answer.resolvedDefectIds }, status: 'OPEN', property_id: propertyId, checklist_item_id: item },
        data: { status: 'RESOLVED', resolved_result_id: answer.id },
      });
    }
    for (const finding of findings) {
      additions.push({
        property_id: propertyId, checklist_item_id: item, first_found_result_id: answer.id,
        location: finding.location, assignee: finding.assignee, dueDate: finding.dueDate,
        photoUrl: finding.photoUrl, comment: finding.comment,
      });
    }
  }
  if (additions.length) await tx.defectTracking.createMany({ data: additions });
}
