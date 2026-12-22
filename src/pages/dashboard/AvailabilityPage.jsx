import React, { useEffect, useState } from 'react';
import { Clock, Save, Sparkles, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { DAYS_OF_WEEK, timeToMinutes } from '../../utils/bookingUtils';

export default function AvailabilityPage() {
  const { tenantSchedules, updateWeeklySchedule } = useAuth();
  const { showToast } = useToast();

  const [days, setDays] = useState([]);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setDays(
      DAYS_OF_WEEK.map((d) => {
        const found = tenantSchedules.find((s) => s.day_of_week === d.index);
        return (
          found || {
            id: `sched-temp-${d.index}`,
            day_of_week: d.index,
            start_time: '09:00',
            end_time: '17:00',
            is_closed: d.index === 0 || d.index === 6,
          }
        );
      })
    );
    setDirty(false);
  }, [tenantSchedules]);

  const updateDay = (dayIndex, patch) => {
    setDays((prev) =>
      prev.map((d) => (d.day_of_week === dayIndex ? { ...d, ...patch } : d))
    );
    setDirty(true);
  };

  const applyWeekdayPreset = () => {
    setDays((prev) =>
      prev.map((d) =>
        d.day_of_week >= 1 && d.day_of_week <= 5
          ? { ...d, start_time: '09:00', end_time: '17:00', is_closed: false }
          : { ...d, is_closed: true }
      )
    );
    setDirty(true);
  };

  const handleSave = async () => {
    const invalid = days.find(
      (d) => !d.is_closed && timeToMinutes(d.end_time) <= timeToMinutes(d.start_time)
    );
    if (invalid) {
      const dayName = DAYS_OF_WEEK[invalid.day_of_week]?.name;
      showToast({
        title: 'Invalid hours',
        description: `Closing time must be after opening time on ${dayName}.`,
        variant: 'error',
      });
      return;
    }

    const res = await updateWeeklySchedule(days);
    if (res?.error) {
      showToast({ title: 'Save failed', description: res.error, variant: 'error' });
      return;
    }
    setDirty(false);
    showToast({
      title: 'Weekly availability saved',
      description: 'Public booking time slots updated immediately.',
      variant: 'success',
    });
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#181310]">Availability Manager</h1>
          <p className="text-sm text-[#62564d] mt-0.5">
            Define opening hours per day of the week. Closed days are automatically blocked on the
            public calendar.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={applyWeekdayPreset}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-[#e6ddd0] hover:bg-[#f3ece1] text-xs font-semibold text-[#3d332c] cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#b8643c]" />
            Preset: Mon–Fri 9–5
          </button>
          <button
            type="button"
            onClick={handleSave}
            className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-sm transition-all cursor-pointer ${
              dirty
                ? 'bg-[#b8643c] hover:bg-[#9a4e2b] text-white shadow-[#b8643c]/20'
                : 'bg-[#181310] hover:bg-[#2b221d] text-white'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            Save Schedule
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#e6ddd0] shadow-2xs divide-y divide-[#f0e8dc]">
        {days.map((day) => {
          const meta = DAYS_OF_WEEK[day.day_of_week];
          const startPct = (timeToMinutes(day.start_time) / (24 * 60)) * 100;
          const endPct = (timeToMinutes(day.end_time) / (24 * 60)) * 100;
          const widthPct = Math.max(0, endPct - startPct);

          return (
            <div
              key={day.day_of_week}
              className="p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="flex items-center justify-between lg:w-52 shrink-0">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => updateDay(day.day_of_week, { is_closed: !day.is_closed })}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                      !day.is_closed ? 'bg-[#b8643c]' : 'bg-[#d6cbc0]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        !day.is_closed ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                  <span
                    className={`text-sm font-semibold ${
                      day.is_closed ? 'text-[#8c7e73]' : 'text-[#181310]'
                    }`}
                  >
                    {meta?.name}
                  </span>
                </div>

                <span
                  className={`lg:hidden text-xs font-semibold ${
                    day.is_closed ? 'text-[#8c7e73]' : 'text-emerald-600'
                  }`}
                >
                  {day.is_closed ? 'Closed' : 'Open'}
                </span>
              </div>

              {day.is_closed ? (
                <div className="flex-1 flex items-center text-xs font-medium text-[#8c7e73] italic py-1.5">
                  Closed — no public slots generated on {meta?.name}s
                </div>
              ) : (
                <div className="flex-1 flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="relative">
                      <Clock className="w-3.5 h-3.5 text-[#8c7e73] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="time"
                        value={day.start_time}
                        onChange={(e) =>
                          updateDay(day.day_of_week, { start_time: e.target.value })
                        }
                        className="pl-8 pr-2.5 py-1.5 rounded-xl border border-[#e6ddd0] text-xs font-mono font-medium text-[#181310] focus:outline-none focus:ring-2 focus:ring-[#b8643c]/25"
                      />
                    </div>
                    <span className="text-xs text-[#8c7e73] font-medium">to</span>
                    <input
                      type="time"
                      value={day.end_time}
                      onChange={(e) =>
                        updateDay(day.day_of_week, { end_time: e.target.value })
                      }
                      className="px-3 py-1.5 rounded-xl border border-[#e6ddd0] text-xs font-mono font-medium text-[#181310] focus:outline-none focus:ring-2 focus:ring-[#b8643c]/25"
                    />
                  </div>

                  {/* Visual Timeline Bar */}
                  <div className="flex-1 hidden sm:block">
                    <div className="h-2.5 w-full rounded-full bg-[#f3ece1] relative overflow-hidden">
                      <div
                        className="absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-[#b8643c] to-[#d99b52] transition-all"
                        style={{
                          left: `${startPct}%`,
                          width: `${widthPct}%`,
                        }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-[#8c7e73] mt-1">
                      <span>12 AM</span>
                      <span>12 PM</span>
                      <span>11 PM</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-2 text-xs text-[#62564d]">
        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
        Changes immediately synchronize with the Dynamic Slot Calculation engine on your public
        booking page.
      </div>
    </div>
  );
}
