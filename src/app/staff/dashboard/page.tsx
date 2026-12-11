'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BedDouble,
  Bell,
  Building2,
  CalendarDays,
  Camera,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Clock,
  DollarSign,
  Layers,
  Package,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  Waves,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { DashboardModule } from '@/lib/permissions';

interface OverviewProfile {
  id: string;
  fullName: string | null;
  email: string | null;
  role: string;
  departmentName: string | null;
  departmentNames?: string[];
  allowedModules: DashboardModule[];
}

interface RecentActivityItem {
  id: string;
  orderNumber: string;
  location: string;
  itemsText: string;
  timeAgo: string;
  status: string;
}

interface DiningOverview {
  canViewOrders: boolean;
  canViewTables: boolean;
  occupiedTables: number;
  totalTables: number;
  activeOrdersCount: number;
  todayOrdersCount: number;
  revenueToday: number;
  delayedOrdersCount: number;
  avgPrepMinutes: number | null;
  prepSampleCount: number;
  hourlySales: { hour: string; value: number }[];
  recentActivities: RecentActivityItem[];
}

interface OperationsOverview {
  serviceQueue: { activeCount: number; pendingCount: number } | null;
  reservations: {
    arrivingToday: number;
    departingToday: number;
    checkedInNow: number;
    unpaidPending: number;
  } | null;
  housekeeping: { openCount: number; urgentHighCount: number } | null;
  maintenance: { openCount: number; urgentHighCount: number } | null;
}

interface OverviewPayload {
  success: boolean;
  syncedAt: string;
  profile: OverviewProfile;
  dining: DiningOverview | null;
  operations: OperationsOverview;
}

interface NavCardDef {
  title: string;
  subtitle: string;
  href: string;
  module: DashboardModule;
  icon: LucideIcon;
  iconBg: string;
}

const QUICK_NAV_ITEMS: NavCardDef[] = [
  {
    title: 'Reservations',
    subtitle: 'Arrivals & stays',
    href: '/staff/dashboard/reservations',
    module: 'reservations',
    icon: CalendarDays,
    iconBg: 'bg-[#163D32]/10 text-[#163D32]',
  },
  {
    title: 'Receipts & Folio',
    subtitle: 'Checkouts & bills',
    href: '/staff/dashboard/receipts',
    module: 'receipts',
    icon: DollarSign,
    iconBg: 'bg-emerald-50 text-emerald-700',
  },
  {
    title: 'Service Queue',
    subtitle: 'Spa, pool & dining',
    href: '/staff/dashboard/queue',
    module: 'queue',
    icon: Bell,
    iconBg: 'bg-amber-50 text-amber-800',
  },
  {
    title: 'Live Orders',
    subtitle: 'Active tickets',
    href: '/staff/dashboard/orders',
    module: 'orders',
    icon: ClipboardList,
    iconBg: 'bg-emerald-50 text-emerald-700',
  },
  {
    title: 'Kitchen Display',
    subtitle: 'Station prep',
    href: '/staff/dashboard/kitchen',
    module: 'kitchen',
    icon: ChefHat,
    iconBg: 'bg-[#F5F0E6] text-[#7A5A27]',
  },
  {
    title: 'Tables Studio',
    subtitle: 'Floor & QR codes',
    href: '/staff/dashboard/tables',
    module: 'tables',
    icon: Layers,
    iconBg: 'bg-[#163D32]/10 text-[#163D32]',
  },
  {
    title: 'Housekeeping',
    subtitle: 'Cleaning & turnovers',
    href: '/staff/dashboard/housekeeping',
    module: 'housekeeping',
    icon: Sparkles,
    iconBg: 'bg-sky-50 text-sky-800',
  },
  {
    title: 'Maintenance',
    subtitle: 'Repairs & tickets',
    href: '/staff/dashboard/maintenance',
    module: 'maintenance',
    icon: Wrench,
    iconBg: 'bg-rose-50 text-rose-800',
  },
  {
    title: 'Menu CMS',
    subtitle: 'Dishes & rates',
    href: '/staff/dashboard/menu',
    module: 'menu',
    icon: Package,
    iconBg: 'bg-purple-50 text-purple-700',
  },
  {
    title: 'Rooms CMS',
    subtitle: 'Suites & pricing',
    href: '/staff/dashboard/rooms',
    module: 'rooms',
    icon: BedDouble,
    iconBg: 'bg-[#163D32]/10 text-[#163D32]',
  },
  {
    title: 'Services CMS',
    subtitle: 'Spa & wellness',
    href: '/staff/dashboard/services',
    module: 'spa',
    icon: Waves,
    iconBg: 'bg-teal-50 text-teal-800',
  },
  {
    title: 'Gallery CMS',
    subtitle: 'Resort photos',
    href: '/staff/dashboard/gallery',
    module: 'gallery',
    icon: Camera,
    iconBg: 'bg-[#F5F0E6] text-[#7A5A27]',
  },
];

