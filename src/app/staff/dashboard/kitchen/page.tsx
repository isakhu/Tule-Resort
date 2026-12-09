'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import {
  AlertCircle,
  Clock,
  Printer,
  RefreshCw,
  Utensils,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import supabase from '@/lib/supabaseClient';
import {
  deriveTicketStations,
  formatOrderLocationLabel,
  getCanonicalOrderStatusLabel,
  isPreparingOrInProgressStatus,
  isReadyStatus,
  KITCHEN_STATIONS,
  type KitchenStation,
  ORDER_STATUS_ID,
} from '@/lib/orderStatuses';
import { playOrderAlertChime, useOrderSoundAlert } from '@/lib/orderAlertSound';
import { OrderTicketModal, type PrintableOrderDetails } from '@/components/staff/OrderTicketModal';

interface KitchenTicketItem {
  name: string;
  quantity: number;
  category?: string;
}

interface KitchenTicket {
  id: string;
  orderNumber: string;
  tableLabel: string;
  station: KitchenStation;
  stations: KitchenStation[];
  items: KitchenTicketItem[];
  orderNotes?: string;
  status: 'pending' | 'preparing' | 'ready';
  statusId: number;
  statusLabel: string;
  createdAtMs: number;
  placedTime: string;
  guestName?: string;
}

interface KitchenOrderRow {
  id: string;
  guest_name?: string | null;
  room_number?: string | null;
  notes?: string | null;
  status_id?: number | null;
  created_at?: string | null;
  status?: { id?: number; name?: string | null } | Array<{ id?: number; name?: string | null }> | null;
  dining_table?:
    | { table_number?: string | null; section?: string | null }
    | Array<{ table_number?: string | null; section?: string | null }>
    | null;
  items?: Array<{
    id: string;
    quantity?: number | null;
    menu_item?:
      | { id?: string; name?: string | null; category?: string | null }
      | Array<{ id?: string; name?: string | null; category?: string | null }>
      | null;
  }> | null;
}

