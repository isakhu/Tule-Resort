'use client';

import React, { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BedDouble,
  CheckCircle2,
  Clock,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

type PriorityLevel = 'low' | 'normal' | 'high' | 'urgent';
type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';
type TurnoverState = 'departing_today' | 'arriving_today' | 'occupied';

interface HousekeepingTask {
  id: string;
  room_id: string;
  assigned_to: string | null;
  task_type: string;
  priority: PriorityLevel;
  status: TaskStatus;
  notes: string | null;
  created_at: string;
  completed_at: string | null;
  roomName?: string | null;
  staffName?: string | null;
}

interface RawHousekeepingRow {
  id: string;
  room_id: string;
  assigned_to: string | null;
  task_type: string;
  priority: string;
  status: string;
  notes: string | null;
  created_at: string;
  completed_at: string | null;
  rooms?: { name: string } | { name: string }[] | null;
  users?: { full_name: string | null } | { full_name: string | null }[] | null;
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

function formatTurnoverBadge(state?: TurnoverState) {
  if (state === 'departing_today') {
    return { label: 'Checkout Today', className: 'bg-rose-50 text-rose-800 border-rose-200' };
  }
  if (state === 'arriving_today') {
    return { label: 'Arriving Today', className: 'bg-amber-50 text-amber-900 border-amber-200' };
  }
  if (state === 'occupied') {
    return { label: 'Occupied', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
  }
  return null;
}

function pickJoinedString(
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

function normalizeStatus(value: string): TaskStatus {
  if (value === 'in_progress' || value === 'completed' || value === 'cancelled') return value;
  return 'pending';
}

function mapTaskRow(row: RawHousekeepingRow): HousekeepingTask {
  return {
    id: row.id,
    room_id: row.room_id,
    assigned_to: row.assigned_to,
    task_type: row.task_type,
    priority: normalizePriority(row.priority),
    status: normalizeStatus(row.status),
    notes: row.notes,
    created_at: row.created_at,
    completed_at: row.completed_at,
    roomName: pickJoinedString(row.rooms, 'name'),
    staffName: pickJoinedString(row.users, 'full_name'),
  };
}

async function fetchHousekeepingPayload(): Promise<{
  tasks: HousekeepingTask[];
  rooms: RoomOption[];
  staff: StaffOption[];
  roomTurnovers: Record<string, TurnoverState>;
  error: string | null;
}> {
  let nextTasks: HousekeepingTask[] = [];
  let loadError: string | null = null;

  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;

  const rosterPromise = token
    ? fetch('/api/staff/roster?includeTurnovers=1', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      })
        .then(async (res) => {
          if (!res.ok) return null;
          return (await res.json()) as {
            staff?: StaffOption[];
            roomTurnovers?: Record<string, TurnoverState>;
          };
        })
        .catch(() => null)
    : Promise.resolve(null);

  const taskQueryPromise = supabase
    .from('housekeeping_tasks')
    .select(
      `
      id,
      room_id,
      assigned_to,
      task_type,
      priority,
      status,
      notes,
      created_at,
      completed_at,
      rooms(name),
      users:assigned_to(full_name)
    `
    )
    .order('created_at', { ascending: false });

  const [{ data: taskData, error: taskErr }, { data: roomsData }, rosterJson] =
    await Promise.all([
      taskQueryPromise,
      supabase.from('rooms').select('id, name').eq('is_active', true).order('name'),
      rosterPromise,
    ]);

  if (taskErr) {
    const { data: fallbackTasks, error: fallbackErr } = await supabase
      .from('housekeeping_tasks')
      .select('id, room_id, assigned_to, task_type, priority, status, notes, created_at, completed_at')
      .order('created_at', { ascending: false });

    if (fallbackErr) {
      loadError = fallbackErr.message;
    } else {
      nextTasks = ((fallbackTasks ?? []) as RawHousekeepingRow[]).map(mapTaskRow);
    }
  } else {
    nextTasks = ((taskData ?? []) as RawHousekeepingRow[]).map(mapTaskRow);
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
    tasks: nextTasks,
    rooms: (roomsData ?? []) as RoomOption[],
    staff,
    roomTurnovers: rosterJson?.roomTurnovers ?? {},
    error: loadError,
  };
}

export default function HousekeepingPage() {
  const [tasks, setTasks] = useState<HousekeepingTask[]>([]);
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [staffList, setStaffList] = useState<StaffOption[]>([]);
  const [roomTurnovers, setRoomTurnovers] = useState<Record<string, TurnoverState>>({});
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending' | 'in_progress' | 'completed' | 'cancelled'
  >('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'urgent_high' | PriorityLevel>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionError, setActionError] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [pendingCancelTask, setPendingCancelTask] = useState<HousekeepingTask | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // New task modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newRoomId, setNewRoomId] = useState('');
  const [newTaskType, setNewTaskType] = useState('daily_cleaning');
  const [newPriority, setNewPriority] = useState<PriorityLevel>('normal');
  const [newAssignedTo, setNewAssignedTo] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const modalTitleId = useId();
  const roomSelectId = useId();
  const taskTypeSelectId = useId();
  const prioritySelectId = useId();
  const staffSelectId = useId();
  const notesFieldId = useId();
  const searchInputId = useId();
  const priorityFilterId = useId();
  const roomSelectRef = useRef<HTMLSelectElement>(null);

  const refreshData = useCallback(async () => {
    try {
      const payload = await fetchHousekeepingPayload();
      setTasks(payload.tasks);
      setRooms(payload.rooms);
      setStaffList(payload.staff);
      setRoomTurnovers(payload.roomTurnovers);
      setNowMs(Date.now());
      if (payload.error) {
        setActionError(`Unable to refresh tasks: ${payload.error}`);
      }
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to load housekeeping schedule.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const payload = await fetchHousekeepingPayload();
        if (!active) return;
        setTasks(payload.tasks);
        setRooms(payload.rooms);
        setStaffList(payload.staff);
        setRoomTurnovers(payload.roomTurnovers);
        setNowMs(Date.now());
        if (payload.error) {
          setActionError(`Unable to load tasks: ${payload.error}`);
        }
      } catch (err: unknown) {
        if (!active) return;
        setActionError(err instanceof Error ? err.message : 'Failed to load housekeeping data.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    const ageTicker = setInterval(() => {
      setNowMs(Date.now());
    }, 60000);

    const channel = supabase
      .channel('housekeeping_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'housekeeping_tasks' },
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

  useEffect(() => {
    if (!isModalOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      roomSelectRef.current?.focus();
    }, 20);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !creating) {
        setIsModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isModalOpen, creating]);

  async function updateTaskStatus(id: string, status: TaskStatus) {
    setActionError('');
    setFeedbackMsg('');
    setBusyTaskId(id);

    const completedAt = status === 'completed' ? new Date().toISOString() : null;
    const { error } = await supabase
      .from('housekeeping_tasks')
      .update({ status, completed_at: completedAt })
      .eq('id', id);

    setBusyTaskId(null);

    if (error) {
      setActionError(`Could not update task status: ${error.message}`);
      return;
    }

    setFeedbackMsg(`Task updated to ${status.replace(/_/g, ' ')}.`);
    await refreshData();
  }

  async function updateTaskStaff(id: string, assignedTo: string) {
    setActionError('');
    setFeedbackMsg('');
    setBusyTaskId(id);

    const { error } = await supabase
      .from('housekeeping_tasks')
      .update({ assigned_to: assignedTo || null })
      .eq('id', id);

    setBusyTaskId(null);

    if (error) {
      setActionError(`Could not assign housekeeping staff: ${error.message}`);
      return;
    }

    const assignedName = staffList.find((s) => s.id === assignedTo)?.full_name;
    setFeedbackMsg(assignedTo ? `Task assigned to ${assignedName || 'staff member'}.` : 'Task unassigned.');
    await refreshData();
  }

  async function updateTaskPriority(id: string, priority: PriorityLevel) {
    setActionError('');
    setFeedbackMsg('');
    setBusyTaskId(id);

    const { error } = await supabase
      .from('housekeeping_tasks')
      .update({ priority })
      .eq('id', id);

    setBusyTaskId(null);

    if (error) {
      setActionError(`Could not update task priority: ${error.message}`);
      return;
    }

    setFeedbackMsg(`Task priority changed to ${priority}.`);
    await refreshData();
  }

  async function quickDispatchTurnover(room: RoomOption, state: TurnoverState) {
    setActionError('');
    setFeedbackMsg('');
    setBusyTaskId(`quick-${room.id}`);

    const taskType = state === 'arriving_today' ? 'inspection' : 'deep_clean';
    const priority: PriorityLevel = state === 'departing_today' ? 'urgent' : 'high';
    const notes =
      state === 'departing_today'
        ? 'Checkout turnover cleaning needed before next arrival.'
        : state === 'arriving_today'
        ? 'Pre-arrival room readiness inspection and fresh amenities.'
        : 'Stayover refresh cleaning.';

    const { error } = await supabase.from('housekeeping_tasks').insert({
      room_id: room.id,
      task_type: taskType,
      priority,
      assigned_to: null,
      notes,
      status: 'pending',
    });

    setBusyTaskId(null);

    if (error) {
      setActionError(`Could not queue turnover for ${room.name}: ${error.message}`);
      return;
    }

    setFeedbackMsg(`Queued ${taskType.replace(/_/g, ' ')} task for ${room.name}.`);
    await refreshData();
  }

  async function handleCreateTask(e: FormEvent) {
    e.preventDefault();
    if (!newRoomId) {
      setErrorMsg('Please select a room.');
      return;
    }

    setCreating(true);
    setErrorMsg('');
    setFeedbackMsg('');

    try {
      const { error } = await supabase.from('housekeeping_tasks').insert({
        room_id: newRoomId,
        task_type: newTaskType,
        priority: newPriority,
        assigned_to: newAssignedTo || null,
        notes: newNotes.trim() || null,
        status: 'pending',
      });

      if (error) {
        setErrorMsg(error.message);
      } else {
        const roomLabel = rooms.find((r) => r.id === newRoomId)?.name || 'room';
        setIsModalOpen(false);
        setNewRoomId('');
        setNewTaskType('daily_cleaning');
        setNewNotes('');
        setNewAssignedTo('');
        setNewPriority('normal');
        setFeedbackMsg(`Created housekeeping task for ${roomLabel}.`);
        await refreshData();
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create task');
    } finally {
      setCreating(false);
    }
  }

  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r.name])), [rooms]);
  const staffMap = useMemo(
    () => new Map(staffList.map((s) => [s.id, s.full_name || 'Staff Member'])),
    [staffList]
  );

  const urgentTurnoverRooms = useMemo(() => {
    const activeRoomIds = new Set(
      tasks
        .filter((t) => t.status === 'pending' || t.status === 'in_progress')
        .map((t) => t.room_id)
    );
    return rooms
      .map((room) => ({ room, state: roomTurnovers[room.id] }))
      .filter(
        (entry): entry is { room: RoomOption; state: TurnoverState } =>
          (entry.state === 'departing_today' || entry.state === 'arriving_today') &&
          !activeRoomIds.has(entry.room.id)
      );
  }, [rooms, roomTurnovers, tasks]);

  const metrics = useMemo(
    () => ({
      pending: tasks.filter((t) => t.status === 'pending').length,
      urgentActive: tasks.filter(
        (t) =>
          (t.status === 'pending' || t.status === 'in_progress') &&
          (t.priority === 'urgent' || t.priority === 'high')
      ).length,
      inProgress: tasks.filter((t) => t.status === 'in_progress').length,
      completed: tasks.filter((t) => t.status === 'completed').length,
      cancelled: tasks.filter((t) => t.status === 'cancelled').length,
    }),
    [tasks]
  );

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks
      .filter((t) => {
        if (statusFilter !== 'all' && t.status !== statusFilter) return false;
        if (priorityFilter === 'urgent_high') {
          if (t.priority !== 'urgent' && t.priority !== 'high') return false;
        } else if (priorityFilter !== 'all' && t.priority !== priorityFilter) {
          return false;
        }
        if (!q) return true;
        const resolvedRoom = t.roomName || roomMap.get(t.room_id) || '';
        const resolvedStaff = t.staffName || (t.assigned_to ? staffMap.get(t.assigned_to) || '' : '');
        return [resolvedRoom, resolvedStaff, t.task_type.replace(/_/g, ' '), t.notes || '']
          .some((field) => field.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        if (statusFilter === 'all' || statusFilter === 'pending') {
          const pDiff = PRIORITY_ORDER[b.priority] - PRIORITY_ORDER[a.priority];
          if (pDiff !== 0) return pDiff;
        }
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
  }, [tasks, statusFilter, priorityFilter, searchQuery, roomMap, staffMap]);

  const getPriorityBadge = (priority: PriorityLevel) => {
    switch (priority) {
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

  const getStatusBadge = (status: TaskStatus) => {
    switch (status) {
      case 'completed':
        return 'bg-emerald-100 text-emerald-900 border border-emerald-200';
      case 'in_progress':
        return 'bg-sky-100 text-sky-900 border border-sky-200';
      case 'cancelled':
        return 'bg-rose-100 text-rose-900 border border-rose-200';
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
            <Sparkles className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[.22em] text-[#7A5A27]">
              Room Operations
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#163D32] tracking-tight">
              Housekeeping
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
            onClick={() => {
              setErrorMsg('');
              setIsModalOpen(true);
            }}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#163D32] hover:bg-[#0F2D24] border border-[#C5A46D]/30 px-5 py-2.5 text-xs font-bold text-[#F5F0E6] shadow-sm transition-colors"
          >
            <Plus className="h-4 w-4 text-[#C5A46D]" aria-hidden="true" />
            New Cleaning Task
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[#E6DFD1] bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645D]">Pending Queue</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#163D32]">{metrics.pending}</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-900">Urgent &amp; High Active</p>
          <p className="mt-1 font-display text-2xl font-bold text-amber-900">{metrics.urgentActive}</p>
        </div>
        <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-sky-900">In Progress</p>
          <p className="mt-1 font-display text-2xl font-bold text-sky-900">{metrics.inProgress}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">Completed</p>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-900">{metrics.completed}</p>
        </div>
      </div>

      {/* Checkout / Arrival Turnovers Without Active Task */}
      {urgentTurnoverRooms.length > 0 && (
        <div className="rounded-2xl border border-[#C5A46D]/50 bg-[#FFFDF8] p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#7A5A27]">
                Today&apos;s Room Turnovers &amp; Arrivals ({urgentTurnoverRooms.length})
              </p>
              <p className="text-[11px] text-[#52645D]">
                Departing or arriving rooms with no pending or active cleaning task yet.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {urgentTurnoverRooms.map(({ room, state }) => {
              const badge = formatTurnoverBadge(state);
              const isQuickBusy = busyTaskId === `quick-${room.id}`;
              return (
                <button
                  key={room.id}
                  type="button"
                  disabled={isQuickBusy}
                  onClick={() => void quickDispatchTurnover(room, state)}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#D5CCB9] bg-white px-3 py-1.5 text-xs font-bold text-[#163D32] hover:bg-[#F5F0E6] transition-colors disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5 text-[#7A5A27]" aria-hidden="true" />
                  <span>{room.name}</span>
                  {badge && (
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] ${badge.className}`}>
                      {badge.label}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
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
              Search tasks by room, assigned staff, type, or notes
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
              placeholder="Search room, staff, task type, or notes..."
              className="w-full rounded-xl border border-[#D5CCB9] bg-white py-2 pl-9 pr-8 text-xs font-medium text-[#163D32] focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear housekeeping search"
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
            All Tasks ({tasks.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('pending')}
            className={`px-3.5 py-2 rounded-xl font-bold whitespace-nowrap transition-colors ${
              statusFilter === 'pending'
                ? 'bg-amber-700 text-white shadow-xs'
                : 'text-[#52645D] hover:bg-[#EDE6D8]'
            }`}
          >
            Pending ({metrics.pending})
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
            onClick={() => setStatusFilter('completed')}
            className={`px-3.5 py-2 rounded-xl font-bold whitespace-nowrap transition-colors ${
              statusFilter === 'completed'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-[#52645D] hover:bg-[#EDE6D8]'
            }`}
          >
            Completed ({metrics.completed})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('cancelled')}
            className={`px-3.5 py-2 rounded-xl font-bold whitespace-nowrap transition-colors ${
              statusFilter === 'cancelled'
                ? 'bg-rose-700 text-white shadow-xs'
                : 'text-[#52645D] hover:bg-[#EDE6D8]'
            }`}
          >
            Cancelled ({metrics.cancelled})
          </button>
        </div>
      </div>

      {/* Task Grid */}
      {loading ? (
        <div className="py-12 text-center text-sm font-semibold text-[#52645D]">
          Loading housekeeping schedule...
        </div>
      ) : filteredTasks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D5CCB9] bg-white p-12 text-center">
          <Sparkles className="h-10 w-10 text-[#C5A46D] mx-auto mb-2" aria-hidden="true" />
          <p className="text-sm font-bold text-[#163D32]">No housekeeping tasks in this view</p>
          <p className="text-xs text-[#52645D] mt-1">
            All rooms are clean or scheduled tasks have been fulfilled.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredTasks.map((task) => {
            const roomName =
              task.roomName ||
              roomMap.get(task.room_id) ||
              `Room ${task.room_id.slice(0, 8)}`;
            const turnover = formatTurnoverBadge(roomTurnovers[task.room_id]);
            const ageMins = Math.max(
              0,
              Math.round((nowMs - new Date(task.created_at).getTime()) / 60000)
            );
            const ageLabel =
              ageMins >= 60 ? `${Math.floor(ageMins / 60)}h ${ageMins % 60}m` : `${ageMins}m`;
            const isBusy = busyTaskId === task.id;

            return (
              <article
                key={task.id}
                className="rounded-2xl border border-[#E6DFD1] bg-white p-5 shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <BedDouble className="h-4 w-4 text-[#7A5A27] shrink-0" aria-hidden="true" />
                        <h2 className="font-bold text-[#163D32] text-base truncate">{roomName}</h2>
                      </div>
                      {turnover && (
                        <span
                          className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${turnover.className}`}
                        >
                          {turnover.label}
                        </span>
                      )}
                    </div>
                    <select
                      aria-label={`Priority for ${roomName}`}
                      value={task.priority}
                      disabled={isBusy || task.status === 'completed' || task.status === 'cancelled'}
                      onChange={(e) =>
                        void updateTaskPriority(task.id, e.target.value as PriorityLevel)
                      }
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0 focus:outline-none disabled:opacity-75 ${getPriorityBadge(
                        task.priority
                      )}`}
                    >
                      <option value="low">low</option>
                      <option value="normal">normal</option>
                      <option value="high">high</option>
                      <option value="urgent">urgent</option>
                    </select>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#52645D] capitalize">
                      {task.task_type.replace(/_/g, ' ')}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${getStatusBadge(
                        task.status
                      )}`}
                    >
                      {task.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  {task.notes && (
                    <p className="mt-2.5 text-xs text-[#163D32] bg-[#F5F0E6]/70 p-2.5 rounded-xl border border-[#E6DFD1]">
                      {task.notes}
                    </p>
                  )}

                  {/* Staff Assignment Selector */}
                  <div className="mt-4 flex items-center gap-2">
                    <User className="h-3.5 w-3.5 text-[#7A5A27] shrink-0" aria-hidden="true" />
                    <select
                      aria-label={`Assign housekeeping staff for ${roomName}`}
                      value={task.assigned_to || ''}
                      disabled={isBusy || task.status === 'completed' || task.status === 'cancelled'}
                      onChange={(e) => updateTaskStaff(task.id, e.target.value)}
                      className="w-full rounded-lg border border-[#D5CCB9] bg-[#F5F0E6]/50 px-2.5 py-1.5 text-xs font-medium text-[#163D32] focus:bg-white focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30 disabled:opacity-60"
                    >
                      <option value="">Unassigned Staff</option>
                      {staffList.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.full_name || 'Staff Member'}
                          {st.departmentName ? ` (${st.departmentName})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Status Transitions */}
                <div className="mt-5 pt-3 border-t border-[#E6DFD1] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#52645D] font-medium">
                    <Clock className="h-3 w-3 text-[#7A5A27]" aria-hidden="true" />
                    <span>
                      {new Date(task.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {' · '}
                      {ageLabel}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {task.status === 'pending' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => updateTaskStatus(task.id, 'in_progress')}
                        className="inline-flex items-center gap-1 rounded-lg bg-sky-50 border border-sky-200 px-2.5 py-1.5 text-[11px] font-bold text-sky-900 hover:bg-sky-100 transition-colors disabled:opacity-50"
                      >
                        <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" /> Start
                      </button>
                    )}

                    {task.status !== 'completed' && task.status !== 'cancelled' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => updateTaskStatus(task.id, 'completed')}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#163D32] hover:bg-[#0F2D24] px-3 py-1.5 text-[11px] font-bold text-[#F5F0E6] shadow-xs transition-colors disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#C5A46D]" aria-hidden="true" /> Complete
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setPendingCancelTask(task)}
                          aria-label={`Cancel task for ${roomName}`}
                          title="Cancel task"
                          className="inline-flex items-center rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] font-bold text-rose-800 hover:bg-rose-100 transition-colors disabled:opacity-50"
                        >
                          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </>
                    )}

                    {(task.status === 'completed' || task.status === 'cancelled') && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => updateTaskStatus(task.id, 'pending')}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#F5F0E6] border border-[#E6DFD1] px-2.5 py-1.5 text-[11px] font-bold text-[#163D32] hover:bg-[#EDE6D8] transition-colors disabled:opacity-50"
                      >
                        Reopen
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* New Task Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F2D24]/60 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creating) {
              setIsModalOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-[#E6DFD1]"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E6DFD1]">
              <h2 id={modalTitleId} className="font-display text-lg font-semibold text-[#163D32]">
                Create Cleaning Task
              </h2>
              <button
                type="button"
                disabled={creating}
                onClick={() => setIsModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-[#52645D] hover:bg-[#F5F0E6] hover:text-[#163D32] transition-colors disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-center gap-2"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleCreateTask} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor={roomSelectId}
                  className="block text-xs font-bold text-[#163D32] mb-1"
                >
                  Room
                </label>
                <select
                  ref={roomSelectRef}
                  id={roomSelectId}
                  value={newRoomId}
                  onChange={(e) => setNewRoomId(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 p-2.5 text-xs text-[#163D32] focus:bg-white focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30"
                >
                  <option value="">Select a Room</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={taskTypeSelectId}
                    className="block text-xs font-bold text-[#163D32] mb-1"
                  >
                    Task Type
                  </label>
                  <select
                    id={taskTypeSelectId}
                    value={newTaskType}
                    onChange={(e) => setNewTaskType(e.target.value)}
                    className="w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 p-2.5 text-xs text-[#163D32] focus:bg-white focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30"
                  >
                    <option value="daily_cleaning">Daily Cleaning</option>
                    <option value="deep_clean">Deep Clean</option>
                    <option value="turn_down">Turn Down</option>
                    <option value="inspection">Inspection</option>
                    <option value="amenity_restock">Restock Amenities</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={prioritySelectId}
                    className="block text-xs font-bold text-[#163D32] mb-1"
                  >
                    Priority
                  </label>
                  <select
                    id={prioritySelectId}
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as PriorityLevel)}
                    className="w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 p-2.5 text-xs text-[#163D32] focus:bg-white focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30"
                  >
                    <option value="low">Low</option>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor={staffSelectId}
                  className="block text-xs font-bold text-[#163D32] mb-1"
                >
                  Assign Staff
                </label>
                <select
                  id={staffSelectId}
                  value={newAssignedTo}
                  onChange={(e) => setNewAssignedTo(e.target.value)}
                  className="w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 p-2.5 text-xs text-[#163D32] focus:bg-white focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30"
                >
                  <option value="">Unassigned</option>
                  {staffList.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name || 'Staff Member'}
                      {st.departmentName ? ` (${st.departmentName})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={notesFieldId}
                  className="block text-xs font-bold text-[#163D32] mb-1"
                >
                  Notes / Instructions
                </label>
                <textarea
                  id={notesFieldId}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="e.g. Extra towels requested, balcony glass cleaning..."
                  rows={2}
                  className="w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 p-2.5 text-xs text-[#163D32] focus:bg-white focus:border-[#163D32] focus:outline-none focus:ring-2 focus:ring-[#C5A46D]/30"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#52645D] hover:bg-[#F5F0E6] rounded-xl transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 text-xs font-bold text-[#F5F0E6] bg-[#163D32] hover:bg-[#0F2D24] border border-[#C5A46D]/30 rounded-xl shadow-xs transition-colors disabled:opacity-50"
                >
                  {creating ? 'Creating...' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingCancelTask)}
        title="Cancel Cleaning Task?"
        description={
          pendingCancelTask
            ? `Cancel ${pendingCancelTask.task_type.replace(/_/g, ' ')} for ${
                pendingCancelTask.roomName ||
                roomMap.get(pendingCancelTask.room_id) ||
                'this room'
              }? You can still view and reopen it from the Cancelled tab.`
            : ''
        }
        confirmLabel="Cancel Task"
        tone="danger"
        busy={Boolean(pendingCancelTask && busyTaskId === pendingCancelTask.id)}
        onCancel={() => {
          if (!busyTaskId) setPendingCancelTask(null);
        }}
        onConfirm={() => {
          const target = pendingCancelTask;
          setPendingCancelTask(null);
          if (target) {
            void updateTaskStatus(target.id, 'cancelled');
          }
        }}
      />
    </div>
  );
}