const QUICK_ACTION_ITEMS: Array<{
  label: string;
  href: string;
  module: DashboardModule | 'public_order';
  icon: LucideIcon;
}> = [
    { label: 'New Order', href: '/guest/order', module: 'public_order', icon: ClipboardList },
    { label: 'View Tables', href: '/staff/dashboard/tables', module: 'tables', icon: Layers },
    { label: 'Reservations', href: '/staff/dashboard/reservations', module: 'reservations', icon: CalendarDays },
    { label: 'Folio & Reports', href: '/staff/dashboard/receipts', module: 'receipts', icon: BarChart3 },
    { label: 'Menu CMS', href: '/staff/dashboard/menu', module: 'menu', icon: Package },
    { label: 'Staff Team', href: '/admin/staff', module: 'staff_management', icon: Users },
    { label: 'Settings', href: '/staff/dashboard/settings', module: 'settings', icon: Settings },
  ];

const DEFAULT_HOURLY_SALES = [
  { hour: '8 AM', value: 0 },
  { hour: '10 AM', value: 0 },
  { hour: '12 PM', value: 0 },
  { hour: '2 PM', value: 0 },
  { hour: '4 PM', value: 0 },
  { hour: '6 PM', value: 0 },
  { hour: '8 PM', value: 0 },
  { hour: '10 PM', value: 0 },
];

const emptySubscribe = () => () => { };

function getGreetingSnapshot(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 18) return 'Good Afternoon';
  return 'Good Evening';
}

