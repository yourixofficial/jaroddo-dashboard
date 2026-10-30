import { supabase } from './supabase';

const BUCKET = 'product-images';
const MAX_BYTES = 5 * 1024 * 1024;

/** Public URL for a path in the bucket. Full URLs are passed through unchanged. */
export function publicUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Upload an image to the public bucket and return its storage path. */
export async function uploadImage(file: File, folder: 'collections' | 'products' | 'updates'): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error(`"${file.name}" is not an image.`);
  if (file.size > MAX_BYTES) throw new Error(`"${file.name}" is larger than 5 MB.`);

  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { cacheControl: '31536000', contentType: file.type });
  if (error) throw error;
  return path;
}

/** Best-effort cleanup of images that are no longer used. Never throws. */
export async function removeImages(paths: (string | null | undefined)[]): Promise<void> {
  const list = paths.filter((p): p is string => Boolean(p) && !/^https?:\/\//.test(p!));
  if (list.length) await supabase.storage.from(BUCKET).remove(list).catch(() => undefined);
}
