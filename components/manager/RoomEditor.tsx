'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Plus, Star, X } from 'lucide-react';
import supabase from '@/lib/supabaseClient';
import { removeCmsMediaFiles, uploadCmsImage, validateCmsImageFile } from '@/lib/cmsMedia';
import { isOptimizableImageSrc, isRenderableImageSrc } from '@/lib/imageSrc';

export type ManagerRoom = {
  id?: string;
  slug: string;
  name: string;
  type: string;
  category: string;
  description: string;
  price_per_night: number;
  capacity: number;
  max_occupancy: number;
  image_url: string;
  images: string[];
  amenities: string[];
  is_active: boolean;
  is_available: boolean;
  display_order: number;
};

const emptyRoom: ManagerRoom = {
  slug: '',
  name: '',
  type: 'Standard',
  category: 'Accommodation',
  description: '',
  price_per_night: 0,
  capacity: 2,
  max_occupancy: 2,
  image_url: '',
  images: [],
  amenities: [],
  is_active: true,
  is_available: true,
  display_order: 0,
};

function makeSlug(value: string) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

type ExtraPhotoEntry = {
  id: string;
  previewUrl: string;
  file?: File;
  persistedUrl?: string;
};

function buildInitialExtraPhotos(initial?: Partial<ManagerRoom>): ExtraPhotoEntry[] {
  const primary = (initial?.image_url ?? '').trim();
  const list = Array.isArray(initial?.images) ? initial.images : [];
  return Array.from(new Set(list.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean)))
    .filter((u) => u !== primary)
    .map((url, idx) => ({
      id: `init-${idx}-${url.slice(-8)}`,
      previewUrl: url,
      persistedUrl: url,
    }));
}

