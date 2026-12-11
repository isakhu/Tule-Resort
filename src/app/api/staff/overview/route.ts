import { NextResponse } from 'next/server';
import supabaseServer from '@/lib/supabaseServer';
import { requireStaffOrAdmin } from '@/lib/staffAuth';
import {
  formatOrderLocationLabel,
  getCanonicalOrderStatusLabel,
  isActiveOrderStatus,
  isCancelledStatus,
  isCompletedStatus,
  isDelayedInPreparation,
  isDeliveredStatus,
  isReadyStatus,
  ORDER_STATUS_ID,
} from '@/lib/orderStatuses';

interface OverviewOrderRow {
  id: string;
  department_id?: number | null;
  dining_table_id?: string | null;
  total?: number | string | null;
  created_at: string;
  updated_at?: string | null;
  status_id?: number | null;
  room_number?: string | null;
  guest_name?: string | null;
}

interface LookupStatusRow {
  id: number;
  name: string;
}

interface LookupTableRow {
  id: string;
  table_number: string;
  status?: string | null;
  is_active?: boolean | null;
}

interface HistoryRow {
  entity_id: string;
  to_status_id: number | null;
  changed_at: string;
}

interface ServiceReqSummaryRow {
  id: string;
  status_id: number | null;
}

interface ReservationSummaryRow {
  status: string;
  payment_status: string | null;
  check_in: string;
  check_out: string;
}

interface TaskPriorityRow {
  status: string;
  priority: string;
}

function getHawassaDateIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function getHawassaHour(iso: string): number {
  const raw = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Addis_Ababa',
    hour: 'numeric',
    hour12: false,
  }).format(new Date(iso));
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed % 24 : 0;
}

