/**
 * Storage service for uploading and managing files in Supabase Storage with client-side compression.
 */
import { supabase } from 'src/services/supabase';

const BUCKET_NAME = 'menu-images';
const FULL_IMAGE_SIZE = 960;
const THUMB_SIZE = 320;
const OPTIMIZED_DIR = 'items/opt';
const UPLOAD_OPTIONS = {
  cacheControl: '31536000',
  contentType: 'image/webp',
  upsert: false,
};

/**
 * Compress and resize an image file using browser Canvas before uploading.
 * Reduces 5MB+ images down to ~50-100KB for lightning-fast loads.
 */
export async function compressImage(
  file: File,
  maxWidth = 1600,
  maxHeight = 1600,
  quality = 0.8,
): Promise<{ blob: Blob; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;

      // Scale down proportionally
      if (width > maxWidth || height > maxHeight) {
        if (width / height > maxWidth / maxHeight) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        } else {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas 2D context not supported'));
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);

      const mimeType = 'image/webp';
      const dataUrl = canvas.toDataURL(mimeType, quality);

      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve({ blob, dataUrl });
          } else {
            reject(new Error('Failed to compress image to Blob'));
          }
        },
        mimeType,
        quality,
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to load image for compression'));
    };

    img.src = objectUrl;
  });
}

/**
 * Upload a menu item image file to Supabase Storage with automatic compression.
 * @param file - The image File object to upload
 * @returns Public URL or compressed Data URL of the uploaded image
 */
export async function uploadMenuImage(
  file: File,
): Promise<{ imageUrl: string; thumbPath: string }> {
  const id = crypto.randomUUID();
  const imagePath = `${OPTIMIZED_DIR}/${id}.webp`;
  const thumbPath = `items/thumb/${id}.webp`;
  const [image, thumb] = await Promise.all([
    compressImage(file, FULL_IMAGE_SIZE, FULL_IMAGE_SIZE, 0.75),
    compressImage(file, THUMB_SIZE, THUMB_SIZE, 0.8),
  ]);
  const bucket = supabase.storage.from(BUCKET_NAME);
  const { error: imageError } = await bucket.upload(imagePath, image.blob, UPLOAD_OPTIONS);
  if (imageError) throw imageError;
  const { error: thumbError } = await bucket.upload(thumbPath, thumb.blob, UPLOAD_OPTIONS);
  if (thumbError) throw thumbError;
  return { imageUrl: bucket.getPublicUrl(imagePath).data.publicUrl, thumbPath };
}

/**
 * Convert a File object to a local object URL for instant preview before upload.
 * @param file - The File object
 * @returns Temporary object URL for preview
 */
export function createLocalPreviewUrl(file: File): string {
  return URL.createObjectURL(file);
}

/** True when an item still uses an old full-size image or has no thumbnail. */
export function needsImageOptimization(item: {
  image_url: string | null;
  thumb_path: string | null;
}): boolean {
  return !!item.image_url && (!item.thumb_path || !item.image_url.includes(`/${OPTIMIZED_DIR}/`));
}

/**
 * Re-compress existing menu images: build a thumbnail and a smaller full image
 * for every item that still uses an old full-size image. New files are written
 * to fresh paths (so the CDN never serves a stale copy) and the old files are kept.
 * @returns number of items updated and number that failed
 */
export async function optimizeExistingMenuImages(
  items: { id: string; image_url: string | null; thumb_path: string | null }[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ updated: number; failed: number }> {
  const targets = items.filter(needsImageOptimization);
  const bucket = supabase.storage.from(BUCKET_NAME);
  let updated = 0;
  let failed = 0;

  for (const [index, item] of targets.entries()) {
    try {
      const response = await fetch(item.image_url as string);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const source = new File([await response.blob()], 'source');
      const id = crypto.randomUUID();
      const [full, thumb] = await Promise.all([
        compressImage(source, FULL_IMAGE_SIZE, FULL_IMAGE_SIZE, 0.75),
        compressImage(source, THUMB_SIZE, THUMB_SIZE, 0.8),
      ]);
      const imagePath = `${OPTIMIZED_DIR}/${id}.webp`;
      const thumbPath = `items/thumb/${id}.webp`;
      const { error: imageError } = await bucket.upload(imagePath, full.blob, UPLOAD_OPTIONS);
      if (imageError) throw imageError;
      const { error: thumbError } = await bucket.upload(thumbPath, thumb.blob, UPLOAD_OPTIONS);
      if (thumbError) throw thumbError;
      const { error: updateError } = await supabase
        .from('menu_items')
        .update({
          image_url: bucket.getPublicUrl(imagePath).data.publicUrl,
          thumb_path: thumbPath,
        })
        .eq('id', item.id);
      if (updateError) throw updateError;
      updated += 1;
    } catch (err) {
      console.error('Image optimization failed for item', item.id, err);
      failed += 1;
    }
    onProgress?.(index + 1, targets.length);
  }

  return { updated, failed };
}