export default function RoomEditor({
  initial,
  onSaved,
  onCancel,
}: {
  initial?: Partial<ManagerRoom>;
  onSaved?: () => void;
  onCancel?: () => void;
}) {
  const [form, setForm] = useState<ManagerRoom>({ ...emptyRoom, ...initial });
  const [amenitiesText, setAmenitiesText] = useState((initial?.amenities ?? []).join(', '));
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [extraPhotos, setExtraPhotos] = useState<ExtraPhotoEntry[]>(() =>
    buildInitialExtraPhotos(initial)
  );
  const [extraUrlDraft, setExtraUrlDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const objectUrlRef = useRef<string | null>(null);
  const extraObjectUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const trackedExtraUrls = extraObjectUrlsRef.current;
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
      trackedExtraUrls.forEach((url) => URL.revokeObjectURL(url));
      trackedExtraUrls.clear();
    };
  }, []);

  const set = <K extends keyof ManagerRoom>(key: K, value: ManagerRoom[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  function chooseImage(file: File | null) {
    if (file) {
      const validationError = validateCmsImageFile(file);
      if (validationError) {
        setError(validationError);
        return;
      }
    }
    setError('');
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setImageFile(file);
    if (file) {
      const nextUrl = URL.createObjectURL(file);
      objectUrlRef.current = nextUrl;
      set('image_url', nextUrl);
    }
  }

  function clearImage() {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setImageFile(null);
    set('image_url', '');
  }

  function addExtraFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError('');
    const nextEntries: ExtraPhotoEntry[] = [];
    for (const file of Array.from(files)) {
      const validationError = validateCmsImageFile(file);
      if (validationError) {
        setError(validationError);
        continue;
      }
      const url = URL.createObjectURL(file);
      extraObjectUrlsRef.current.add(url);
      nextEntries.push({
        id: crypto.randomUUID(),
        previewUrl: url,
        file,
      });
    }
    if (nextEntries.length > 0) {
      setExtraPhotos((prev) => [...prev, ...nextEntries]);
    }
  }

  function addExtraPhotoUrl() {
    const clean = extraUrlDraft.trim();
    if (!clean) return;
    if (!isRenderableImageSrc(clean)) {
      setError('Gallery photo URL must start with https:// or /.');
      return;
    }
    setError('');
    setExtraPhotos((prev) => [
      ...prev,
      { id: crypto.randomUUID(), previewUrl: clean, persistedUrl: clean },
    ]);
    setExtraUrlDraft('');
  }

  function removeExtraPhoto(entryId: string) {
    setExtraPhotos((prev) => {
      const target = prev.find((p) => p.id === entryId);
      if (target && extraObjectUrlsRef.current.has(target.previewUrl)) {
        URL.revokeObjectURL(target.previewUrl);
        extraObjectUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((p) => p.id !== entryId);
    });
  }

  function promoteExtraToPrimary(entryId: string) {
    const chosen = extraPhotos.find((p) => p.id === entryId);
    if (!chosen) return;
    const oldPrimaryUrl = form.image_url.trim();
    const oldPrimaryFile = imageFile;

    // Move chosen out of extra list
    setExtraPhotos((prev) => {
      const rest = prev.filter((p) => p.id !== entryId);
      if (!oldPrimaryUrl) return rest;
      if (oldPrimaryFile && objectUrlRef.current === oldPrimaryUrl) {
        extraObjectUrlsRef.current.add(oldPrimaryUrl);
      }
      return [
        {
          id: crypto.randomUUID(),
          previewUrl: oldPrimaryUrl,
          file: oldPrimaryFile ?? undefined,
          persistedUrl: oldPrimaryUrl.startsWith('blob:') ? undefined : oldPrimaryUrl,
        },
        ...rest,
      ];
    });

    if (chosen.file) {
      extraObjectUrlsRef.current.delete(chosen.previewUrl);
      objectUrlRef.current = chosen.previewUrl;
      setImageFile(chosen.file);
    } else {
      objectUrlRef.current = null;
      setImageFile(null);
    }
    set('image_url', chosen.previewUrl);
  }

  async function save() {
    if (!form.name.trim()) return setError('Room name is required.');
    const rate = Number(form.price_per_night);
    if (!Number.isFinite(rate) || rate < 0) {
      return setError('Price per night must be 0 or higher.');
    }
    const capacity = Math.max(1, Math.round(Number(form.capacity) || 1));
    const maxOccupancy = Math.max(capacity, Math.round(Number(form.max_occupancy) || capacity));

    setSaving(true);
    setError('');
    try {
      let imageUrl = form.image_url.startsWith('blob:') ? (initial?.image_url || '') : form.image_url.trim();
      if (imageFile) {
        const uploaded = await uploadCmsImage('rooms', imageFile, '3600');
        imageUrl = uploaded.url;
      }

      const resolvedExtras: string[] = [];
      for (const entry of extraPhotos) {
        if (entry.file) {
          const uploaded = await uploadCmsImage('rooms', entry.file, '3600');
          resolvedExtras.push(uploaded.url);
        } else if (entry.persistedUrl) {
          resolvedExtras.push(entry.persistedUrl);
        }
      }

      const combinedImages = Array.from(
        new Set([imageUrl, ...resolvedExtras].map((u) => u.trim()).filter(Boolean))
      );

      const slug = form.slug.trim() || makeSlug(form.name);
      const amenities = amenitiesText.split(',').map((x) => x.trim()).filter(Boolean);
      const payload = {
        slug,
        name: form.name.trim(),
        type: form.type.trim() || 'Standard',
        category: form.category.trim() || 'Accommodation',
        description: form.description.trim(),
        short_description: form.description.trim().slice(0, 160),
        price_per_night: rate,
        base_price: rate,
        capacity,
        max_occupancy: maxOccupancy,
        image_url: imageUrl || null,
        images: combinedImages,
        amenities,
        is_active: form.is_active,
        is_available: form.is_available,
        display_order: Number(form.display_order) || 0,
        updated_at: new Date().toISOString(),
      };
      const result = form.id
        ? await supabase.from('rooms').update(payload).eq('id', form.id)
        : await supabase.from('rooms').insert(payload);
      if (result.error) {
        if (result.error.code === '23505') {
          throw new Error(`A room with slug "${slug}" already exists. Choose a unique slug.`);
        }
        throw result.error;
      }

      const priorUrls = Array.from(
        new Set(
          [initial?.image_url, ...(Array.isArray(initial?.images) ? initial.images : [])].filter(
            (u): u is string => typeof u === 'string' && u.trim().length > 0
          )
        )
      );
      const removedUrls = priorUrls.filter((u) => !combinedImages.includes(u));
      if (removedUrls.length > 0) {
        await removeCmsMediaFiles(removedUrls);
      }

      onSaved?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save room.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 rounded-3xl border border-[#163D32]/15 bg-white p-6 shadow-sm">
      <div className="grid gap-4 md:grid-cols-2">
        <label className="space-y-1.5">
          <span className="field-label">Room name *</span>
          <input className="field-input" value={form.name} onChange={(e) => set('name', e.target.value)} />
        </label>
        <label className="space-y-1.5">
          <span className="field-label">Room type</span>
          <input className="field-input" value={form.type} onChange={(e) => set('type', e.target.value)} />
        </label>
        <label className="space-y-1.5">
          <span className="field-label">Category</span>
          <input className="field-input" value={form.category} onChange={(e) => set('category', e.target.value)} />
        </label>
        <label className="space-y-1.5">
          <span className="field-label">Price per night (ETB)</span>
          <input
            type="number"
            min="0"
            className="field-input"
            value={form.price_per_night}
            onChange={(e) => set('price_per_night', Number(e.target.value))}
          />
        </label>
        <label className="space-y-1.5">
          <span className="field-label">Capacity</span>
          <input
            type="number"
            min="1"
            className="field-input"
            value={form.capacity}
            onChange={(e) => set('capacity', Number(e.target.value))}
          />
        </label>
        <label className="space-y-1.5">
          <span className="field-label">Maximum occupancy</span>
          <input
            type="number"
            min="1"
            className="field-input"
            value={form.max_occupancy}
            onChange={(e) => set('max_occupancy', Number(e.target.value))}
          />
        </label>
        <label className="space-y-1.5">
          <span className="field-label">Display order</span>
          <input
            type="number"
            min="0"
            className="field-input"
            value={form.display_order}
            onChange={(e) => set('display_order', Number(e.target.value))}
          />
        </label>
        <label className="space-y-1.5">
          <span className="field-label">Slug (optional)</span>
          <input
            className="field-input"
            value={form.slug}
            onChange={(e) => set('slug', e.target.value)}
            placeholder="Automatically generated"
          />
        </label>
      </div>
      <label className="block space-y-1.5">
        <span className="field-label">Description</span>
        <textarea rows={4} className="field-input" value={form.description} onChange={(e) => set('description', e.target.value)} />
      </label>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="field-label">Primary room image</span>
          {form.image_url && (
            <button
              type="button"
              onClick={clearImage}
              className="inline-flex items-center gap-1 text-xs font-bold text-red-700 hover:text-red-900"
            >
              <X className="h-3.5 w-3.5" /> Remove image
            </button>
          )}
        </div>
        <label className="flex min-h-48 cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-dashed border-[#163D32]/25 bg-[#F5F0E6]/60 p-4 transition hover:border-[#C5A46D]">
          {form.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={form.image_url} alt="Room preview" className="max-h-64 w-full rounded-xl object-cover" />
          ) : (
            <span className="flex flex-col items-center gap-2 text-[#52645D]">
              <ImagePlus className="h-10 w-10 text-[#163D32]" />
              <span className="text-xs font-bold uppercase tracking-wider">Choose primary image</span>
            </span>
          )}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => chooseImage(e.target.files?.[0] ?? null)} />
        </label>
        <input
          type="url"
          aria-label="Primary room image URL"
          value={form.image_url.startsWith('blob:') ? '' : form.image_url}
          onChange={(e) => {
            if (objectUrlRef.current) {
              URL.revokeObjectURL(objectUrlRef.current);
              objectUrlRef.current = null;
            }
            setImageFile(null);
            set('image_url', e.target.value);
          }}
          placeholder="Or paste an https:// or /images/... primary photo URL"
          className="field-input !text-xs"
        />
      </div>

      {/* Multi-Photo Gallery Section */}
      <div className="space-y-3 rounded-2xl border border-[#E6DFD1] bg-[#F5F0E6]/45 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="field-label block">Additional Suite / Room Photos ({extraPhotos.length})</span>
            <p className="text-[11px] text-[#52645D]">Extra photos appear in the guest room detail gallery.</p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#163D32] px-3 py-2 text-xs font-bold text-[#F5F0E6] hover:bg-[#0F2D24]">
            <Plus className="h-3.5 w-3.5 text-[#C5A46D]" aria-hidden="true" />
            Add Gallery Photos
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(e) => {
                addExtraFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        <div className="flex gap-2">
          <input
            type="url"
            aria-label="Add additional room photo URL"
            value={extraUrlDraft}
            onChange={(e) => setExtraUrlDraft(e.target.value)}
            placeholder="Or paste extra photo URL (https:// or /images/...)"
            className="field-input !py-2 !text-xs flex-1"
          />
          <button
            type="button"
            onClick={addExtraPhotoUrl}
            className="rounded-xl border border-[#163D32]/20 bg-white px-3 py-2 text-xs font-bold text-[#163D32] hover:bg-[#EDE8DC]"
          >
            Add URL
          </button>
        </div>

        {extraPhotos.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            {extraPhotos.map((entry) => (
              <div
                key={entry.id}
                className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-[#E6DFD1] bg-white"
              >
                {isRenderableImageSrc(entry.previewUrl) ? (
                  <Image
                    src={entry.previewUrl}
                    alt="Room gallery thumbnail"
                    fill
                    sizes="180px"
                    unoptimized={entry.previewUrl.startsWith('blob:') || !isOptimizableImageSrc(entry.previewUrl)}
                    className="object-cover"
                  />
                ) : null}
                <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => promoteExtraToPrimary(entry.id)}
                    title="Set as primary cover photo"
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0F2D24]/85 px-2 py-1 text-[10px] font-bold text-[#C5A46D] hover:bg-[#0F2D24]"
                  >
                    <Star className="h-3 w-3" aria-hidden="true" /> Primary
                  </button>
                  <button
                    type="button"
                    onClick={() => removeExtraPhoto(entry.id)}
                    aria-label="Remove gallery photo"
                    className="rounded-lg bg-rose-700/90 p-1 text-white hover:bg-rose-800"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <label className="block space-y-1.5">
        <span className="field-label">Amenities (comma separated)</span>
        <input
          className="field-input"
          value={amenitiesText}
          onChange={(e) => setAmenitiesText(e.target.value)}
          placeholder="Wi-Fi, Balcony, Room service"
        />
      </label>
      <div className="flex flex-wrap gap-5 text-sm font-medium text-[#26312D]">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.is_active} onChange={(e) => set('is_active', e.target.checked)} /> Published
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.is_available} onChange={(e) => set('is_available', e.target.checked)} /> Available for booking
        </label>
      </div>
      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-800">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="rounded-xl bg-[#163D32] hover:bg-[#0F2D24] px-5 py-3 text-sm font-bold text-[#F5F0E6] transition disabled:opacity-50"
        >
          {saving ? 'Saving…' : form.id ? 'Save changes' : 'Add room'}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-[#163D32]/20 bg-white px-5 py-3 text-sm font-bold text-[#26312D] hover:bg-[#EDE8DC] transition"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
