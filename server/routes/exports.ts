import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticateToken } from '../middleware/auth';
import { pdfLimiter } from '../middleware/rateLimiters';
import { idParamSchema, validateParams } from '../schemas';
import { reportData } from '../lib/reportData';
import { renderReport } from '../lib/reportPdf';
import type { z } from 'zod';

const router = Router();
type IdParam = z.infer<typeof idParamSchema>;

function escapeCSV(value: unknown): string {
  const text = String(value ?? '');
  // Quoting alone does not stop spreadsheets from interpreting a formula.
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
  return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
}

router.get(
  '/:id/export/csv',
  authenticateToken,
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const report = await reportData((req.validatedParams as IdParam).id, req.user);
    const lines = [
      ['Kategorie', 'Prüfpunkt', 'Status', 'Kommentar', 'Foto-URL', 'Mangel-ID', 'Verlauf',
        'Ort', 'Zuständig', 'Frist', 'Objekt', 'Prüfdatum', 'Prüfperson'].join(','),
    ];
    for (const row of report.rows) {
      const status = row.status === 'OK' ? 'OK' : row.status === 'DEFECT' ? 'Mangel' : 'Nicht anwendbar';
      for (const finding of row.observations.length ? row.observations : [null]) {
        lines.push([
          row.category, row.item, status,
          finding ? finding.comment : row.comment, finding ? finding.photoUrl : row.photoUrl,
          finding?.id, finding?.state, finding?.location, finding?.assignee, finding?.dueDate,
          report.property.address, report.date.toISOString(), report.inspector,
        ].map(escapeCSV).join(','));
      }
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=Pruefbericht-${report.id}.csv`);
    res.send('\uFEFF' + lines.join('\r\n'));
  }),
);

router.get(
  '/:id/pdf',
  authenticateToken,
  pdfLimiter,
  validateParams(idParamSchema),
  asyncHandler(async (req, res) => {
    const report = await reportData((req.validatedParams as IdParam).id, req.user);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=Pruefbericht-${report.id}.pdf`);
    await renderReport(report, res);
  }),
);

export default router;
