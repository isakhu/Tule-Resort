'use client';

import React, { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BedDouble,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

type PriorityLevel = 'low' | 'normal' | 'high' | 'urgent';
type MaintenanceStatus = 'open' | 'assigned' | 'in_progress' | 'resolved' | 'closed';

interface MaintenanceItem {
  id: string;
  room_id: string | null;
  reported_by: string | null;
  assigned_to: string | null;
  title: string;
  description: string | null;
  priority: PriorityLevel;
  status: MaintenanceStatus;
  created_at: string;
  resolved_at: string | null;
  roomName?: string | null;
  assignedStaffName?: string | null;
}

interface RawMaintenanceRow {
  id: string;
  room_id: string | null;
  reported_by: string | null;
  assigned_to: string | null;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  created_at: string;
  resolved_at: string | null;
  rooms?: { name: string } | { name: string }[] | null;
  assigned_user?: { full_name: string | null } | { full_name: string | null }[] | null;
}

interface RoomOption {
  id: string;
  name: string;
}

interface StaffOption {
  id: string;
  full_name: string | null;
  roleName?: string | null;
  departmentName?: string | null;
}

const PRIORITY_ORDER: Record<PriorityLevel, number> = {
  urgent: 4,
  high: 3,
  normal: 2,
  low: 1,
};

function formatDurationMinutes(startIso: string, endMs: number): string {
  const startMs = new Date(startIso).getTime();
  if (!Number.isFinite(startMs)) return '0m';
  const mins = Math.max(0, Math.round((endMs - startMs) / 60000));
  if (mins >= 1440) {
    const days = Math.floor(mins / 1440);
    const hrs = Math.floor((mins % 1440) / 60);
    return `${days}d ${hrs}h`;
  }
  if (mins >= 60) {
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  }
  return `${mins}m`;
}

function pickJoinedField(
  relation: { name?: string; full_name?: string | null } | { name?: string; full_name?: string | null }[] | null | undefined,
  key: 'name' | 'full_name'
): string | null {
  if (!relation) return null;
  const entry = Array.isArray(relation) ? relation[0] : relation;
  return entry?.[key] ?? null;
}

function normalizePriority(value: string): PriorityLevel {
  if (value === 'low' || value === 'high' || value === 'urgent') return value;
  return 'normal';
}

function normalizeStatus(value: string): MaintenanceStatus {
  if (
    value === 'assigned' ||
    value === 'in_progress' ||
    value === 'resolved' ||
    value === 'closed'
  ) {
    return value;
  }
  return 'open';
}

function mapMaintenanceRow(row: RawMaintenanceRow): MaintenanceItem {
  return {
    id: row.id,
    room_id: row.room_id,
    reported_by: row.reported_by,
    assigned_to: row.assigned_to,
    title: row.title,
    description: row.description,
    priority: normalizePriority(row.priority),
    status: normalizeStatus(row.status),
    created_at: row.created_at,
    resolved_at: row.resolved_at,
    roomName: pickJoinedField(row.rooms, 'name'),
    assignedStaffName: pickJoinedField(row.assigned_user, 'full_name'),
  };
}

async function fetchMaintenancePayload(): Promise<{
  items: MaintenanceItem[];
  rooms: RoomOption[];
  staff: StaffOption[];
  error: string | null;
}> {
  let nextItems: MaintenanceItem[] = [];
  let loadError: string | null = null;

  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;

  const rosterPromise = token
    ? fetch('/api/staff/roster', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      })
        .then(async (res) => {
          if (!res.ok) return null;
          return (await res.json()) as { staff?: StaffOption[] };
        })
        .catch(() => null)
    : Promise.resolve(null);

  const requestQueryPromise = supabase
    .from('maintenance_requests')
    .select(
      `
      id,
      room_id,
      reported_by,
      assigned_to,
      title,
      description,
      priority,
      status,
      created_at,
      resolved_at,
      rooms(name),
      assigned_user:assigned_to(full_name)
    `
    )
    .order('created_at', { ascending: false });

  const [{ data: requestData, error }, { data: roomData }, rosterJson] = await Promise.all([
    requestQueryPromise,
    supabase.from('rooms').select('id, name').eq('is_active', true).order('name'),
    rosterPromise,
  ]);

  if (error) {
    const { data: fallback, error: fallbackErr } = await supabase
      .from('maintenance_requests')
      .select('*')
      .order('created_at', { ascending: false });

    if (fallbackErr) {
      loadError = fallbackErr.message;
    } else {
      nextItems = ((fallback ?? []) as RawMaintenanceRow[]).map(mapMaintenanceRow);
    }
  } else {
    nextItems = ((requestData ?? []) as RawMaintenanceRow[]).map(mapMaintenanceRow);
  }

  let staff = rosterJson?.staff ?? [];
  if (staff.length === 0) {
    const { data: fallbackStaff } = await supabase
      .from('users')
      .select('id, full_name')
      .order('full_name');
    staff = (fallbackStaff ?? []) as StaffOption[];
  }

  return {
    items: nextItems,
    rooms: (roomData ?? []) as RoomOption[],
    staff,
    error: loadError,
  };
}

