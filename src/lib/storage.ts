import { supabase } from './supabase';

const BUCKET = 'product-images';
/** Largest image accepted (photos are shrunk before uploading; the bucket allows the same). */
const MAX_BYTES = 20 * 1024 * 1024;
/** Longest side in pixels — sharp on phones, but far lighter than a camera original. */
const MAX_SIDE = 1600;
const QUALITY = 0.85;

/**
 * Scales a photo down to MAX_SIDE and re-encodes it (WebP, or JPEG where the browser can't
 * write WebP). Camera originals of several MB become a few hundred KB, which keeps the app fast.
 * GIFs, SVGs and images that fail to decode are returned unchanged.
 */
async function shrink(file: File): Promise<{ blob: Blob; ext: string }> {
  const original = { blob: file as Blob, ext: (file.name.split('.').pop() || 'jpg').toLowerCase() };
  if (/image\/(gif|svg)/.test(file.type)) return original;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return original;
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return original;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITY));
  let blob = await encode('image/webp');
  let ext = 'webp';
  if (!blob || blob.type !== 'image/webp') {
    blob = await encode('image/jpeg');
    ext = 'jpg';
  }
  // Keep the original if re-encoding didn't help (e.g. an already small, optimised file).
  if (!blob || (scale === 1 && blob.size >= file.size)) return original;
  return { blob, ext };
}

/** Public URL for a path in the bucket. Full URLs are passed through unchanged. */
export function publicUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

export type ImageFolder = 'collections' | 'products' | 'updates' | 'branding';
/** Logos and icons are uploaded as they are (sharp edges, transparency); keep them small. */
const MAX_BRANDING_BYTES = 5 * 1024 * 1024;

/** Upload an image to the public bucket and return its storage path. */
export async function uploadImage(file: File, folder: ImageFolder): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error(`"${file.name}" is not an image.`);
  if (file.size > MAX_BYTES) throw new Error(`"${file.name}" is larger than 20 MB.`);
  if (folder === 'branding' && file.size > MAX_BRANDING_BYTES) throw new Error(`"${file.name}" is larger than 5 MB.`);

  const { blob, ext } = folder === 'branding'
    ? { blob: file as Blob, ext: (file.name.split('.').pop() || 'png').toLowerCase() }
    : await shrink(file);
  if (blob.size > MAX_BYTES) throw new Error(`"${file.name}" is still larger than 20 MB after resizing.`);
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, blob, { cacheControl: '31536000', contentType: blob.type || file.type });
  if (error) throw error;
  return path;
}

/** Best-effort cleanup of images that are no longer used. Never throws. */
export async function removeImages(paths: (string | null | undefined)[]): Promise<void> {
  const list = paths.filter((p): p is string => Boolean(p) && !/^https?:\/\//.test(p!));
  if (list.length) await supabase.storage.from(BUCKET).remove(list).catch(() => undefined);
}