function getDateSnapshot(): string {
  return new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function StaffDashboardPage() {
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  const greeting = useSyncExternalStore(emptySubscribe, getGreetingSnapshot, () => 'Welcome');
  const currentDateFormatted = useSyncExternalStore(emptySubscribe, getDateSnapshot, () => 'Today');

  const fetchOverview = useCallback(async (silent = false) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (!silent) setRefreshing(true);

    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;

      const res = await fetch('/api/staff/overview', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const json = await res.json();

      if (!mountedRef.current) return;

      if (res.ok && json.success) {
        setOverview(json as OverviewPayload);
        setErrorMsg(null);
      } else if (!silent) {
        setErrorMsg(json.error || 'Could not load dashboard metrics.');
      }
    } catch {
      if (mountedRef.current && !silent) {
        setErrorMsg('Network error loading dashboard overview.');
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void Promise.resolve().then(() => fetchOverview(false));

    const pollInterval = setInterval(() => {
      void fetchOverview(true);
    }, 30000);

    const channel = supabase
      .channel('dashboard_overview_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        void fetchOverview(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'service_requests' }, () => {
        void fetchOverview(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_tasks' }, () => {
        void fetchOverview(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'maintenance_requests' }, () => {
        void fetchOverview(true);
      })
      .subscribe();

    return () => {
      mountedRef.current = false;
      clearInterval(pollInterval);
      supabase.removeChannel(channel);
    };
  }, [fetchOverview]);

  const profile = overview?.profile ?? null;
  const dining = overview?.dining ?? null;
  const ops = overview?.operations;
  const allowedModules = useMemo(() => profile?.allowedModules ?? [], [profile]);

  const visibleNavCards = useMemo(
    () =>
      QUICK_NAV_ITEMS.filter(
        (item) => allowedModules.length === 0 || allowedModules.includes(item.module)
      ).slice(0, 8),
    [allowedModules]
  );

  const visibleQuickActions = useMemo(
    () =>
      QUICK_ACTION_ITEMS.filter(
        (item) =>
          item.module === 'public_order'
            ? allowedModules.length === 0 || allowedModules.includes('orders')
            : allowedModules.length === 0 || allowedModules.includes(item.module)
      ).slice(0, 6),
    [allowedModules]
  );

  const occupiedTables = dining?.occupiedTables ?? 0;
  const totalTables = dining?.totalTables ?? 0;
  const occupancyPercent = totalTables > 0 ? Math.round((occupiedTables / totalTables) * 100) : 0;
  const hourlySales = dining?.hourlySales ?? DEFAULT_HOURLY_SALES;
  const revenueToday = dining?.revenueToday ?? 0;
  const delayedOrdersCount = dining?.delayedOrdersCount ?? 0;
  const avgPrepMinutes = dining?.avgPrepMinutes ?? null;
  const prepSampleCount = dining?.prepSampleCount ?? 0;
  const activeOrdersCount = dining?.activeOrdersCount ?? 0;
  const recentActivities = dining?.recentActivities ?? [];
  const maxSale = Math.max(1, ...hourlySales.map((h) => h.value));

  const displayName =
    profile?.fullName?.trim().split(' ')[0] ||
    (profile?.role && ['admin', 'manager'].includes(profile.role.toLowerCase())
      ? 'Manager'
      : profile?.departmentName || 'Team Member');

  const hasOpsPulse = Boolean(
    ops?.reservations || ops?.serviceQueue || ops?.housekeeping || ops?.maintenance
  );

  return (
    <div className="space-y-6">
      {/* ─── 1. HERO BANNER ─── */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#163D32] via-[#0F2D24] to-[#0A1F18] text-[#F5F0E6] p-6 sm:p-8 shadow-lg border border-[#C5A46D]/25">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-75"
          style={{
            background:
              'radial-gradient(circle at 88% 18%, rgba(197, 164, 109, 0.24), transparent 52%), radial-gradient(circle at 12% 85%, rgba(197, 164, 109, 0.12), transparent 45%)',
          }}
        />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="max-w-2xl space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#C5A46D]/40 bg-[#C5A46D]/15 px-3 py-1 text-xs font-semibold text-[#E8D5AF]">
                <Clock className="h-3.5 w-3.5 text-[#C5A46D]" aria-hidden="true" />
                <span>{currentDateFormatted || 'Today'}</span>
              </span>
              {profile?.role && (
                <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-bold uppercase text-[#F5F0E6]">
                  <ShieldCheck className="h-3 w-3 text-[#C5A46D]" aria-hidden="true" />
                  {profile.role}
                </span>
              )}
              {profile?.departmentName && (
                <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-[#E8D5AF]">
                  <Building2 className="h-3 w-3 text-[#C5A46D]" aria-hidden="true" />
                  {profile.departmentName}
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F5F0E6]">
              {greeting}, <span className="text-[#E8D5AF]">{displayName}</span>
            </h1>
            <p className="text-xs sm:text-sm text-[#E6DFD1]/90">
              Monitor live dining activity, guest stays, service queue tickets, and resort facility
              operations across Tule Resort.
            </p>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-end">
            {overview?.syncedAt && (
              <span className="text-[11px] font-semibold text-[#E6DFD1]/75">
                Synced{' '}
                {new Date(overview.syncedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
            <button
              type="button"
              onClick={() => void fetchOverview(false)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#C5A46D]/40 bg-white/10 hover:bg-white/20 px-3.5 py-2 text-xs font-bold text-[#F5F0E6] transition-colors disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#C5A46D] ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void fetchOverview(false)}
            className="rounded-lg border border-red-200 bg-white px-3 py-1 font-bold text-red-800 hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      )}

      {/* ─── 2. DINING & TABLE KPIs (Scoped by RBAC) ─── */}
      {dining && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5 sm:gap-4">
          {dining.canViewTables && (
            <div className="rounded-2xl bg-white p-4 sm:p-5 shadow-xs border border-[#E6DFD1] flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <div className="h-9 w-9 rounded-xl bg-[#163D32]/10 text-[#163D32] flex items-center justify-center">
                  <Layers className="h-5 w-5" aria-hidden="true" />
                </div>
                <span className="text-[11px] font-bold text-[#7A5A27] uppercase tracking-wider">
                  Occupancy
                </span>
              </div>
              <div className="mt-3">
                <p className="text-xs font-semibold text-[#52645D]">Occupied Tables</p>
                <p className="text-2xl font-bold text-[#163D32] mt-0.5">
                  {occupiedTables}{' '}
                  <span className="text-sm font-semibold text-[#52645D]">/ {totalTables}</span>
                </p>
              </div>
              <div className="mt-3 space-y-1">
                <div className="h-1.5 w-full bg-[#F5F0E6] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#163D32] to-[#C5A46D] rounded-full transition-[width] duration-500"
                    style={{ width: `${occupancyPercent}%` }}
                  />
                </div>
                <p className="text-[11px] font-semibold text-[#52645D]">
                  {totalTables > 0 ? `${occupancyPercent}% occupied` : 'No active tables'}
                </p>
              </div>
            </div>
          )}

          {dining.canViewOrders && (
            <>
              <div className="rounded-2xl bg-white p-4 sm:p-5 shadow-xs border border-[#E6DFD1] flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <div className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                    <ClipboardList className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-900">
                    Live
                  </span>
                </div>
                <div className="mt-3">
                  <p className="text-xs font-semibold text-[#52645D]">Active Orders</p>
                  <p className="text-2xl font-bold text-[#163D32] mt-0.5">{activeOrdersCount}</p>
                </div>
                <p className="mt-3 text-[11px] font-semibold text-[#52645D]">
                  {activeOrdersCount === 0 ? 'Queue clear' : 'In active preparation'}
                </p>
              </div>

              <div className="rounded-2xl bg-white p-4 sm:p-5 shadow-xs border border-[#E6DFD1] flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <div className="h-9 w-9 rounded-xl bg-[#163D32]/10 text-[#163D32] flex items-center justify-center">
                    <Clock className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="flex items-center gap-0.5 text-[11px] font-bold text-emerald-700">
                    <TrendingDown className="h-3 w-3" aria-hidden="true" />{' '}
                    {avgPrepMinutes !== null ? 'Measured' : 'Live'}
                  </span>
                </div>
                <div className="mt-3">
                  <p className="text-xs font-semibold text-[#52645D]">Avg. Prep Time</p>
                  <p className="text-2xl font-bold text-[#163D32] mt-0.5">
                    {avgPrepMinutes !== null ? `${avgPrepMinutes} min` : 'Unavailable'}
                  </p>
                </div>
                <p className="mt-3 text-[11px] font-semibold text-[#52645D]">
                  {avgPrepMinutes !== null
                    ? `Across ${prepSampleCount} fulfilled order${prepSampleCount > 1 ? 's' : ''}`
                    : 'Awaiting completed tickets'}
                </p>
              </div>

              <div className="rounded-2xl bg-white p-4 sm:p-5 shadow-xs border border-[#E6DFD1] flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <div className="h-9 w-9 rounded-xl bg-[#F5F0E6] text-[#7A5A27] border border-[#E6DFD1] flex items-center justify-center">
                    <DollarSign className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="flex items-center gap-0.5 text-[11px] font-bold text-[#7A5A27]">
                    <TrendingUp className="h-3 w-3" aria-hidden="true" /> ETB
                  </span>
                </div>
                <div className="mt-3">
                  <p className="text-xs font-semibold text-[#52645D]">Today&apos;s Dining Volume</p>
                  <p className="text-2xl font-bold text-[#163D32] mt-0.5">
                    {revenueToday.toLocaleString()}{' '}
                    <span className="text-xs font-bold text-[#52645D]">ETB</span>
                  </p>
                </div>
                <p className="mt-3 text-[11px] font-semibold text-[#52645D]">
                  {dining.todayOrdersCount} non-cancelled order{dining.todayOrdersCount === 1 ? '' : 's'}
                </p>
              </div>

              <div className="rounded-2xl bg-white p-4 sm:p-5 shadow-xs border border-[#E6DFD1] col-span-2 lg:col-span-1 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <div className="h-9 w-9 rounded-xl bg-red-50 text-red-700 flex items-center justify-center">
                    <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${delayedOrdersCount > 0
                        ? 'bg-red-100 text-red-800'
                        : 'bg-emerald-100 text-emerald-900'
                      }`}
                  >
                    {delayedOrdersCount > 0 ? 'Alert' : 'Normal'}
                  </span>
                </div>
                <div className="mt-3">
                  <p className="text-xs font-semibold text-[#52645D]">Delayed Orders (&gt;35m)</p>
                  <p
                    className={`text-2xl font-bold mt-0.5 ${delayedOrdersCount > 0 ? 'text-red-700' : 'text-[#163D32]'
                      }`}
                  >
                    {delayedOrdersCount}
                  </p>
                </div>
                <p className="mt-3 text-[11px] font-semibold text-[#52645D]">
                  {delayedOrdersCount > 0 ? 'Needs kitchen attention' : 'No delayed orders'}
                </p>
              </div>
            </>
          )}
        </div>
      )}

      {/* ─── 3. RESORT OPERATIONS PULSE (Front Desk, Queue, Housekeeping, Maintenance) ─── */}
      {hasOpsPulse && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
          {ops?.reservations && (
            <Link
              href="/staff/dashboard/reservations"
              className="rounded-2xl bg-white p-4 border border-[#E6DFD1] shadow-xs hover:border-[#C5A46D] transition-colors flex flex-col justify-between"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#163D32] flex items-center gap-1.5">
                  <CalendarDays className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
                  Front Desk &amp; Stays
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[#C5A46D]" aria-hidden="true" />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-[#F5F0E6]/60 p-2">
                  <p className="text-[10px] text-[#52645D] font-semibold">Arriving Today</p>
                  <p className="font-bold text-base text-[#163D32]">{ops.reservations.arrivingToday}</p>
                </div>
                <div className="rounded-xl bg-[#F5F0E6]/60 p-2">
                  <p className="text-[10px] text-[#52645D] font-semibold">Departing Today</p>
                  <p className="font-bold text-base text-[#163D32]">{ops.reservations.departingToday}</p>
                </div>
              </div>
              <p className="mt-2.5 text-[11px] font-semibold text-[#52645D]">
                {ops.reservations.checkedInNow} checked in · {ops.reservations.unpaidPending} payment pending
              </p>
            </Link>
          )}

          {ops?.serviceQueue && (
            <Link
              href="/staff/dashboard/queue"
              className="rounded-2xl bg-white p-4 border border-[#E6DFD1] shadow-xs hover:border-[#C5A46D] transition-colors flex flex-col justify-between"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#163D32] flex items-center gap-1.5">
                  <Bell className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
                  Service Requests
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[#C5A46D]" aria-hidden="true" />
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <p className="text-2xl font-bold text-[#163D32]">{ops.serviceQueue.activeCount}</p>
                <span className="text-xs font-semibold text-[#52645D]">active requests</span>
              </div>
              <p className="mt-2.5 text-[11px] font-semibold text-[#52645D]">
                {ops.serviceQueue.pendingCount > 0
                  ? `${ops.serviceQueue.pendingCount} waiting acceptance`
                  : 'All active requests acknowledged'}
              </p>
            </Link>
          )}

          {ops?.housekeeping && (
            <Link
              href="/staff/dashboard/housekeeping"
              className="rounded-2xl bg-white p-4 border border-[#E6DFD1] shadow-xs hover:border-[#C5A46D] transition-colors flex flex-col justify-between"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#163D32] flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
                  Housekeeping Queue
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[#C5A46D]" aria-hidden="true" />
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <p className="text-2xl font-bold text-[#163D32]">{ops.housekeeping.openCount}</p>
                <span className="text-xs font-semibold text-[#52645D]">open cleaning tasks</span>
              </div>
              <p className="mt-2.5 text-[11px] font-semibold text-[#52645D]">
                {ops.housekeeping.urgentHighCount > 0
                  ? `${ops.housekeeping.urgentHighCount} urgent or high priority`
                  : 'Normal turnover queue'}
              </p>
            </Link>
          )}

          {ops?.maintenance && (
            <Link
              href="/staff/dashboard/maintenance"
              className="rounded-2xl bg-white p-4 border border-[#E6DFD1] shadow-xs hover:border-[#C5A46D] transition-colors flex flex-col justify-between"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#163D32] flex items-center gap-1.5">
                  <Wrench className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
                  Maintenance Dispatch
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[#C5A46D]" aria-hidden="true" />
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <p className="text-2xl font-bold text-[#163D32]">{ops.maintenance.openCount}</p>
                <span className="text-xs font-semibold text-[#52645D]">open work orders</span>
              </div>
              <p className="mt-2.5 text-[11px] font-semibold text-[#52645D]">
                {ops.maintenance.urgentHighCount > 0
                  ? `${ops.maintenance.urgentHighCount} urgent / high priority`
                  : 'All engineering SLAs on track'}
              </p>
            </Link>
          )}
        </div>
      )}

      {/* ─── 4. MAIN DASHBOARD CONTENT GRID ─── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 Cols on lg) */}
        <div className="lg:col-span-2 space-y-6">
          {/* Today's Dining Sales Overview Chart */}
          {dining?.canViewOrders && (
            <>
              <div className="rounded-3xl bg-white p-6 shadow-xs border border-[#E6DFD1]">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-[#163D32]">
                      Today&apos;s Dining Volume
                    </h2>
                    <p className="text-xs text-[#52645D]">
                      Hourly guest dining &amp; room-service order volume (Hawassa time)
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E6DFD1] bg-[#F5F0E6] px-3 py-1.5 text-xs font-bold text-[#163D32]">
                    Today
                  </div>
                </div>

                <div className="h-52 flex items-end gap-2 sm:gap-3 pt-6 border-b border-[#E6DFD1]">
                  {loading ? (
                    <div className="w-full h-full flex items-center justify-center text-xs text-[#52645D]">
                      Loading dining volume...
                    </div>
                  ) : revenueToday === 0 ? (
                    <div className="w-full h-full flex flex-col items-center justify-center text-center text-[#52645D]">
                      <BarChart3 className="h-8 w-8 text-[#C5A46D] mb-1" aria-hidden="true" />
                      <p className="text-xs font-bold text-[#163D32]">No Sales Recorded Today</p>
                      <p className="text-[11px] text-[#52645D]">
                        Volume bars will appear here as orders are placed
                      </p>
                    </div>
                  ) : (
                    hourlySales.map((item, idx) => {
                      const heightPercent = Math.max(8, Math.round((item.value / maxSale) * 100));
                      return (
                        <div
                          key={idx}
                          className="flex-1 flex flex-col items-center gap-2 h-full justify-end group"
                        >
                          <div
                            className="w-full rounded-t-lg bg-gradient-to-t from-[#163D32] to-[#C5A46D] transition-transform duration-300 group-hover:scale-y-105 origin-bottom relative"
                            style={{ height: `${heightPercent}%` }}
                          >
                            <div className="absolute -top-7 left-1/2 -translate-x-1/2 hidden group-hover:flex rounded bg-[#0F2D24] px-2 py-0.5 text-[10px] font-bold text-[#F5F0E6] shadow-md pointer-events-none whitespace-nowrap z-10">
                              {item.value.toLocaleString()} ETB
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-[#52645D] truncate max-w-full">
                            {item.hour}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Operations Insight Alert Box */}
              <div className="rounded-3xl bg-gradient-to-br from-[#F5F0E6] via-white to-[#EDE6D8]/70 p-6 shadow-xs border border-[#E6DFD1]">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#7A5A27]">
                  <Sparkles className="h-4 w-4 text-[#C5A46D]" aria-hidden="true" />
                  Operations Status
                </div>
                <div className="mt-2">
                  <h3 className="font-display text-lg font-semibold text-[#163D32]">
                    {delayedOrdersCount > 0
                      ? 'Kitchen attention recommended'
                      : 'Dining floor running smoothly'}
                  </h3>
                  <p className="text-xs text-[#52645D] mt-1">
                    {delayedOrdersCount > 0
                      ? `${delayedOrdersCount} orders waiting longer than usual. Please review kitchen line dispatch.`
                      : 'All kitchen lines, dining tables, and room service delivery are operating within standard turnaround times.'}
                  </p>
                </div>
                <div className="mt-4 flex flex-wrap gap-3">
                  {(allowedModules.length === 0 || allowedModules.includes('kitchen')) && (
                    <Link
                      href="/staff/dashboard/kitchen"
                      className="inline-flex items-center gap-2 rounded-xl bg-[#163D32] hover:bg-[#0F2D24] border border-[#C5A46D]/30 px-5 py-2.5 text-xs font-bold text-[#F5F0E6] shadow-xs transition-colors"
                    >
                      Kitchen Queue <ArrowRight className="h-3.5 w-3.5 text-[#C5A46D]" aria-hidden="true" />
                    </Link>
                  )}
                  {(allowedModules.length === 0 || allowedModules.includes('tables')) && (
                    <Link
                      href="/staff/dashboard/tables"
                      className="inline-flex items-center gap-2 rounded-xl border border-[#D5CCB9] bg-white px-4 py-2.5 text-xs font-bold text-[#163D32] hover:bg-[#F5F0E6] transition-colors"
                    >
                      Table Map
                    </Link>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Role-Filtered Quick Overview Navigation Cards */}
          <div className="space-y-3">
            <h2 className="font-display text-base font-semibold text-[#163D32]">
              Your Workspace Modules
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {visibleNavCards.map((card) => {
                const Icon = card.icon;
                return (
                  <Link
                    key={card.href}
                    href={card.href}
                    className="p-3.5 rounded-2xl bg-white border border-[#E6DFD1] shadow-xs hover:border-[#C5A46D] transition-colors group flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${card.iconBg}`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#163D32] truncate">{card.title}</p>
                        <p className="text-[11px] text-[#52645D] truncate">{card.subtitle}</p>
                      </div>
                    </div>
                    <ArrowRight
                      className="h-3.5 w-3.5 text-[#C5A46D] group-hover:text-[#163D32] transition-colors shrink-0"
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column (1 Col on lg) */}
        <div className="space-y-6">
          {/* Role-Filtered Quick Actions Panel */}
          {visibleQuickActions.length > 0 && (
            <div className="rounded-3xl bg-white p-6 shadow-xs border border-[#E6DFD1]">
              <h2 className="font-display text-base font-semibold text-[#163D32] mb-4">
                Quick Actions
              </h2>
              <div className="grid grid-cols-3 gap-2.5">
                {visibleQuickActions.map((act) => {
                  const Icon = act.icon;
                  return (
                    <Link
                      key={act.href}
                      href={act.href}
                      className="p-3 rounded-2xl bg-[#F5F0E6]/60 hover:bg-[#F5F0E6] border border-[#E6DFD1] hover:border-[#C5A46D] transition-colors text-center flex flex-col items-center gap-1.5"
                    >
                      <div
                        className={`h-8 w-8 rounded-xl flex items-center justify-center ${act.module === 'public_order'
                            ? 'bg-[#163D32] text-[#C5A46D] font-bold text-base'
                            : 'bg-[#163D32]/10 text-[#163D32]'
                          }`}
                      >
                        {act.module === 'public_order' ? '+' : <Icon className="h-4 w-4" aria-hidden="true" />}
                      </div>
                      <span className="text-[11px] font-bold text-[#163D32]">{act.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}

          {/* Recent Dining Activity Feed (Scoped to authorized order viewers) */}
          {dining?.canViewOrders && (
            <div className="rounded-3xl bg-white p-6 shadow-xs border border-[#E6DFD1]">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-semibold text-[#163D32]">
                  Recent Activity
                </h2>
                <Link
                  href="/staff/dashboard/orders"
                  className="text-xs font-bold text-[#7A5A27] hover:text-[#163D32] hover:underline flex items-center gap-1"
                >
                  View All <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>

              {loading ? (
                <p className="py-6 text-center text-xs text-[#52645D]">Loading recent activity...</p>
              ) : recentActivities.length === 0 ? (
                <div className="p-6 text-center text-[#52645D] space-y-1">
                  <CheckCircle2
                    className="h-6 w-6 mx-auto text-[#7A5A27] mb-2"
                    aria-hidden="true"
                  />
                  <p className="text-xs font-bold text-[#163D32]">No Orders Logged Yet</p>
                  <p className="text-[11px] text-[#52645D]">
                    New table scans and orders will appear here live
                  </p>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {recentActivities.map((act) => (
                    <div
                      key={act.id}
                      className="flex items-start gap-3 p-2 rounded-xl hover:bg-[#F5F0E6]/60 transition-colors"
                    >
                      <div className="h-8 w-8 rounded-xl bg-[#163D32]/10 text-[#163D32] flex items-center justify-center shrink-0">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-[#163D32]">
                          Order {act.orderNumber}{' '}
                          <span className="ml-1 rounded-full bg-[#F5F0E6] border border-[#E6DFD1] px-2 py-0.5 text-[10px] font-bold text-[#7A5A27]">
                            {act.status}
                          </span>
                        </p>
                        <p className="text-[11px] text-[#52645D]">
                          {act.location} • {act.itemsText}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold text-[#52645D] shrink-0">
                        {act.timeAgo}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
