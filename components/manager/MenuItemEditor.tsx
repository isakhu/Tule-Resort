'use client';

import Image from 'next/image';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, ImagePlus, Pencil, Save, Search, Trash2, X } from 'lucide-react';
import supabase from '@/lib/supabaseClient';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { isOptimizableImageSrc, isRenderableImageSrc } from '@/lib/imageSrc';
import { removeCmsMediaFiles, uploadCmsImage, validateCmsImageFile } from '@/lib/cmsMedia';

type DepartmentOption = {
  id: number;
  name: string;
};

type MenuItem = {
  id: string;
  name: string;
  amharic_name: string | null;
  description: string | null;
  category: string | null;
  price: number;
  image_url: string | null;
  department_id?: number | null;
  is_active?: boolean | null;
  created_at: string;
};

type FormState = {
  name: string;
  amharicName: string;
  description: string;
  category: string;
  price: string;
  imageUrl: string;
  departmentId: string;
  isActive: boolean;
};

type FeedbackState = {
  type: 'success' | 'error';
  text: string;
} | null;

const emptyForm: FormState = {
  name: '',
  amharicName: '',
  description: '',
  category: 'Main Course',
  price: '',
  imageUrl: '',
  departmentId: '',
  isActive: true,
};
const categories = ['Breakfast', 'Starters', 'Main Course', 'Pizza & Pasta', 'Burgers', 'Dessert', 'Beverages', 'Coffee', 'Kids', 'Other'];

