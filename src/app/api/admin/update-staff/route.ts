import { NextResponse } from 'next/server';
import supabaseServer from '@/lib/supabaseServer';
import { requireAdmin } from '@/lib/adminAuth';

export async function PATCH(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });

    const body = await req.json();
    const { userId, fullName, roleId, primaryDepartmentId } = body ?? {};

    const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
    if (!cleanUserId) {
      return NextResponse.json({ error: 'Valid userId is required.' }, { status: 400 });
    }

    const parsedRoleId = roleId != null && roleId !== '' ? Number(roleId) : null;
    if (parsedRoleId == null || !Number.isInteger(parsedRoleId)) {
      return NextResponse.json({ error: 'A valid role must be selected.' }, { status: 400 });
    }

    const { data: validRoles, error: rolesErr } = await supabaseServer
      .from('roles')
      .select('id, name');

    if (rolesErr) {
      return NextResponse.json({ error: rolesErr.message }, { status: 500 });
    }

    const matchedRole = ((validRoles as Array<{ id: number; name: string }> | null) ?? []).find(
      (r) => r.id === parsedRoleId
    );
    if (!matchedRole) {
      return NextResponse.json({ error: 'Selected role does not exist.' }, { status: 400 });
    }

    // Prevent an admin/manager from accidentally locking themselves out of admin/manager access
    if (
      auth.userId === cleanUserId &&
      !['admin', 'manager'].includes(matchedRole.name.toLowerCase())
    ) {
      return NextResponse.json(
        { error: 'You cannot demote your own admin/manager account.' },
        { status: 400 }
      );
    }

    let parsedDeptId: number | null = null;
    if (primaryDepartmentId != null && primaryDepartmentId !== '') {
      parsedDeptId = Number(primaryDepartmentId);
      if (!Number.isInteger(parsedDeptId)) {
        return NextResponse.json({ error: 'Invalid department selection.' }, { status: 400 });
      }
      const { data: deptRow } = await supabaseServer
        .from('departments')
        .select('id, is_active')
        .eq('id', parsedDeptId)
        .eq('is_active', true)
        .maybeSingle();

      if (!deptRow) {
        return NextResponse.json(
          { error: 'Selected department is inactive or does not exist.' },
          { status: 400 }
        );
      }
    }

    const cleanFullName = typeof fullName === 'string' ? fullName.trim() || null : null;

    const { data: updatedUser, error: updateErr } = await supabaseServer
      .from('users')
      .update({
        full_name: cleanFullName,
        role_id: parsedRoleId,
        primary_department_id: parsedDeptId,
      })
      .eq('id', cleanUserId)
      .select('id, email, full_name, role_id, primary_department_id, department_id')
      .single();

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    if (cleanFullName !== null) {
      await supabaseServer.auth.admin
        .updateUserById(cleanUserId, { user_metadata: { full_name: cleanFullName } })
        .catch(() => {});
    }

    return NextResponse.json({ success: true, user: updatedUser });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
