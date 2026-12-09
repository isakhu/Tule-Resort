import supabase from '@/lib/supabaseClient';

export type CmsMediaFolder = 'menu' | 'rooms' | 'services' | 'gallery';

const BUCKET_NAME = 'resort-media';
const PUBLIC_URL_MARKER = `/storage/v1/object/public/${BUCKET_NAME}/`;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB

export function validateCmsImageFile(file: File): string | null {
  if (!file.type || !file.type.startsWith('image/')) {
    return 'Please select a valid image file (JPG, PNG, WebP, or AVIF).';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return 'Image file must be 8 MB or smaller.';
  }
  return null;
}

export async function uploadCmsImage(
  folder: CmsMediaFolder,
  file: File,
  cacheControl = '3600'
): Promise<{ url: string; path: string }> {
  const validationError = validateCmsImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from(BUCKET_NAME).upload(path, file, {
    upsert: false,
    contentType: file.type,
    cacheControl,
  });

  if (error) {
    throw error;
  }

  const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path);
  return { url: data.publicUrl, path };
}

export function extractCmsStoragePath(pathOrUrl?: string | null): string | null {
  if (!pathOrUrl) return null;
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return null;

  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('/')) {
    return trimmed;
  }

  const idx = trimmed.indexOf(PUBLIC_URL_MARKER);
  if (idx === -1) return null;

  const afterMarker = trimmed.slice(idx + PUBLIC_URL_MARKER.length).split('?')[0];
  try {
    return decodeURIComponent(afterMarker);
  } catch {
    return afterMarker;
  }
}

export async function removeCmsMediaFiles(pathsOrUrls: Array<string | null | undefined>): Promise<void> {
  const paths = Array.from(
    new Set(
      pathsOrUrls
        .map((entry) => extractCmsStoragePath(entry))
        .filter((p): p is string => Boolean(p))
    )
  );
  if (paths.length === 0) return;
  await supabase.storage.from(BUCKET_NAME).remove(paths);
}
