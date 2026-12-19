import { Router } from 'express';
import path from 'node:path';
import { authenticateToken, authorizeRoles } from '../middleware/auth';
import { unlink } from 'node:fs/promises';
import prisma from '../lib/prisma';
import { uploadLimiter } from '../middleware/rateLimiters';
import { upload, uploadDir } from '../middleware/uploadHandler';
import { optimize } from '../lib/imageOptimizer';
import { asyncHandler } from '../middleware/errorHandler';

const router = Router();

router.post(
  '/',
  authenticateToken,
  authorizeRoles('ADMIN', 'MANAGER', 'INSPECTOR'),
  uploadLimiter,
  upload.single('photo'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded.' });
      return;
    }
    const url = `/uploads/${req.file.filename}`;
    const filename = path.resolve(uploadDir, req.file.filename);
    try {
      await optimize(filename);
      await prisma.uploadedImage.create({ data: { url, uploadedBy: req.user?.userId } });
    } catch (error) {
      await unlink(filename).catch(() => undefined);
      throw error;
    }
    res.json({ url });
  }),
);

export default router;
