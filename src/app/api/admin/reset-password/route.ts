import { NextResponse } from 'next/server';
import supabaseServer from '@/lib/supabaseServer';
import { requireAdmin } from '@/lib/adminAuth';

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status ?? 401 });

    const body = await req.json();
    const { userId, newPassword } = body ?? {};
    const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
    const cleanPassword = typeof newPassword === 'string' ? newPassword : '';

    if (!cleanUserId) {
      return NextResponse.json({ error: 'Valid userId is required.' }, { status: 400 });
    }
    if (cleanPassword.length < 6) {
      return NextResponse.json(
        { error: 'New password must be at least 6 characters long.' },
        { status: 400 }
      );
    }

    const { data, error } = await supabaseServer.auth.admin.updateUserById(cleanUserId, {
      password: cleanPassword,
    });

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({ success: true, user: data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
