BEGIN;
ALTER TABLE "Property" ADD COLUMN "excludedItemIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE "Inspection"
    ADD COLUMN "checklist" JSONB,
    ADD COLUMN "propertySnapshot" JSONB,
    ADD COLUMN "excludedItemIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE "InspectionResult"
    ADD COLUMN "findings" JSONB,
    ADD COLUMN "resolvedDefectIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
    ADD COLUMN "carriedDefectIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE "DefectTracking"
    ADD COLUMN "location" TEXT, ADD COLUMN "comment" TEXT, ADD COLUMN "photoUrl" TEXT,
    ADD COLUMN "assignee" TEXT, ADD COLUMN "dueDate" TEXT;

-- Freeze the best available version at upgrade time. Pre-upgrade edits to
-- master data cannot be reconstructed. DRAFTs use the current full checklist.
WITH categories AS (
  SELECT c.id, c.name, c.sort_order, jsonb_agg(
    jsonb_build_object('id', i.id, 'text', i.text, 'category_id', i.category_id)
    ORDER BY i.sort_order, i.id
  ) AS items
  FROM "ChecklistCategory" c JOIN "ChecklistItem" i ON i.category_id = c.id
  GROUP BY c.id
)
UPDATE "Inspection" SET "checklist" = (
  SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'items', items)
                   ORDER BY sort_order, id) FROM categories
);
UPDATE "Inspection" i
SET "propertySnapshot" = jsonb_build_object(
  'address', p.address, 'owner_name', p.owner_name, 'units_count', p.units_count
)
FROM "Property" p WHERE i.property_id = p.id AND i.status = 'COMPLETED';

-- Legacy versions changed tracking on draft saves. Preserve a record before
-- undoing provisional changes. The underlying draft answers stay available.
WITH draft_results AS (
  SELECT r.id FROM "InspectionResult" r JOIN "Inspection" i ON i.id = r.inspection_id
  WHERE i.status = 'DRAFT'
)
INSERT INTO "AuditLog" (action, "entityType", "entityId", "previousData")
SELECT CASE WHEN first_found_result_id IN (SELECT id FROM draft_results)
       THEN 'DELETE' ELSE 'UPDATE' END, 'DefectTracking', d.id, row_to_json(d)::text
FROM "DefectTracking" d
WHERE first_found_result_id IN (SELECT id FROM draft_results)
   OR resolved_result_id IN (SELECT id FROM draft_results);

DELETE FROM "DefectTracking" d
USING "InspectionResult" r, "Inspection" i
WHERE d.first_found_result_id = r.id AND r.inspection_id = i.id AND i.status = 'DRAFT';
UPDATE "DefectTracking" d SET status = 'OPEN', resolved_result_id = NULL, "updatedAt" = CURRENT_TIMESTAMP
FROM "InspectionResult" r, "Inspection" i
WHERE d.resolved_result_id = r.id AND r.inspection_id = i.id AND i.status = 'DRAFT';

UPDATE "DefectTracking" d SET comment = r.comment, "photoUrl" = r.photo_url
FROM "InspectionResult" r WHERE d.first_found_result_id = r.id;
UPDATE "InspectionResult" r SET "resolvedDefectIds" = (
  SELECT array_agg(d.id ORDER BY d.id) FROM "DefectTracking" d
  WHERE d.resolved_result_id = r.id
) WHERE EXISTS (SELECT 1 FROM "DefectTracking" d WHERE d.resolved_result_id = r.id);
UPDATE "InspectionResult"
SET findings = jsonb_build_array(jsonb_build_object('comment', comment, 'photoUrl', photo_url))
WHERE status = 'DEFECT';
COMMIT;
