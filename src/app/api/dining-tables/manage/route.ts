import crypto from 'crypto';
import { NextResponse } from 'next/server';
import supabaseServer from '@/lib/supabaseServer';
import { requireModuleAccess } from '@/lib/staffAuth';
import type { DiningTable } from '@/lib/diningTables';
import {
  getCanonicalOrderStatusLabel,
  isCancelledStatus,
  isTerminalOrderStatus,
} from '@/lib/orderStatuses';

const SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const ALLOWED_STATUSES: ReadonlySet<DiningTable['status']> = new Set([
  'available',
  'occupied',
  'cleaning',
  'out_of_service',
]);
const ACTIVE_IN_FLIGHT_STATUS_IDS = new Set([1, 2, 3, 4, 7, 8]);

interface RawSessionRow {
  id: string;
  table_id: string;
  session_token: string;
  status: 'active' | 'closed';
  guest_name?: string | null;
  guest_stay_id?: string | null;
  party_size?: number | null;
  opened_at: string;
}

interface RawOrderItemRow {
  id: string;
  quantity: number | null;
  price: number | null;
  menu_item?:
    | { name?: string | null }
    | Array<{ name?: string | null }>
    | null;
}

interface RawOrderRow {
  id: string;
  created_at: string;
  status_id: number | null;
  total: number | string | null;
  guest_name?: string | null;
  dining_table_id?: string | null;
  table_session_id?: string | null;
  status?:
    | { id?: number; name?: string | null }
    | Array<{ id?: number; name?: string | null }>
    | null;
  items?: RawOrderItemRow[] | null;
}

function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
  if (Array.isArray(val)) return val[0] ?? null;
  return val ?? null;
}

