import type { Prisma } from '@prisma/client';
import type { JwtUser } from '../middleware/auth';
import { httpError } from './inspectionLifecycle';
import prisma from './prisma';

// The URL is an opaque key, never proof of access. Orphaned uploads can only
// be read by their uploader (or a global admin). Once attached, access is
// inherited from the property, even if the original uploader changes teams.
export async function mayReadImage(url: string, user?: JwtUser) {
  if (!user || !/^\/uploads\/[\w-]+\.(?:png|jpe?g|webp)$/i.test(url)) return false;
  const global = user.role === 'ADMIN' && !user.organizationId;
  const image = await prisma.uploadedImage.findFirst({
    where: {
      url,
      ...(global ? {} : {
        OR: [
          { uploadedBy: user.userId, results: { none: {} } },
          { results: { some: { inspection: { property: { organizationId: user.organizationId ?? null } } } } },
        ],
      }),
    },
    select: { url: true },
  });
  return !!image;
}

// Never allow arbitrary previously uploaded paths (including another
// organization's photos) to be embedded in the PDF via result submissions.
export async function scopedImages(
  tx: Prisma.TransactionClient, urls: (string | null | undefined)[], propertyId: number, user?: JwtUser,
) {
  const keys = [...new Set(urls.filter((s): s is string => !!s))];
  if (!keys.length) return [];
  if (!user) throw httpError(401, 'Authentication required');
  const permitted = await tx.uploadedImage.findMany({
    where: {
      url: { in: keys },
      OR: [
        { uploadedBy: user.userId, results: { none: {} } },
        { results: { some: { inspection: { property_id: propertyId } } } },
      ],
    },
    select: { url: true },
  });
  if (permitted.length !== keys.length) throw httpError(400, 'Foto für diese Begehung nicht verfügbar.');
  return permitted;
}
