import React, { useMemo, useState } from 'react';
import { Search, Mail, Phone, Calendar, X, UserRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  formatCurrency,
  formatDateReadable,
  formatTime12h,
} from '../../utils/bookingUtils';

export default function CustomersPage() {
  const { tenantCustomers, tenantAppointments, tenantServices } = useAuth();
  const [search, setSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState(null);

  const enrichedCustomers = useMemo(() => {
    const serviceMap = Object.fromEntries(tenantServices.map((s) => [s.id, s]));

    return tenantCustomers
      .map((cust) => {
        const history = tenantAppointments
          .filter((a) => a.customer_id === cust.id)
          .map((a) => ({ ...a, service: serviceMap[a.service_id] }))
          .sort((a, b) => b.appointment_date.localeCompare(a.appointment_date));

        const totalSpent = history
          .filter((a) => a.status !== 'cancelled')
          .reduce((sum, a) => sum + Number(a.service?.price || 0), 0);

        return {
          ...cust,
          history,
          bookingCount: history.length,
          totalSpent,
          lastVisit: history[0]?.appointment_date || null,
        };
      })
      .filter((c) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          c.full_name.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q)
        );
      });
  }, [tenantCustomers, tenantAppointments, tenantServices, search]);

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#181310]">Customer Directory</h1>
          <p className="text-sm text-[#62564d] mt-0.5">
            Tenant-isolated CRM profiles deduplicated by business email.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#8c7e73] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            maxLength={100}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, or phone..."
            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-white border border-[#e6ddd0] text-xs focus:outline-none focus:ring-2 focus:ring-[#b8643c]/25 focus:border-[#b8643c]"
          />
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#e6ddd0] shadow-2xs overflow-hidden">
        {enrichedCustomers.length === 0 ? (
          <div className="p-12 text-center">
            <UserRound className="w-10 h-10 text-[#c2b5a8] mx-auto mb-3" />
            <p className="text-sm font-semibold text-[#181310]">No customers found</p>
            <p className="text-xs text-[#62564d] mt-1">
              Customer profiles appear automatically when clients book via your public URL.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#f0e8dc] bg-[#faf7f2] text-[11px] font-semibold uppercase tracking-wider text-[#62564d]">
                  <th className="py-3.5 px-5">Customer</th>
                  <th className="py-3.5 px-4">Contact</th>
                  <th className="py-3.5 px-4">Bookings</th>
                  <th className="py-3.5 px-4">Total Value</th>
                  <th className="py-3.5 px-4">Last Appointment</th>
                  <th className="py-3.5 px-5 text-right">History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0e8dc] text-sm">
                {enrichedCustomers.map((cust) => {
                  const initials = cust.full_name
                    .split(' ')
                    .map((n) => n[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase();
                  return (
                    <tr
                      key={cust.id}
                      onClick={() => setSelectedCustomer(cust)}
                      className="hover:bg-[#faf4eb] transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-[#faf0e6] text-[#9a4e2b] font-bold text-xs flex items-center justify-center shrink-0">
                            {initials}
                          </div>
                          <span className="font-semibold text-[#181310]">{cust.full_name}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-xs text-[#3d332c]">{cust.email}</div>
                        <div className="text-[11px] text-[#7a6d62]">{cust.phone}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2.5 py-1 rounded-full bg-[#f3ece1] text-[#5c3d2e] text-xs font-semibold">
                          {cust.bookingCount}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-[#181310] text-xs">
                        {formatCurrency(cust.totalSpent)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#62564d]">
                        {cust.lastVisit ? formatDateReadable(cust.lastVisit) : '—'}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedCustomer(cust);
                          }}
                          className="text-xs font-semibold text-[#9a4e2b] hover:text-[#7c3e21] cursor-pointer"
                        >
                          View →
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

      {/* Customer Detail Drawer */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#181310]/45 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white h-full shadow-2xl border-l border-[#e6ddd0] flex flex-col">
            <div className="px-6 py-5 border-b border-[#f0e8dc] flex items-center justify-between">
              <div>
                <h2 className="text-lg font-display font-bold text-[#181310]">
                  {selectedCustomer.full_name}
                </h2>
                <p className="text-xs text-[#62564d]">Customer Profile & History</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="p-2 rounded-xl text-[#8c7e73] hover:bg-[#f3ece1]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6 overflow-y-auto flex-1">
              <div className="p-4 rounded-2xl bg-[#faf7f2] border border-[#e6ddd0] space-y-2.5 text-xs">
                <div className="flex items-center gap-2 text-[#3d332c]">
                  <Mail className="w-4 h-4 text-[#b8643c]" />
                  <span>{selectedCustomer.email}</span>
                </div>
                <div className="flex items-center gap-2 text-[#3d332c]">
                  <Phone className="w-4 h-4 text-[#b8643c]" />
                  <span>{selectedCustomer.phone}</span>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#7a6d62] mb-3">
                  Booking History ({selectedCustomer.history.length})
                </h3>
                <div className="space-y-2.5">
                  {selectedCustomer.history.map((appt) => (
                    <div
                      key={appt.id}
                      className="p-3.5 rounded-xl border border-[#e6ddd0] bg-white space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#181310]">
                          {appt.service?.name || 'Appointment'}
                        </span>
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#faf0e6] text-[#9a4e2b]">
                          {appt.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-[#62564d]">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>
                          {formatDateReadable(appt.appointment_date)} at{' '}
                          {formatTime12h(appt.start_time)}
                        </span>
                      </div>
                      {appt.notes && (
                        <p className="text-[11px] text-[#7a6d62] italic pt-1">“{appt.notes}”</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