export async function GET(req: Request) {
  try {
    const auth = await requireModuleAccess(req, 'tables');
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status ?? 401 });
    }

    const nowMs = Date.now();
    const ttlCutoffIso = new Date(nowMs - SESSION_TTL_MS).toISOString();

    // Auto-close expired active sessions (> 6 hours) consistently with guest QR flow
    await supabaseServer
      .from('table_sessions')
      .update({ status: 'closed', closed_at: new Date(nowMs).toISOString() })
      .eq('status', 'active')
      .lt('opened_at', ttlCutoffIso);

    const { data: tablesData, error: tablesErr } = await supabaseServer
      .from('dining_tables')
      .select('id, table_number, qr_token, section, capacity, status, is_active, pos_x, pos_y, updated_at')
      .eq('is_active', true)
      .order('table_number', { ascending: true });

    if (tablesErr) {
      return NextResponse.json({ success: false, error: tablesErr.message }, { status: 500 });
    }

    const tables = (tablesData ?? []) as DiningTable[];
    if (tables.length === 0) {
      return NextResponse.json({ success: true, tables: [], tableDetails: {} });
    }

    const { data: sessionsData } = await supabaseServer
      .from('table_sessions')
      .select('id, table_id, session_token, status, guest_name, guest_stay_id, party_size, opened_at')
      .eq('status', 'active')
      .gte('opened_at', ttlCutoffIso)
      .order('opened_at', { ascending: false });

    const activeSessions = (sessionsData ?? []) as RawSessionRow[];

    // Fetch recent table orders (last 24h) linked to dining tables
    const dayAgoIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
    const { data: ordersData } = await supabaseServer
      .from('orders')
      .select(`
        id,
        created_at,
        status_id,
        total,
        guest_name,
        dining_table_id,
        table_session_id,
        status:order_statuses(id, name),
        items:order_items(id, quantity, price, menu_item:menu_items(name))
      `)
      .not('dining_table_id', 'is', null)
      .gte('created_at', dayAgoIso)
      .order('created_at', { ascending: false })
      .limit(200);

    const recentOrders = (ordersData ?? []) as RawOrderRow[];

    const sessionByTable = new Map<string, RawSessionRow>();
    for (const session of activeSessions) {
      if (!sessionByTable.has(session.table_id)) {
        sessionByTable.set(session.table_id, session);
      }
    }

    const tableDetails: Record<
      string,
      {
        activeSession: RawSessionRow | null;
        orders: Array<{
          id: string;
          created_at: string;
          status_id: number;
          status_label: string;
          is_terminal: boolean;
          is_cancelled: boolean;
          total: number;
          guest_name: string | null;
          items: Array<{ name: string; quantity: number; price: number }>;
        }>;
        activeOrdersCount: number;
        billTotal: number;
      }
    > = {};

    for (const table of tables) {
      const session = sessionByTable.get(table.id) ?? null;

      const matchingOrders = recentOrders.filter((o) => {
        if (o.dining_table_id !== table.id) return false;
        if (session) {
          return o.table_session_id === session.id || !isTerminalOrderStatus(o.status_id, unwrapSingle(o.status)?.name);
        }
        return !isTerminalOrderStatus(o.status_id, unwrapSingle(o.status)?.name);
      });

      const formattedOrders = matchingOrders.map((o) => {
        const statusObj = unwrapSingle(o.status);
        const statusId = Number(o.status_id ?? statusObj?.id ?? 1);
        const statusLabel = getCanonicalOrderStatusLabel(statusId, statusObj?.name);
        const isCancelled = isCancelledStatus(statusId, statusObj?.name);
        const isTerminal = isTerminalOrderStatus(statusId, statusObj?.name);

        const mappedItems = (o.items ?? []).map((item) => {
          const mi = unwrapSingle(item.menu_item);
          return {
            name: mi?.name?.trim() || 'Menu Item',
            quantity: Number(item.quantity ?? 1),
            price: Number(item.price ?? 0),
          };
        });

        return {
          id: o.id,
          created_at: o.created_at,
          status_id: statusId,
          status_label: statusLabel,
          is_terminal: isTerminal,
          is_cancelled: isCancelled,
          total: Number(o.total ?? 0),
          guest_name: o.guest_name ?? null,
          items: mappedItems,
        };
      });

      const activeOrdersCount = formattedOrders.filter((o) => !o.is_terminal).length;
      const billTotal = formattedOrders
        .filter((o) => !o.is_cancelled)
        .reduce((sum, o) => sum + o.total, 0);

      tableDetails[table.id] = {
        activeSession: session,
        orders: formattedOrders,
        activeOrdersCount,
        billTotal,
      };
    }

    return NextResponse.json({
      success: true,
      tables,
      tableDetails,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to load dining tables overview.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireModuleAccess(req, 'tables');
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status ?? 401 });
    }

    const body = (await req.json().catch(() => null)) as {
      action?: string;
      tableId?: string;
      status?: DiningTable['status'];
      targetStatus?: 'available' | 'cleaning';
      force?: boolean;
    } | null;

    const action = String(body?.action ?? '').trim();
    const tableId = String(body?.tableId ?? '').trim();

    if (!tableId) {
      return NextResponse.json({ success: false, error: 'Valid tableId is required.' }, { status: 400 });
    }

    const { data: table, error: tableErr } = await supabaseServer
      .from('dining_tables')
      .select('id, table_number, qr_token, section, capacity, status, is_active, pos_x, pos_y')
      .eq('id', tableId)
      .eq('is_active', true)
      .maybeSingle();

    if (tableErr || !table) {
      return NextResponse.json({ success: false, error: 'Dining table not found.' }, { status: 404 });
    }

    if (action === 'update_status') {
      const nextStatus = body?.status;
      if (!nextStatus || !ALLOWED_STATUSES.has(nextStatus)) {
        return NextResponse.json({ success: false, error: 'Invalid table status.' }, { status: 400 });
      }

      const nowIso = new Date().toISOString();

      // When transitioning away from occupied via Clear Table, check in-flight orders unless confirmed
      if (table.status === 'occupied' && nextStatus !== 'occupied' && !body?.force) {
        const { data: activeSessions } = await supabaseServer
          .from('table_sessions')
          .select('id')
          .eq('table_id', tableId)
          .eq('status', 'active');

        const sessionIds = (activeSessions ?? []).map((s) => s.id);
        let inFlightQuery = supabaseServer
          .from('orders')
          .select('id, status_id')
          .eq('dining_table_id', tableId)
          .in('status_id', Array.from(ACTIVE_IN_FLIGHT_STATUS_IDS));

        if (sessionIds.length > 0) {
          inFlightQuery = inFlightQuery.in('table_session_id', sessionIds);
        }

        const { data: openOrders } = await inFlightQuery;
        const activeOrderCount = (openOrders ?? []).length;

        if (activeOrderCount > 0) {
          return NextResponse.json(
            {
              success: false,
              requiresConfirmation: true,
              activeOrderCount,
              error: `${table.table_number} still has ${activeOrderCount} active kitchen/service order(s). Confirm clearing the table anyway?`,
            },
            { status: 409 }
          );
        }
      }

      if (nextStatus !== 'occupied') {
        await supabaseServer
          .from('table_sessions')
          .update({ status: 'closed', closed_at: nowIso })
          .eq('table_id', tableId)
          .eq('status', 'active');
      }

      const updateFields: Record<string, unknown> = {
        status: nextStatus,
        updated_at: nowIso,
      };

      const { data: updated, error: updateErr } = await supabaseServer
        .from('dining_tables')
        .update(updateFields)
        .eq('id', tableId)
        .select('id, table_number, qr_token, section, capacity, status, is_active, pos_x, pos_y, updated_at')
        .single();

      if (updateErr) {
        return NextResponse.json({ success: false, error: updateErr.message }, { status: 500 });
      }

      return NextResponse.json({ success: true, table: updated });
    }

    if (action === 'regenerate_qr') {
      const newToken = crypto.randomBytes(16).toString('hex');
      const nowIso = new Date().toISOString();

      const { data: updated, error: updateErr } = await supabaseServer
        .from('dining_tables')
        .update({ qr_token: newToken, updated_at: nowIso })
        .eq('id', tableId)
        .select('id, table_number, qr_token, section, capacity, status, is_active, pos_x, pos_y, updated_at')
        .single();

      if (updateErr) {
        return NextResponse.json({ success: false, error: updateErr.message }, { status: 500 });
      }

      return NextResponse.json({ success: true, table: updated });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to update dining table.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