function CardPreview({ form }: { form: FormState }) {
  return (
    <div className="overflow-hidden rounded-[2rem] border border-[#163D32]/15 bg-[#163D32] shadow-lg">
      <div className="relative h-72 overflow-hidden bg-[#0F2D24]">
        {isRenderableImageSrc(form.imageUrl) ? (
          <Image
            src={form.imageUrl.trim()}
            alt="Live preview"
            fill
            sizes="(max-width: 768px) 100vw, 400px"
            unoptimized={!isOptimizableImageSrc(form.imageUrl)}
            className="object-cover"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-[#F5F0E6]/30">
            <ImagePlus className="h-12 w-12" aria-hidden="true" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B221B]/85 via-transparent to-transparent" />
        <div className="absolute bottom-4 left-4 right-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#C5A46D]">
            {form.amharicName || 'የምግብ ስም'}
          </p>
          <h3 className="mt-1 font-display text-2xl font-semibold tracking-tight text-white">
            {form.name || 'Food Item'}
          </h3>
        </div>
        <div className="absolute right-4 top-4 rounded-2xl bg-[#F5F0E6] px-3 py-2 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#52645D]">Price</p>
          <p className="text-lg font-extrabold text-[#163D32]">
            {form.price ? Number(form.price).toLocaleString() : '0'} <span className="text-[10px]">ETB</span>
          </p>
        </div>
      </div>
      <div className="p-5">
        <p className="line-clamp-3 text-sm leading-relaxed text-[#F5F0E6]/80">
          {form.description || 'Your food description will appear here.'}
        </p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#F5F0E6]/85">
            {form.category}
          </span>
          <span className="rounded-full bg-[#C5A46D] px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-[#0F2D24]">
            Add to order
          </span>
        </div>
      </div>
    </div>
  );
}

export default function MenuItemEditor() {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<MenuItem | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState>(null);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'active' | 'hidden'>('all');

  const previewObjectUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const imageInputId = useId();
  const imageUrlInputId = useId();
  const nameInputId = useId();
  const amharicInputId = useId();
  const priceInputId = useId();
  const categorySelectId = useId();
  const departmentSelectId = useId();
  const descInputId = useId();
  const searchInputId = useId();
  const deptFilterSelectId = useId();

  const defaultDepartmentId = useMemo(() => {
    const rest = departments.find((d) => d.name.toLowerCase() === 'restaurant');
    return rest ? String(rest.id) : departments[0] ? String(departments[0].id) : '';
  }, [departments]);

  const supportsActiveField = useMemo(
    () => items.some((item) => typeof item.is_active === 'boolean'),
    [items]
  );

  function revokePreviewUrl() {
    if (previewObjectUrlRef.current) {
      URL.revokeObjectURL(previewObjectUrlRef.current);
      previewObjectUrlRef.current = null;
    }
  }

  const loadItems = useCallback(async () => {
    setLoading(true);
    const [{ data, error }, { data: deptData }] = await Promise.all([
      supabase.from('menu_items').select('*').order('created_at', { ascending: false }),
      supabase.from('departments').select('id, name').eq('is_active', true).order('name'),
    ]);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setItems((data ?? []) as MenuItem[]);
    }
    if (deptData) {
      const nextDepts = deptData as DepartmentOption[];
      setDepartments(nextDepts);
      const rest = nextDepts.find((d) => d.name.toLowerCase() === 'restaurant') || nextDepts[0];
      if (rest) {
        setForm((prev) => (prev.departmentId ? prev : { ...prev, departmentId: String(rest.id) }));
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const [{ data, error }, { data: deptData }] = await Promise.all([
        supabase.from('menu_items').select('*').order('created_at', { ascending: false }),
        supabase.from('departments').select('id, name').eq('is_active', true).order('name'),
      ]);
      if (!active) return;
      if (error) {
        setFeedback({ type: 'error', text: error.message });
      } else {
        setItems((data ?? []) as MenuItem[]);
      }
      if (deptData) {
        const nextDepts = deptData as DepartmentOption[];
        setDepartments(nextDepts);
        const rest = nextDepts.find((d) => d.name.toLowerCase() === 'restaurant') || nextDepts[0];
        if (rest) {
          setForm((prev) => (prev.departmentId ? prev : { ...prev, departmentId: String(rest.id) }));
        }
      }
      setLoading(false);
    })();

    return () => {
      active = false;
      revokePreviewUrl();
    };
  }, []);

  const departmentMap = useMemo(
    () => new Map(departments.map((d) => [d.id, d.name])),
    [departments]
  );

  const availableCategories = useMemo(() => {
    const present = Array.from(
      new Set(items.map((item) => item.category?.trim() || 'Other'))
    ).sort();
    return ['All', ...present];
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'All' && (item.category?.trim() || 'Other') !== categoryFilter) {
        return false;
      }
      if (departmentFilter !== 'All' && String(item.department_id ?? '') !== departmentFilter) {
        return false;
      }
      if (supportsActiveField) {
        const activeState = item.is_active !== false;
        if (visibilityFilter === 'active' && !activeState) return false;
        if (visibilityFilter === 'hidden' && activeState) return false;
      }
      if (!q) return true;
      const deptName = item.department_id ? departmentMap.get(item.department_id) ?? '' : '';
      return `${item.name} ${item.amharic_name ?? ''} ${item.category ?? ''} ${item.description ?? ''} ${deptName}`
        .toLowerCase()
        .includes(q);
    });
  }, [
    items,
    query,
    categoryFilter,
    departmentFilter,
    visibilityFilter,
    supportsActiveField,
    departmentMap,
  ]);

  function edit(item: MenuItem) {
    revokePreviewUrl();
    setEditingId(item.id);
    setForm({
      name: item.name,
      amharicName: item.amharic_name ?? '',
      description: item.description ?? '',
      category: item.category ?? 'Other',
      price: String(item.price ?? ''),
      imageUrl: item.image_url ?? '',
      departmentId: item.department_id ? String(item.department_id) : defaultDepartmentId,
      isActive: item.is_active !== false,
    });
    setImageFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function reset() {
    revokePreviewUrl();
    setEditingId(null);
    setForm({ ...emptyForm, departmentId: defaultDepartmentId });
    setImageFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setFeedback(null);
  }

  function handleClearImage() {
    revokePreviewUrl();
    setImageFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setForm((current) => ({ ...current, imageUrl: '' }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const parsedPrice = Number(form.price);
      if (!form.name.trim() || !form.price || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
        throw new Error('English name and a valid price are required.');
      }

      const previousItem = editingId ? items.find((item) => item.id === editingId) : undefined;
      const previousImageUrl = previousItem?.image_url ?? null;

      let imageUrl = form.imageUrl.trim().startsWith('blob:')
        ? (previousImageUrl ?? '')
        : form.imageUrl.trim();

      if (imageFile) {
        const uploaded = await uploadCmsImage('menu', imageFile, '3600');
        imageUrl = uploaded.url;
      }

      const parsedDeptId = form.departmentId ? Number(form.departmentId) : null;
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        amharic_name: form.amharicName.trim() || null,
        description: form.description.trim() || null,
        category: form.category,
        price: parsedPrice,
        image_url: imageUrl || null,
        department_id: Number.isInteger(parsedDeptId) ? parsedDeptId : null,
      };
      if (supportsActiveField) {
        payload.is_active = form.isActive;
      }

      const result = editingId
        ? await supabase.from('menu_items').update(payload).eq('id', editingId).select().single()
        : await supabase.from('menu_items').insert(payload).select().single();
      if (result.error) throw result.error;

      if (previousImageUrl && previousImageUrl !== imageUrl) {
        await removeCmsMediaFiles([previousImageUrl]);
      }

      const savedMessage = editingId ? 'Food item updated and published.' : 'Food item added and published.';
      reset();
      setFeedback({ type: 'success', text: savedMessage });
      await loadItems();
    } catch (error: unknown) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not save menu item.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function toggleVisibility(item: MenuItem) {
    if (!supportsActiveField) return;
    setTogglingId(item.id);
    setFeedback(null);
    const nextActive = item.is_active === false;
    const { error } = await supabase
      .from('menu_items')
      .update({ is_active: nextActive })
      .eq('id', item.id);
    setTogglingId(null);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    setFeedback({
      type: 'success',
      text: `"${item.name}" ${nextActive ? 'published to guest menus' : 'hidden from guest menus'}.`,
    });
    await loadItems();
  }

  async function confirmRemove() {
    if (!pendingDeleteItem) return;
    setDeleting(true);
    const target = pendingDeleteItem;
    const { error } = await supabase.from('menu_items').delete().eq('id', target.id);
    setDeleting(false);
    setPendingDeleteItem(null);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    if (target.image_url) {
      await removeCmsMediaFiles([target.image_url]);
    }
    if (editingId === target.id) {
      reset();
    }
    setFeedback({ type: 'success', text: `"${target.name}" removed from menu.` });
    await loadItems();
  }

  return (
    <div className="space-y-8">
      <div className="grid gap-6 xl:grid-cols-[1fr_390px]">
        <form onSubmit={save} className="rounded-[2rem] border border-[#E6DFD1] bg-white p-5 shadow-sm md:p-7">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#7A5A27]">Reusable Card CMS</p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-[#163D32]">
                {editingId ? 'Edit food item' : 'Add food item'}
              </h2>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={reset}
                aria-label="Cancel editing menu item"
                className="rounded-full border border-[#E6DFD1] p-2 text-[#52645D] transition-colors hover:bg-[#F5F0E6] hover:text-[#163D32]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={imageInputId} className="field-label !text-[#52645D]">
                  Food image
                </label>
                {form.imageUrl && (
                  <button
                    type="button"
                    onClick={handleClearImage}
                    className="text-xs font-semibold text-rose-700 hover:underline"
                  >
                    Remove image
                  </button>
                )}
              </div>
              <input
                ref={fileInputRef}
                id={imageInputId}
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  if (file) {
                    const validationError = validateCmsImageFile(file);
                    if (validationError) {
                      setFeedback({ type: 'error', text: validationError });
                      e.target.value = '';
                      return;
                    }
                  }
                  revokePreviewUrl();
                  setImageFile(file);
                  if (file) {
                    const objectUrl = URL.createObjectURL(file);
                    previewObjectUrlRef.current = objectUrl;
                    setForm((f) => ({ ...f, imageUrl: objectUrl }));
                  }
                }}
                className="block w-full rounded-2xl border border-dashed border-[#163D32]/20 bg-[#F5F0E6]/60 p-4 text-xs text-[#52645D] file:mr-4 file:rounded-full file:border-0 file:bg-[#163D32] file:px-4 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-[#0F2D24]"
              />
              <div>
                <label htmlFor={imageUrlInputId} className="sr-only">
                  Or paste an existing image URL
                </label>
                <input
                  id={imageUrlInputId}
                  type="url"
                  value={form.imageUrl.startsWith('blob:') ? '' : form.imageUrl}
                  onChange={(e) => {
                    revokePreviewUrl();
                    setImageFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                    setForm((f) => ({ ...f, imageUrl: e.target.value }));
                  }}
                  placeholder="Or paste an https:// or /images/... image URL"
                  className="w-full rounded-xl border border-[#163D32]/15 bg-[#F5F0E6]/35 px-3.5 py-2 text-xs text-[#1A1A1A] outline-none transition focus:border-[#C5A46D] focus:bg-white focus:ring-2 focus:ring-[#C5A46D]/20"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor={nameInputId} className="field-label !text-[#52645D]">
                English name *
              </label>
              <input
                id={nameInputId}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-xl border border-[#163D32]/15 bg-white px-4 py-3 text-sm text-[#1A1A1A] outline-none transition focus:border-[#C5A46D] focus:ring-2 focus:ring-[#C5A46D]/20"
                placeholder="Special Shekla Tibs"
                required
              />
            </div>

            <div className="space-y-2">
              <label htmlFor={amharicInputId} className="field-label !text-[#52645D]">
                Amharic name
              </label>
              <input
                id={amharicInputId}
                value={form.amharicName}
                onChange={(e) => setForm({ ...form, amharicName: e.target.value })}
                className="w-full rounded-xl border border-[#163D32]/15 bg-white px-4 py-3 text-sm text-[#1A1A1A] outline-none transition focus:border-[#C5A46D] focus:ring-2 focus:ring-[#C5A46D]/20"
                placeholder="ልዩ ሽክላ ጥብስ"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor={priceInputId} className="field-label !text-[#52645D]">
                Price (ETB) *
              </label>
              <input
                id={priceInputId}
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className="w-full rounded-xl border border-[#163D32]/15 bg-white px-4 py-3 text-sm text-[#1A1A1A] outline-none transition focus:border-[#C5A46D] focus:ring-2 focus:ring-[#C5A46D]/20"
                placeholder="850"
                required
              />
            </div>

            <div className="space-y-2">
              <label htmlFor={categorySelectId} className="field-label !text-[#52645D]">
                Category
              </label>
              <select
                id={categorySelectId}
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full rounded-xl border border-[#163D32]/15 bg-white px-4 py-3 text-sm text-[#1A1A1A] outline-none transition focus:border-[#C5A46D] focus:ring-2 focus:ring-[#C5A46D]/20"
              >
                {categories.map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </select>
            </div>

            {departments.length > 0 && (
              <div className="space-y-2">
                <label htmlFor={departmentSelectId} className="field-label !text-[#52645D]">
                  Department / Station Menu
                </label>
                <select
                  id={departmentSelectId}
                  value={form.departmentId}
                  onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                  className="w-full rounded-xl border border-[#163D32]/15 bg-white px-4 py-3 text-sm text-[#1A1A1A] outline-none transition focus:border-[#C5A46D] focus:ring-2 focus:ring-[#C5A46D]/20"
                >
                  <option value="">General Resort Menu</option>
                  {departments.map((dept) => (
                    <option key={dept.id} value={String(dept.id)}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {supportsActiveField && (
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-[#E6DFD1] bg-[#F5F0E6]/60 px-4 py-3 text-sm font-semibold text-[#163D32] self-end">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="h-4 w-4 accent-[#163D32]"
                />
                Visible on guest menu
              </label>
            )}

            <div className="space-y-2 md:col-span-2">
              <label htmlFor={descInputId} className="field-label !text-[#52645D]">
                Description
              </label>
              <textarea
                id={descInputId}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="min-h-28 w-full resize-y rounded-xl border border-[#163D32]/15 bg-white px-4 py-3 text-sm text-[#1A1A1A] outline-none transition focus:border-[#C5A46D] focus:ring-2 focus:ring-[#C5A46D]/20"
                placeholder="Tender beef served with traditional spice blends and fresh injera..."
              />
            </div>
          </div>

          {feedback && (
            <div
              role={feedback.type === 'error' ? 'alert' : 'status'}
              className={`mt-5 rounded-2xl border px-4 py-3 text-sm font-medium ${
                feedback.type === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-full bg-[#163D32] px-5 py-3 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#0F2D24] disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {saving ? 'Publishing…' : editingId ? 'Save changes' : 'Save & publish'}
            </button>
            {!editingId && (
              <button
                type="button"
                onClick={reset}
                className="rounded-full border border-[#163D32]/15 bg-white px-5 py-3 text-xs font-bold uppercase tracking-wider text-[#52645D] transition-colors hover:bg-[#F5F0E6] hover:text-[#163D32]"
              >
                Clear
              </button>
            )}
          </div>
        </form>

        <div className="xl:sticky xl:top-6 xl:self-start">
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-[#52645D]">
            Live Customer Preview
          </p>
          <CardPreview form={form} />
        </div>
      </div>

      <section className="rounded-[2rem] border border-[#E6DFD1] bg-white p-5 shadow-sm md:p-7">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#7A5A27]">Published Menu</p>
            <h2 className="mt-1 font-display text-2xl font-semibold text-[#163D32]">
              Food Items ({filtered.length}
              {filtered.length !== items.length ? ` of ${items.length}` : ''})
            </h2>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full md:w-auto">
            {departments.length > 0 && (
              <div>
                <label htmlFor={deptFilterSelectId} className="sr-only">
                  Filter by department
                </label>
                <select
                  id={deptFilterSelectId}
                  value={departmentFilter}
                  onChange={(e) => setDepartmentFilter(e.target.value)}
                  className="w-full sm:w-44 rounded-xl border border-[#163D32]/15 bg-[#F5F0E6]/40 px-3 py-2.5 text-xs font-bold text-[#163D32] outline-none focus:border-[#C5A46D] focus:bg-white"
                >
                  <option value="All">All Departments</option>
                  {departments.map((dept) => (
                    <option key={dept.id} value={String(dept.id)}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="relative w-full sm:w-72">
              <label htmlFor={searchInputId} className="sr-only">
                Search menu items
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7A5A27]"
                aria-hidden="true"
              />
              <input
                id={searchInputId}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full rounded-xl border border-[#163D32]/15 bg-[#F5F0E6]/40 pl-9 pr-8 py-2.5 text-xs text-[#1A1A1A] outline-none transition focus:border-[#C5A46D] focus:bg-white focus:ring-2 focus:ring-[#C5A46D]/20"
                placeholder="Search food, Amharic, or description…"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear menu search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#52645D] hover:text-[#163D32]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Category & Visibility Chips */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E6DFD1] pb-4">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {availableCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-full px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  categoryFilter === cat
                    ? 'bg-[#163D32] text-[#F5F0E6]'
                    : 'bg-[#F5F0E6]/70 text-[#52645D] hover:bg-[#EDE6D8]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {supportsActiveField && (
            <div className="flex items-center gap-1 rounded-xl border border-[#E6DFD1] bg-[#F5F0E6]/40 p-1 text-xs font-bold">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'Published' },
                  { id: 'hidden', label: 'Hidden' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setVisibilityFilter(tab.id)}
                  className={`rounded-lg px-2.5 py-1 transition-colors ${
                    visibilityFilter === tab.id
                      ? 'bg-white text-[#163D32] shadow-xs'
                      : 'text-[#52645D] hover:text-[#163D32]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {loading ? (
          <p className="mt-6 text-sm text-[#52645D]">Loading menu…</p>
        ) : filtered.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-[#E6DFD1] bg-[#F5F0E6]/60 p-6 text-sm text-[#52645D]">
            No menu items found. Add your first item above.
          </div>
        ) : (
          <div className="mt-6 grid gap-3">
            {filtered.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#E6DFD1] bg-[#F5F0E6]/45 p-3 sm:flex-nowrap sm:gap-4"
              >
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-[#E6DFD1] bg-white">
                  {isRenderableImageSrc(item.image_url) ? (
                    <Image
                      src={item.image_url!.trim()}
                      alt={item.name}
                      fill
                      sizes="64px"
                      unoptimized={!isOptimizableImageSrc(item.image_url)}
                      className="object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-[#52645D]/40">
                      <ImagePlus className="h-5 w-5" aria-hidden="true" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-bold text-[#163D32]">{item.name}</p>
                    {supportsActiveField && item.is_active === false && (
                      <span className="rounded-full bg-[#EDE6D8] px-2 py-0.5 text-[10px] font-bold uppercase text-[#52645D]">
                        Hidden
                      </span>
                    )}
                    {item.department_id && departmentMap.get(item.department_id) && (
                      <span className="rounded-full bg-white border border-[#E6DFD1] px-2 py-0.5 text-[10px] font-bold text-[#163D32]">
                        {departmentMap.get(item.department_id)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-medium text-[#7A5A27]">
                    {item.amharic_name || '—'} • {item.category || 'Other'}
                  </p>
                </div>
                <p className="font-extrabold text-[#163D32]">
                  {Number(item.price).toLocaleString()} <span className="text-xs font-semibold">ETB</span>
                </p>
                <div className="flex items-center gap-2">
                  {supportsActiveField && (
                    <button
                      type="button"
                      disabled={togglingId === item.id}
                      onClick={() => void toggleVisibility(item)}
                      className="rounded-xl border border-[#E6DFD1] bg-white p-2 text-[#163D32] transition-colors hover:bg-[#163D32]/5 disabled:opacity-50"
                      aria-label={item.is_active === false ? `Publish ${item.name}` : `Hide ${item.name}`}
                      title={item.is_active === false ? 'Publish to guests' : 'Hide from guests'}
                    >
                      {item.is_active === false ? (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => edit(item)}
                    className="rounded-xl border border-[#E6DFD1] bg-white p-2 text-[#163D32] transition-colors hover:bg-[#163D32]/5"
                    aria-label={`Edit ${item.name}`}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDeleteItem(item)}
                    className="rounded-xl border border-rose-200 bg-rose-50 p-2 text-rose-700 transition-colors hover:bg-rose-100"
                    aria-label={`Delete ${item.name}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(pendingDeleteItem)}
        title="Delete Menu Item?"
        description={
          pendingDeleteItem
            ? `Remove "${pendingDeleteItem.name}" from the resort menu? Existing historical orders remain intact.`
            : ''
        }
        confirmLabel="Delete Item"
        tone="danger"
        busy={deleting}
        onConfirm={() => void confirmRemove()}
        onCancel={() => {
          if (!deleting) setPendingDeleteItem(null);
        }}
      />
    </div>
  );
}
