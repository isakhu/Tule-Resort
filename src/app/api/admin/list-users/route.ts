import { NextResponse } from 'next/server';
import supabaseServer from '@/lib/supabaseServer';
import { requireAdmin } from '@/lib/adminAuth';

interface AdminUserRow {
  id: string;
  email: string;
  full_name?: string | null;
  role_id?: number | null;
  primary_department_id?: number | null;
  department_id?: number | null;
}

interface DepartmentAccessRow {
  user_id: string;
  department_id: number;
}

export async function GET(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });

  const [{ data, error }, { data: accessRows }] = await Promise.all([
    supabaseServer
      .from('users')
      .select('id,email,full_name,role_id,primary_department_id,department_id')
      .order('created_at', { ascending: false }),
    supabaseServer
      .from('staff_department_access')
      .select('user_id, department_id'),
  ]);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const extraDeptMap = new Map<string, number[]>();
  for (const row of (accessRows ?? []) as DepartmentAccessRow[]) {
    const existing = extraDeptMap.get(row.user_id) ?? [];
    if (Number.isInteger(row.department_id) && !existing.includes(row.department_id)) {
      existing.push(row.department_id);
      extraDeptMap.set(row.user_id, existing);
    }
  }

  const enriched = ((data ?? []) as AdminUserRow[]).map((u) => ({
    ...u,
    extra_department_ids: extraDeptMap.get(u.id) ?? [],
  }));

  return NextResponse.json({ users: enriched });
}
