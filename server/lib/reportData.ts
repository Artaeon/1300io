import type { JwtUser } from '../middleware/auth';
import { canAccessOrg } from '../middleware/auth';
import { checklistOf, findingsOf, httpError, propertySnapshot, type Finding } from './inspectionLifecycle';
import prisma from './prisma';

export type ReportObservation = Finding & {
  id?: number;
  state: 'Neu' | 'Weiterhin offen' | 'Behoben';
};

// Only the original coordinates and description of an existing finding are
// reused. Later status changes cannot change the outcome of an earlier visit.
export async function reportData(id: number, user?: JwtUser) {
  const inspection = await prisma.inspection.findUnique({
    where: { id },
    include: {
      property: true,
      results: {
        include: {
          checklist_item: { include: { category: true } },
          defectsFound: { select: { id: true }, orderBy: { id: 'asc' } },
        },
        orderBy: { id: 'asc' },
      },
    },
  });
  if (!inspection || !canAccessOrg(user, inspection.property.organizationId)) {
    throw httpError(404, 'Inspection not found');
  }
  if (inspection.status !== 'COMPLETED') {
    throw httpError(409, 'Bitte zuerst die Begehung abschließen.');
  }

  const references = inspection.results.flatMap(r => [...r.carriedDefectIds, ...r.resolvedDefectIds]);
  const records = references.length ? await prisma.defectTracking.findMany({
    where: { id: { in: references }, property_id: inspection.property_id },
    select: { id: true, location: true, comment: true, photoUrl: true, assignee: true, dueDate: true },
  }) : [];
  const previous = new Map(records.map(row => [row.id, row]));
  const items = checklistOf(inspection).flatMap(category =>
    category.items.map(item => ({ ...item, category: category.name })),
  );
  const byId = new Map(items.map((item, index) => [item.id, { ...item, index }]));
  const rows = inspection.results.map(result => {
    const item = byId.get(result.checklist_item_id);
    const observations: ReportObservation[] = findingsOf(result).map((finding, i) => ({
      ...finding, state: 'Neu', id: result.defectsFound[i]?.id,
    }));
    for (const id of result.carriedDefectIds) {
      observations.push({ ...previous.get(id), id, state: 'Weiterhin offen' });
    }
    for (const id of result.resolvedDefectIds) {
      observations.push({ ...previous.get(id), id, state: 'Behoben' });
    }
    return {
      index: item?.index ?? items.length,
      category: item?.category ?? result.checklist_item.category.name,
      item: item?.text ?? result.checklist_item.text,
      status: result.status,
      comment: result.comment,
      photoUrl: result.photo_url,
      observations,
    };
  }).sort((a, b) => a.index - b.index);
  return {
    id, rows, inspector: inspection.inspector_name, date: inspection.date, endedAt: inspection.ended_at,
    property: (inspection.propertySnapshot as ReturnType<typeof propertySnapshot> | null)
      ?? propertySnapshot(inspection.property),
  };
}

export type Report = Awaited<ReturnType<typeof reportData>>;