function unwrapSingle<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export default function KitchenStationPage() {
  const [stationFilter, setStationFilter] = useState<'All Stations' | KitchenStation>('All Stations');
  const [tickets, setTickets] = useState<KitchenTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'live' | 'reconnecting'>('live');
  const [inspectTicketId, setInspectTicketId] = useState<string | null>(null);
  const [newTicketIds, setNewTicketIds] = useState<Record<string, boolean>>({});
  const [nowMs, setNowMs] = useState(0);

  const { soundEnabled, toggleSound } = useOrderSoundAlert();
  const soundEnabledRef = useRef(soundEnabled);
  const hasSyncedOnceRef = useRef(false);
  const knownIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const fetchLiveKitchenOrders = useCallback(async (isSilent = false) => {
    try {
      if (!isSilent) {
        setLoading(true);
      }
      const { data, error } = await supabase
        .from('orders')
        .select(
          `
          id,
          guest_name,
          room_number,
          notes,
          total,
          status_id,
          created_at,
          status:order_statuses(id, name),
          dining_table:dining_tables(table_number, section),
          items:order_items(
            id,
            quantity,
            price,
            menu_item:menu_items(id, name, category)
          )
        `
        )
        .in('status_id', [
          ORDER_STATUS_ID.PENDING,
          ORDER_STATUS_ID.CONFIRMED,
          ORDER_STATUS_ID.ACCEPTED,
          ORDER_STATUS_ID.PREPARING,
          ORDER_STATUS_ID.IN_PROGRESS,
          ORDER_STATUS_ID.READY,
        ])
        .order('created_at', { ascending: true });

      if (error) {
        console.warn('Could not fetch kitchen orders from Supabase:', error.message);
        if (!isSilent) {
          setActionError(`Unable to sync kitchen queue: ${error.message}`);
        }
        return;
      }

      const fetchTime = Date.now();
      setNowMs(fetchTime);

      if (!data || data.length === 0) {
        hasSyncedOnceRef.current = true;
        knownIdsRef.current = new Set();
        setTickets([]);
        return;
      }

      const formatted: KitchenTicket[] = (data as KitchenOrderRow[]).map((o) => {
        const createdAtMs = o.created_at ? new Date(o.created_at).getTime() : fetchTime;

        const items: KitchenTicketItem[] = (o.items || []).map((it) => {
          const mi = unwrapSingle(it.menu_item);
          return {
            name: mi?.name || 'Dish Item',
            quantity: Number(it.quantity) || 1,
            category: mi?.category || undefined,
          };
        });

        const st = unwrapSingle(o.status);
        const dt = unwrapSingle(o.dining_table);
        const statusId = Number(o.status_id ?? ORDER_STATUS_ID.PENDING);

        let status: KitchenTicket['status'] = 'pending';
        if (isReadyStatus(statusId, st?.name)) {
          status = 'ready';
        } else if (isPreparingOrInProgressStatus(statusId, st?.name)) {
          status = 'preparing';
        }

        const stations = deriveTicketStations(items);
        const tableLabel = formatOrderLocationLabel({
          tableNumber: dt?.table_number,
          roomNumber: o.room_number,
          guestName: o.guest_name,
          fallback: 'Dine-In',
        });

        return {
          id: o.id,
          orderNumber: `#${String(o.id).slice(-4).toUpperCase()}`,
          tableLabel,
          station: stations[0],
          stations,
          items,
          orderNotes: o.notes?.trim() || undefined,
          status,
          statusId,
          statusLabel: getCanonicalOrderStatusLabel(statusId, st?.name),
          createdAtMs,
          placedTime: o.created_at
            ? new Date(o.created_at).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })
            : 'Just now',
          guestName: o.guest_name?.trim() || undefined,
        };
      });

      const arrivedIds: string[] = [];
      if (hasSyncedOnceRef.current) {
        for (const t of formatted) {
          if (!knownIdsRef.current.has(t.id) && t.status === 'pending') {
            arrivedIds.push(t.id);
          }
        }
      }
      hasSyncedOnceRef.current = true;
      knownIdsRef.current = new Set(formatted.map((t) => t.id));

      if (arrivedIds.length > 0) {
        if (soundEnabledRef.current) {
          playOrderAlertChime();
        }
        setNewTicketIds((prev) => {
          const next = { ...prev };
          for (const id of arrivedIds) next[id] = true;
          return next;
        });
        window.setTimeout(() => {
          setNewTicketIds((prev) => {
            const next = { ...prev };
            for (const id of arrivedIds) delete next[id];
            return next;
          });
        }, 45000);
      }

      setTickets(formatted);
    } catch (err) {
      console.warn('Error loading kitchen orders:', err);
      if (!isSilent) {
        setActionError('Network error syncing kitchen orders.');
      }
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => fetchLiveKitchenOrders(false));

    const channel = supabase
      .channel('kitchen:orders-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        void fetchLiveKitchenOrders(true);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setConnectionStatus('live');
        } else if (status === 'TIMED_OUT' || status === 'CLOSED' || status === 'CHANNEL_ERROR') {
          setConnectionStatus('reconnecting');
        }
      });

    const pollInterval = setInterval(() => {
      void fetchLiveKitchenOrders(true);
    }, 15000);

    const handleOnline = () => {
      setConnectionStatus('live');
      void fetchLiveKitchenOrders(true);
    };

    const handleOffline = () => {
      setConnectionStatus('reconnecting');
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchLiveKitchenOrders(true);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      void supabase.removeChannel(channel);
      clearInterval(pollInterval);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchLiveKitchenOrders]);

  const handleUpdateStatus = async (
    ticketId: string,
    target: 'preparing' | 'ready' | 'delivered'
  ) => {
    if (updatingId === ticketId) return;

    const currentTicket = tickets.find((t) => t.id === ticketId);
    if (!currentTicket) return;

    const expectedStatusId = currentTicket.statusId;
    const targetStatusId =
      target === 'preparing'
        ? ORDER_STATUS_ID.PREPARING
        : target === 'ready'
        ? ORDER_STATUS_ID.READY
        : ORDER_STATUS_ID.DELIVERED;

    setUpdatingId(ticketId);
    setActionError(null);

    const previousTickets = tickets;
    setTickets((prev) =>
      target === 'delivered'
        ? prev.filter((t) => t.id !== ticketId)
        : prev.map((t) =>
            t.id === ticketId
              ? {
                  ...t,
                  status: target,
                  statusId: targetStatusId,
                  statusLabel: getCanonicalOrderStatusLabel(targetStatusId),
                }
              : t
          )
    );

    if (target === 'delivered' && inspectTicketId === ticketId) {
      setInspectTicketId(null);
    }

    try {
      const { error } = await supabase.rpc('update_entity_status', {
        p_entity_type: 'order',
        p_entity_id: ticketId,
        p_to_status_id: targetStatusId,
        p_notes: `Kitchen marked ticket as ${target}`,
        p_expected_status_id: expectedStatusId ?? null,
      });

      if (error) {
        setTickets(previousTickets);
        setActionError(
          error.message.includes('STATE_CONFLICT')
            ? `Conflict updating ${currentTicket.orderNumber}: status changed elsewhere. Queue refreshed.`
            : error.message || `Failed to update ${currentTicket.orderNumber}.`
        );
        void fetchLiveKitchenOrders(true);
      }
    } catch (err) {
      setTickets(previousTickets);
      setActionError(
        err instanceof Error ? err.message : `Connection error updating ${currentTicket.orderNumber}.`
      );
      void fetchLiveKitchenOrders(true);
    } finally {
      setUpdatingId(null);
    }
  };

  const stationCounts = useMemo(() => {
    const counts: Record<'All Stations' | KitchenStation, number> = {
      'All Stations': tickets.length,
      'Grill & Fish': 0,
      'Ethiopian & Wot': 0,
      'Pasta & Pizza': 0,
      'Cold, Sides & Drinks': 0,
    };
    for (const ticket of tickets) {
      for (const st of ticket.stations) {
        counts[st] += 1;
      }
    }
    return counts;
  }, [tickets]);

  const filteredTickets = useMemo(
    () =>
      tickets.filter(
        (t) => stationFilter === 'All Stations' || t.stations.includes(stationFilter)
      ),
    [tickets, stationFilter]
  );

  const getElapsedMinutes = useCallback(
    (createdAtMs: number) => {
      if (!nowMs || nowMs <= createdAtMs) return 1;
      return Math.max(1, Math.round((nowMs - createdAtMs) / 60000));
    },
    [nowMs]
  );

  const pendingCount = filteredTickets.filter((t) => t.status === 'pending').length;
  const preparingCount = filteredTickets.filter((t) => t.status === 'preparing').length;
  const readyCount = filteredTickets.filter((t) => t.status === 'ready').length;
  const delayedCount = filteredTickets.filter((t) => getElapsedMinutes(t.createdAtMs) >= 20).length;

  const inspectTicket = useMemo(
    () => tickets.find((t) => t.id === inspectTicketId) ?? null,
    [tickets, inspectTicketId]
  );

  const modalOrderDetails: PrintableOrderDetails | null = inspectTicket
    ? {
        id: inspectTicket.id,
        orderNumber: inspectTicket.orderNumber,
        tableLabel: inspectTicket.tableLabel,
        station: inspectTicket.station,
        guestName: inspectTicket.guestName,
        statusLabel: inspectTicket.statusLabel,
        placedTime: inspectTicket.placedTime,
        elapsedMinutes: getElapsedMinutes(inspectTicket.createdAtMs),
        notes: inspectTicket.orderNotes,
        items: inspectTicket.items,
      }
    : null;

  return (
    <div className="space-y-6">
      <div className="space-y-6 print:hidden">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-[#163D32] border border-[#C5A46D]/35 p-1 flex items-center justify-center shadow-sm">
              <Image
                src="/tule-resort-logo.png"
                alt="Tule Resort Logo"
                width={36}
                height={36}
                className="object-contain"
              />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[.22em] text-[#7A5A27]">
                Culinary Dispatch
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#163D32] tracking-tight">
                Kitchen Display System (KDS)
              </h1>
              <p className="text-xs text-[#52645D] font-medium">
                Live culinary station tickets, new-order chimes, and prep slip printing
              </p>
            </div>
          </div>

          {/* Connection Status, Sound Alert Toggle, Sync & Station Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="status"
              aria-live="polite"
              className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold border transition-colors ${
                connectionStatus === 'live'
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border-amber-300 animate-pulse'
              }`}
              title={
                connectionStatus === 'live'
                  ? 'Realtime WebSocket active'
                  : 'Realtime disconnected or reconnecting. 15-second background polling active.'
              }
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  connectionStatus === 'live' ? 'bg-emerald-600' : 'bg-amber-600'
                }`}
              />
              <span>{connectionStatus === 'live' ? 'Live KDS' : 'Reconnecting (Polling)'}</span>
            </div>

            <button
              type="button"
              onClick={toggleSound}
              aria-pressed={soundEnabled}
              title={soundEnabled ? 'Mute new-ticket chime' : 'Enable new-ticket chime'}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                soundEnabled
                  ? 'border-[#C5A46D]/50 bg-[#F5F0E6] text-[#163D32]'
                  : 'border-[#E6DFD1] bg-white text-[#52645D]'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-[#7A5A27]" aria-hidden="true" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-[#52645D]" aria-hidden="true" />
              )}
              <span>{soundEnabled ? 'Alerts On' : 'Muted'}</span>
            </button>

            <button
              type="button"
              onClick={() => fetchLiveKitchenOrders()}
              className="flex items-center gap-1.5 rounded-xl border border-[#D5CCB9] bg-white px-3 py-1.5 text-xs font-bold text-[#163D32] hover:bg-[#F5F0E6] transition-colors shadow-2xs cursor-pointer"
              title="Refresh kitchen orders"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#7A5A27] ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {/* Station Filter Bar + Summary Strip */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(['All Stations', ...KITCHEN_STATIONS] as const).map((st) => {
              const active = stationFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStationFilter(st)}
                  className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#163D32] text-[#F5F0E6] border border-[#C5A46D]/30 shadow-xs'
                      : 'bg-white text-[#52645D] hover:bg-[#EDE6D8] border border-[#E6DFD1]'
                  }`}
                >
                  <span>{st}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-[#C5A46D]/25 text-[#F5F0E6]' : 'bg-[#F5F0E6] text-[#163D32]'
                    }`}
                  >
                    {stationCounts[st]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            <span className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-blue-900">
              Pending: {pendingCount}
            </span>
            <span className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-900">
              Preparing: {preparingCount}
            </span>
            <span className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-900">
              Ready: {readyCount}
            </span>
            {delayedCount > 0 && (
              <span className="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-red-800">
                20m+ SLA: {delayedCount}
              </span>
            )}
          </div>
        </div>

        {actionError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-900"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setActionError(null)}
              className="rounded-lg p-1 text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Tickets Grid or Clean Empty State */}
        {filteredTickets.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#D5CCB9] bg-white p-12 text-center max-w-xl mx-auto shadow-xs">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F5F0E6] border border-[#E6DFD1] text-[#7A5A27] mb-4">
              <Utensils className="h-7 w-7" aria-hidden="true" />
            </div>
            <h2 className="font-display text-lg font-semibold text-[#163D32]">Kitchen Queue Clear</h2>
            <p className="mt-1 text-xs text-[#52645D] leading-relaxed max-w-sm mx-auto font-medium">
              No culinary tickets currently waiting in {stationFilter}. New guest orders from dining
              tables or room service will appear here instantly with live timers.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredTickets.map((ticket) => {
              const elapsedMinutes = getElapsedMinutes(ticket.createdAtMs);
              const isDelayed = elapsedMinutes >= 20;
              const isNew = Boolean(newTicketIds[ticket.id]);

              return (
                <div
                  key={ticket.id}
                  className={`rounded-3xl bg-white p-5 shadow-xs border flex flex-col justify-between transition-colors ${
                    isNew
                      ? 'border-[#C5A46D] ring-2 ring-[#C5A46D]/40'
                      : isDelayed
                      ? 'border-red-300 ring-2 ring-red-100'
                      : ticket.status === 'ready'
                      ? 'border-emerald-300 bg-emerald-50/15'
                      : 'border-[#E6DFD1] hover:border-[#C5A46D]'
                  }`}
                >
                  {/* Ticket Top Banner */}
                  <div>
                    <div className="flex items-center justify-between pb-3 border-b border-[#E6DFD1] gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-base font-bold text-[#163D32]">
                          {ticket.orderNumber}
                        </span>
                        <span className="truncate rounded-lg bg-[#163D32]/10 px-2 py-0.5 text-[11px] font-bold text-[#163D32]">
                          {ticket.tableLabel}
                        </span>
                        {isNew && (
                          <span className="rounded-full bg-[#C5A46D] px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#163D32]">
                            New
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setInspectTicketId(ticket.id)}
                          aria-label={`Print or view ticket ${ticket.orderNumber}`}
                          title="View & print kitchen slip"
                          className="rounded-lg border border-[#E6DFD1] p-1 text-[#52645D] hover:bg-[#F5F0E6] hover:text-[#163D32] cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            isDelayed
                              ? 'bg-red-100 text-red-800 animate-pulse'
                              : 'bg-[#F5F0E6] text-[#52645D] border border-[#E6DFD1]'
                          }`}
                        >
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {elapsedMinutes}m
                        </span>
                      </div>
                    </div>

                    <div className="py-2 text-[11px] text-[#52645D] flex items-center justify-between gap-2">
                      <span>
                        Station: <strong className="text-[#163D32]">{ticket.station}</strong>
                      </span>
                      <span className="truncate">
                        {ticket.guestName ? ticket.guestName : ticket.placedTime}
                      </span>
                    </div>

                    {/* Items List */}
                    <div className="mt-2 space-y-2.5">
                      {ticket.items.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl bg-[#F5F0E6]/65 p-2.5 text-xs border border-[#E6DFD1]"
                        >
                          <div className="flex items-center justify-between font-bold text-[#163D32]">
                            <span>{item.name}</span>
                            <span className="text-sm font-bold text-[#7A5A27]">×{item.quantity}</span>
                          </div>
                          {item.category && (
                            <p className="text-[11px] text-[#52645D] font-semibold mt-0.5">
                              {item.category}
                            </p>
                          )}
                        </div>
                      ))}
                      {ticket.orderNotes && (
                        <p className="rounded-xl bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 border border-amber-200">
                          Order Note: {ticket.orderNotes}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="pt-4 mt-4 border-t border-[#E6DFD1]">
                    {ticket.status === 'pending' && (
                      <button
                        type="button"
                        disabled={updatingId === ticket.id}
                        onClick={() => void handleUpdateStatus(ticket.id, 'preparing')}
                        className="w-full rounded-xl bg-[#163D32] hover:bg-[#0F2D24] border border-[#C5A46D]/30 py-2.5 text-xs font-bold text-[#F5F0E6] shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {updatingId === ticket.id ? 'Updating...' : 'Start Preparing'}
                      </button>
                    )}

                    {ticket.status === 'preparing' && (
                      <button
                        type="button"
                        disabled={updatingId === ticket.id}
                        onClick={() => void handleUpdateStatus(ticket.id, 'ready')}
                        className="w-full rounded-xl bg-emerald-700 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-800 transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {updatingId === ticket.id ? 'Updating...' : '✓ Mark Ready for Pickup'}
                      </button>
                    )}

                    {ticket.status === 'ready' && (
                      <div className="space-y-2">
                        <div className="rounded-xl bg-emerald-50 py-2 text-center text-xs font-bold text-emerald-900 border border-emerald-200">
                          Ready for Server
                        </div>
                        <button
                          type="button"
                          disabled={updatingId === ticket.id}
                          onClick={() => void handleUpdateStatus(ticket.id, 'delivered')}
                          className="w-full rounded-xl border border-[#D5CCB9] bg-white py-2 text-[11px] font-bold text-[#163D32] hover:bg-[#F5F0E6] transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {updatingId === ticket.id ? 'Clearing...' : 'Mark Served / Picked Up'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Printable Kitchen Prep Ticket Modal */}
      <OrderTicketModal
        order={modalOrderDetails}
        mode="kitchen"
        busy={inspectTicket ? updatingId === inspectTicket.id : false}
        onClose={() => setInspectTicketId(null)}
        actionSlot={
          inspectTicket?.status === 'pending' ? (
            <button
              type="button"
              disabled={updatingId === inspectTicket.id}
              onClick={() => void handleUpdateStatus(inspectTicket.id, 'preparing')}
              className="rounded-xl bg-[#C5A46D] hover:bg-[#B8955E] px-4 py-2 text-xs font-bold text-[#163D32] cursor-pointer disabled:opacity-50"
            >
              Start Preparing
            </button>
          ) : inspectTicket?.status === 'preparing' ? (
            <button
              type="button"
              disabled={updatingId === inspectTicket.id}
              onClick={() => void handleUpdateStatus(inspectTicket.id, 'ready')}
              className="rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
            >
              Mark Ready
            </button>
          ) : inspectTicket?.status === 'ready' ? (
            <button
              type="button"
              disabled={updatingId === inspectTicket.id}
              onClick={() => void handleUpdateStatus(inspectTicket.id, 'delivered')}
              className="rounded-xl bg-[#163D32] hover:bg-[#0F2D24] px-4 py-2 text-xs font-bold text-[#F5F0E6] cursor-pointer disabled:opacity-50"
            >
              Mark Served
            </button>
          ) : null
        }
      />
    </div>
  );
}
