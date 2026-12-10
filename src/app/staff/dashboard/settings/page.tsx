'use client';

import { FormEvent, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Calculator,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Landmark,
  Lock,
  Save,
  Settings2,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { calculateResortPricingBreakdown } from '@/lib/pricing';
import { RESORT_BANK_ACCOUNTS } from '@/lib/resortAccounts';

export default function SettingsPage() {
  const [serviceCharge, setServiceCharge] = useState('0');
  const [tax, setTax] = useState('0');
  const [deadline, setDeadline] = useState('24');
  const [autoNoShow, setAutoNoShow] = useState(false);
  const [noShowHours, setNoShowHours] = useState('4');
  const [defaultCurrency, setDefaultCurrency] = useState('ETB');
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmRatesOpen, setConfirmRatesOpen] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Account & Password change state
  const [userEmail, setUserEmail] = useState('');
  const [staffFullName, setStaffFullName] = useState('');
  const [staffRole, setStaffRole] = useState('');
  const [staffDepts, setStaffDepts] = useState<string[]>([]);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const newPasswordId = useId();
  const confirmPasswordId = useId();

  useEffect(() => {
    let active = true;

    (async () => {
      const [{ data: sessionData }, { data: userData }, { data: settingsData, error: settingsErr }] =
        await Promise.all([
          supabase.auth.getSession(),
          supabase.auth.getUser(),
          supabase.from('resort_settings').select('*').eq('id', true).maybeSingle(),
        ]);

      if (!active) return;

      if (userData?.user?.email) {
        setUserEmail(userData.user.email);
      }

      const token = sessionData.session?.access_token;
      if (token) {
        try {
          const meRes = await fetch('/api/staff/me', {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          });
          if (meRes.ok && active) {
            const meJson = await meRes.json();
            if (meJson?.profile) {
              setStaffFullName(meJson.profile.fullName || '');
              setStaffRole(String(meJson.profile.role || '').toLowerCase());
              setStaffDepts(Array.isArray(meJson.profile.departmentNames) ? meJson.profile.departmentNames : []);
            }
          }
        } catch {
          // Non-fatal account header enrichment failure
        }
      }

      if (!active) return;

      if (settingsErr) {
        setSettingsFeedback({
          type: 'error',
          text: `Could not load resort settings: ${settingsErr.message}`,
        });
        return;
      }

      if (settingsData) {
        setServiceCharge(String(settingsData.service_charge_percent ?? 0));
        setTax(String(settingsData.tax_percent ?? 0));
        setDeadline(String(settingsData.cancellation_deadline_hours ?? 24));
        setAutoNoShow(Boolean(settingsData.auto_no_show_enabled));
        setNoShowHours(String(settingsData.auto_no_show_hours ?? 4));
        if (settingsData.default_currency) {
          setDefaultCurrency(String(settingsData.default_currency));
        }
        if (settingsData.updated_at) {
          setLastUpdated(String(settingsData.updated_at));
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const isAdminOrManager = !staffRole || staffRole === 'admin' || staffRole === 'manager';

  const pricingPreview = useMemo(() => {
    const svc = Math.min(100, Math.max(0, Number(serviceCharge) || 0));
    const vat = Math.min(100, Math.max(0, Number(tax) || 0));
    return calculateResortPricingBreakdown(5000, svc, vat);
  }, [serviceCharge, tax]);

  const settlementAccounts = useMemo(() => {
    const seen = new Set<string>();
    return Object.entries(RESORT_BANK_ACCOUNTS)
      .filter(([key]) => key !== 'cbebirr')
      .map(([, account]) => account)
      .filter((acc) => {
        const sig = `${acc.name}:${acc.accountNumber}`;
        if (seen.has(sig)) return false;
        seen.add(sig);
        return true;
      });
  }, []);

  function requestSave(event: FormEvent) {
    event.preventDefault();
    setSettingsFeedback(null);

    const svcNum = Number(serviceCharge);
    const taxNum = Number(tax);
    const deadlineNum = Number(deadline);
    const noShowNum = Number(noShowHours);

    if (!Number.isFinite(svcNum) || svcNum < 0 || svcNum > 100) {
      setSettingsFeedback({ type: 'error', text: 'Service charge must be between 0% and 100%.' });
      return;
    }
    if (!Number.isFinite(taxNum) || taxNum < 0 || taxNum > 100) {
      setSettingsFeedback({ type: 'error', text: 'Tax rate must be between 0% and 100%.' });
      return;
    }
    if (!Number.isFinite(deadlineNum) || deadlineNum < 0 || !Number.isFinite(noShowNum) || noShowNum < 0) {
      setSettingsFeedback({ type: 'error', text: 'Cancellation and no-show hours must be 0 or higher.' });
      return;
    }

    setConfirmRatesOpen(true);
  }

  async function executeSave() {
    setSaving(true);
    setSettingsFeedback(null);

    const updatedIso = new Date().toISOString();
    const { error } = await supabase.from('resort_settings').upsert({
      id: true,
      service_charge_percent: Number(serviceCharge),
      tax_percent: Number(tax),
      cancellation_deadline_hours: Math.round(Number(deadline)),
      auto_no_show_enabled: autoNoShow,
      auto_no_show_hours: Math.round(Number(noShowHours)),
      updated_at: updatedIso,
    });

    setSaving(false);
    setConfirmRatesOpen(false);

    if (error) {
      setSettingsFeedback({ type: 'error', text: error.message });
    } else {
      setLastUpdated(updatedIso);
      setSettingsFeedback({ type: 'success', text: 'Resort rates & policy settings saved.' });
    }
  }

  async function handlePasswordUpdate(e: FormEvent) {
    e.preventDefault();
    setPasswordMsg(null);

    if (newPassword.length < 6) {
      setPasswordMsg({ type: 'error', text: 'Password must be at least 6 characters long.' });
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordMsg({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setPasswordSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        setPasswordMsg({ type: 'error', text: error.message });
      } else {
        setPasswordMsg({
          type: 'success',
          text: 'Your password was changed successfully. Use this new password for your next login.',
        });
        setNewPassword('');
        setConfirmPassword('');
      }
    } catch (err: unknown) {
      setPasswordMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update password.',
      });
    } finally {
      setPasswordSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/staff/dashboard"
          className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#7A5A27] hover:text-[#163D32] transition-colors"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to Dashboard
        </Link>
        {isAdminOrManager && (
          <Link
            href="/admin/staff"
            className="inline-flex items-center gap-2 rounded-xl border border-[#163D32]/20 bg-white px-3.5 py-2 text-xs font-bold text-[#163D32] hover:bg-[#EDE8DC] transition-colors"
          >
            <Users className="h-3.5 w-3.5 text-[#7A5A27]" aria-hidden="true" />
            Manage Staff &amp; Roles
          </Link>
        )}
      </div>

      <div className="flex items-center gap-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#163D32] text-[#C5A46D] border border-[#C5A46D]/25 shadow-sm">
          <Settings2 className="h-6 w-6" aria-hidden="true" />
        </div>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.22em] text-[#7A5A27]">
            Tule Resort
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#163D32] tracking-tight">
            Operations &amp; Account Settings
          </h1>
        </div>
      </div>

      {/* Change Password Card */}
      <div className="rounded-3xl border border-[#E6DFD1] bg-white p-6 shadow-xs md:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#163D32] text-[#C5A46D]">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-xl font-semibold text-[#163D32]">
                My Account &amp; Password
              </h2>
              <p className="text-xs text-[#52645D]">
                Signed in as{' '}
                <strong className="text-[#163D32]">
                  {staffFullName ? `${staffFullName} (${userEmail})` : userEmail || 'staff'}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {staffRole && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#163D32] px-3 py-1 text-[11px] font-bold uppercase text-[#F5F0E6]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#C5A46D]" aria-hidden="true" />
                {staffRole}
              </span>
            )}
            {staffDepts.map((dept) => (
              <span
                key={dept}
                className="inline-flex items-center gap-1 rounded-full bg-[#F5F0E6] border border-[#E6DFD1] px-2.5 py-1 text-[11px] font-bold text-[#163D32]"
              >
                <Building2 className="h-3 w-3 text-[#7A5A27]" aria-hidden="true" />
                {dept}
              </span>
            ))}
          </div>
        </div>

        <form onSubmit={handlePasswordUpdate} className="mt-6 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={newPasswordId}
                className="block text-xs font-bold uppercase tracking-wider text-[#52645D]"
              >
                New Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id={newPasswordId}
                  required
                  type={showPassword ? 'text' : 'password'}
                  placeholder="New password (min. 6 chars)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 px-4 py-2.5 pr-10 text-sm text-[#163D32] outline-none focus:border-[#163D32] focus:bg-white focus:ring-2 focus:ring-[#C5A46D]/30"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#52645D] hover:text-[#163D32]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor={confirmPasswordId}
                className="block text-xs font-bold uppercase tracking-wider text-[#52645D]"
              >
                Confirm New Password
              </label>
              <input
                id={confirmPasswordId}
                required
                type={showPassword ? 'text' : 'password'}
                placeholder="Repeat new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 px-4 py-2.5 text-sm text-[#163D32] outline-none focus:border-[#163D32] focus:bg-white focus:ring-2 focus:ring-[#C5A46D]/30"
              />
            </div>
          </div>

          {passwordMsg && (
            <div
              role={passwordMsg.type === 'error' ? 'alert' : 'status'}
              className={`flex items-start gap-2 rounded-xl p-3 text-xs font-semibold ${
                passwordMsg.type === 'success'
                  ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                  : 'bg-red-50 text-red-800 border border-red-200'
              }`}
            >
              {passwordMsg.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              )}
              <span>{passwordMsg.text}</span>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={passwordSaving}
              className="inline-flex items-center gap-2 rounded-full bg-[#163D32] hover:bg-[#0F2D24] border border-[#C5A46D]/30 px-6 py-2.5 text-xs font-bold uppercase tracking-[.13em] text-[#F5F0E6] transition-colors disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4 text-[#C5A46D]" aria-hidden="true" />
              {passwordSaving ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>
      </div>

      {/* Resort Operations Settings Form */}
      <form onSubmit={requestSave} className="rounded-3xl border border-[#E6DFD1] bg-white p-6 shadow-xs md:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#163D32]">
              Resort Rates &amp; Policies
            </h2>
            <p className="text-xs text-[#52645D] mt-0.5">
              Used uniformly across guest booking checkout, Verify.ET verification, open folios, and receipts.
            </p>
          </div>
          {lastUpdated && (
            <span className="text-[11px] font-semibold text-[#52645D]">
              Updated: {new Date(lastUpdated).toLocaleString()}
            </span>
          )}
        </div>

        {!isAdminOrManager && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
            View-only mode: only Managers and Admins can save resort-wide tax and policy changes.
          </div>
        )}

        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          <label className="text-sm font-bold text-[#163D32]">
            Service charge (%)
            <input
              type="number"
              min="0"
              max="100"
              step="0.01"
              disabled={!isAdminOrManager}
              value={serviceCharge}
              onChange={(e) => setServiceCharge(e.target.value)}
              className="mt-2 w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 px-4 py-2.5 text-sm font-medium text-[#163D32] outline-none focus:border-[#163D32] focus:bg-white focus:ring-2 focus:ring-[#C5A46D]/30 disabled:opacity-60"
            />
          </label>
          <label className="text-sm font-bold text-[#163D32]">
            Tax (%)
            <input
              type="number"
              min="0"
              max="100"
              step="0.01"
              disabled={!isAdminOrManager}
              value={tax}
              onChange={(e) => setTax(e.target.value)}
              className="mt-2 w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 px-4 py-2.5 text-sm font-medium text-[#163D32] outline-none focus:border-[#163D32] focus:bg-white focus:ring-2 focus:ring-[#C5A46D]/30 disabled:opacity-60"
            />
          </label>
          <label className="text-sm font-bold text-[#163D32]">
            Cancellation deadline (hours)
            <input
              type="number"
              min="0"
              disabled={!isAdminOrManager}
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="mt-2 w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 px-4 py-2.5 text-sm font-medium text-[#163D32] outline-none focus:border-[#163D32] focus:bg-white focus:ring-2 focus:ring-[#C5A46D]/30 disabled:opacity-60"
            />
          </label>
          <label className="text-sm font-bold text-[#163D32]">
            Automatic no-show after (hours)
            <input
              type="number"
              min="0"
              disabled={!isAdminOrManager}
              value={noShowHours}
              onChange={(e) => setNoShowHours(e.target.value)}
              className="mt-2 w-full rounded-xl border border-[#D5CCB9] bg-[#F5F0E6]/40 px-4 py-2.5 text-sm font-medium text-[#163D32] outline-none focus:border-[#163D32] focus:bg-white focus:ring-2 focus:ring-[#C5A46D]/30 disabled:opacity-60"
            />
          </label>
        </div>

        {/* Live Pricing Preview */}
        <div className="mt-6 rounded-2xl border border-[#E6DFD1] bg-[#F5F0E6]/65 p-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#7A5A27]">
            <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
            Live Booking Calculation Preview (Sample 5,000 {defaultCurrency} Room)
          </div>
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-white border border-[#E6DFD1] p-3">
              <p className="text-[#52645D]">Room Subtotal</p>
              <p className="mt-0.5 font-mono font-bold text-[#163D32]">
                {pricingPreview.subtotal.toLocaleString()} {defaultCurrency}
              </p>
            </div>
            <div className="rounded-xl bg-white border border-[#E6DFD1] p-3">
              <p className="text-[#52645D]">Service ({pricingPreview.serviceChargePercent}%)</p>
              <p className="mt-0.5 font-mono font-bold text-[#163D32]">
                {pricingPreview.serviceCharge.toLocaleString()} {defaultCurrency}
              </p>
            </div>
            <div className="rounded-xl bg-white border border-[#E6DFD1] p-3">
              <p className="text-[#52645D]">VAT / Tax ({pricingPreview.taxPercent}%)</p>
              <p className="mt-0.5 font-mono font-bold text-[#163D32]">
                {pricingPreview.tax.toLocaleString()} {defaultCurrency}
              </p>
            </div>
            <div className="rounded-xl bg-[#163D32] text-[#F5F0E6] p-3">
              <p className="text-[#C5A46D] font-semibold">Guest Total</p>
              <p className="mt-0.5 font-mono font-black text-white">
                {pricingPreview.grandTotal.toLocaleString()} {defaultCurrency}
              </p>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-[#52645D]">
            Formula matches backend folio &amp; checkout RPCs: service charge applies to subtotal; VAT/tax applies to subtotal + service charge.
          </p>
        </div>

        <label className="mt-6 flex items-center gap-3 rounded-2xl bg-[#F5F0E6] border border-[#E6DFD1] p-4 text-sm font-bold text-[#163D32] cursor-pointer">
          <input
            type="checkbox"
            disabled={!isAdminOrManager}
            checked={autoNoShow}
            onChange={(e) => setAutoNoShow(e.target.checked)}
            className="h-4 w-4 accent-[#163D32]"
          />
          Enable automatic no-show handling
        </label>

        <div className="mt-7 flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-[#52645D]">
            Currency default: <strong className="text-[#163D32]">{defaultCurrency} (ብር)</strong>
          </p>
          <button
            type="submit"
            disabled={saving || !isAdminOrManager}
            className="inline-flex items-center gap-2 rounded-full bg-[#163D32] hover:bg-[#0F2D24] border border-[#C5A46D]/30 px-6 py-3 text-xs font-bold uppercase tracking-[.13em] text-[#F5F0E6] transition-colors disabled:opacity-60"
          >
            <Save className="h-4 w-4 text-[#C5A46D]" aria-hidden="true" />
            {saving ? 'Saving...' : 'Save settings'}
          </button>
        </div>

        {settingsFeedback && (
          <div
            role={settingsFeedback.type === 'error' ? 'alert' : 'status'}
            className={`mt-5 flex items-start gap-2 rounded-xl px-4 py-3 text-sm font-semibold border ${
              settingsFeedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : 'bg-red-50 text-red-800 border-red-200'
            }`}
          >
            {settingsFeedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-700" aria-hidden="true" />
            )}
            <span>{settingsFeedback.text}</span>
          </div>
        )}
      </form>

      {/* Official Settlement Accounts Reference */}
      <div className="rounded-3xl border border-[#E6DFD1] bg-white p-6 shadow-xs md:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F5F0E6] border border-[#E6DFD1] text-[#163D32]">
            <Landmark className="h-5 w-5 text-[#7A5A27]" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-xl font-semibold text-[#163D32]">
              Official Verify.ET Settlement Accounts
            </h2>
            <p className="text-xs text-[#52645D]">
              Active non-custodial bank and mobile wallet destinations configured for guest transfer verification.
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {settlementAccounts.map((acc) => (
            <div
              key={`${acc.code}-${acc.accountNumber}`}
              className="rounded-2xl border border-[#E6DFD1] bg-[#F5F0E6]/45 p-4 text-xs"
            >
              <span className="inline-block rounded-md bg-white border border-[#E6DFD1] px-2 py-0.5 text-[10px] font-bold uppercase text-[#7A5A27]">
                {acc.type}
              </span>
              <p className="mt-2 font-bold text-[#163D32]">{acc.name}</p>
              <p className="mt-1 font-mono font-black text-sm text-[#163D32]">{acc.accountNumber}</p>
              <p className="mt-0.5 text-[11px] text-[#52645D]">{acc.accountHolder}</p>
            </div>
          ))}
        </div>
      </div>

      <ConfirmDialog
        open={confirmRatesOpen}
        title="Save Resort Rates & Policy Settings?"
        description={`Apply Service Charge ${Number(serviceCharge || 0)}% and VAT/Tax ${Number(
          tax || 0
        )}% (${pricingPreview.grandTotal.toLocaleString()} ${defaultCurrency} per 5,000 ${defaultCurrency} room)? This updates new guest bookings and future folio calculations immediately.`}
        confirmLabel="Save Settings"
        tone="primary"
        busy={saving}
        onCancel={() => {
          if (!saving) setConfirmRatesOpen(false);
        }}
        onConfirm={() => void executeSave()}
      />
    </div>
  );
}
