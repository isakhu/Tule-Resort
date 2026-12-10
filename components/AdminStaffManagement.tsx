"use client";

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Users,
  UserPlus,
  Shield,
  Building2,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  PlusCircle,
  Pencil,
  Search,
  ArrowLeft,
  X,
} from 'lucide-react';
import supabase from '@/lib/supabaseClient';
import { ConfirmDialog, PromptDialog } from '@/components/ui/ConfirmDialog';

type UserRow = {
  id: string;
  email: string;
  full_name?: string | null;
  role_id?: number | null;
  primary_department_id?: number | null;
  department_id?: number | null;
  extra_department_ids?: number[];
};

type RoleOption = {
  id: number;
  name: string;
};

type DepartmentOption = {
  id: number;
  name: string;
};

export default function AdminStaffManagement() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Form states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [roleId, setRoleId] = useState<number | ''>('');
  const [deptId, setDeptId] = useState<number | ''>('');
  const [actionDeptId, setActionDeptId] = useState<number | ''>('');

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin_manager' | 'staff'>('all');

  // Edit staff modal state
  const [editingUser, setEditingUser] = useState<UserRow | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editRoleId, setEditRoleId] = useState<number | ''>('');
  const [editDeptId, setEditDeptId] = useState<number | ''>('');
  const [editSaving, setEditSaving] = useState(false);

  // Confirm revoke modal state
  const [pendingRevoke, setPendingRevoke] = useState<{
    userId: string;
    userLabel: string;
    departmentId: number;
    departmentName: string;
  } | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);

  // Reset password modal state
  const [resetTarget, setResetTarget] = useState<{ userId: string; userEmail: string } | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  // Messages
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const searchInputId = useId();
  const editModalTitleId = useId();
  const editNameId = useId();
  const editRoleSelectId = useId();
  const editDeptSelectId = useId();

  const getToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }, []);

  const loadMeta = useCallback(async () => {
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/roles-and-departments', {
        headers: { Authorization: token ? `Bearer ${token}` : '' },
      });
      if (res.ok) {
        const json = await res.json();
        setRoles(json.roles ?? []);
        setDepartments(json.departments ?? []);
        if (json.roles?.length) {
          const staffRole = json.roles.find((r: RoleOption) => r.name.toLowerCase() === 'staff');
          if (staffRole) {
            setRoleId((prev) => (prev === '' ? staffRole.id : prev));
          }
        }
      }
    } catch (err) {
      console.error('Failed to load roles and departments:', err);
    }
  }, [getToken]);

  const fetchUsers = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    setErrorMsg(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/list-users', {
        headers: { Authorization: token ? `Bearer ${token}` : '' },
      });
      const json = await res.json();
      if (res.ok) {
        setUsers(json.users ?? []);
      } else {
        setErrorMsg(json.error || 'Failed to fetch staff members.');
      }
    } catch {
      setErrorMsg('Failed to fetch staff list. Please verify connection.');
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      void loadMeta();
      void fetchUsers(true);
    });
  }, [loadMeta, fetchUsers]);

  useEffect(() => {
    if (!editingUser) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editSaving) setEditingUser(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [editingUser, editSaving]);

  function openEditModal(u: UserRow) {
    setEditingUser(u);
    setEditFullName(u.full_name ?? '');
    setEditRoleId(u.role_id ?? '');
    setEditDeptId(u.primary_department_id ?? u.department_id ?? '');
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser || !editRoleId) {
      setErrorMsg('Please select a valid role.');
      return;
    }

    setEditSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const token = await getToken();
      const res = await fetch('/api/admin/update-staff', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({
          userId: editingUser.id,
          fullName: editFullName.trim() || null,
          roleId: Number(editRoleId),
          primaryDepartmentId: editDeptId ? Number(editDeptId) : null,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setSuccessMsg(`Updated profile and role for ${editingUser.email}.`);
        setEditingUser(null);
        await fetchUsers(true);
      } else {
        setErrorMsg(json.error || 'Could not update staff account.');
      }
    } catch {
      setErrorMsg('Network error updating staff account.');
    } finally {
      setEditSaving(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!roleId) {
      setErrorMsg('Please select a staff role.');
      return;
    }

    setSubmitting(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/create-staff', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({
          email,
          password,
          full_name: fullName.trim() || null,
          role_id: Number(roleId),
          primary_department_id: deptId ? Number(deptId) : null,
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        setSuccessMsg(`Staff account for "${email}" successfully created.`);
        setEmail('');
        setPassword('');
        setFullName('');
        await fetchUsers(true);
      } else {
        setErrorMsg(json.error || 'Failed to create staff account.');
      }
    } catch {
      setErrorMsg('Network error while creating staff account.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGrant(userId: string) {
    if (!actionDeptId) {
      setErrorMsg('Please select a department from the dropdown before granting access.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const token = await getToken();
      const res = await fetch('/api/admin/grant-access', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ userId, departmentId: Number(actionDeptId) }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setSuccessMsg('Department access granted successfully.');
        await fetchUsers(true);
      } else {
        setErrorMsg(json.error || 'Failed to grant department access.');
      }
    } catch {
      setErrorMsg('Network error while granting access.');
    }
  }

  async function executeRevoke(userId: string, departmentId: number, deptLabel: string) {
    setRevokeBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const token = await getToken();
      const res = await fetch('/api/admin/revoke-access', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ userId, departmentId }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setSuccessMsg(`Revoked ${deptLabel} department access.`);
        await fetchUsers(true);
      } else {
        setErrorMsg(json.error || 'Failed to revoke department access.');
      }
    } catch {
      setErrorMsg('Network error while revoking access.');
    } finally {
      setRevokeBusy(false);
      setPendingRevoke(null);
    }
  }

  async function handleConfirmReset(newPass: string) {
    if (!resetTarget) return;
    setResetBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const token = await getToken();
      const res = await fetch('/api/admin/reset-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ userId: resetTarget.userId, newPassword: newPass }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setSuccessMsg(`Password reset for ${resetTarget.userEmail}.`);
        setResetTarget(null);
      } else {
        setErrorMsg(json.error || 'Password reset failed.');
        setResetTarget(null);
      }
    } catch {
      setErrorMsg('Network error while resetting password.');
      setResetTarget(null);
    } finally {
      setResetBusy(false);
    }
  }

  const roleMap = useMemo(() => new Map(roles.map((r) => [r.id, r.name])), [roles]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d.name])), [departments]);

  const metrics = useMemo(() => {
    let adminManagers = 0;
    let deptStaff = 0;
    let extraGrants = 0;
    for (const u of users) {
      const rName = (u.role_id ? roleMap.get(u.role_id) : '')?.toLowerCase() ?? '';
      if (rName === 'admin' || rName === 'manager') adminManagers += 1;
      else deptStaff += 1;
      extraGrants += u.extra_department_ids?.length ?? 0;
    }
    return { total: users.length, adminManagers, deptStaff, extraGrants };
  }, [users, roleMap]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      const roleName = ((u.role_id ? roleMap.get(u.role_id) : null) || 'Staff').toLowerCase();
      if (roleFilter === 'admin_manager' && roleName !== 'admin' && roleName !== 'manager') {
        return false;
      }
      if (roleFilter === 'staff' && (roleName === 'admin' || roleName === 'manager')) {
        return false;
      }
      if (!q) return true;
      const primaryId = u.primary_department_id ?? u.department_id;
      const primaryName = primaryId ? deptMap.get(primaryId) ?? '' : '';
      const extraNames = (u.extra_department_ids ?? [])
        .map((id) => deptMap.get(id) ?? '')
        .join(' ');
      return `${u.full_name ?? ''} ${u.email} ${roleName} ${primaryName} ${extraNames}`
        .toLowerCase()
        .includes(q);
    });
  }, [users, searchQuery, roleFilter, roleMap, deptMap]);

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#163D32]/15 pb-5">
        <div>
          <Link
            href="/staff/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#7A5A27] hover:text-[#163D32] mb-2"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Dashboard
          </Link>
          <h1 className="text-2xl font-black text-[#163D32] flex items-center gap-2.5">
            <Users className="h-7 w-7 text-[#7A5A27]" /> Staff & Roles Management
          </h1>
          <p className="text-sm text-[#52645D] mt-1">
            Provision verified staff accounts, edit roles, and manage cross-department permissions across Tule Resort.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchUsers()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#163D32] bg-white border border-[#163D32]/20 rounded-xl shadow-xs hover:bg-[#EDE8DC] transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[#163D32]/15 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645D]">Total Accounts</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#163D32]">{metrics.total}</p>
        </div>
        <div className="rounded-2xl border border-[#C5A46D]/40 bg-[#FFFDF8] p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#7A5A27]">Admins &amp; Managers</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#163D32]">{metrics.adminManagers}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">Department Staff</p>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-900">{metrics.deptStaff}</p>
        </div>
        <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-sky-900">Extra Dept Grants</p>
          <p className="mt-1 font-display text-2xl font-bold text-sky-900">{metrics.extraGrants}</p>
        </div>
      </div>

      {/* Notifications */}
      {errorMsg && (
        <div role="alert" className="p-4 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-between gap-3 text-red-900 text-sm font-medium">
          <span className="flex items-center gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="rounded-lg p-1 text-red-700 hover:bg-red-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
      {successMsg && (
        <div role="status" className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3 text-emerald-950 text-sm font-medium">
          <span className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-[#163D32]" />
            <span>{successMsg}</span>
          </span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            aria-label="Dismiss notification"
            className="rounded-lg p-1 text-emerald-800 hover:bg-emerald-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Create Staff Form Card */}
      <div className="bg-white rounded-2xl border border-[#163D32]/15 shadow-sm p-6 sm:p-7">
        <h2 className="text-base font-bold text-[#163D32] mb-4 flex items-center gap-2">
          <UserPlus className="h-5 w-5 text-[#7A5A27]" /> Provision New Staff Member
        </h2>

        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label htmlFor="admin-staff-email" className="block text-xs font-bold uppercase tracking-wider text-[#52645D] mb-1.5">
              Email Address *
            </label>
            <input
              id="admin-staff-email"
              type="email"
              required
              placeholder="e.g. staff.member@tuleresort.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F5F0E6]/50 border border-[#163D32]/20 rounded-xl focus:border-[#163D32] focus:ring-2 focus:ring-[#163D32]/15 outline-none transition-all text-[#26312D]"
            />
          </div>

          <div>
            <label htmlFor="admin-staff-password" className="block text-xs font-bold uppercase tracking-wider text-[#52645D] mb-1.5">
              Temporary Password *
            </label>
            <input
              id="admin-staff-password"
              type="password"
              required
              placeholder="Minimum 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F5F0E6]/50 border border-[#163D32]/20 rounded-xl focus:border-[#163D32] focus:ring-2 focus:ring-[#163D32]/15 outline-none transition-all text-[#26312D]"
            />
          </div>

          <div>
            <label htmlFor="admin-staff-fullname" className="block text-xs font-bold uppercase tracking-wider text-[#52645D] mb-1.5">
              Full Name
            </label>
            <input
              id="admin-staff-fullname"
              type="text"
              placeholder="e.g. Abebe Bikila"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F5F0E6]/50 border border-[#163D32]/20 rounded-xl focus:border-[#163D32] focus:ring-2 focus:ring-[#163D32]/15 outline-none transition-all text-[#26312D]"
            />
          </div>

          <div>
            <label htmlFor="admin-staff-role" className="block text-xs font-bold uppercase tracking-wider text-[#52645D] mb-1.5 flex items-center gap-1">
              <Shield className="h-3.5 w-3.5 text-[#163D32]" /> Role *
            </label>
            <select
              id="admin-staff-role"
              required
              value={roleId}
              onChange={(e) => setRoleId(e.target.value ? Number(e.target.value) : '')}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F5F0E6]/50 border border-[#163D32]/20 rounded-xl focus:border-[#163D32] focus:ring-2 focus:ring-[#163D32]/15 outline-none transition-all text-[#26312D]"
            >
              <option value="">Select Role...</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="admin-staff-dept" className="block text-xs font-bold uppercase tracking-wider text-[#52645D] mb-1.5 flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5 text-[#163D32]" /> Primary Department
            </label>
            <select
              id="admin-staff-dept"
              value={deptId}
              onChange={(e) => setDeptId(e.target.value ? Number(e.target.value) : '')}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F5F0E6]/50 border border-[#163D32]/20 rounded-xl focus:border-[#163D32] focus:ring-2 focus:ring-[#163D32]/15 outline-none transition-all text-[#26312D]"
            >
              <option value="">Select Department (Optional)...</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold text-[#F5F0E6] bg-[#163D32] hover:bg-[#0F2D24] rounded-xl shadow-md transition-all disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4 text-[#C5A46D]" />}
              Create Staff Account
            </button>
          </div>
        </form>
      </div>

      {/* Department Access Controller */}
      <div className="bg-white border border-[#163D32]/15 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F5F0E6] text-[#163D32]">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-[#163D32]">Department Access Manager</p>
            <p className="text-xs text-[#52645D]">
              Select a department below, then click Grant or Revoke on any user row.
            </p>
          </div>
        </div>

        <div className="w-full sm:w-72">
          <label htmlFor="admin-action-dept" className="sr-only">
            Choose department for access grant or revoke
          </label>
          <select
            id="admin-action-dept"
            value={actionDeptId}
            onChange={(e) => setActionDeptId(e.target.value ? Number(e.target.value) : '')}
            className="w-full px-3.5 py-2 text-sm bg-[#F5F0E6]/60 border border-[#163D32]/20 rounded-xl focus:border-[#163D32] focus:ring-2 focus:ring-[#163D32]/15 outline-none transition-all text-[#26312D]"
          >
            <option value="">Choose Department for Action...</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Staff Directory Table */}
      <div className="bg-white rounded-2xl border border-[#163D32]/15 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-[#163D32]/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <h2 className="text-base font-bold text-[#163D32] flex items-center gap-2">
            <Users className="h-4 w-4 text-[#7A5A27]" /> Active Staff Directory ({filteredUsers.length}
            {filteredUsers.length !== users.length ? ` of ${users.length}` : ''})
          </h2>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative w-full sm:w-64">
              <label htmlFor={searchInputId} className="sr-only">
                Search staff by name, email, role, or department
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
                placeholder="Search name, email, dept..."
                className="w-full rounded-xl border border-[#163D32]/20 bg-[#F5F0E6]/40 pl-9 pr-8 py-2 text-xs text-[#26312D] outline-none focus:border-[#163D32] focus:bg-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear staff search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#52645D] hover:text-[#163D32]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-[#163D32]/15 bg-[#F5F0E6]/50 p-1 text-xs font-bold">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'admin_manager', label: 'Admins & Mgrs' },
                  { id: 'staff', label: 'Staff' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRoleFilter(tab.id)}
                  className={`rounded-lg px-2.5 py-1 transition-colors whitespace-nowrap ${
                    roleFilter === tab.id
                      ? 'bg-[#163D32] text-[#F5F0E6]'
                      : 'text-[#52645D] hover:text-[#163D32]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-[#52645D] flex flex-col items-center justify-center gap-2">
            <Loader2 className="h-6 w-6 animate-spin text-[#163D32]" />
            <p className="text-xs font-medium">Loading staff accounts...</p>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-12 text-center text-[#52645D]">
            {users.length === 0
              ? 'No staff records found. Provision a staff member above.'
              : 'No staff members match your current search or role filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F5F0E6]/70 border-b border-[#163D32]/15 text-xs font-bold uppercase tracking-wider text-[#52645D]">
                <tr>
                  <th className="py-3 px-6">Staff Member</th>
                  <th className="py-3 px-6">Role</th>
                  <th className="py-3 px-6">Departments &amp; Extra Grants</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#163D32]/10">
                {filteredUsers.map((u) => {
                  const roleName = (u.role_id ? roleMap.get(u.role_id) : null) || 'Staff';
                  const deptIdVal = u.primary_department_id ?? u.department_id;
                  const deptName = deptIdVal ? deptMap.get(deptIdVal) : null;
                  const extraIds = (u.extra_department_ids ?? []).filter((id) => id !== deptIdVal);
                  const alreadyHasSelectedActionDept =
                    Boolean(actionDeptId) &&
                    (Number(actionDeptId) === deptIdVal || extraIds.includes(Number(actionDeptId)));

                  return (
                    <tr key={u.id} className="hover:bg-[#F5F0E6]/40 transition-colors">
                      <td className="py-4 px-6">
                        <div className="font-semibold text-[#26312D]">{u.full_name || 'Staff User'}</div>
                        <div className="text-xs text-[#52645D] font-mono mt-0.5">{u.email}</div>
                      </td>

                      <td className="py-4 px-6">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            roleName.toLowerCase() === 'admin'
                              ? 'bg-[#163D32] text-[#F5F0E6]'
                              : roleName.toLowerCase() === 'manager'
                              ? 'bg-[#C5A46D]/25 text-[#7A5A27]'
                              : 'bg-emerald-100 text-emerald-900'
                          }`}
                        >
                          {roleName.toUpperCase()}
                        </span>
                      </td>

                      <td className="py-4 px-6">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {deptName ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#163D32] bg-[#F5F0E6] px-2.5 py-1 rounded-lg border border-[#163D32]/15">
                              <Building2 className="h-3 w-3 text-[#7A5A27]" />
                              {deptName}
                            </span>
                          ) : (
                            <span className="text-xs text-[#52645D] italic">
                              {roleName.toLowerCase() === 'admin' || roleName.toLowerCase() === 'manager'
                                ? 'Resort-wide'
                                : 'No primary dept'}
                            </span>
                          )}

                          {extraIds.map((extraId) => {
                            const extraLabel = deptMap.get(extraId) || `Dept #${extraId}`;
                            return (
                              <span
                                key={extraId}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-900 bg-sky-50 px-2 py-0.5 rounded-lg border border-sky-200"
                              >
                                +{extraLabel}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingRevoke({
                                      userId: u.id,
                                      userLabel: u.full_name || u.email,
                                      departmentId: extraId,
                                      departmentName: extraLabel,
                                    })
                                  }
                                  aria-label={`Revoke ${extraLabel} from ${u.full_name || u.email}`}
                                  title={`Revoke ${extraLabel}`}
                                  className="rounded p-0.5 text-sky-700 hover:bg-sky-200 hover:text-sky-950"
                                >
                                  <X className="h-3 w-3" aria-hidden="true" />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      </td>

                      <td className="py-4 px-6 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          title="Edit name, role, and primary department"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#163D32] bg-white border border-[#163D32]/20 rounded-lg hover:bg-[#F5F0E6] transition-colors"
                        >
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          disabled={alreadyHasSelectedActionDept}
                          onClick={() => void handleGrant(u.id)}
                          title={
                            alreadyHasSelectedActionDept
                              ? 'User already has access to the selected department'
                              : 'Grant access to selected department'
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#163D32] bg-[#F5F0E6] border border-[#163D32]/20 rounded-lg hover:bg-[#EDE8DC] transition-colors disabled:opacity-40"
                        >
                          <PlusCircle className="h-3.5 w-3.5" /> Grant Dept
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetTarget({ userId: u.id, userEmail: u.email })}
                          title="Reset staff password"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#26312D] bg-white border border-[#163D32]/20 rounded-lg hover:bg-[#F5F0E6] transition-colors"
                        >
                          <KeyRound className="h-3.5 w-3.5" /> Reset Pwd
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Staff Modal */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2D24]/60 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !editSaving) setEditingUser(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={editModalTitleId}
            className="w-full max-w-md rounded-3xl border border-[#E6DFD1] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E6DFD1] pb-3">
              <div>
                <h3 id={editModalTitleId} className="font-display text-lg font-semibold text-[#163D32]">
                  Edit Staff Member
                </h3>
                <p className="text-xs font-mono text-[#52645D]">{editingUser.email}</p>
              </div>
              <button
                type="button"
                disabled={editSaving}
                onClick={() => setEditingUser(null)}
                aria-label="Close edit modal"
                className="rounded-lg p-1.5 text-[#52645D] hover:bg-[#F5F0E6] hover:text-[#163D32]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4">
              <div>
                <label htmlFor={editNameId} className="block text-xs font-bold uppercase tracking-wider text-[#52645D] mb-1">
                  Full Name
                </label>
                <input
                  id={editNameId}
                  type="text"
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  placeholder="Full name"
                  className="w-full rounded-xl border border-[#163D32]/20 bg-[#F5F0E6]/40 px-3.5 py-2.5 text-sm text-[#163D32] outline-none focus:border-[#163D32] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor={editRoleSelectId} className="block text-xs font-bold uppercase tracking-wider text-[#52645D] mb-1">
                  Role *
                </label>
                <select
                  id={editRoleSelectId}
                  required
                  value={editRoleId}
                  onChange={(e) => setEditRoleId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full rounded-xl border border-[#163D32]/20 bg-[#F5F0E6]/40 px-3.5 py-2.5 text-sm text-[#163D32] outline-none focus:border-[#163D32] focus:bg-white"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={editDeptSelectId} className="block text-xs font-bold uppercase tracking-wider text-[#52645D] mb-1">
                  Primary Department
                </label>
                <select
                  id={editDeptSelectId}
                  value={editDeptId}
                  onChange={(e) => setEditDeptId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full rounded-xl border border-[#163D32]/20 bg-[#F5F0E6]/40 px-3.5 py-2.5 text-sm text-[#163D32] outline-none focus:border-[#163D32] focus:bg-white"
                >
                  <option value="">None / Resort-wide</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={editSaving}
                  onClick={() => setEditingUser(null)}
                  className="rounded-xl border border-[#163D32]/20 px-4 py-2 text-xs font-bold text-[#52645D] hover:bg-[#F5F0E6]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="rounded-xl bg-[#163D32] hover:bg-[#0F2D24] px-5 py-2 text-xs font-bold text-[#F5F0E6] disabled:opacity-50"
                >
                  {editSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingRevoke)}
        title="Revoke Department Access?"
        description={
          pendingRevoke
            ? `Remove extra "${pendingRevoke.departmentName}" department permissions from ${pendingRevoke.userLabel}?`
            : ''
        }
        confirmLabel="Revoke Access"
        tone="danger"
        busy={revokeBusy}
        onCancel={() => {
          if (!revokeBusy) setPendingRevoke(null);
        }}
        onConfirm={() => {
          if (pendingRevoke) {
            void executeRevoke(
              pendingRevoke.userId,
              pendingRevoke.departmentId,
              pendingRevoke.departmentName
            );
          }
        }}
      />

      <PromptDialog
        open={Boolean(resetTarget)}
        title="Reset Staff Password"
        description={`Enter a new temporary password for ${resetTarget?.userEmail ?? 'this account'}.`}
        inputLabel="New Password"
        inputType="password"
        placeholder="Minimum 6 characters"
        confirmLabel="Update Password"
        minLength={6}
        busy={resetBusy}
        onSubmit={handleConfirmReset}
        onCancel={() => setResetTarget(null)}
      />
    </div>
  );
}
