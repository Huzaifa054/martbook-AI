import React, { useMemo, useState } from 'react';
import { useOutletContext, Link } from 'react-router-dom';
import {
  CalendarCheck,
  Users,
  Clock,
  DollarSign,
  Check,
  X,
  Search,
  Bot,
  Sparkles,
  Copy,
  ArrowUpRight,
  CalendarDays,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  formatCurrency,
  formatDateReadable,
  formatTime12h,
  getLocalISODate,
} from '../../utils/bookingUtils';
import salonConcierge from '../../assets/salon-concierge.jpg';

const STATUS_BADGE = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmed: 'bg-[#faf0e6] text-[#9a4e2b] border-[#e6cdb5]',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelled: 'bg-[#f3ece1] text-[#8c7e73] border-[#e6ddd0] line-through',
};

export default function DashboardOverview() {
  const {
    currentBusiness,
    tenantAppointments,
    tenantCustomers,
    tenantServices,
    updateAppointmentStatus,
  } = useAuth();
  const { showToast } = useToast();
  const { openUpgradeModal } = useOutletContext();

  const [filter, setFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const todayISO = getLocalISODate();

  const enrichedAppointments = useMemo(() => {
    const serviceMap = Object.fromEntries(tenantServices.map((s) => [s.id, s]));
    const customerMap = Object.fromEntries(tenantCustomers.map((c) => [c.id, c]));

    return tenantAppointments
      .map((appt) => ({
        ...appt,
        service: serviceMap[appt.service_id],
        customer: customerMap[appt.customer_id],
      }))
      .sort((a, b) => {
        if (a.appointment_date !== b.appointment_date) {
          return a.appointment_date.localeCompare(b.appointment_date);
        }
        return a.start_time.localeCompare(b.start_time);
      });
  }, [tenantAppointments, tenantServices, tenantCustomers]);

  const metrics = useMemo(() => {
    const todaysAppts = enrichedAppointments.filter(
      (a) => a.appointment_date === todayISO && a.status !== 'cancelled'
    );
    const upcomingAppts = enrichedAppointments.filter(
      (a) => a.appointment_date >= todayISO && ['pending', 'confirmed'].includes(a.status)
    );
    const estimatedRevenue = enrichedAppointments
      .filter((a) => a.status !== 'cancelled')
      .reduce((sum, a) => sum + Number(a.service?.price || 0), 0);

    return {
      todayCount: todaysAppts.length,
      totalCustomers: tenantCustomers.length,
      upcomingCount: upcomingAppts.length,
      estimatedRevenue,
    };
  }, [enrichedAppointments, tenantCustomers.length, todayISO]);

  const filteredAppointments = useMemo(() => {
    return enrichedAppointments.filter((appt) => {
      if (filter === 'today' && appt.appointment_date !== todayISO) return false;
      if (filter === 'upcoming' && appt.appointment_date < todayISO) return false;
      if (['pending', 'confirmed', 'completed', 'cancelled'].includes(filter) && appt.status !== filter) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const nameMatch = appt.customer?.full_name?.toLowerCase().includes(q);
        const srvMatch = appt.service?.name?.toLowerCase().includes(q);
        const idMatch = appt.id.toLowerCase().includes(q);
        return nameMatch || srvMatch || idMatch;
      }
      return true;
    });
  }, [enrichedAppointments, filter, searchQuery, todayISO]);

  const handleStatusChange = async (id, displayId, status, customerEmail) => {
    const res = await updateAppointmentStatus(id, status);
    if (res?.error) {
      showToast({
        title: 'Status update failed',
        description: res.error,
        variant: 'error',
      });
      return;
    }
    const emailNotice = res?.emailSent
      ? status === 'confirmed'
        ? ` Approval email dispatched to ${customerEmail || 'customer'}.`
        : status === 'cancelled'
        ? ` Cancellation notice sent to ${customerEmail || 'customer'}.`
        : ''
      : ' Updated in PostgreSQL.';
    showToast({
      title: status === 'confirmed' ? 'Appointment Approved' : `Appointment ${status}`,
      description: `Booking #${displayId} marked as ${status}.${emailNotice}`,
      variant: status === 'cancelled' ? 'info' : 'success',
    });
  };

  const handleCopySlug = async () => {
    if (!currentBusiness) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/book/${currentBusiness.slug}`);
      showToast({
        title: 'Public URL copied',
        description: `/book/${currentBusiness.slug} ready to share with clients.`,
        variant: 'success',
      });
    } catch {
      // ignore
    }
  };

  const kpis = [
    {
      label: "Today's Appointments",
      value: metrics.todayCount,
      sub: 'Active non-cancelled today',
      icon: CalendarCheck,
      tone: 'bg-[#faf0e6] text-[#9a4e2b]',
    },
    {
      label: 'Total Customers',
      value: metrics.totalCustomers,
      sub: 'Unique profiles in CRM',
      icon: Users,
      tone: 'bg-[#f5ebd9] text-[#8a5a19]',
    },
    {
      label: 'Upcoming Bookings',
      value: metrics.upcomingCount,
      sub: 'Pending & confirmed queue',
      icon: Clock,
      tone: 'bg-amber-50 text-amber-700',
    },
    {
      label: 'Estimated Revenue',
      value: formatCurrency(metrics.estimatedRevenue),
      sub: 'Confirmed & completed value',
      icon: DollarSign,
      tone: 'bg-emerald-50 text-emerald-700',
    },
  ];

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#181310]">
            Dashboard Overview
          </h1>
          <p className="text-sm text-[#62564d] mt-0.5">
            Real-time agenda and booking metrics for{' '}
            <span className="font-semibold text-[#181310]">
              {currentBusiness?.business_name}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleCopySlug}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#e6ddd0] hover:border-[#b8643c] text-xs font-semibold text-[#3d332c] shadow-2xs transition-all cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 text-[#b8643c]" />
            Copy Booking Link
          </button>
          {currentBusiness && (
            <Link
              to={`/book/${currentBusiness.slug}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#b8643c] hover:bg-[#9a4e2b] text-white text-xs font-semibold shadow-sm shadow-[#b8643c]/20 transition-all"
            >
              Book as Customer
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="bg-white rounded-2xl border border-[#e6ddd0] p-5 shadow-2xs hover:shadow-md transition-shadow"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#62564d]">{kpi.label}</span>
                <div className={`w-9 h-9 rounded-xl ${kpi.tone} flex items-center justify-center`}>
                  <Icon className="w-4.5 h-4.5" />
                </div>
              </div>
              <p className="text-2xl sm:text-3xl font-display font-extrabold text-[#181310] mt-2.5">
                {kpi.value}
              </p>
              <p className="text-[11px] text-[#7a6d62] mt-1">{kpi.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Agenda + Side Widgets */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Chronological Agenda */}
        <div className="xl:col-span-8 bg-white rounded-2xl border border-[#e6ddd0] shadow-2xs overflow-hidden">
          <div className="p-5 border-b border-[#f0e8dc] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CalendarDays className="w-5 h-5 text-[#b8643c]" />
                <h2 className="text-base font-display font-bold text-[#181310]">
                  Chronological Agenda
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-[#f3ece1] text-[#5c3d2e] text-[11px] font-semibold">
                  {filteredAppointments.length}
                </span>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-[#8c7e73] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  maxLength={100}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search client, service, ID..."
                  className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-[#e6ddd0] text-xs focus:outline-none focus:ring-2 focus:ring-[#b8643c]/25 focus:border-[#b8643c]"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'all', label: 'All' },
                { key: 'today', label: 'Today' },
                { key: 'upcoming', label: 'Upcoming' },
                { key: 'pending', label: 'Pending' },
                { key: 'confirmed', label: 'Confirmed' },
                { key: 'completed', label: 'Completed' },
                { key: 'cancelled', label: 'Cancelled' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    filter === tab.key
                      ? 'bg-[#181310] text-white'
                      : 'bg-[#f3ece1] text-[#62564d] hover:bg-[#e8dfd2]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[#f0e8dc]">
            {filteredAppointments.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-semibold text-[#181310]">No appointments match this view</p>
                <p className="text-xs text-[#62564d] mt-1">
                  Try switching filters or share your public booking link to receive new bookings.
                </p>
              </div>
            ) : (
              filteredAppointments.map((appt) => {
                const isToday = appt.appointment_date === todayISO;
                return (
                  <div
                    key={appt.id}
                    className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#faf7f2] transition-colors"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="w-24 shrink-0 rounded-xl bg-[#faf7f2] border border-[#e6ddd0] px-2.5 py-2 text-center">
                        <p className="text-xs font-bold text-[#181310]">
                          {formatTime12h(appt.start_time)}
                        </p>
                        <p className="text-[10px] font-medium text-[#7a6d62] mt-0.5">
                          {isToday ? 'Today' : formatDateReadable(appt.appointment_date).split(',')[0]}
                        </p>
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#181310]">
                            {appt.customer?.full_name || 'Walk-in Client'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border ${
                              STATUS_BADGE[appt.status] || STATUS_BADGE.confirmed
                            }`}
                          >
                            {appt.status}
                          </span>
                          <span className="text-[11px] font-mono text-[#8c7e73]">
                            #{appt.display_id || appt.id}
                          </span>
                        </div>

                        <p className="text-xs text-[#62564d] mt-0.5 font-medium">
                          {appt.service?.name || 'Service'} •{' '}
                          <span className="text-[#7a6d62]">
                            {formatDateReadable(appt.appointment_date)} (
                            {appt.service?.duration_minutes || 30}m)
                          </span>{' '}
                          •{' '}
                          <span className="font-semibold text-[#181310]">
                            {formatCurrency(appt.service?.price)}
                          </span>
                        </p>

                        {appt.notes && (
                          <p className="text-[11px] text-[#7a6d62] mt-1 italic truncate max-w-md">
                            “{appt.notes}”
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Quick Status Toggles */}
                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      {appt.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() =>
                            handleStatusChange(
                              appt.id,
                              appt.display_id || appt.id,
                              'confirmed',
                              appt.customer?.email
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#faf0e6] hover:bg-[#f3e2cf] text-[#9a4e2b] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Approve & Email
                        </button>
                      )}
                      {['pending', 'confirmed'].includes(appt.status) && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleStatusChange(
                                appt.id,
                                appt.display_id || appt.id,
                                'completed',
                                appt.customer?.email
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Complete
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleStatusChange(
                                appt.id,
                                appt.display_id || appt.id,
                                'cancelled',
                                appt.customer?.email
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            Cancel
                          </button>
                        </>
                      )}
                      {appt.status === 'cancelled' && (
                        <button
                          type="button"
                          onClick={() =>
                            handleStatusChange(
                              appt.id,
                              appt.display_id || appt.id,
                              'confirmed',
                              appt.customer?.email
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-[#e6ddd0] hover:bg-[#f3ece1] text-[#3d332c] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          Restore
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: AI Receptionist & SaaS Upgrade Card */}
        <div className="xl:col-span-4 space-y-5">
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#181310] via-[#2b1f1a] to-[#14100e] p-5 text-white shadow-lg border border-[#f3d2a2]/15">
            <img
              src={salonConcierge}
              alt=""
              className="absolute inset-0 w-full h-full object-cover opacity-15 pointer-events-none"
            />
            <div className="relative z-10">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#d99b52]/20 border border-[#f3d2a2]/30 text-[#f5d8af] text-[11px] font-semibold">
                  <Bot className="w-3.5 h-3.5" />
                  AI Virtual Receptionist
                </span>
                <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-300">
                  Pro Preview
                </span>
              </div>

              <h3 className="text-base font-display font-bold mt-3">
                24/7 Automated Client Triage
              </h3>
              <p className="text-xs text-[#d6cbc0] mt-1.5 leading-relaxed">
                Let SmartBook answer salon inquiries, match service durations, and reduce
                no-shows with automated reminders.
              </p>

              <div className="mt-4 p-3 rounded-xl bg-white/10 border border-white/10 text-[11px] space-y-1.5">
                <p className="text-[#f3d2a2] font-medium">Sample AI Interaction:</p>
                <p className="text-[#faf7f2]">
                  “Hi! Balayage & Gloss takes 120 mins ($220). We have 2:00 PM open tomorrow — shall I
                  send your approval email?”
                </p>
              </div>

              <button
                type="button"
                onClick={openUpgradeModal}
                className="mt-4 w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-gradient-to-r from-[#f7efe4] to-[#ebd8c0] text-[#181310] hover:bg-white text-xs font-bold transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#b8643c]" />
                Compare Free vs. Pro
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#e6ddd0] p-5">
            <h3 className="text-sm font-display font-bold text-[#181310]">Quick Setup Links</h3>
            <div className="mt-3 space-y-2">
              <Link
                to="/dashboard/services"
                className="flex items-center justify-between p-2.5 rounded-xl bg-[#faf7f2] hover:bg-[#faf0e6] text-xs font-semibold text-[#3d332c] transition-colors"
              >
                <span>Manage Services ({tenantServices.length})</span>
                <span className="text-[#9a4e2b]">Edit →</span>
              </Link>
              <Link
                to="/dashboard/availability"
                className="flex items-center justify-between p-2.5 rounded-xl bg-[#faf7f2] hover:bg-[#faf0e6] text-xs font-semibold text-[#3d332c] transition-colors"
              >
                <span>Weekly Working Hours</span>
                <span className="text-[#9a4e2b]">Configure →</span>
              </Link>
              <Link
                to="/dashboard/customers"
                className="flex items-center justify-between p-2.5 rounded-xl bg-[#faf7f2] hover:bg-[#faf0e6] text-xs font-semibold text-[#3d332c] transition-colors"
              >
                <span>Customer Directory ({tenantCustomers.length})</span>
                <span className="text-[#9a4e2b]">View →</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
