/**
 * SmartBook AI — Core Formatting, Validation, Sanitization & Slot Calculation Utilities
 */

import { escapeICSField, sanitizePlainText } from './security';

export const DAYS_OF_WEEK = [
  { index: 0, short: 'Sun', name: 'Sunday' },
  { index: 1, short: 'Mon', name: 'Monday' },
  { index: 2, short: 'Tue', name: 'Tuesday' },
  { index: 3, short: 'Wed', name: 'Wednesday' },
  { index: 4, short: 'Thu', name: 'Thursday' },
  { index: 5, short: 'Fri', name: 'Friday' },
  { index: 6, short: 'Sat', name: 'Saturday' },
];

/**
 * Sanitize user-supplied text before storage/display.
 * React JSX safely escapes `<script>` as harmless literal text (no popup/execution).
 */
export function sanitizeText(value = '', maxLength = 500) {
  return sanitizePlainText(value, maxLength);
}

export function validateEmail(email = '') {
  const clean = String(email).trim();
  return clean.length <= 150 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

export function validatePhone(phone = '') {
  const clean = String(phone).trim();
  if (clean.length > 25) return false;
  const digits = clean.replace(/[\s\-().+]/g, '');
  return /^\d{7,15}$/.test(digits);
}

export function slugify(text = '') {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function formatCurrency(amount) {
  const num = Number(amount || 0);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num);
}

/**
 * Convert "HH:MM" or "HH:MM:SS" to minutes since midnight
 */
export function timeToMinutes(timeStr = '09:00') {
  const [h, m] = timeStr.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Convert minutes since midnight to "HH:MM" (24h)
 */
export function minutesToTime(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Convert "HH:MM" (24h) to "9:00 AM"
 */
export function formatTime12h(timeStr = '09:00') {
  const [hRaw, mRaw] = timeStr.split(':').map(Number);
  const period = hRaw >= 12 ? 'PM' : 'AM';
  const h = hRaw % 12 || 12;
  return `${h}:${String(mRaw || 0).padStart(2, '0')} ${period}`;
}

export function getLocalISODate(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(baseISO, offsetDays) {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d + offsetDays);
  return getLocalISODate(dt);
}

export function formatDateReadable(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Dynamic Slot Calculation Engine
 * Matches backend RPC logic:
 * - Reads business availability schedule for selectedDate's day_of_week
 * - Generates discrete candidate slots based on stepMinutes (default 30 or service duration)
 * - Checks full [slotStart, slotStart + durationMinutes) interval inside open hours
 * - Excludes any slot overlapping non-cancelled existing appointments
 * - Excludes past slots (with 15-min buffer) if selectedDate is today
 */
export function calculateAvailableSlots({
  schedule,
  durationMinutes,
  existingAppointments = [],
  selectedDate,
  stepMinutes = 30,
  includeAllStatuses = false,
}) {
  if (!schedule || schedule.is_closed || !durationMinutes || !selectedDate) {
    return [];
  }

  const openMin = timeToMinutes(schedule.start_time);
  const closeMin = timeToMinutes(schedule.end_time);
  if (closeMin <= openMin) return [];

  const todayISO = getLocalISODate();
  if (selectedDate < todayISO) return [];

  const now = new Date();
  const nowMinWithBuffer = now.getHours() * 60 + now.getMinutes() + 15;

  const activeBookings = existingAppointments
    .filter((appt) => appt.appointment_date === selectedDate && appt.status !== 'cancelled')
    .map((appt) => ({
      start: timeToMinutes(appt.start_time),
      end: timeToMinutes(appt.end_time),
    }));

  const step = Math.min(stepMinutes, durationMinutes) >= 15 ? 30 : 15;
  const slots = [];

  for (let start = openMin; start + durationMinutes <= closeMin; start += step) {
    const end = start + durationMinutes;
    const isPassed = selectedDate === todayISO && start <= nowMinWithBuffer;
    const hasConflict = activeBookings.some((b) => start < b.end && end > b.start);

    const status = hasConflict ? 'booked' : isPassed ? 'passed' : 'available';
    if (!includeAllStatuses && status !== 'available') {
      continue;
    }

    const startTime = minutesToTime(start);
    const endTime = minutesToTime(end);
    const period = start < 12 * 60 ? 'morning' : start < 17 * 60 ? 'afternoon' : 'evening';
    slots.push({
      start_time: startTime,
      end_time: endTime,
      label: formatTime12h(startTime),
      period,
      status,
    });
  }

  return slots;
}

/**
 * Generate and trigger download of an RFC 5545 .ics calendar invite
 */
export function downloadBookingICS({
  referenceId,
  businessName,
  serviceName,
  appointmentDate,
  startTime,
  endTime,
  customerName,
  notes,
}) {
  const dateCompact = appointmentDate.replace(/-/g, '');
  const toICSClock = (t) => `${t.replace(/:/g, '').slice(0, 4)}00`;
  const dtStart = `${dateCompact}T${toICSClock(startTime)}`;
  const dtEnd = `${dateCompact}T${toICSClock(endTime)}`;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

  const safeRef = escapeICSField(referenceId).replace(/[^A-Za-z0-9\-_]/g, '');
  const safeBiz = escapeICSField(businessName);
  const safeSrv = escapeICSField(serviceName);
  const safeName = escapeICSField(customerName);
  const safeNotes = notes ? escapeICSField(notes) : '';

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Smart Booking//Appointment Booking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${safeRef}@smartbook.ai`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${safeSrv} — ${safeBiz}`,
    `DESCRIPTION:Booking Ref: ${safeRef}\\nClient: ${safeName}${safeNotes ? `\\nNotes: ${safeNotes}` : ''}`,
    `LOCATION:${safeBiz}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Smart-Booking-${safeRef || 'booking'}.ics`;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
