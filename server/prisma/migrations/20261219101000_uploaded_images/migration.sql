BEGIN;
-- CreateTable
CREATE TABLE "UploadedImage" (
    "url" TEXT NOT NULL,
    "uploadedBy" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UploadedImage_pkey" PRIMARY KEY ("url")
);

-- CreateTable
CREATE TABLE "_InspectionResultToUploadedImage" (
    "A" INTEGER NOT NULL,
    "B" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "_InspectionResultToUploadedImage_AB_unique" ON "_InspectionResultToUploadedImage"("A", "B");

-- CreateIndex
CREATE INDEX "_InspectionResultToUploadedImage_B_index" ON "_InspectionResultToUploadedImage"("B");

-- AddForeignKey
ALTER TABLE "_InspectionResultToUploadedImage" ADD CONSTRAINT "_InspectionResultToUploadedImage_A_fkey" FOREIGN KEY ("A") REFERENCES "InspectionResult"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_InspectionResultToUploadedImage" ADD CONSTRAINT "_InspectionResultToUploadedImage_B_fkey" FOREIGN KEY ("B") REFERENCES "UploadedImage"("url") ON DELETE CASCADE ON UPDATE CASCADE;

-- Grant existing photos only through the results already referencing them.
-- Unreferenced old files have no provable owner and receive no grant.
WITH links AS (
  SELECT id, photo_url AS url FROM "InspectionResult"
  UNION
  SELECT r.id, f->>'photoUrl' FROM "InspectionResult" r,
    LATERAL jsonb_array_elements(r.findings) AS f
), images AS (
  INSERT INTO "UploadedImage" ("url")
    SELECT DISTINCT url FROM links WHERE url LIKE '/uploads/%'
  RETURNING url
)
INSERT INTO "_InspectionResultToUploadedImage" ("A", "B")
  SELECT links.id, images.url FROM links JOIN images USING (url);
COMMIT;
