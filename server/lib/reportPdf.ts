import PDFDocument from 'pdfkit';
import path from 'node:path';
import sharp from 'sharp';
import type { Report } from './reportData';
import { uploadDir } from '../middleware/uploadHandler';

const ink = '#1c1c1e';
const blue = '#2056e5';
const secondary = '#585861';
const danger = '#ab341c';
const green = '#106549';
const border = '#d9dae0';
const left = 46;
const width = 503;
const right = left + width;
const bottom = 764;
// Vector artwork from client/public/mark.svg (viewBox 0 0 64 64).
const mark = 'M2 29Q2 24.6 5.4 21.8L26.2 4.8Q32 0.1 37.8 4.8L54.7 18.6L27.4 41.4L19.6 33.6Q16.3 30.3 13 33.6Q9.7 36.9 13 40.2L23.9 51.1Q27 54.2 30.6 51.2L62 25V51Q62 61 52 61H12Q2 61 2 51Z';
const day = new Intl.DateTimeFormat('de-AT', {
  dateStyle: 'medium', timeZone: 'Europe/Vienna',
});

export async function renderReport(report: Report, stream: NodeJS.WritableStream) {
  const { property, rows, date, endedAt, id, inspector } = report;
  const stamp = endedAt ?? date;
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 88, bottom: 76, left, right: left },
    info: {
      Title: `Begehungsprotokoll · ${property.address}`, Author: inspector,
      Creator: '1300.io', CreationDate: stamp, ModDate: stamp,
    },
  });
  doc.pipe(stream);

  function style(size: number, color = ink, bold = false) {
    return doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color);
  }
  function rule(y: number) {
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.7).stroke(border);
  }
  let page = 0;
  function pageFrame() {
    page++;
    // Header and footer are independent from the flow of body text.
    doc.save().translate(left, 34).scale(0.33).path(mark).fill(ink).restore();
    style(16, ink, true).text('1300.io', left + 27, 38, { lineBreak: false });
    style(10, secondary).text(`Begehung #${id}   /   ${day.format(date)}`, left, 42, { width, align: 'right' });
    rule(68);
    rule(784);
    style(8, secondary).text('1300.io     /     Begehungsprotokoll', left, 797, { lineBreak: false });
    style(8, secondary).text(`Seite ${page}`, right - 40, 797, { lineBreak: false });
    doc.x = left;
    doc.y = 90;
  }
  pageFrame();
  doc.on('pageAdded', pageFrame);
  function room(height: number) {
    if (doc.y + height > bottom) doc.addPage();
  }
  function line(text: string, size = 10, color = ink, bold = false, gap = 6) {
    style(size, color, bold).text(text, left, doc.y, { width, lineGap: 2 });
    doc.y += gap;
  }

  line('OBJEKTSICHERHEIT', 9, blue, true, 9);
  line('Begehungsprotokoll', 30, ink, true, 10);
  line(property.address, 15, ink, true);
  line(`${property.owner_name}   ·   ${property.units_count} ${property.units_count === 1 ? 'Einheit' : 'Einheiten'}`, 10, secondary);
  line(`Geprüft von ${inspector}   ·   ${day.format(date)}`, 10, secondary, false, 18);

  const observations = rows.flatMap(row => row.observations.map(finding => ({ ...finding, row })));
  const summary = [
    [rows.length, 'Prüfpunkte', ink],
    [observations.filter(o => o.state === 'Neu').length, 'Neue Mängel', danger],
    [observations.filter(o => o.state === 'Weiterhin offen').length, 'Weiterhin offen', danger],
    [observations.filter(o => o.state === 'Behoben').length, 'Behoben', green],
  ] as const;
  room(100);
  const start = doc.y;
  doc.roundedRect(left, start, width, 64, 10).fill('#f3f5fa');
  summary.forEach(([count, label, color], i) => {
    const x = left + 16 + i * (width / 4);
    style(20, count ? color : ink, true).text(String(count), x, start + 12, { lineBreak: false });
    style(9, secondary).text(label, x, start + 39, { lineBreak: false });
  });
  doc.y = start + 84;
  let previous: string | undefined;
  for (const row of rows) {
    const textWidth = width - 113;
    const h = style(10).heightOfString(row.item, { width: textWidth, lineGap: 2 }) + 13;
    const title = style(13, ink, true).heightOfString(row.category, { width, lineGap: 2 }) + 11;
    const newPage = doc.y + h + (previous !== row.category ? title + 14 : 0) > bottom;
    if (newPage) doc.addPage();
    if (newPage || previous !== row.category) {
      if (!newPage && previous) doc.y += 14;
      line(row.category, 13, ink, true, 8);
      previous = row.category;
    }
    const label = row.status === 'OK' ? 'OK' : row.status === 'DEFECT' ? 'Mangel' : 'Nicht anwendbar';
    const color = row.status === 'OK' ? green : row.status === 'DEFECT' ? danger : secondary;
    const y = doc.y;
    rule(y);
    style(9, color, true).text(label, right - 108, y + 7, { width: 108, align: 'right' });
    style(10).text(row.item, left, y + 7, { width: textWidth, lineGap: 2 });
    doc.y += 6;
    if (row.status !== 'DEFECT' && row.observations.some(o => o.state === 'Weiterhin offen')) {
      line('Früherer Mangel weiterhin offen. Siehe Nachkontrolle.', 9, danger);
    }
    if (row.comment && !row.observations.some(o => o.comment === row.comment)) {
      line(row.comment, 9, secondary);
    }
  }

  if (observations.length) {
    doc.addPage();
    line('Mängel und Nachkontrolle', 23, ink, true, 16);
  }
  for (const observation of observations) {
    const { state, id, row, location, comment, assignee, dueDate, photoUrl } = observation;
    room(140);
    rule(doc.y);
    doc.y += 14;
    line([id ? `Mangel #${id}` : 'Mangel', state].join('   ·   '), 12, state === 'Behoben' ? green : danger, true);
    line(row.category + '   /   ' + row.item, 10, secondary);
    if (state !== 'Neu') line('Angaben aus dem ursprünglichen Befund', 9, secondary);
    if (location) line(location, 12, ink, true);
    if (comment) line(comment);
    const next = [assignee && `Zuständig: ${assignee}`, dueDate && `Frist: ${dueDate.split('-').reverse().join('.')}`];
    if (next.some(Boolean)) line(next.filter(Boolean).join('     ·     '), 10, blue);
    if (photoUrl) {
      // Only local uploads. Convert WebP as PDFKit accepts JPEG and PNG.
      try {
        if (!/^\/uploads\/[\w-]+\.(?:png|jpe?g|webp)$/i.test(photoUrl)) throw new Error('Invalid photo');
        const image = await sharp(path.join(uploadDir, path.basename(photoUrl))).rotate()
          .resize(1100, 540, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 87 })
          .toBuffer({ resolveWithObject: true });
        const height = Math.min(196, width * image.info.height / image.info.width);
        room(height + 10);
        const y = doc.y;
        doc.image(image.data, left, y, { height });
        doc.y = y + height + 10;
      } catch {
        line('Foto nicht verfügbar. Bitte den Originalbefund prüfen.', 9, danger);
      }
    }
    doc.y += 12;
  }

  room(175);
  doc.y += 14;
  line('Abschluss', 14, ink, true);
  line(`Abgeschlossen am ${day.format(stamp)}. Dieses Protokoll dokumentiert die erfassten Prüfpunkte. Es bestätigt keine Normkonformität. Offene Mängel fachlich bewerten, Maßnahmen und Fristen abstimmen und die Behebung gesondert dokumentieren.`, 9, secondary);
  doc.y += 56;
  const y = doc.y;
  for (const [label, x] of [['Prüfperson', left], ['Auftraggeber / Eigentümer', left + 270]] as const) {
    doc.moveTo(x, y).lineTo(x + 230, y).lineWidth(0.7).stroke(secondary);
    style(9, secondary).text(label + ' · Datum und Unterschrift', x, y + 8, { lineBreak: false });
  }
  doc.end();
}
