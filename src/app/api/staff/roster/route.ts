import { NextResponse } from 'next/server';
import supabaseServer from '@/lib/supabaseServer';
import { requireStaffOrAdmin } from '@/lib/staffAuth';

type TurnoverState = 'departing_today' | 'arriving_today' | 'occupied';

interface StaffRow {
  id: string;
  full_name: string | null;
  role_id: number | null;
  primary_department_id: number | null;
}

interface LookupRow {
  id: number;
  name: string;
}

interface ReservationTurnoverRow {
  room_id: string;
  status: string;
  check_in: string;
  check_out: string;
}

function getHawassaTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Returns non-sensitive active staff roster (id, full_name, role, department)
 * so non-admin supervisors can assign Housekeeping / Maintenance tasks cleanly
 * without relaxing strict RLS on public.users. Optionally includes anonymized
 * room turnover flags (no guest PII) when ?includeTurnovers=1 is requested.
 */
export async function GET(req: Request) {
  try {
    const auth = await requireStaffOrAdmin(req);
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status ?? 401 });
    }

    const [{ data: usersData, error: usersErr }, { data: rolesData }, { data: deptsData }] =
      await Promise.all([
        supabaseServer
          .from('users')
          .select('id, full_name, role_id, primary_department_id')
          .order('full_name', { ascending: true }),
        supabaseServer.from('roles').select('id, name'),
        supabaseServer.from('departments').select('id, name'),
      ]);

    if (usersErr) {
      return NextResponse.json({ success: false, error: usersErr.message }, { status: 500 });
    }

    const roleMap = new Map<number, string>(
      ((rolesData ?? []) as LookupRow[]).map((r) => [r.id, r.name])
    );
    const deptMap = new Map<number, string>(
      ((deptsData ?? []) as LookupRow[]).map((d) => [d.id, d.name])
    );

    const staff = ((usersData ?? []) as StaffRow[])
      .map((u) => ({
        id: u.id,
        full_name: u.full_name,
        roleName: u.role_id ? roleMap.get(u.role_id) || null : null,
        departmentName: u.primary_department_id ? deptMap.get(u.primary_department_id) || null : null,
      }))
      .filter((u) => !u.roleName || ['admin', 'manager', 'staff'].includes(u.roleName.toLowerCase()));

    const { searchParams } = new URL(req.url);
    const includeTurnovers = searchParams.get('includeTurnovers') === '1';
    const canViewTurnovers =
      auth.isAdmin ||
      auth.allowedModules?.includes('housekeeping') ||
      auth.allowedModules?.includes('rooms') ||
      auth.allowedModules?.includes('maintenance');

    let roomTurnovers: Record<string, TurnoverState> = {};

    if (includeTurnovers && canViewTurnovers) {
      const todayIso = getHawassaTodayIso();
      const { data: resData } = await supabaseServer
        .from('room_reservations')
        .select('room_id, status, check_in, check_out')
        .in('status', ['confirmed', 'checked_in'])
        .lte('check_in', todayIso)
        .gte('check_out', todayIso);

      const priorityOrder: Record<TurnoverState, number> = {
        departing_today: 3,
        arriving_today: 2,
        occupied: 1,
      };
      const nextTurnovers: Record<string, TurnoverState> = {};

      for (const row of (resData ?? []) as ReservationTurnoverRow[]) {
        let candidate: TurnoverState | null = null;
        if (row.status === 'checked_in' && row.check_out === todayIso) {
          candidate = 'departing_today';
        } else if (row.check_in === todayIso) {
          candidate = 'arriving_today';
        } else if (row.status === 'checked_in') {
          candidate = 'occupied';
        }

        if (candidate) {
          const prev = nextTurnovers[row.room_id];
          if (!prev || priorityOrder[candidate] > priorityOrder[prev]) {
            nextTurnovers[row.room_id] = candidate;
          }
        }
      }

      roomTurnovers = nextTurnovers;
    }

    return NextResponse.json({
      success: true,
      staff,
      roomTurnovers,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to fetch staff roster.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