export default function MaintenancePage() {
  const [items, setItems] = useState<MaintenanceItem[]>([]);
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [staffList, setStaffList] = useState<StaffOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'in_progress' | 'resolved'>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'urgent_high' | PriorityLevel>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionError, setActionError] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [showReportForm, setShowReportForm] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    item: MaintenanceItem;
    nextStatus: MaintenanceStatus;
    title: string;
    description: string;
    confirmLabel: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Form states
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [roomId, setRoomId] = useState('');
  const [priority, setPriority] = useState<PriorityLevel>('normal');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const issueTitleId = useId();
  const roomFieldId = useId();
  const priorityFieldId = useId();
  const descriptionFieldId = useId();
  const searchInputId = useId();
  const priorityFilterId = useId();
  const issueTitleRef = useRef<HTMLInputElement>(null);

  const refreshData = useCallback(async () => {
    try {
      const payload = await fetchMaintenancePayload();
      setItems(payload.items);
      setRooms(payload.rooms);
      setStaffList(payload.staff);
      setNowMs(Date.now());
      if (payload.error) {
        setActionError(`Unable to refresh requests: ${payload.error}`);
      }
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to load maintenance data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const payload = await fetchMaintenancePayload();
        if (!active) return;
        setItems(payload.items);
        setRooms(payload.rooms);
        setStaffList(payload.staff);
        setNowMs(Date.now());
        if (payload.error) {
          setActionError(`Unable to load requests: ${payload.error}`);
        }
      } catch (err: unknown) {
        if (!active) return;
        setActionError(err instanceof Error ? err.message : 'Failed to load maintenance data.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    const ageTicker = setInterval(() => {
      setNowMs(Date.now());
    }, 60000);

    const channel = supabase
      .channel('maintenance_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'maintenance_requests' },
        () => {
          void refreshData();
        }
      )
      .subscribe();

    return () => {
      active = false;
      clearInterval(ageTicker);
      supabase.removeChannel(channel);
    };
  }, [refreshData]);

  async function handleReport(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;

    setSubmitting(true);
    setErrorMsg('');
    setFeedbackMsg('');

    try {
      const { data: authData } = await supabase.auth.getUser();
      const currentUserId = authData?.user?.id || null;

      const { error } = await supabase.from('maintenance_requests').insert({
        title: title.trim(),
        description: description.trim() || null,
        room_id: roomId || null,
        priority,
        reported_by: currentUserId,
        status: 'open',
      });

      if (error) {
        setErrorMsg(error.message);
      } else {
        const createdTitle = title.trim();
        setTitle('');
        setDescription('');
        setRoomId('');
        setPriority('normal');
        setShowReportForm(false);
        setFeedbackMsg(`Dispatched maintenance issue: "${createdTitle}".`);
        await refreshData();
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to report issue');
    } finally {
      setSubmitting(false);
    }
  }

  async function updateStatus(id: string, status: MaintenanceStatus) {
    setActionError('');
    setFeedbackMsg('');
    setBusyItemId(id);

    const resolvedAt =
      status === 'resolved' || status === 'closed' ? new Date().toISOString() : null;

    const { error } = await supabase
      .from('maintenance_requests')
      .update({ status, resolved_at: resolvedAt })
      .eq('id', id);

    setBusyItemId(null);

    if (error) {
      setActionError(`Could not update request status: ${error.message}`);
      return;
    }

    setFeedbackMsg(`Issue updated to ${status.replace(/_/g, ' ')}.`);
    await refreshData();
  }

  async function updateAssignee(id: string, assignedTo: string) {
    setActionError('');
    setFeedbackMsg('');
    setBusyItemId(id);

    const updatePayload: { assigned_to: string | null; status?: MaintenanceStatus } = {
      assigned_to: assignedTo || null,
    };

    if (assignedTo) {
      const currentItem = items.find((i) => i.id === id);
      if (currentItem?.status === 'open') {
        updatePayload.status = 'assigned';
      }
    }

    const { error } = await supabase
      .from('maintenance_requests')
      .update(updatePayload)
      .eq('id', id);

    setBusyItemId(null);

    if (error) {
      setActionError(`Could not assign technician: ${error.message}`);
      return;
    }

    const techName = staffList.find((s) => s.id === assignedTo)?.full_name;
    setFeedbackMsg(assignedTo ? `Assigned to ${techName || 'technician'}.` : 'Technician unassigned.');
    await refreshData();
  }

  async function updatePriority(id: string, nextPriority: PriorityLevel) {
    setActionError('');
    setFeedbackMsg('');
    setBusyItemId(id);

    const { error } = await supabase
      .from('maintenance_requests')
      .update({ priority: nextPriority })
      .eq('id', id);

    setBusyItemId(null);

    if (error) {
      setActionError(`Could not change priority: ${error.message}`);
      return;
    }

    setFeedbackMsg(`Ticket priority updated to ${nextPriority}.`);
    await refreshData();
  }

  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r.name])), [rooms]);
  const staffMap = useMemo(
    () => new Map(staffList.map((s) => [s.id, s.full_name || 'Staff Member'])),
    [staffList]
  );

  const metrics = useMemo(
    () => ({
      open: items.filter((i) => i.status === 'open' || i.status === 'assigned').length,
      urgentActive: items.filter(
        (i) =>
          i.status !== 'resolved' &&
          i.status !== 'closed' &&
          (i.priority === 'urgent' || i.priority === 'high')
      ).length,
      inProgress: items.filter((i) => i.status === 'in_progress').length,
      resolved: items.filter((i) => i.status === 'resolved' || i.status === 'closed').length,
    }),
    [items]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items
      .filter((item) => {
        if (statusFilter === 'open' && item.status !== 'open' && item.status !== 'assigned') {
          return false;
        }
        if (statusFilter === 'in_progress' && item.status !== 'in_progress') {
          return false;
        }
        if (statusFilter === 'resolved' && item.status !== 'resolved' && item.status !== 'closed') {
          return false;
        }
        if (priorityFilter === 'urgent_high') {
          if (item.priority !== 'urgent' && item.priority !== 'high') return false;
        } else if (priorityFilter !== 'all' && item.priority !== priorityFilter) {
          return false;
        }
        if (!q) return true;
        const resolvedRoom =
          item.roomName || (item.room_id ? roomMap.get(item.room_id) : null) || 'General Grounds';
        const resolvedStaff =
          item.assignedStaffName ||
          (item.assigned_to ? staffMap.get(item.assigned_to) || '' : '');
        return [item.title, item.description || '', resolvedRoom, resolvedStaff]
          .some((field) => field.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        if (statusFilter !== 'resolved') {
          const aClosed = a.status === 'resolved' || a.status === 'closed';
          const bClosed = b.status === 'resolved' || b.status === 'closed';
          if (aClosed !== bClosed) return aClosed ? 1 : -1;
          const pDiff = PRIORITY_ORDER[b.priority] - PRIORITY_ORDER[a.priority];
          if (pDiff !== 0) return pDiff;
        }
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
  }, [items, statusFilter, priorityFilter, searchQuery, roomMap, staffMap]);

  const getPriorityStyle = (p: PriorityLevel) => {
    switch (p) {
      case 'urgent':
        return 'bg-red-50 text-red-800 border-red-200';
      case 'high':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'low':
        return 'bg-[#F5F0E6] text-[#52645D] border-[#E6DFD1]';
      default:
        return 'bg-[#163D32]/10 text-[#163D32] border-[#163D32]/20';
    }
  };

  const getStatusBadge = (st: MaintenanceStatus) => {
    switch (st) {
      case 'resolved':
      case 'closed':
        return 'bg-emerald-100 text-emerald-900 border border-emerald-200';
      case 'in_progress':
        return 'bg-sky-100 text-sky-900 border border-sky-200';
      case 'assigned':
        return 'bg-purple-100 text-purple-900 border border-purple-200';
      default:
        return 'bg-amber-100 text-amber-900 border border-amber-200';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-[#163D32] to-[#0F2D24] text-[#C5A46D] border border-[#C5A46D]/25 shadow-sm">
            <Wrench className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[.22em] text-[#7A5A27]">
              Facilities &amp; Engineering
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#163D32] tracking-tight">
              Maintenance
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => void refreshData()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D5CCB9] bg-white px-3.5 py-2.5 text-xs font-bold text-[#163D32] hover:bg-[#F5F0E6] transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#7A5A27] ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            aria-expanded={showReportForm}
            onClick={() => {
              const next = !showReportForm;
              setShowReportForm(next);
              if (next) {
                window.setTimeout(() => issueTitleRef.current?.focus(), 20);
              }
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-[#163D32] hover:bg-[#0F2D24] border border-[#C5A46D]/30 px-4 py-2.5 text-xs font-bold text-[#F5F0E6] shadow-sm transition-colors"
          >
            {showReportForm ? (
              <ChevronUp className="h-4 w-4 text-[#C5A46D]" aria-hidden="true" />
            ) : (
              <Plus className="h-4 w-4 text-[#C5A46D]" aria-hidden="true" />
            )}
            <span>{showReportForm ? 'Hide Form' : 'Report Issue'}</span>
            {!showReportForm && <ChevronDown className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[#E6DFD1] bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645D]">Open &amp; Assigned</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#163D32]">{metrics.open}</p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-rose-900">Urgent &amp; High Active</p>
          <p className="mt-1 font-display text-2xl font-bold text-rose-900">{metrics.urgentActive}</p>
        </div>
        <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-sky-900">In Progress</p>
          <p className="mt-1 font-display text-2xl font-bold text-sky-900">{metrics.inProgress}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">Resolved</p>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-900">{metrics.resolved}</p>
        </div>
      </div>

      {/* Collapsible Report Issue Form */}
      {showReportForm && (
      <div className="rounded-3xl border border-[#E6DFD1] bg-white p-5 sm:p-6 shadow-xs">
        <h2 className="font-display text-base font-semibold text-[#163D32] mb-3.5 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
          Report Facility or Equipment Issue
        </h2>

        {errorMsg && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleReport} className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label
              htmlFor={issueTitleId}
              className="block text-xs font-bold text-[#163D32] mb-1"
            >
              Issue Title *
            </label>
            <input
              ref={issueTitleRef}
              id={issueTitleId}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder="e.g. AC leaking, water pressure low, keycard lock issue"
              className="w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 p-2.5 text-xs text-[#163D32] focus:bg-white focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30"
            />
          </div>

          <div>
            <label
              htmlFor={roomFieldId}
              className="block text-xs font-bold text-[#163D32] mb-1"
            >
              Location / Room
            </label>
            <select
              id={roomFieldId}
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className="w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 p-2.5 text-xs text-[#163D32] focus:bg-white focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30"
            >
              <option value="">General Facility / Grounds</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor={priorityFieldId}
              className="block text-xs font-bold text-[#163D32] mb-1"
            >
              Priority
            </label>
            <select
              id={priorityFieldId}
              value={priority}
              onChange={(e) => setPriority(e.target.value as PriorityLevel)}
              className="w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 p-2.5 text-xs text-[#163D32] focus:bg-white focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30"
            >
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <label
              htmlFor={descriptionFieldId}
              className="block text-xs font-bold text-[#163D32] mb-1"
            >
              Description
            </label>
            <input
              id={descriptionFieldId}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Provide specific notes, room location details, or observations..."
              className="w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 p-2.5 text-xs text-[#163D32] focus:bg-white focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#163D32] hover:bg-[#0F2D24] border border-[#C5A46D]/30 p-2.5 text-xs font-bold text-[#F5F0E6] shadow-xs transition-colors disabled:opacity-50"
            >
              <Send className="h-4 w-4 text-[#C5A46D]" aria-hidden="true" />
              {submitting ? 'Submitting...' : 'Dispatch Issue'}
            </button>
          </div>
        </form>
      </div>
      )}

      {feedbackMsg && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            {feedbackMsg}
          </span>
          <button
            type="button"
            onClick={() => setFeedbackMsg('')}
            aria-label="Dismiss notification"
            className="rounded-lg p-1 text-emerald-800 hover:bg-emerald-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {actionError}
          </span>
          <button
            type="button"
            onClick={() => setActionError('')}
            aria-label="Dismiss error"
            className="rounded-lg p-1 text-red-700 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Search, Priority & Filter Tabs */}
      <div className="space-y-3 border-b border-[#E6DFD1] pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <label htmlFor={searchInputId} className="sr-only">
              Search maintenance requests by issue, room, description, or technician
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7A5A27]"
              aria-hidden="true"
            />
            <input
              id={searchInputId}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search issue, room, technician, or notes..."
              className="w-full rounded-xl border border-[#D5CCB9] bg-white py-2 pl-9 pr-8 text-xs font-medium text-[#163D32] focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear maintenance search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#52645D] hover:text-[#163D32]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor={priorityFilterId} className="text-xs font-bold text-[#52645D] whitespace-nowrap">
              Priority:
            </label>
            <select
              id={priorityFilterId}
              value={priorityFilter}
              onChange={(e) =>
                setPriorityFilter(e.target.value as 'all' | 'urgent_high' | PriorityLevel)
              }
              className="rounded-xl border border-[#D5CCB9] bg-white px-3 py-2 text-xs font-bold text-[#163D32] focus:border-[#163D32] focus:outline-none"
            >
              <option value="all">All Priorities</option>
              <option value="urgent_high">Urgent &amp; High</option>
              <option value="urgent">Urgent Only</option>
              <option value="high">High</option>
              <option value="normal">Normal</option>
              <option value="low">Low</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar text-xs">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3.5 py-2 rounded-xl font-bold whitespace-nowrap transition-colors ${
              statusFilter === 'all'
                ? 'bg-[#163D32] text-[#F5F0E6] border border-[#C5A46D]/30 shadow-xs'
                : 'text-[#52645D] hover:bg-[#EDE6D8]'
            }`}
          >
            All Requests ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('open')}
            className={`px-3.5 py-2 rounded-xl font-bold whitespace-nowrap transition-colors ${
              statusFilter === 'open'
                ? 'bg-amber-700 text-white shadow-xs'
                : 'text-[#52645D] hover:bg-[#EDE6D8]'
            }`}
          >
            Open / Dispatched ({metrics.open})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('in_progress')}
            className={`px-3.5 py-2 rounded-xl font-bold whitespace-nowrap transition-colors ${
              statusFilter === 'in_progress'
                ? 'bg-sky-700 text-white shadow-xs'
                : 'text-[#52645D] hover:bg-[#EDE6D8]'
            }`}
          >
            In Progress ({metrics.inProgress})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('resolved')}
            className={`px-3.5 py-2 rounded-xl font-bold whitespace-nowrap transition-colors ${
              statusFilter === 'resolved'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-[#52645D] hover:bg-[#EDE6D8]'
            }`}
          >
            Resolved ({metrics.resolved})
          </button>
        </div>
      </div>

      {/* Requests Grid */}
      {loading ? (
        <div className="py-12 text-center text-sm font-semibold text-[#52645D]">
          Loading maintenance requests...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D5CCB9] bg-white p-12 text-center">
          <Wrench className="h-10 w-10 text-[#C5A46D] mx-auto mb-2" aria-hidden="true" />
          <p className="text-sm font-bold text-[#163D32]">No maintenance requests in this view</p>
          <p className="text-xs text-[#52645D] mt-1">
            All resort facilities, guest rooms, and equipment are currently operating normally.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredItems.map((item) => {
            const roomName =
              item.roomName ||
              (item.room_id ? roomMap.get(item.room_id) : null) ||
              'General Grounds';
            const isClosed = item.status === 'resolved' || item.status === 'closed';
            const durationText = isClosed
              ? `Fixed in ${formatDurationMinutes(
                  item.created_at,
                  item.resolved_at ? new Date(item.resolved_at).getTime() : nowMs
                )}`
              : `Open ${formatDurationMinutes(item.created_at, nowMs)}`;
            const isBusy = busyItemId === item.id;

            return (
              <article
                key={item.id}
                className={`rounded-2xl border bg-white p-5 shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between ${
                  !isClosed && item.priority === 'urgent'
                    ? 'border-red-300 ring-1 ring-red-100'
                    : 'border-[#E6DFD1]'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-bold text-[#163D32] text-base leading-snug">
                      {item.title}
                    </h2>
                    <select
                      aria-label={`Priority for ${item.title}`}
                      value={item.priority}
                      disabled={isBusy || isClosed}
                      onChange={(e) =>
                        void updatePriority(item.id, e.target.value as PriorityLevel)
                      }
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0 focus:outline-none disabled:opacity-75 ${getPriorityStyle(
                        item.priority
                      )}`}
                    >
                      <option value="low">low</option>
                      <option value="normal">normal</option>
                      <option value="high">high</option>
                      <option value="urgent">urgent</option>
                    </select>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5 text-[#52645D] font-semibold">
                      <BedDouble className="h-3.5 w-3.5 text-[#7A5A27]" aria-hidden="true" />
                      <span>{roomName}</span>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${getStatusBadge(
                        item.status
                      )}`}
                    >
                      {item.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <p className="mt-3 text-xs text-[#163D32] bg-[#F5F0E6]/70 p-2.5 rounded-xl border border-[#E6DFD1] min-h-[44px]">
                    {item.description || 'No detailed description provided.'}
                  </p>

                  {/* Staff Assignment */}
                  <div className="mt-4 flex items-center gap-2">
                    <User className="h-3.5 w-3.5 text-[#7A5A27] shrink-0" aria-hidden="true" />
                    <select
                      aria-label={`Assign technician for ${item.title}`}
                      value={item.assigned_to || ''}
                      disabled={isBusy || isClosed}
                      onChange={(e) => updateAssignee(item.id, e.target.value)}
                      className="w-full rounded-lg border border-[#D5CCB9] bg-[#F5F0E6]/50 px-2.5 py-1.5 text-xs font-medium text-[#163D32] focus:bg-white focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30 disabled:opacity-60"
                    >
                      <option value="">Unassigned Technician</option>
                      {staffList.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.full_name || 'Staff Member'}
                          {st.departmentName ? ` (${st.departmentName})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Workflow Transitions */}
                <div className="mt-5 pt-3 border-t border-[#E6DFD1] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#52645D] font-medium">
                    <Clock className="h-3 w-3 text-[#7A5A27]" aria-hidden="true" />
                    <span>{durationText}</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {item.status !== 'in_progress' && !isClosed && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => updateStatus(item.id, 'in_progress')}
                        className="inline-flex items-center gap-1 rounded-lg bg-sky-50 border border-sky-200 px-2.5 py-1.5 text-[11px] font-bold text-sky-900 hover:bg-sky-100 transition-colors disabled:opacity-50"
                      >
                        <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" /> In Progress
                      </button>
                    )}

                    {!isClosed && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setPendingConfirm({
                            item,
                            nextStatus: 'resolved',
                            title: 'Mark Maintenance Issue Resolved?',
                            description: `Confirm that "${item.title}" (${roomName}) has been repaired and verified?`,
                            confirmLabel: 'Mark Resolved',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#163D32] hover:bg-[#0F2D24] px-3 py-1.5 text-[11px] font-bold text-[#F5F0E6] shadow-xs transition-colors disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#C5A46D]" aria-hidden="true" /> Resolve
                      </button>
                    )}

                    {isClosed && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setPendingConfirm({
                            item,
                            nextStatus: 'open',
                            title: 'Reopen Maintenance Issue?',
                            description: `Reopen "${item.title}" (${roomName}) back into the active open dispatch queue?`,
                            confirmLabel: 'Reopen Issue',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#F5F0E6] border border-[#E6DFD1] px-2.5 py-1.5 text-[11px] font-bold text-[#163D32] hover:bg-[#EDE6D8] transition-colors disabled:opacity-50"
                      >
                        Reopen Issue
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        description={pendingConfirm?.description || ''}
        confirmLabel={pendingConfirm?.confirmLabel || 'Confirm'}
        tone="primary"
        busy={Boolean(pendingConfirm && busyItemId === pendingConfirm.item.id)}
        onCancel={() => {
          if (!busyItemId) setPendingConfirm(null);
        }}
        onConfirm={() => {
          const target = pendingConfirm;
          setPendingConfirm(null);
          if (target) {
            void updateStatus(target.item.id, target.nextStatus);
          }
        }}
      />
    </div>
  );
}
