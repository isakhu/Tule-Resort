'use client';

import React, { useCallback, useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Layers,
  Maximize2,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Users,
  UtensilsCrossed,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { DiningTable, getDiningTables, updateTableStatus } from '@/lib/diningTables';
import { generateQrPngDataUrl, generateQrSvgUri } from '@/lib/qrCode';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { getTableQrUrl, TableQrCard } from '@/components/staff/TableQrCard';

const FLOOR_SECTIONS: DiningTable['section'][] = [
  'Floor 1',
  'Lake Terrace',
  'Poolside',
  'VIP Lounge',
];

const emptySubscribe = () => () => {};

interface TableActiveSession {
  id: string;
  table_id: string;
  session_token: string;
  status: 'active' | 'closed';
  guest_name?: string | null;
  party_size?: number | null;
  opened_at: string;
}

interface TableOrderSummary {
  id: string;
  created_at: string;
  status_id: number;
  status_label: string;
  is_terminal: boolean;
  is_cancelled: boolean;
  total: number;
  guest_name: string | null;
  items: Array<{ name: string; quantity: number; price: number }>;
}

interface TableOverviewDetail {
  activeSession: TableActiveSession | null;
  orders: TableOrderSummary[];
  activeOrdersCount: number;
  billTotal: number;
}

type ConfirmActionState =
  | { type: 'regenerate_qr'; table: DiningTable }
  | { type: 'clear_table'; table: DiningTable; nextStatus: DiningTable['status']; activeOrderCount: number };

function formatDurationSince(isoDate: string | null | undefined, nowMs: number): string {
  if (!isoDate || !nowMs) return 'Just seated';
  const parsed = new Date(isoDate).getTime();
  if (!Number.isFinite(parsed) || nowMs <= parsed) return 'Just seated';
  const totalMinutes = Math.floor((nowMs - parsed) / 60000);
  if (totalMinutes < 1) return 'Just now';
  if (totalMinutes < 60) return `${totalMinutes}m ago`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m ago` : `${hours}h ago`;
}

function getOrderStatusBadgeClass(statusLabel: string, isCancelled: boolean): string {
  if (isCancelled) return 'bg-red-50 text-red-700 border-red-200';
  const norm = statusLabel.toLowerCase();
  if (norm === 'ready') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  if (norm === 'completed' || norm === 'delivered') return 'bg-[#F5F0E6] text-[#163D32] border-[#C5A46D]/40';
  if (norm === 'in progress' || norm === 'accepted') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

export default function StaffTablesPage() {
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [tableDetails, setTableDetails] = useState<Record<string, TableOverviewDetail>>({});
  const [selectedFloor, setSelectedFloor] = useState<DiningTable['section']>('Floor 1');
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [qrModalTableId, setQrModalTableId] = useState<string | null>(null);
  const [batchPrintOpen, setBatchPrintOpen] = useState(false);
  const [batchPrintScope, setBatchPrintScope] = useState<'floor' | 'all'>('floor');
  const [zoomLevel, setZoomLevel] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [copiedTableId, setCopiedTableId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState | null>(null);
  const [nowMs, setNowMs] = useState(0);

  const origin = useSyncExternalStore(
    emptySubscribe,
    () => window.location.origin,
    () => 'https://tuleresort.com'
  );

  const qrModalTitleId = useId();
  const batchModalTitleId = useId();

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const getAuthHeaders = useCallback(async (includeJson = false): Promise<Record<string, string>> => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    const headers: Record<string, string> = {};
    if (includeJson) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }, []);

  const loadOverview = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/dining-tables/manage', {
          headers,
          cache: 'no-store',
        });

        if (res.ok) {
          const json = (await res.json()) as {
            success?: boolean;
            tables?: DiningTable[];
            tableDetails?: Record<string, TableOverviewDetail>;
            error?: string;
          };

          if (json.success && Array.isArray(json.tables)) {
            setNowMs(Date.now());
            setTables(json.tables);
            setTableDetails(json.tableDetails ?? {});
            setSelectedTableId((currentId) => {
              if (currentId && json.tables!.some((t) => t.id === currentId)) {
                return currentId;
              }
              const defaultTbl =
                json.tables!.find((t) => t.table_number.includes('07')) || json.tables![0];
              if (defaultTbl) {
                setSelectedFloor(defaultTbl.section);
                return defaultTbl.id;
              }
              return null;
            });
            return;
          }
        }

        const loaded = await getDiningTables();
        setNowMs(Date.now());
        setTables(loaded);
        setSelectedTableId((currentId) => {
          if (currentId && loaded.some((t) => t.id === currentId)) return currentId;
          const defaultTbl = loaded.find((t) => t.table_number.includes('07')) || loaded[0];
          if (defaultTbl) {
            setSelectedFloor(defaultTbl.section);
            return defaultTbl.id;
          }
          return null;
        });
      } catch (err: unknown) {
        if (!silent) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load dining tables.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [getAuthHeaders]
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadOverview(false);
    });

    const poll = window.setInterval(() => {
      void loadOverview(true);
    }, 25000);

    const channel = supabase
      .channel('staff-tables-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dining_tables' }, () => {
        void loadOverview(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        void loadOverview(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'table_sessions' }, () => {
        void loadOverview(true);
      })
      .subscribe();

    return () => {
      active = false;
      window.clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [loadOverview]);

  const selectedTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId) ?? null,
    [tables, selectedTableId]
  );
  const qrModalTable = useMemo(
    () => tables.find((t) => t.id === qrModalTableId) ?? null,
    [tables, qrModalTableId]
  );

  // Accessibility: Escape + scroll lock for single and batch QR modals
  useEffect(() => {
    if (!qrModalTable && !batchPrintOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !confirmAction) {
        if (batchPrintOpen) setBatchPrintOpen(false);
        if (qrModalTableId) setQrModalTableId(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [qrModalTable, qrModalTableId, batchPrintOpen, confirmAction]);

  // Clean up dedicated QR print class after print finishes
  useEffect(() => {
    const cleanupPrintClass = () => {
      document.body.classList.remove('printing-table-qr-sheet');
    };
    window.addEventListener('afterprint', cleanupPrintClass);
    return () => {
      window.removeEventListener('afterprint', cleanupPrintClass);
      cleanupPrintClass();
    };
  }, []);

  const triggerScopedQrPrint = () => {
    document.body.classList.add('printing-table-qr-sheet');
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.print();
      });
    });
  };

  const floorTables = useMemo(
    () => tables.filter((t) => t.section === selectedFloor),
    [tables, selectedFloor]
  );

  const batchTables = useMemo(
    () => (batchPrintScope === 'floor' ? floorTables : tables),
    [batchPrintScope, floorTables, tables]
  );

  const totalCount = tables.length || 24;
  const occupiedCount = tables.filter((t) => t.status === 'occupied').length;
  const availableCount = tables.filter((t) => t.status === 'available').length;
  const cleaningCount = tables.filter((t) => t.status === 'cleaning').length;
  const outOfServiceCount = tables.filter((t) => t.status === 'out_of_service').length;

  const selectedDetail: TableOverviewDetail | null = selectedTable
    ? tableDetails[selectedTable.id] ?? null
    : null;

  const executeStatusUpdate = async (
    table: DiningTable,
    newStatus: DiningTable['status'],
    force = false
  ) => {
    setErrorMsg('');
    setFeedbackMsg('');
    setIsUpdating(true);

    try {
      const headers = await getAuthHeaders(true);
      if (headers.Authorization) {
        const res = await fetch('/api/dining-tables/manage', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'update_status',
            tableId: table.id,
            status: newStatus,
            force,
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          success?: boolean;
          table?: DiningTable;
          requiresConfirmation?: boolean;
          activeOrderCount?: number;
          error?: string;
        } | null;

        if (res.status === 409 && json?.requiresConfirmation) {
          setIsUpdating(false);
          setConfirmAction({
            type: 'clear_table',
            table,
            nextStatus: newStatus,
            activeOrderCount: json.activeOrderCount ?? 1,
          });
          return;
        }

        if (!res.ok || !json?.success) {
          setErrorMsg(json?.error || `Could not update ${table.table_number} to ${newStatus}.`);
          setIsUpdating(false);
          return;
        }

        setFeedbackMsg(
          `${table.table_number} marked ${newStatus.replace(/_/g, ' ')}${
            newStatus !== 'occupied' && table.status === 'occupied' ? ' and active session closed.' : '.'
          }`
        );
        await loadOverview(true);
        return;
      }

      const ok = await updateTableStatus(table.id, newStatus);
      if (!ok) {
        setErrorMsg(`Could not update ${table.table_number} to ${newStatus}.`);
        return;
      }
      setTables((prev) => prev.map((t) => (t.id === table.id ? { ...t, status: newStatus } : t)));
      setFeedbackMsg(`${table.table_number} marked ${newStatus.replace(/_/g, ' ')}.`);
    } catch {
      setErrorMsg(`Network error updating ${table.table_number}.`);
    } finally {
      setIsUpdating(false);
    }
  };

  const executeRegenerateQr = async (table: DiningTable) => {
    setErrorMsg('');
    setFeedbackMsg('');
    setIsUpdating(true);

    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch('/api/dining-tables/manage', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'regenerate_qr',
          tableId: table.id,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        table?: DiningTable;
        error?: string;
      } | null;

      if (!res.ok || !json?.success) {
        setErrorMsg(json?.error || `Could not regenerate QR token for ${table.table_number}.`);
        return;
      }

      setFeedbackMsg(
        `Generated a fresh QR token for ${table.table_number}. Print or download the new tent card.`
      );
      await loadOverview(true);
    } catch {
      setErrorMsg(`Network error regenerating QR token for ${table.table_number}.`);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleCopyQrLink = async (table: DiningTable) => {
    const url = getTableQrUrl(table, origin);
    if (!url || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedTableId(table.id);
      window.setTimeout(() => {
        setCopiedTableId((prev) => (prev === table.id ? null : prev));
      }, 2500);
    } catch {
      setErrorMsg('Clipboard access is blocked by the browser.');
    }
  };

  const handleDownloadQrSvg = (table: DiningTable) => {
    const url = getTableQrUrl(table, origin);
    if (!url) return;
    const svgUri = generateQrSvgUri(url, 320);
    if (!svgUri) return;
    const safeName = table.table_number.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
    const link = document.createElement('a');
    link.href = svgUri;
    link.download = `tule-resort-${safeName}-qr.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleDownloadQrPng = (table: DiningTable) => {
    const url = getTableQrUrl(table, origin);
    if (!url) return;
    const pngUrl = generateQrPngDataUrl(url, 720);
    if (!pngUrl) return;
    const safeName = table.table_number.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
    const link = document.createElement('a');
    link.href = pngUrl;
    link.download = `tule-resort-${safeName}-qr.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const getTableColorClass = (status: DiningTable['status'], isSelected: boolean) => {
    let base = '';
    if (status === 'occupied') {
      base = 'bg-[#163D32] text-[#F5F0E6] ring-2 ring-[#C5A46D] shadow-sm';
    } else if (status === 'available') {
      base = 'bg-emerald-600 text-white shadow-sm';
    } else if (status === 'cleaning') {
      base = 'bg-purple-700 text-white shadow-sm';
    } else {
      base = 'bg-[#52645D] text-white opacity-90';
    }

    if (isSelected) {
      return `${base} ring-4 ring-[#C5A46D]/70 scale-110 z-20 shadow-xl`;
    }
    return `${base} shadow-xs hover:scale-105 z-10`;
  };

  const singleModalQrUrl = qrModalTable ? getTableQrUrl(qrModalTable, origin) : '';
  let singleQrError = '';
  if (qrModalTable && !singleModalQrUrl) {
    singleQrError = 'Missing QR token for this table.';
  } else if (qrModalTable && singleModalQrUrl) {
    try {
      generateQrSvgUri(singleModalQrUrl, 260);
    } catch (err) {
      singleQrError = err instanceof Error ? err.message : 'Unable to encode table QR code.';
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-6 print:hidden">
        {/* ─── PAGE HEADER & STUDIO CONTROLS ─── */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[.22em] text-[#7A5A27]">
              Dining Floor &amp; QR Studio
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#163D32] tracking-tight">
              Tables Layout &amp; QR Sessions
            </h1>
            <p className="text-xs text-[#52645D]">
              Track live QR table sessions, open bills, availability, and printable QR tent cards
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadOverview(true)}
              disabled={refreshing}
              className="flex items-center gap-1.5 rounded-xl bg-white border border-[#D5CCB9] px-3.5 py-2 text-xs font-bold text-[#163D32] shadow-xs hover:bg-[#F5F0E6] transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#7A5A27] ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>
            <button
              type="button"
              disabled={tables.length === 0}
              onClick={() => {
                setQrModalTableId(null);
                setBatchPrintScope('floor');
                setBatchPrintOpen(true);
              }}
              className="flex items-center gap-2 rounded-xl bg-white border border-[#D5CCB9] px-4 py-2 text-xs font-bold text-[#163D32] shadow-xs hover:bg-[#F5F0E6] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Printer className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
              Batch Print QR
            </button>
            <button
              type="button"
              disabled={!selectedTable}
              onClick={() => {
                if (selectedTable) {
                  setBatchPrintOpen(false);
                  setQrModalTableId(selectedTable.id);
                }
              }}
              className="flex items-center gap-2 rounded-xl bg-white border border-[#D5CCB9] px-4 py-2 text-xs font-bold text-[#163D32] shadow-xs hover:bg-[#F5F0E6] transition-colors cursor-pointer disabled:opacity-50"
            >
              <QrCode className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
              Table QR
            </button>
            <Link
              href="/staff/dashboard/reservations"
              className="flex items-center gap-2 rounded-xl bg-[#163D32] hover:bg-[#0F2D24] border border-[#C5A46D]/30 px-4 py-2 text-xs font-bold text-[#F5F0E6] shadow-xs transition-colors"
            >
              <Plus className="h-4 w-4 text-[#C5A46D]" aria-hidden="true" />
              New Reservation
            </Link>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {errorMsg}
            </span>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              aria-label="Dismiss error"
              className="rounded-lg p-1 text-red-700 hover:bg-red-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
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
              aria-label="Dismiss status message"
              className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* ─── 1. TOP KPI SUMMARY ROW ─── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-4">
          <div className="rounded-2xl bg-white p-4 shadow-xs border border-[#E6DFD1] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div className="h-8 w-8 rounded-xl bg-[#163D32]/10 text-[#163D32] flex items-center justify-center">
                <Layers className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="text-[11px] font-bold text-[#52645D]">
                {Math.round((occupiedCount / totalCount) * 100)}%
              </span>
            </div>
            <div className="mt-2">
              <p className="text-[11px] font-bold text-[#52645D]">Occupied</p>
              <p className="text-xl font-bold text-[#163D32]">
                {occupiedCount}{' '}
                <span className="text-xs font-semibold text-[#52645D]">/ {totalCount}</span>
              </p>
            </div>
            <div className="mt-2 h-1.5 w-full bg-[#F5F0E6] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#163D32] rounded-full"
                style={{ width: `${(occupiedCount / totalCount) * 100}%` }}
              />
            </div>
          </div>

          <div className="rounded-2xl bg-white p-4 shadow-xs border border-[#E6DFD1] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div className="h-8 w-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="text-[11px] font-bold text-[#52645D]">
                {Math.round((availableCount / totalCount) * 100)}%
              </span>
            </div>
            <div className="mt-2">
              <p className="text-[11px] font-bold text-[#52645D]">Available</p>
              <p className="text-xl font-bold text-[#163D32]">{availableCount}</p>
            </div>
            <div className="mt-2 h-1.5 w-full bg-[#F5F0E6] rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full"
                style={{ width: `${(availableCount / totalCount) * 100}%` }}
              />
            </div>
          </div>

          <div className="rounded-2xl bg-white p-4 shadow-xs border border-[#E6DFD1] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div className="h-8 w-8 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="text-[11px] font-bold text-[#52645D]">
                {Math.round((cleaningCount / totalCount) * 100)}%
              </span>
            </div>
            <div className="mt-2">
              <p className="text-[11px] font-bold text-[#52645D]">Cleaning</p>
              <p className="text-xl font-bold text-[#163D32]">{cleaningCount}</p>
            </div>
            <div className="mt-2 h-1.5 w-full bg-[#F5F0E6] rounded-full overflow-hidden">
              <div
                className="h-full bg-purple-700 rounded-full"
                style={{ width: `${(cleaningCount / totalCount) * 100}%` }}
              />
            </div>
          </div>

          <div className="rounded-2xl bg-white p-4 shadow-xs border border-[#E6DFD1] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div className="h-8 w-8 rounded-xl bg-[#F5F0E6] text-[#7A5A27] flex items-center justify-center">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="text-[11px] font-bold text-[#52645D]">
                {Math.round((outOfServiceCount / totalCount) * 100)}%
              </span>
            </div>
            <div className="mt-2">
              <p className="text-[11px] font-bold text-[#52645D]">Out of Service</p>
              <p className="text-xl font-bold text-[#163D32]">{outOfServiceCount}</p>
            </div>
            <div className="mt-2 h-1.5 w-full bg-[#F5F0E6] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#52645D] rounded-full"
                style={{ width: `${(outOfServiceCount / totalCount) * 100}%` }}
              />
            </div>
          </div>
        </div>

        {/* ─── 2. MAIN FLOOR PLAN + INSPECTOR DRAWER ─── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left (2 Cols): Interactive Floor Map */}
          <div className="lg:col-span-2 space-y-4">
            {/* Floor tabs & Zoom controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                {FLOOR_SECTIONS.map((floor) => {
                  const countInFloor = tables.filter((t) => t.section === floor).length;
                  return (
                    <button
                      key={floor}
                      type="button"
                      onClick={() => setSelectedFloor(floor)}
                      className={`rounded-xl px-4 py-2 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                        selectedFloor === floor
                          ? 'bg-[#163D32] text-[#F5F0E6] border border-[#C5A46D]/30 shadow-xs'
                          : 'bg-white text-[#52645D] hover:bg-[#EDE6D8] border border-[#E6DFD1]'
                      }`}
                    >
                      {floor}
                      {countInFloor > 0 && (
                        <span
                          className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] ${
                            selectedFloor === floor
                              ? 'bg-[#C5A46D]/25 text-[#F5F0E6]'
                              : 'bg-[#F5F0E6] text-[#163D32]'
                          }`}
                        >
                          {countInFloor}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Zoom Controls */}
              <div className="flex items-center gap-1 rounded-xl bg-white border border-[#E6DFD1] p-1 shadow-xs">
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
                  className="p-1.5 rounded-lg text-[#163D32] hover:bg-[#F5F0E6] cursor-pointer"
                  title="Zoom in"
                  aria-label="Zoom in floor map"
                >
                  <ZoomIn className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.max(0.8, Number((z - 0.1).toFixed(2))))}
                  className="p-1.5 rounded-lg text-[#163D32] hover:bg-[#F5F0E6] cursor-pointer"
                  title="Zoom out"
                  aria-label="Zoom out floor map"
                >
                  <ZoomOut className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomLevel(1)}
                  className="p-1.5 rounded-lg text-[#163D32] hover:bg-[#F5F0E6] cursor-pointer"
                  title="Reset zoom"
                  aria-label="Reset floor map zoom"
                >
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Architectural Floor Plan Canvas */}
            <div className="relative aspect-[4/3] min-h-[340px] w-full rounded-3xl bg-[#F5F0E6] border border-[#D5CCB9] p-6 overflow-auto shadow-inner">
              <div className="pointer-events-none absolute top-4 left-6 z-10 rounded-2xl bg-white/90 border border-[#E6DFD1] px-4 py-2.5 text-xs font-bold text-[#163D32] flex items-center gap-2 shadow-xs">
                <UtensilsCrossed className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
                Main Kitchen &amp; Prep Station
              </div>

              <div className="pointer-events-none absolute top-4 right-6 z-10 rounded-2xl bg-[#163D32]/10 border border-[#C5A46D]/30 px-5 py-2.5 text-xs font-bold text-[#163D32]">
                Cocktail &amp; Coffee Bar
              </div>

              <div className="pointer-events-none absolute bottom-4 right-6 z-10 rounded-full bg-white/95 border border-[#E6DFD1] px-4 py-1 text-[11px] font-bold text-[#52645D] shadow-xs">
                Entrance · Reception Lobby
              </div>

              {/* Render Tables */}
              <div
                className="relative w-full h-full min-w-[460px] min-h-[300px] transition-transform duration-200 origin-center"
                style={{ transform: `scale(${zoomLevel})` }}
              >
                {loading && tables.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs font-semibold text-[#52645D]">
                    Loading floor layout...
                  </div>
                ) : floorTables.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs font-semibold text-[#52645D]">
                    No active tables assigned to {selectedFloor}.
                  </div>
                ) : (
                  floorTables.map((table) => {
                    const isSelected = selectedTable?.id === table.id;
                    const num = table.table_number.replace(/[^0-9]/g, '') || '01';
                    const detail = tableDetails[table.id];
                    const activeOrders = detail?.activeOrdersCount ?? 0;

                    return (
                      <button
                        key={table.id}
                        type="button"
                        onClick={() => setSelectedTableId(table.id)}
                        aria-label={`Select ${table.table_number} (${table.capacity} seats, ${table.status}${
                          activeOrders > 0 ? `, ${activeOrders} open orders` : ''
                        })`}
                        aria-pressed={isSelected}
                        className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-2xl flex flex-col items-center justify-center font-bold cursor-pointer transition-transform duration-200 focus:outline-none focus-visible:ring-4 focus-visible:ring-[#C5A46D] ${getTableColorClass(
                          table.status,
                          isSelected
                        )}`}
                        style={{
                          left: `${table.pos_x}%`,
                          top: `${table.pos_y}%`,
                          width: table.capacity >= 6 ? '58px' : '48px',
                          height: table.capacity >= 6 ? '58px' : '48px',
                        }}
                      >
                        {activeOrders > 0 && (
                          <span
                            title={`${activeOrders} open order(s)`}
                            className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#C5A46D] px-1 text-[10px] font-black text-[#163D32] shadow-sm ring-2 ring-white"
                          >
                            {activeOrders}
                          </span>
                        )}
                        <span className="text-sm font-bold">{num}</span>
                        <span className="text-[9px] font-semibold opacity-90">
                          {table.capacity} seats
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Canvas Bottom Legend */}
              <div className="pointer-events-none absolute bottom-4 left-6 flex flex-wrap items-center gap-3 bg-white/95 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-[#E6DFD1] text-[11px] font-bold text-[#163D32] shadow-xs">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#163D32] ring-1 ring-[#C5A46D]" /> Occupied
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> Available
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-purple-700" /> Cleaning
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#52645D]" /> Out of Service
                </span>
              </div>
            </div>
          </div>

          {/* Right (1 Col): Table Inspector Drawer */}
          <div className="space-y-4">
            {selectedTable ? (
              <div className="rounded-3xl bg-white p-6 shadow-xs border border-[#E6DFD1] space-y-5">
                {/* Table Header */}
                <div className="flex items-center justify-between pb-3 border-b border-[#E6DFD1]">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-2xl bg-[#163D32] text-[#C5A46D] flex items-center justify-center font-bold">
                      <Layers className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <h2 className="font-display text-lg font-semibold text-[#163D32]">
                        {selectedTable.table_number}
                      </h2>
                      <p className="text-[11px] font-semibold text-[#52645D]">
                        {selectedTable.section} · {selectedTable.capacity} Seats
                      </p>
                    </div>
                  </div>

                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold capitalize border ${
                      selectedTable.status === 'occupied'
                        ? 'bg-[#F5F0E6] text-[#7A5A27] border-[#C5A46D]/40'
                        : selectedTable.status === 'available'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : selectedTable.status === 'cleaning'
                        ? 'bg-purple-50 text-purple-800 border-purple-200'
                        : 'bg-[#F5F0E6] text-[#52645D] border-[#D5CCB9]'
                    }`}
                  >
                    {selectedTable.status.replace(/_/g, ' ')}
                  </span>
                </div>

                {/* Live Session & Guest Metadata */}
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between text-[#52645D]">
                    <span className="flex items-center gap-1.5 font-bold">
                      <Users className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
                      Party / Guest:
                    </span>
                    <span className="font-bold text-[#163D32]">
                      {selectedDetail?.activeSession?.guest_name
                        ? `${selectedDetail.activeSession.guest_name} (${
                            selectedDetail.activeSession.party_size || selectedTable.capacity
                          } guests)`
                        : `${selectedTable.capacity} Seats max`}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[#52645D]">
                    <span className="flex items-center gap-1.5 font-bold">
                      <Clock className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
                      Session Status:
                    </span>
                    <span className="font-bold text-[#163D32]">
                      {selectedDetail?.activeSession
                        ? `Active · ${formatDurationSince(selectedDetail.activeSession.opened_at, nowMs)}`
                        : selectedTable.status === 'occupied'
                        ? `Seated · ${formatDurationSince(selectedTable.updated_at, nowMs)}`
                        : 'No active QR session'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[#52645D]">
                    <span className="flex items-center gap-1.5 font-bold">
                      <Receipt className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
                      Running Table Bill:
                    </span>
                    <span className="font-extrabold text-[#163D32]">
                      {(selectedDetail?.billTotal ?? 0).toLocaleString()} ETB
                    </span>
                  </div>
                </div>

                {/* Primary Session / Order Actions */}
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/staff/dashboard/orders"
                    className="rounded-xl bg-[#163D32] hover:bg-[#0F2D24] border border-[#C5A46D]/30 px-4 py-2.5 text-xs font-bold text-[#F5F0E6] text-center shadow-xs transition-colors"
                  >
                    View Orders
                  </Link>
                  <button
                    type="button"
                    onClick={() =>
                      void executeStatusUpdate(
                        selectedTable,
                        selectedTable.status === 'occupied' ? 'available' : 'occupied'
                      )
                    }
                    disabled={isUpdating}
                    className="rounded-xl bg-[#F5F0E6] hover:bg-[#EDE6D8] border border-[#E6DFD1] px-4 py-2.5 text-xs font-bold text-[#163D32] text-center transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {selectedTable.status === 'occupied' ? 'Clear & Close' : 'Seat Table'}
                  </button>
                </div>

                {/* Live Table Orders Breakdown */}
                {selectedDetail && selectedDetail.orders.length > 0 ? (
                  <div className="rounded-2xl bg-[#F5F0E6]/85 p-4 border border-[#E6DFD1] space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-[#E6DFD1]">
                      <span className="text-xs font-bold text-[#163D32]">
                        Session Orders ({selectedDetail.orders.length})
                      </span>
                      {selectedDetail.activeOrdersCount > 0 ? (
                        <span className="text-[10px] font-bold text-[#163D32] bg-[#C5A46D]/30 px-2.5 py-0.5 rounded-full">
                          {selectedDetail.activeOrdersCount} Open
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full">
                          Settled
                        </span>
                      )}
                    </div>

                    <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                      {selectedDetail.orders.map((ord) => (
                        <div
                          key={ord.id}
                          className="rounded-xl bg-white p-3 border border-[#E6DFD1]/80 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-mono font-bold text-[#163D32]">
                              #{ord.id.slice(0, 6).toUpperCase()}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${getOrderStatusBadgeClass(
                                ord.status_label,
                                ord.is_cancelled
                              )}`}
                            >
                              {ord.status_label}
                            </span>
                          </div>
                          {ord.items.length > 0 && (
                            <ul className="space-y-0.5 text-[11px] text-[#52645D]">
                              {ord.items.slice(0, 4).map((it, idx) => (
                                <li key={`${ord.id}-${idx}`} className="flex justify-between gap-2">
                                  <span className="truncate">
                                    {it.quantity}× {it.name}
                                  </span>
                                  <span className="shrink-0 font-semibold text-[#163D32]">
                                    {(it.quantity * it.price).toLocaleString()}
                                  </span>
                                </li>
                              ))}
                              {ord.items.length > 4 && (
                                <li className="text-[10px] text-[#7A5A27] font-semibold">
                                  +{ord.items.length - 4} more item(s)
                                </li>
                              )}
                            </ul>
                          )}
                          <div className="flex items-center justify-between pt-1 border-t border-[#F5F0E6] text-[11px] font-bold text-[#163D32]">
                            <span>{formatDurationSince(ord.created_at, nowMs)}</span>
                            <span>{ord.total.toLocaleString()} ETB</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : selectedTable.status === 'occupied' ? (
                  <div className="rounded-2xl bg-[#F5F0E6]/80 p-4 border border-[#E6DFD1] space-y-1.5">
                    <div className="flex items-center justify-between pb-1.5 border-b border-[#E6DFD1]">
                      <span className="text-xs font-bold text-[#163D32]">Seated Table</span>
                      <span className="text-[10px] font-bold text-[#F5F0E6] bg-[#163D32] px-2.5 py-0.5 rounded-full">
                        Awaiting Order
                      </span>
                    </div>
                    <p className="text-[11px] text-[#52645D]">
                      {selectedTable.table_number} is currently occupied. Orders placed via the
                      table QR code will appear here automatically.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#F5F0E6]/60 p-5 border border-[#E6DFD1] text-center space-y-2">
                    <div className="h-10 w-10 mx-auto rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                      <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <p className="text-xs font-bold text-[#163D32]">
                      {selectedTable.status === 'out_of_service'
                        ? 'Table Out of Service'
                        : selectedTable.status === 'cleaning'
                        ? 'Sanitizing & Resetting Table'
                        : 'Table Available'}
                    </p>
                    <p className="text-[11px] text-[#52645D] max-w-[240px] mx-auto">
                      No active session or open bill. Seat guests or print an official QR tent card.
                    </p>
                  </div>
                )}

                {/* QR Studio & Status Controls */}
                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setQrModalTableId(selectedTable.id)}
                    className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#163D32] to-[#0F2D24] border border-[#C5A46D]/40 p-3 text-xs font-bold uppercase tracking-wider text-[#F5F0E6] shadow-xs hover:brightness-110 transition-all cursor-pointer"
                  >
                    <QrCode className="h-4 w-4 text-[#C5A46D]" aria-hidden="true" />
                    Open Table QR Studio
                  </button>

                  <div className="grid grid-cols-2 gap-2 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => void handleCopyQrLink(selectedTable)}
                      disabled={!selectedTable.qr_token}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-[#D5CCB9] bg-white p-2.5 text-[#163D32] hover:bg-[#F5F0E6] cursor-pointer disabled:opacity-50"
                    >
                      {copiedTableId === selectedTable.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                          Copied Link
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-[#7A5A27]" aria-hidden="true" />
                          Copy QR Link
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => setConfirmAction({ type: 'regenerate_qr', table: selectedTable })}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-[#D5CCB9] bg-white p-2.5 text-[#163D32] hover:bg-[#F5F0E6] cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#7A5A27]" aria-hidden="true" />
                      Regenerate QR
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px] font-bold text-[#163D32]">
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => void executeStatusUpdate(selectedTable, 'cleaning')}
                      className="p-2.5 rounded-xl border border-[#D5CCB9] hover:bg-[#F5F0E6] text-center cursor-pointer disabled:opacity-50"
                    >
                      Cleaning
                    </button>
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => void executeStatusUpdate(selectedTable, 'available')}
                      className="p-2.5 rounded-xl border border-[#D5CCB9] hover:bg-[#F5F0E6] text-center cursor-pointer disabled:opacity-50"
                    >
                      Available
                    </button>
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => void executeStatusUpdate(selectedTable, 'out_of_service')}
                      className="p-2.5 rounded-xl border border-rose-200 bg-rose-50/60 text-rose-800 hover:bg-rose-100/70 text-center flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Ban className="h-3 w-3" aria-hidden="true" />
                      Out
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-3xl bg-white p-8 text-center text-[#52645D] border border-[#E6DFD1]">
                <Layers className="h-10 w-10 mx-auto text-[#C5A46D] mb-2" aria-hidden="true" />
                <p className="text-xs font-bold text-[#163D32]">
                  Select any table on the floor plan
                </p>
                <p className="text-[11px] text-[#52645D] mt-1">
                  View live sessions, active orders, and print QR tent cards
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ─── SINGLE TABLE QR STUDIO MODAL ─── */}
      {qrModalTable && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F2D24]/70 backdrop-blur-sm print:static print:inset-auto print:p-0 print:bg-white"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQrModalTableId(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={qrModalTitleId}
            className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-[#E6DFD1] animate-in zoom-in-95 print:shadow-none print:border-none print:p-0 print:max-w-sm print:mx-auto print:max-h-none"
          >
            <div className="flex items-center justify-between pb-4 border-b border-[#E6DFD1] print:hidden">
              <div
                id={qrModalTitleId}
                className="flex items-center gap-2 text-[#163D32] font-bold text-sm"
              >
                <QrCode className="h-5 w-5 text-[#7A5A27]" aria-hidden="true" />
                Official Table QR Tent Card
              </div>
              <button
                type="button"
                aria-label="Close QR card modal"
                onClick={() => setQrModalTableId(null)}
                className="p-1.5 rounded-lg text-[#52645D] hover:bg-[#F5F0E6] hover:text-[#163D32] cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div id="printable-table-qr-sheet" className="mt-4 print:mt-0">
              {singleQrError ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-xs font-semibold text-rose-800">
                  {singleQrError}
                </div>
              ) : (
                <TableQrCard table={qrModalTable} origin={origin} />
              )}
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2 print:hidden">
              <button
                type="button"
                disabled={!singleModalQrUrl}
                onClick={() => void handleCopyQrLink(qrModalTable)}
                className="flex items-center justify-center gap-2 rounded-xl border border-[#D5CCB9] bg-white px-3 py-2 text-xs font-bold text-[#163D32] hover:bg-[#F5F0E6] disabled:opacity-50 cursor-pointer"
              >
                {copiedTableId === qrModalTable.id ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                    Copied Link
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
                    Copy URL
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => setConfirmAction({ type: 'regenerate_qr', table: qrModalTable })}
                className="flex items-center justify-center gap-2 rounded-xl border border-[#D5CCB9] bg-white px-3 py-2 text-xs font-bold text-[#163D32] hover:bg-[#F5F0E6] disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
                Regenerate Token
              </button>
              <button
                type="button"
                disabled={!singleModalQrUrl || Boolean(singleQrError)}
                onClick={() => handleDownloadQrPng(qrModalTable)}
                className="flex items-center justify-center gap-2 rounded-xl border border-[#D5CCB9] bg-white px-3 py-2 text-xs font-bold text-[#163D32] hover:bg-[#F5F0E6] disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
                Download PNG
              </button>
              <button
                type="button"
                disabled={!singleModalQrUrl || Boolean(singleQrError)}
                onClick={() => handleDownloadQrSvg(qrModalTable)}
                className="flex items-center justify-center gap-2 rounded-xl border border-[#D5CCB9] bg-white px-3 py-2 text-xs font-bold text-[#163D32] hover:bg-[#F5F0E6] disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
                Download SVG
              </button>
            </div>

            <div className="mt-3 flex items-center justify-end gap-2 print:hidden">
              <button
                type="button"
                onClick={() => setQrModalTableId(null)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#52645D] hover:bg-[#F5F0E6] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={!singleModalQrUrl || Boolean(singleQrError)}
                onClick={triggerScopedQrPrint}
                className="flex items-center gap-2 rounded-xl bg-[#163D32] hover:bg-[#0F2D24] border border-[#C5A46D]/30 px-5 py-2 text-xs font-bold text-[#F5F0E6] shadow-xs disabled:opacity-50 cursor-pointer"
              >
                <Printer className="h-4 w-4 text-[#C5A46D]" aria-hidden="true" />
                Print Table Card
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── BATCH PRINT ALL QR TENT CARDS MODAL ─── */}
      {batchPrintOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F2D24]/75 backdrop-blur-sm print:static print:inset-auto print:p-0 print:bg-white"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBatchPrintOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={batchModalTitleId}
            className="w-full max-w-5xl max-h-[92dvh] flex flex-col rounded-3xl bg-[#F5F0E6] shadow-2xl border border-[#D5CCB9] overflow-hidden print:max-h-none print:max-w-none print:border-none print:shadow-none print:bg-white"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-6 py-4 border-b border-[#E6DFD1] print:hidden">
              <div>
                <h2 id={batchModalTitleId} className="font-display text-xl font-semibold text-[#163D32]">
                  Batch QR Tent Card Print Studio
                </h2>
                <p className="text-xs text-[#52645D]">
                  Print ready-to-cut Tule Resort QR tent cards ({batchTables.length} tables)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div role="group" aria-label="Print scope" className="inline-flex rounded-xl border border-[#E6DFD1] bg-[#F5F0E6] p-1">
                  <button
                    type="button"
                    aria-pressed={batchPrintScope === 'floor'}
                    onClick={() => setBatchPrintScope('floor')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                      batchPrintScope === 'floor'
                        ? 'bg-[#163D32] text-[#F5F0E6]'
                        : 'text-[#52645D] hover:text-[#163D32]'
                    }`}
                  >
                    {selectedFloor} ({floorTables.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={batchPrintScope === 'all'}
                    onClick={() => setBatchPrintScope('all')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                      batchPrintScope === 'all'
                        ? 'bg-[#163D32] text-[#F5F0E6]'
                        : 'text-[#52645D] hover:text-[#163D32]'
                    }`}
                  >
                    All Floors ({tables.length})
                  </button>
                </div>

                <button
                  type="button"
                  disabled={batchTables.length === 0}
                  onClick={triggerScopedQrPrint}
                  className="flex items-center gap-2 rounded-xl bg-[#163D32] hover:bg-[#0F2D24] px-4 py-2 text-xs font-bold text-[#F5F0E6] shadow-xs cursor-pointer disabled:opacity-50"
                >
                  <Printer className="h-4 w-4 text-[#C5A46D]" aria-hidden="true" />
                  Print {batchTables.length} Cards
                </button>
                <button
                  type="button"
                  aria-label="Close batch print studio"
                  onClick={() => setBatchPrintOpen(false)}
                  className="p-2 rounded-xl text-[#52645D] hover:bg-[#F5F0E6] cursor-pointer"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 print:overflow-visible print:p-0">
              <div
                id="printable-table-qr-sheet"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 print:grid-cols-2 print:gap-4"
              >
                {batchTables.map((table) => (
                  <TableQrCard key={table.id} table={table} origin={origin} compact />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── ACCESSIBLE CONFIRMATION DIALOGS ─── */}
      <ConfirmDialog
        open={confirmAction !== null}
        tone="danger"
        busy={isUpdating}
        title={
          confirmAction?.type === 'regenerate_qr'
            ? `Regenerate QR Token for ${confirmAction.table.table_number}?`
            : `Clear ${confirmAction?.table.table_number ?? 'Table'} with Open Orders?`
        }
        description={
          confirmAction?.type === 'regenerate_qr'
            ? 'Generating a new QR token immediately invalidates older printed QR tent cards for this table. Guests will need the newly printed card to scan and order.'
            : `${confirmAction?.table.table_number ?? 'This table'} still has ${
                confirmAction?.type === 'clear_table' ? confirmAction.activeOrderCount : 0
              } open kitchen/service order(s). Clearing it closes the active guest QR session while leaving kitchen tickets intact.`
        }
        confirmLabel={
          confirmAction?.type === 'regenerate_qr' ? 'Regenerate QR Token' : 'Clear Table Anyway'
        }
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          const pending = confirmAction;
          if (!pending) return;
          setConfirmAction(null);
          if (pending.type === 'regenerate_qr') {
            await executeRegenerateQr(pending.table);
          } else {
            await executeStatusUpdate(pending.table, pending.nextStatus, true);
          }
        }}
      />
    </div>
  );
}
