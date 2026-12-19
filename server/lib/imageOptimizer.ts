import path from 'node:path';
import fs from 'node:fs/promises';
import sharp from 'sharp';

const MAX_DIMENSION = 2048;
const JPEG_QUALITY = 85;

export async function optimize(filePath: string): Promise<void> {
  const ext = path.extname(filePath).toLowerCase();
  const tmpPath = `${filePath}.opt${ext}`;

  try {
    let pipeline = sharp(filePath, { failOn: 'none' })
      .rotate()
      .resize({
        width: MAX_DIMENSION,
        height: MAX_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      });

    if (ext === '.jpg' || ext === '.jpeg') {
      pipeline = pipeline.jpeg({ quality: JPEG_QUALITY, mozjpeg: true });
    } else if (ext === '.png') {
      pipeline = pipeline.png({ compressionLevel: 9 });
    } else if (ext === '.webp') {
      pipeline = pipeline.webp({ quality: JPEG_QUALITY });
    }

    await pipeline.toFile(tmpPath);
    await fs.rename(tmpPath, filePath);
  } catch {
    try {
      await fs.unlink(tmpPath);
    } catch {
      /* tmp may not exist */
    }
    try {
      await fs.unlink(filePath);
    } catch {
      /* original may already be gone */
    }
    throw Object.assign(new Error('Invalid image data'), {
      statusCode: 400,
      expose: true,
    });
  }
}