export async function GET(req: Request) {
  try {
    const auth = await requireStaffOrAdmin(req);
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status ?? 401 });
    }

    const modules = auth.allowedModules ?? [];
    const isAdmin = Boolean(auth.isAdmin);
    const deptIds = auth.departmentIds ?? [];

    const canOrders = isAdmin || modules.includes('orders') || modules.includes('kitchen');
    const canTables = isAdmin || modules.includes('tables') || canOrders;
    const canQueue = isAdmin || modules.includes('queue') || modules.includes('spa');
    const canFrontDesk =
      isAdmin || modules.includes('reservations') || modules.includes('receipts');
    const canHousekeeping = isAdmin || modules.includes('housekeeping');
    const canMaintenance = isAdmin || modules.includes('maintenance');

    const todayIso = getHawassaDateIso();
    const todayStartMs = new Date(`${todayIso}T00:00:00+03:00`).getTime();
    const nowMs = Date.now();

    const [
      profileRes,
      statusesRes,
      tablesRes,
      ordersRes,
      serviceReqRes,
      reservationsRes,
      housekeepingRes,
      maintenanceRes,
    ] = await Promise.all([
      supabaseServer
        .from('users')
        .select('id, email, full_name')
        .eq('id', auth.userId)
        .maybeSingle(),
      supabaseServer.from('order_statuses').select('id, name'),
      canTables
        ? supabaseServer
            .from('dining_tables')
            .select('id, table_number, status, is_active')
            .eq('is_active', true)
        : Promise.resolve({ data: null, error: null }),
      canOrders
        ? (() => {
            const q = supabaseServer
              .from('orders')
              .select(
                'id, department_id, dining_table_id, total, created_at, updated_at, status_id, room_number, guest_name'
              )
              .order('created_at', { ascending: false })
              .limit(300);
            if (!isAdmin) {
              if (deptIds.length === 0) return Promise.resolve({ data: [], error: null });
              return q.in('department_id', deptIds);
            }
            return q;
          })()
        : Promise.resolve({ data: null, error: null }),
      canQueue
        ? (() => {
            const q = supabaseServer
              .from('service_requests')
              .select('id, status_id')
              .or(
                `status_id.is.null,status_id.not.in.(${ORDER_STATUS_ID.COMPLETED},${ORDER_STATUS_ID.CANCELLED})`
              )
              .limit(200);
            if (!isAdmin) {
              if (deptIds.length === 0) return Promise.resolve({ data: [], error: null });
              return q.in('department_id', deptIds);
            }
            return q;
          })()
        : Promise.resolve({ data: null, error: null }),
      canFrontDesk
        ? supabaseServer
            .from('room_reservations')
            .select('status, payment_status, check_in, check_out')
            .in('status', ['pending', 'confirmed', 'checked_in'])
        : Promise.resolve({ data: null, error: null }),
      canHousekeeping
        ? supabaseServer
            .from('housekeeping_tasks')
            .select('status, priority')
            .in('status', ['pending', 'in_progress'])
        : Promise.resolve({ data: null, error: null }),
      canMaintenance
        ? supabaseServer
            .from('maintenance_requests')
            .select('status, priority')
            .in('status', ['open', 'assigned', 'in_progress'])
        : Promise.resolve({ data: null, error: null }),
    ]);

    const statusMap = new Map<number, string>(
      ((statusesRes.data ?? []) as LookupStatusRow[]).map((s) => [s.id, s.name])
    );

    const activeTables = (tablesRes.data ?? []) as LookupTableRow[];
    const tableMap = new Map<string, string>(activeTables.map((t) => [t.id, t.table_number]));
    const occupiedTables = activeTables.filter((t) => t.status === 'occupied').length;

    const orders = (ordersRes.data ?? []) as OverviewOrderRow[];
    const todayOrders = orders.filter((o) => {
      const createdMs = new Date(o.created_at).getTime();
      const statusName = o.status_id ? statusMap.get(o.status_id) : null;
      return (
        Number.isFinite(createdMs) &&
        createdMs >= todayStartMs &&
        !isCancelledStatus(o.status_id, statusName)
      );
    });

    const revenueToday = Math.round(
      todayOrders.reduce((sum, o) => sum + Number(o.total || 0), 0)
    );

    const activeOrders = orders.filter((o) => {
      const statusName = o.status_id ? statusMap.get(o.status_id) : null;
      return isActiveOrderStatus(o.status_id, statusName);
    });

    const delayedOrdersCount = activeOrders.filter((o) => {
      const statusName = o.status_id ? statusMap.get(o.status_id) : null;
      return isDelayedInPreparation(o.created_at, o.status_id, statusName, 35, nowMs);
    }).length;

    // Average prep time on recent fulfilled orders
    const fulfilledOrders = orders
      .filter((o) => {
        const statusName = o.status_id ? statusMap.get(o.status_id) : null;
        return (
          isReadyStatus(o.status_id, statusName) ||
          isDeliveredStatus(o.status_id, statusName) ||
          isCompletedStatus(o.status_id, statusName)
        );
      })
      .slice(0, 50);

    let avgPrepMinutes: number | null = null;
    let prepSampleCount = 0;

    if (fulfilledOrders.length > 0) {
      const { data: historyRows } = await supabaseServer
        .from('status_history')
        .select('entity_id, to_status_id, changed_at')
        .eq('entity_type', 'order')
        .in(
          'entity_id',
          fulfilledOrders.map((o) => o.id)
        )
        .in('to_status_id', [
          ORDER_STATUS_ID.READY,
          ORDER_STATUS_ID.DELIVERED,
          ORDER_STATUS_ID.COMPLETED,
        ])
        .order('changed_at', { ascending: true });

      const earliestFinish = new Map<string, number>();
      for (const h of (historyRows ?? []) as HistoryRow[]) {
        if (!earliestFinish.has(h.entity_id)) {
          const ms = new Date(h.changed_at).getTime();
          if (Number.isFinite(ms)) earliestFinish.set(h.entity_id, ms);
        }
      }

      const durations: number[] = [];
      for (const order of fulfilledOrders) {
        const startMs = new Date(order.created_at).getTime();
        if (!Number.isFinite(startMs)) continue;
        const finishMs =
          earliestFinish.get(order.id) ??
          (order.updated_at ? new Date(order.updated_at).getTime() : NaN);
        if (Number.isFinite(finishMs) && finishMs > startMs) {
          const mins = Math.round((finishMs - startMs) / 60000);
          if (mins >= 1 && mins <= 240) durations.push(mins);
        }
      }

      if (durations.length > 0) {
        avgPrepMinutes = Math.round(durations.reduce((a, b) => a + b, 0) / durations.length);
        prepSampleCount = durations.length;
      }
    }

    const buckets = [
      { label: '8 AM', minHour: 0, maxHour: 9 },
      { label: '10 AM', minHour: 9, maxHour: 11 },
      { label: '12 PM', minHour: 11, maxHour: 13 },
      { label: '2 PM', minHour: 13, maxHour: 15 },
      { label: '4 PM', minHour: 15, maxHour: 17 },
      { label: '6 PM', minHour: 17, maxHour: 19 },
      { label: '8 PM', minHour: 19, maxHour: 21 },
      { label: '10 PM', minHour: 21, maxHour: 24 },
    ];

    const hourlySales = buckets.map((b) => {
      const value = todayOrders
        .filter((o) => {
          const hr = getHawassaHour(o.created_at);
          return hr >= b.minHour && hr < b.maxHour;
        })
        .reduce((sum, o) => sum + Number(o.total || 0), 0);
      return { hour: b.label, value: Math.round(value) };
    });

    const recentActivities = orders.slice(0, 6).map((o) => {
      const statusName = o.status_id ? statusMap.get(o.status_id) : null;
      const mins = Math.max(0, Math.round((nowMs - new Date(o.created_at).getTime()) / 60000));
      const location = formatOrderLocationLabel({
        tableNumber: o.dining_table_id ? tableMap.get(o.dining_table_id) : null,
        roomNumber: o.room_number,
        guestName: o.guest_name,
        fallback: 'Dining Floor',
      });
      return {
        id: o.id,
        orderNumber: `#${String(o.id).slice(-4).toUpperCase()}`,
        location,
        itemsText: `${Number(o.total || 0).toLocaleString()} ETB`,
        timeAgo:
          mins === 0
            ? 'Just now'
            : mins >= 60
            ? `${Math.floor(mins / 60)}h ${mins % 60}m ago`
            : `${mins}m ago`,
        status: getCanonicalOrderStatusLabel(o.status_id, statusName),
      };
    });

    const activeServiceRequests = (serviceReqRes.data ?? []) as ServiceReqSummaryRow[];
    const pendingServiceRequests = activeServiceRequests.filter(
      (r) => !r.status_id || r.status_id === ORDER_STATUS_ID.PENDING
    ).length;

    const activeReservations = (reservationsRes.data ?? []) as ReservationSummaryRow[];
    const housekeepingRows = (housekeepingRes.data ?? []) as TaskPriorityRow[];
    const maintenanceRows = (maintenanceRes.data ?? []) as TaskPriorityRow[];

    return NextResponse.json({
      success: true,
      syncedAt: new Date(nowMs).toISOString(),
      profile: {
        id: auth.userId,
        fullName: profileRes.data?.full_name ?? null,
        email: profileRes.data?.email ?? null,
        role: auth.role ?? 'staff',
        departmentNames: auth.departmentNames ?? [],
        departmentName:
          auth.departmentNames && auth.departmentNames.length > 0 ? auth.departmentNames[0] : null,
        allowedModules: modules,
      },
      dining: canOrders || canTables
        ? {
            canViewOrders: canOrders,
            canViewTables: canTables,
            occupiedTables,
            totalTables: activeTables.length,
            activeOrdersCount: activeOrders.length,
            todayOrdersCount: todayOrders.length,
            revenueToday,
            delayedOrdersCount,
            avgPrepMinutes,
            prepSampleCount,
            hourlySales,
            recentActivities,
          }
        : null,
      operations: {
        serviceQueue: canQueue
          ? {
              activeCount: activeServiceRequests.length,
              pendingCount: pendingServiceRequests,
            }
          : null,
        reservations: canFrontDesk
          ? {
              arrivingToday: activeReservations.filter(
                (r) => (r.status === 'pending' || r.status === 'confirmed') && r.check_in === todayIso
              ).length,
              departingToday: activeReservations.filter(
                (r) => r.status === 'checked_in' && r.check_out === todayIso
              ).length,
              checkedInNow: activeReservations.filter((r) => r.status === 'checked_in').length,
              unpaidPending: activeReservations.filter(
                (r) => r.status !== 'checked_out' && r.payment_status !== 'paid'
              ).length,
            }
          : null,
        housekeeping: canHousekeeping
          ? {
              openCount: housekeepingRows.length,
              urgentHighCount: housekeepingRows.filter(
                (t) => t.priority === 'urgent' || t.priority === 'high'
              ).length,
            }
          : null,
        maintenance: canMaintenance
          ? {
              openCount: maintenanceRows.length,
              urgentHighCount: maintenanceRows.filter(
                (t) => t.priority === 'urgent' || t.priority === 'high'
              ).length,
            }
          : null,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to load dashboard overview.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
