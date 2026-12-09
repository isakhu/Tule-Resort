'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Eye, EyeOff, Waves, ArrowLeft, Search, X } from 'lucide-react';
import supabase from '@/lib/supabaseClient';
import ServiceEditor, { ResortService } from '@/components/manager/ServiceEditor';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { removeCmsMediaFiles } from '@/lib/cmsMedia';
import { isOptimizableImageSrc, isRenderableImageSrc } from '@/lib/imageSrc';

export default function ManagerServicesPage() {
  const [services, setServices] = useState<ResortService[]>([]);
  const [editing, setEditing] = useState<ResortService | null>(null);
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'hidden'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ResortService | null>(null);
  const [deleting, setDeleting] = useState(false);

  const searchInputId = useId();

  const supportsSlug = useMemo(
    () => services.length === 0 || Object.prototype.hasOwnProperty.call(services[0], 'slug'),
    [services]
  );
  const supportsShortDesc = useMemo(
    () =>
      services.length === 0 || Object.prototype.hasOwnProperty.call(services[0], 'short_description'),
    [services]
  );

  const load = useCallback(async () => {
    setError('');
    const { data, error: fetchError } = await supabase
      .from('resort_services')
      .select('*')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (fetchError) setError(fetchError.message);
    else setServices((data ?? []) as ResortService[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  async function confirmRemove() {
    if (!deleteTarget?.id) return;
    setDeleting(true);
    setError('');
    setFeedback('');
    const removedName = deleteTarget.name;
    const oldImage = deleteTarget.image_url;
    const { error: delError } = await supabase.from('resort_services').delete().eq('id', deleteTarget.id);
    setDeleting(false);
    setDeleteTarget(null);
    if (delError) {
      setError(delError.message);
    } else {
      await removeCmsMediaFiles([oldImage]);
      setFeedback(`"${removedName}" deleted.`);
      await load();
    }
  }

  async function toggle(service: ResortService) {
    if (!service.id) return;
    setError('');
    setFeedback('');
    setBusyId(service.id);
    const nextActive = !service.is_active;
    const { error: updateError } = await supabase
      .from('resort_services')
      .update({ is_active: nextActive })
      .eq('id', service.id);
    setBusyId(null);
    if (updateError) {
      setError(updateError.message);
    } else {
      setFeedback(`"${service.name}" is now ${nextActive ? 'Active' : 'Hidden'}.`);
      await load();
    }
  }

  const closeEditor = () => {
    setAdding(false);
    setEditing(null);
  };
  const saved = async () => {
    const wasEditing = Boolean(editing?.id);
    closeEditor();
    setFeedback(wasEditing ? 'Service updated.' : 'Service created.');
    await load();
  };

  const metrics = useMemo(
    () => ({
      total: services.length,
      active: services.filter((s) => s.is_active).length,
      hidden: services.filter((s) => !s.is_active).length,
    }),
    [services]
  );

  const visibleServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return services.filter((s) => {
      if (statusFilter === 'active' && !s.is_active) return false;
      if (statusFilter === 'hidden' && s.is_active) return false;
      if (!q) return true;
      return `${s.name} ${s.slug ?? ''} ${s.category} ${s.service_type} ${s.description} ${(s.features ?? []).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [services, statusFilter, searchQuery]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#163D32]/15 pb-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#163D32] text-[#C5A46D] shadow-xs">
            <Waves className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-[#163D32]">Resort Services CMS</h1>
            <p className="text-xs font-bold uppercase tracking-wider text-[#52645D]">
              Wellness, Spa, Pool & Guest Experiences
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <Link
            href="/staff/dashboard"
            className="inline-flex items-center gap-2 rounded-xl border border-[#163D32]/15 bg-white px-3.5 py-2.5 text-xs font-semibold text-[#163D32] hover:bg-[#163D32]/5 transition"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Dashboard
          </Link>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setAdding(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-[#163D32] hover:bg-[#0F2D24] px-4 py-2.5 text-xs font-bold text-[#F5F0E6] shadow-sm transition"
          >
            <Plus className="h-4 w-4 text-[#C5A46D]" /> Add service
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-[#163D32]/15 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645D]">Total Services</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#163D32]">{metrics.total}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">Active Live</p>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-900">{metrics.active}</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-900">Hidden</p>
          <p className="mt-1 font-display text-2xl font-bold text-amber-900">{metrics.hidden}</p>
        </div>
      </div>

      {adding && (
        <ServiceEditor
          supportsSlug={supportsSlug}
          supportsShortDesc={supportsShortDesc}
          onSaved={saved}
          onCancel={closeEditor}
        />
      )}
      {editing && (
        <ServiceEditor
          key={editing.id}
          initial={editing}
          supportsSlug={supportsSlug}
          supportsShortDesc={supportsShortDesc}
          onSaved={saved}
          onCancel={closeEditor}
        />
      )}

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-900"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            aria-label="Dismiss notification"
            className="rounded-lg p-1 text-emerald-800 hover:bg-emerald-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-800">
          {error}
        </div>
      )}

      {/* Search & Status Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <label htmlFor={searchInputId} className="sr-only">
            Search services by name, category, type, or features
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7A5A27]"
            aria-hidden="true"
          />
          <input
            id={searchInputId}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search spa, pool, gym, features..."
            className="w-full rounded-xl border border-[#163D32]/15 bg-white pl-9 pr-8 py-2.5 text-xs text-[#1A1A1A] outline-none focus:border-[#C5A46D] focus:ring-2 focus:ring-[#C5A46D]/20"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear services search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#52645D] hover:text-[#163D32]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-xs font-bold">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'hidden', label: 'Hidden' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-xl px-3.5 py-2 transition-colors ${
                statusFilter === tab.id
                  ? 'bg-[#163D32] text-[#F5F0E6]'
                  : 'bg-white border border-[#163D32]/15 text-[#52645D] hover:bg-[#F5F0E6]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="h-72 rounded-3xl border border-[#163D32]/10 bg-white animate-pulse" />
          ))}
        </div>
      ) : visibleServices.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#163D32]/25 bg-white/70 p-12 text-center">
          <p className="font-display text-3xl text-[#163D32]">No matching services</p>
          <p className="mt-2 text-sm text-[#52645D]">
            {services.length === 0 ? 'Add your first resort service using the button above.' : 'Try clearing the search or filter tabs.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {visibleServices.map((service) => (
            <article
              key={service.id}
              className="overflow-hidden rounded-3xl border border-[#163D32]/15 bg-white shadow-xs flex flex-col justify-between"
            >
              <div>
                <div className="relative aspect-[16/9] bg-[#163D32]/10">
                  {isRenderableImageSrc(service.image_url) ? (
                    <Image
                      src={service.image_url.trim()}
                      alt={service.name}
                      fill
                      sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                      unoptimized={!isOptimizableImageSrc(service.image_url)}
                      className="object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-[#163D32]/30">
                      <Waves className="h-12 w-12" />
                    </div>
                  )}
                </div>
                <div className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-extrabold uppercase tracking-wider text-[#7A5A27]">
                        {service.category || service.service_type}
                      </p>
                      <h2 className="mt-1 font-display text-2xl font-medium text-[#163D32]">{service.name}</h2>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-bold shrink-0 ${
                        service.is_active ? 'bg-emerald-100 text-emerald-900' : 'bg-[#EDE8DC] text-[#52645D]'
                      }`}
                    >
                      {service.is_active ? 'Active' : 'Hidden'}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[#26312D]/75">
                    {service.description || 'No description yet.'}
                  </p>
                  {Array.isArray(service.features) && service.features.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {service.features.slice(0, 3).map((feat) => (
                        <span
                          key={feat}
                          className="rounded-full bg-[#F5F0E6] border border-[#E6DFD1] px-2.5 py-0.5 text-[10px] font-bold text-[#163D32]"
                        >
                          {feat}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 border-t border-[#163D32]/10 px-5 py-4 bg-[#F5F0E6]/40">
                <button
                  type="button"
                  disabled={busyId === service.id}
                  onClick={() => void toggle(service)}
                  title={service.is_active ? 'Hide service' : 'Show service'}
                  aria-label={service.is_active ? `Hide ${service.name}` : `Show ${service.name}`}
                  className="rounded-xl border border-[#163D32]/20 bg-white p-2 text-[#163D32] hover:bg-[#EDE8DC] transition disabled:opacity-50"
                >
                  {service.is_active ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdding(false);
                    setEditing(service);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#163D32] hover:bg-[#0F2D24] px-3 py-2 text-xs font-bold text-[#F5F0E6] transition"
                >
                  <Pencil className="h-3.5 w-3.5 text-[#C5A46D]" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(service)}
                  title={`Delete ${service.name}`}
                  aria-label={`Delete ${service.name}`}
                  className="rounded-xl border border-red-200 bg-white p-2 text-red-700 hover:bg-red-50 transition"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Service"
        description={`Are you sure you want to delete "${deleteTarget?.name ?? 'this service'}"? This action cannot be undone.`}
        confirmLabel="Delete Service"
        tone="danger"
        busy={deleting}
        onConfirm={confirmRemove}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
