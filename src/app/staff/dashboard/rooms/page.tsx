'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BedDouble,
  CalendarCheck,
  CalendarX,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import supabase from '@/lib/supabaseClient';
import RoomEditor, { ManagerRoom } from '@/components/manager/RoomEditor';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { removeCmsMediaFiles } from '@/lib/cmsMedia';
import { isOptimizableImageSrc, isRenderableImageSrc } from '@/lib/imageSrc';

type RoomFilter = 'all' | 'published' | 'hidden' | 'available' | 'unavailable';

export default function ManagerRoomsPage() {
  const [rooms, setRooms] = useState<ManagerRoom[]>([]);
  const [editing, setEditing] = useState<ManagerRoom | null>(null);
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [filter, setFilter] = useState<RoomFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ManagerRoom | null>(null);
  const [deleting, setDeleting] = useState(false);

  const searchInputId = useId();

  const load = useCallback(async () => {
    setError('');
    const { data, error: fetchError } = await supabase
      .from('rooms')
      .select('*')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (fetchError) setError(fetchError.message);
    else setRooms((data ?? []) as ManagerRoom[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  async function togglePublished(room: ManagerRoom) {
    if (!room.id) return;
    setError('');
    setFeedback('');
    setBusyId(room.id);
    const nextActive = !room.is_active;
    const { error: updateError } = await supabase
      .from('rooms')
      .update({ is_active: nextActive, updated_at: new Date().toISOString() })
      .eq('id', room.id);
    setBusyId(null);
    if (updateError) {
      setError(updateError.message);
    } else {
      setFeedback(`"${room.name}" is now ${nextActive ? 'Published' : 'Hidden'}.`);
      await load();
    }
  }

  async function toggleAvailability(room: ManagerRoom) {
    if (!room.id) return;
    setError('');
    setFeedback('');
    setBusyId(room.id);
    const nextAvailable = !room.is_available;
    const { error: updateError } = await supabase
      .from('rooms')
      .update({ is_available: nextAvailable, updated_at: new Date().toISOString() })
      .eq('id', room.id);
    setBusyId(null);
    if (updateError) {
      setError(updateError.message);
    } else {
      setFeedback(
        `"${room.name}" marked ${nextAvailable ? 'Available for booking' : 'Unavailable / Stop-sell'}.`
      );
      await load();
    }
  }

  async function confirmRemove() {
    if (!deleteTarget?.id) return;
    setDeleting(true);
    setError('');
    setFeedback('');
    const removedTitle = deleteTarget.name;
    const mediaUrls = [deleteTarget.image_url, ...(deleteTarget.images ?? [])];
    const { error: delError } = await supabase.from('rooms').delete().eq('id', deleteTarget.id);
    setDeleting(false);
    setDeleteTarget(null);
    if (delError) {
      setError(delError.message);
    } else {
      await removeCmsMediaFiles(mediaUrls);
      setFeedback(`"${removedTitle}" deleted.`);
      await load();
    }
  }

  const close = () => {
    setAdding(false);
    setEditing(null);
  };
  const saved = async () => {
    const wasEditing = Boolean(editing?.id);
    close();
    setFeedback(wasEditing ? 'Room details updated.' : 'New room saved.');
    await load();
  };

  const metrics = useMemo(
    () => ({
      total: rooms.length,
      published: rooms.filter((r) => r.is_active).length,
      available: rooms.filter((r) => r.is_active && r.is_available).length,
      blocked: rooms.filter((r) => !r.is_active || !r.is_available).length,
    }),
    [rooms]
  );

  const visibleRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms.filter((room) => {
      if (filter === 'published' && !room.is_active) return false;
      if (filter === 'hidden' && room.is_active) return false;
      if (filter === 'available' && !room.is_available) return false;
      if (filter === 'unavailable' && room.is_available) return false;
      if (!q) return true;
      return `${room.name} ${room.slug} ${room.category} ${room.type} ${(room.amenities ?? []).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [rooms, filter, searchQuery]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#163D32]/15 pb-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#163D32] text-[#C5A46D] shadow-xs">
            <BedDouble className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-[#163D32]">Rooms CMS</h1>
            <p className="text-xs font-bold uppercase tracking-wider text-[#52645D]">
              Accommodation Rates & Availability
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
            <Plus className="h-4 w-4 text-[#C5A46D]" /> Add room
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[#163D32]/15 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645D]">Total Rooms</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#163D32]">{metrics.total}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">Published</p>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-900">{metrics.published}</p>
        </div>
        <div className="rounded-2xl border border-[#C5A46D]/40 bg-[#FFFDF8] p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#7A5A27]">Bookable Live</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#163D32]">{metrics.available}</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-900">Hidden / Blocked</p>
          <p className="mt-1 font-display text-2xl font-bold text-amber-900">{metrics.blocked}</p>
        </div>
      </div>

      {adding && <RoomEditor onSaved={saved} onCancel={close} />}
      {editing && <RoomEditor key={editing.id} initial={editing} onSaved={saved} onCancel={close} />}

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
            Search rooms by name, category, type, or amenities
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7A5A27]"
            aria-hidden="true"
          />
          <input
            id={searchInputId}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search rooms, types, or amenities..."
            className="w-full rounded-xl border border-[#163D32]/15 bg-white pl-9 pr-8 py-2.5 text-xs text-[#1A1A1A] outline-none focus:border-[#C5A46D] focus:ring-2 focus:ring-[#C5A46D]/20"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear room search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#52645D] hover:text-[#163D32]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar text-xs font-bold">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'published', label: 'Published' },
              { id: 'hidden', label: 'Hidden' },
              { id: 'available', label: 'Available' },
              { id: 'unavailable', label: 'Unavailable' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-xl px-3 py-2 whitespace-nowrap transition-colors ${
                filter === tab.id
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
            <div key={idx} className="h-80 rounded-2xl border border-[#163D32]/10 bg-white animate-pulse" />
          ))}
        </div>
      ) : visibleRooms.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#163D32]/25 bg-white/70 p-12 text-center">
          <p className="font-display text-3xl text-[#163D32]">No matching rooms</p>
          <p className="mt-2 text-sm text-[#52645D]">
            {rooms.length === 0 ? 'Add your first room using the button above.' : 'Try clearing the search or filter tabs.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {visibleRooms.map((room) => {
            const hasPlaceholderGuard =
              ['aa', 'white'].includes(room.name.trim().toLowerCase()) ||
              Number(room.price_per_night || 0) <= 0;
            const photoCount = Array.isArray(room.images)
              ? room.images.length
              : room.image_url
              ? 1
              : 0;
            const isRowBusy = busyId === room.id;

            return (
            <article
              key={room.id}
              className="overflow-hidden rounded-3xl border border-[#163D32]/15 bg-white shadow-xs flex flex-col justify-between"
            >
              <div>
                <div className="relative aspect-[16/10] bg-[#163D32]/10">
                  {isRenderableImageSrc(room.image_url) ? (
                    <Image
                      src={room.image_url.trim()}
                      alt={room.name}
                      fill
                      sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                      unoptimized={!isOptimizableImageSrc(room.image_url)}
                      className="object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-[#163D32]/30">
                      <BedDouble className="h-12 w-12" />
                    </div>
                  )}
                  {photoCount > 1 && (
                    <span className="absolute bottom-2.5 right-2.5 rounded-full bg-black/65 px-2.5 py-0.5 text-[10px] font-bold text-white">
                      {photoCount} photos
                    </span>
                  )}
                </div>
                <div className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-extrabold uppercase tracking-wider text-[#7A5A27]">
                        {room.category || room.type}
                      </p>
                      <h2 className="mt-1 font-display text-2xl font-medium text-[#163D32]">{room.name}</h2>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-bold shrink-0 ${
                        room.is_active ? 'bg-emerald-100 text-emerald-900' : 'bg-[#EDE8DC] text-[#52645D]'
                      }`}
                    >
                      {room.is_active ? 'Published' : 'Hidden'}
                    </span>
                  </div>
                  {hasPlaceholderGuard && (
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-bold text-amber-900">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Set rate &gt; 0 ETB &amp; valid name to appear publicly
                    </p>
                  )}
                  <p className="mt-2 line-clamp-2 text-sm text-[#26312D]/75">{room.description || 'No description yet.'}</p>
                  <div className="mt-4 flex items-center justify-between">
                    <p className="text-lg font-black text-[#163D32]">
                      {Number(room.price_per_night || 0).toLocaleString()}{' '}
                      <span className="text-xs font-semibold text-[#52645D]">ETB / night</span>
                    </p>
                    <span className={`text-xs font-bold ${room.is_available ? 'text-emerald-800' : 'text-red-700'}`}>
                      {room.is_available ? 'Available' : 'Unavailable'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 border-t border-[#163D32]/10 px-5 py-4 bg-[#F5F0E6]/40">
                <button
                  type="button"
                  disabled={isRowBusy}
                  onClick={() => void togglePublished(room)}
                  title={room.is_active ? 'Hide room' : 'Publish room'}
                  aria-label={room.is_active ? `Hide ${room.name}` : `Publish ${room.name}`}
                  className="rounded-xl border border-[#163D32]/20 bg-white p-2 text-[#163D32] hover:bg-[#EDE8DC] transition disabled:opacity-50"
                >
                  {room.is_active ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  disabled={isRowBusy}
                  onClick={() => void toggleAvailability(room)}
                  title={room.is_available ? 'Mark unavailable for booking' : 'Mark available for booking'}
                  aria-label={room.is_available ? `Mark ${room.name} unavailable` : `Mark ${room.name} available`}
                  className={`rounded-xl border p-2 transition disabled:opacity-50 ${
                    room.is_available
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  }`}
                >
                  {room.is_available ? <CalendarCheck className="h-4 w-4" /> : <CalendarX className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdding(false);
                    setEditing(room);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#163D32] hover:bg-[#0F2D24] px-3 py-2 text-xs font-bold text-[#F5F0E6] transition"
                >
                  <Pencil className="h-3.5 w-3.5 text-[#C5A46D]" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(room)}
                  aria-label={`Delete ${room.name}`}
                  title={`Delete ${room.name}`}
                  className="rounded-xl border border-red-200 bg-white p-2 text-red-700 hover:bg-red-50 transition"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Room"
        description={`Are you sure you want to delete "${deleteTarget?.name ?? 'this room'}"? This action cannot be undone.`}
        confirmLabel="Delete Room"
        tone="danger"
        busy={deleting}
        onConfirm={confirmRemove}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
