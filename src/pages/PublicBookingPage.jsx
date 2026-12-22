import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Loader2,
  MapPin,
  ShieldCheck,
  Sparkles,
  AlertTriangle,
  User,
  Mail,
  Phone,
  FileText,
  MailCheck,
} from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import salonHero from '../assets/salon-hero.jpg';
import salonStyling from '../assets/salon-styling.jpg';
import salonSpa from '../assets/salon-spa.jpg';
import salonConcierge from '../assets/salon-concierge.jpg';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  isDemoEnabled,
  isProductionConfigurationError,
  isSupabaseConfigured,
  isTurnstileConfigured,
  TURNSTILE_SITE_KEY,
} from '../lib/supabaseClient';
import {
  downloadBookingICS,
  formatCurrency,
  formatDateReadable,
  formatTime12h,
  getLocalISODate,
  validateEmail,
  validatePhone,
} from '../utils/bookingUtils';

const STEPS = [
  { num: 1, label: 'Service' },
  { num: 2, label: 'Date & Time' },
  { num: 3, label: 'Your Details' },
  { num: 4, label: 'Approved' },
];

function getBackdropForBusiness(business) {
  if (!business) return salonHero;
  const cat = (business.category || '').toLowerCase();
  if (business.slug === 'lumiere-salon' || cat.includes('salon') || cat.includes('hair')) {
    return salonStyling;
  }
  if (cat.includes('spa') || cat.includes('dental') || cat.includes('medical')) {
    return salonSpa;
  }
  if (cat.includes('consult')) {
    return salonConcierge;
  }
  return salonHero;
}

export default function PublicBookingPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const {
    fetchPublicBusinessBySlug,
    fetchPublicAvailableSlots,
    createPublicBooking,
    allBusinesses,
    lockPortal,
  } = useAuth();
  const { showToast } = useToast();

  useEffect(() => {
    lockPortal();
  }, [lockPortal]);

  const [data, setData] = useState(null);
  const [pageLoading, setPageLoading] = useState(true);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [availableSlots, setAvailableSlots] = useState([]);

  const [step, setStep] = useState(1);
  const [selectedServiceId, setSelectedServiceId] = useState(null);
  const [selectedDate, setSelectedDate] = useState(getLocalISODate());
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [calendarCursor, setCalendarCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const [form, setForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    notes: '',
    humanVerified: true,
  });
  const [formErrors, setFormErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [conflictError, setConflictError] = useState('');
  const [simulateConflict, setSimulateConflict] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const captchaContainerRef = useRef(null);
  const [captchaToken, setCaptchaToken] = useState('');

  const todayISO = getLocalISODate();

  useEffect(() => {
    if (!isSupabaseConfigured || isDemoEnabled || !isTurnstileConfigured || !captchaContainerRef.current) {
      return undefined;
    }

    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !window.turnstile || !captchaContainerRef.current) return;
      captchaContainerRef.current.replaceChildren();
      window.turnstile.render(captchaContainerRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token) => setCaptchaToken(token),
        'expired-callback': () => setCaptchaToken(''),
        'error-callback': () => setCaptchaToken(''),
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const script = document.querySelector('script[data-turnstile]') || document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.dataset.turnstile = 'true';
      script.addEventListener('load', renderWidget, { once: true });
      if (!script.parentNode) document.head.appendChild(script);
    }
    return () => {
      cancelled = true;
      if (captchaContainerRef.current) captchaContainerRef.current.replaceChildren();
    };
  }, [step]);

  useEffect(() => {
    let active = true;
    setPageLoading(true);
    fetchPublicBusinessBySlug(slug)
      .then((res) => {
        if (active) setData(res);
      })
      .finally(() => {
        if (active) setPageLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, fetchPublicBusinessBySlug]);

  const selectedService = useMemo(() => {
    if (!data || !selectedServiceId) return null;
    return data.services.find((s) => s.id === selectedServiceId) || null;
  }, [data, selectedServiceId]);

  const scheduleMap = useMemo(() => {
    if (!data) return {};
    return Object.fromEntries(data.schedules.map((s) => [s.day_of_week, s]));
  }, [data]);

  const loadSlots = useCallback(async () => {
    if (!data || !selectedService || !selectedDate) {
      setAvailableSlots([]);
      return;
    }
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dayOfWeek = new Date(y, m - 1, d).getDay();
    const daySchedule = scheduleMap[dayOfWeek];

    setSlotsLoading(true);
    try {
      const slots = await fetchPublicAvailableSlots({
        businessId: data.business.id,
        serviceId: selectedService.id,
        selectedDate,
        schedule: daySchedule,
        durationMinutes: selectedService.duration_minutes,
      });
      setAvailableSlots(slots);
    } finally {
      setSlotsLoading(false);
    }
  }, [data, selectedService, selectedDate, scheduleMap, fetchPublicAvailableSlots]);

  useEffect(() => {
    loadSlots();
  }, [loadSlots]);

  const groupedSlots = useMemo(() => {
    return {
      morning: availableSlots.filter((s) => s.period === 'morning'),
      afternoon: availableSlots.filter((s) => s.period === 'afternoon'),
      evening: availableSlots.filter((s) => s.period === 'evening'),
    };
  }, [availableSlots]);

  const openSlotsCount = useMemo(
    () => availableSlots.filter((s) => s.status === 'available').length,
    [availableSlots]
  );

  const calendarDays = useMemo(() => {
    const year = calendarCursor.getFullYear();
    const month = calendarCursor.getMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dt = new Date(year, month, day);
      const iso = getLocalISODate(dt);
      const sched = scheduleMap[dt.getDay()];
      const isPast = iso < todayISO;
      const isClosed = sched ? sched.is_closed : false;
      cells.push({
        day,
        iso,
        disabled: isPast || isClosed,
        isClosed,
        isPast,
      });
    }
    return cells;
  }, [calendarCursor, scheduleMap, todayISO]);

  if (pageLoading) {
    return (
      <div className="min-h-screen bg-[#faf7f2] flex flex-col items-center justify-center gap-3 text-[#62564d]">
        <Loader2 className="w-7 h-7 text-[#b8643c] animate-spin" />
        <p className="text-xs font-medium">Loading booking storefront...</p>
      </div>
    );
  }

  if (isProductionConfigurationError) {
    return (
      <div className="min-h-screen bg-[#faf7f2] flex items-center justify-center p-6">
        <div className="max-w-md rounded-3xl border border-amber-200 bg-white p-8 text-center shadow-lg">
          <BrandLogo />
          <h1 className="mt-6 text-xl font-display font-bold text-[#181310]">
            Booking service configuration required
          </h1>
          <p className="mt-2 text-sm text-[#62564d]">
            This deployment is missing its secure booking configuration. Please contact the site owner.
          </p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#faf7f2] flex flex-col items-center justify-center p-6 text-center">
        <BrandLogo />
        <div className="mt-8 bg-white rounded-3xl border border-[#e6ddd0] p-8 max-w-md shadow-lg">
          <h1 className="text-xl font-display font-bold text-[#181310]">Business not found</h1>
          <p className="text-sm text-[#62564d] mt-2">
            No active booking portal exists at <code className="font-mono">/book/{slug}</code>.
          </p>
          <div className="mt-6 flex flex-col gap-2">
            {allBusinesses.map((b) => (
              <Link
                key={b.id}
                to={`/book/${b.slug}`}
                className="py-2.5 px-4 rounded-xl bg-[#faf0e6] hover:bg-[#f3e2cf] text-[#9a4e2b] text-xs font-semibold"
              >
                Visit {b.business_name} →
              </Link>
            ))}
            <Link to="/" className="mt-2 text-xs font-semibold text-[#62564d] hover:text-[#181310]">
              Back to SmartBook Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { business, services } = data;
  const backdropImage = getBackdropForBusiness(business);

  const handleSelectService = (srv) => {
    setSelectedServiceId(srv.id);
    setSelectedSlot(null);
    setConflictError('');
    setStep(2);
  };

  const handleSelectDate = (iso) => {
    setSelectedDate(iso);
    setSelectedSlot(null);
    setConflictError('');
  };

  const validateDetails = () => {
    const errs = {};
    if (form.full_name.trim().length < 2) errs.full_name = 'Enter your full name.';
    if (!validateEmail(form.email)) errs.email = 'Enter a valid email address.';
    if (!validatePhone(form.phone)) errs.phone = 'Enter a valid phone number (7–15 digits).';
    if (!form.humanVerified) errs.humanVerified = 'Please complete anti-spam check.';
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleConfirmBooking = async (e) => {
    e.preventDefault();
    setConflictError('');
    if (!validateDetails() || !selectedService || !selectedSlot) return;

    setSubmitting(true);
    const result = await createPublicBooking({
      business_id: business.id,
      service_id: selectedService.id,
      appointment_date: selectedDate,
      start_time: selectedSlot.start_time,
      full_name: form.full_name,
      email: form.email,
      phone: form.phone,
      notes: form.notes,
      simulateConflict,
    });
    setSubmitting(false);

    if (result?.error) {
      if (result.code === 'SLOT_CONFLICT') {
        setConflictError(result.error);
        setSimulateConflict(false);
        loadSlots();
        showToast({
          title: 'Slot no longer available',
          description: 'Please pick another time slot.',
          variant: 'error',
        });
      } else {
        setConflictError(result.error);
      }
      return;
    }

    setConfirmation({
      ...result,
      service: result.service || selectedService,
    });
    setStep(4);
    showToast({
      title: 'Appointment Confirmed!',
      description: `Saved in PostgreSQL (Ref #${result.booking.id}).`,
      variant: 'success',
    });
  };

  const handleResetFlow = () => {
    setStep(1);
    setSelectedServiceId(null);
    setSelectedSlot(null);
    setConfirmation(null);
    setConflictError('');
    setForm({ full_name: '', email: '', phone: '', notes: '', humanVerified: true });
    setCaptchaToken('');
  };

  return (
    <div className="hero-scenic min-h-screen flex flex-col">
      <div className="booking-media" aria-hidden="true">
        <img src={backdropImage} alt="" />
      </div>

      {/* Top Utility Bar */}
      <header className="bg-[#faf7f2]/90 backdrop-blur-xl border-b border-[#e6ddd0] sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <Link to="/" className="focus:outline-none">
            <BrandLogo size="sm" />
          </Link>

          <div className="flex items-center gap-3">
            <select
              value={business.slug}
              onChange={(e) => {
                handleResetFlow();
                navigate(`/book/${e.target.value}`);
              }}
              aria-label="Switch demo business"
              className="hidden sm:block text-xs font-medium bg-white border border-[#e6ddd0] rounded-lg px-2.5 py-1.5 text-[#3d332c] focus:outline-none"
            >
              {allBusinesses.map((b) => (
                <option key={b.id} value={b.slug}>
                  Studio: {b.business_name}
                </option>
              ))}
            </select>
            <Link
              to="/login"
              state={{ from: { pathname: '/dashboard' } }}
              className="text-xs font-semibold text-[#9a4e2b] hover:text-[#7c3e21]"
            >
              Business Owner Portal →
            </Link>
          </div>
        </div>
      </header>

      <main id="booking-content" className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Tenant Storefront Header Card with Salon Image Banner */}
        <section className="glass-panel rounded-3xl border border-white/80 overflow-hidden shadow-xl">
          <div className="relative h-36 sm:h-44 overflow-hidden">
            <img
              src={backdropImage}
              alt={business.business_name}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#181310]/85 via-[#181310]/35 to-transparent" />
            <div className="absolute bottom-4 left-6 right-6 flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-1 rounded-lg bg-white/90 text-[#9a4e2b] text-xs font-semibold">
                  {business.category}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-50 bg-emerald-600/90 px-2.5 py-1 rounded-lg">
                  <MailCheck className="w-3.5 h-3.5" />
                  PostgreSQL Atomic Booking
                </span>
              </div>
              <div className="hidden sm:block bg-[#181310]/75 backdrop-blur-md border border-white/15 rounded-xl px-3.5 py-1.5 text-[11px] text-[#f3d2a2] font-mono">
                /book/{business.slug}
              </div>
            </div>
          </div>

          <div className="p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <h1 className="text-2xl sm:text-3xl font-display font-extrabold text-[#181310]">
                {business.business_name}
              </h1>
              <p className="text-sm text-[#62564d] max-w-2xl">{business.tagline}</p>
              {business.location && (
                <p className="inline-flex items-center gap-1.5 text-xs text-[#7a6d62] pt-0.5">
                  <MapPin className="w-3.5 h-3.5 text-[#b8643c]" />
                  {business.location}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Progress Stepper */}
        <nav aria-label="Booking progress" className="bg-white/95 rounded-2xl border border-[#e6ddd0] p-3 sm:px-6 shadow-xs">
          <ol className="grid grid-cols-4 gap-2">
            {STEPS.map((s) => {
              const isCompleted = step > s.num;
              const isCurrent = step === s.num;
              return (
                <li key={s.num} className="flex items-center gap-2.5">
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-all ${
                      isCompleted
                        ? 'bg-emerald-600 text-white'
                        : isCurrent
                        ? 'bg-gradient-to-br from-[#b8643c] to-[#d99b52] text-white shadow-sm shadow-[#b8643c]/30'
                        : 'bg-[#f3ece1] text-[#8c7e73]'
                    }`}
                  >
                    {isCompleted ? <Check className="w-4 h-4" /> : s.num}
                  </div>
                  <span
                    className={`text-xs font-semibold truncate ${
                      isCurrent ? 'text-[#181310]' : isCompleted ? 'text-emerald-700' : 'text-[#8c7e73]'
                    }`}
                  >
                    {s.label}
                  </span>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* STEP 1: Service Selection */}
        {step === 1 && (
          <section className="animate-fade-up space-y-4">
            <div className="bg-white/90 rounded-2xl border border-[#e6ddd0] px-5 py-3.5">
              <h2 className="text-lg font-display font-bold text-[#181310]">
                1. Choose a Service
              </h2>
              <p className="text-xs text-[#62564d] mt-0.5">
                Select a service or ritual to view live appointment openings.
              </p>
            </div>

            {services.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#e6ddd0] p-10 text-center text-sm text-[#62564d]">
                This business has no active services available right now.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {services.map((srv) => (
                  <button
                    key={srv.id}
                    type="button"
                    onClick={() => handleSelectService(srv)}
                    className="scenic-card group text-left bg-white rounded-2xl border border-[#e6ddd0] hover:border-[#b8643c] p-5 transition-all flex flex-col justify-between cursor-pointer"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-base font-display font-bold text-[#181310] group-hover:text-[#9a4e2b] transition-colors">
                          {srv.name}
                        </h3>
                        <span className="shrink-0 text-base font-display font-extrabold text-[#181310]">
                          {formatCurrency(srv.price)}
                        </span>
                      </div>
                      <p className="text-xs text-[#62564d] mt-2 leading-relaxed">
                        {srv.description}
                      </p>
                    </div>

                    <div className="mt-4 pt-3.5 border-t border-[#f0e8dc] flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#62564d]">
                        <Clock className="w-3.5 h-3.5 text-[#b8643c]" />
                        {srv.duration_minutes} minutes
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[#9a4e2b] group-hover:translate-x-0.5 transition-transform">
                        Select
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* STEP 2: Date & Time Selection */}
        {step === 2 && selectedService && (
          <section className="animate-fade-up space-y-5">
            <div className="bg-white/95 rounded-2xl border border-[#e6ddd0] px-5 py-3.5 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-display font-bold text-[#181310]">
                  2. Select Date & Time
                </h2>
                <p className="text-xs text-[#62564d] mt-0.5">
                  Showing {selectedService.duration_minutes}-minute openings for{' '}
                  <span className="font-semibold text-[#181310]">{selectedService.name}</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#e6ddd0] bg-white hover:bg-[#f3ece1] text-xs font-semibold text-[#3d332c] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Change Service
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Calendar Picker */}
              <section aria-labelledby="calendar-heading" className="scenic-card lg:col-span-5 bg-white/95 rounded-2xl border border-[#e6ddd0] p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 id="calendar-heading" className="text-sm font-display font-bold text-[#181310]">
                    {calendarCursor.toLocaleDateString('en-US', {
                      month: 'long',
                      year: 'numeric',
                    })}
                  </h3>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarCursor(
                          new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() - 1, 1)
                        )
                      }
                      className="p-1.5 rounded-lg border border-[#e6ddd0] hover:bg-[#f3ece1] text-[#3d332c] cursor-pointer"
                      aria-label="Previous month"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarCursor(
                          new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() + 1, 1)
                        )
                      }
                      className="p-1.5 rounded-lg border border-[#e6ddd0] hover:bg-[#f3ece1] text-[#3d332c] cursor-pointer"
                      aria-label="Next month"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[#8c7e73] mb-2">
                  {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                    <div key={d} className="py-1">
                      {d}
                    </div>
                  ))}
                </div>

                <div role="grid" aria-label="Choose an appointment date" className="grid grid-cols-7 gap-1.5">
                  {calendarDays.map((cell, idx) => {
                    if (!cell) return <div key={`empty-${idx}`} />;
                    const isSelected = cell.iso === selectedDate;
                    const isToday = cell.iso === todayISO;
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        disabled={cell.disabled}
                        onClick={() => handleSelectDate(cell.iso)}
                        title={
                          cell.isClosed
                            ? 'Business closed'
                            : cell.isPast
                            ? 'Past date'
                            : cell.iso
                        }
                        aria-label={`${formatDateReadable(cell.iso)}${cell.isClosed ? ', business closed' : cell.isPast ? ', past date' : ''}`}
                        aria-pressed={isSelected}
                        role="gridcell"
                        className={`relative h-10 rounded-xl text-xs font-semibold transition-all ${
                          cell.disabled
                            ? 'text-[#c2b5a8] bg-[#faf7f2] cursor-not-allowed line-through'
                            : isSelected
                            ? 'bg-gradient-to-br from-[#b8643c] to-[#d99b52] text-white shadow-sm shadow-[#b8643c]/25 cursor-pointer'
                            : 'text-[#3d332c] hover:bg-[#faf0e6] hover:text-[#9a4e2b] cursor-pointer'
                        }`}
                      >
                        {cell.day}
                        {isToday && !isSelected && (
                          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#b8643c]" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 pt-3 border-t border-[#f0e8dc] flex items-center justify-between text-[11px] text-[#62564d]">
                  <span>Selected: {formatDateReadable(selectedDate)}</span>
                  <span className="text-[#8c7e73]">Closed days disabled</span>
                </div>
              </section>

              {/* Dynamic Time Slots */}
              <section aria-labelledby="times-heading" className="scenic-card lg:col-span-7 bg-white/95 rounded-2xl border border-[#e6ddd0] p-5 space-y-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CalendarIcon className="w-4 h-4 text-[#b8643c]" />
                    <h3 id="times-heading" className="text-sm font-display font-bold text-[#181310]">
                      Available Times — {formatDateReadable(selectedDate)}
                    </h3>
                  </div>
                  <span aria-live="polite" className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    {openSlotsCount} {openSlotsCount === 1 ? 'slot' : 'slots'} open
                  </span>
                </div>

                <div className="rounded-xl border border-[#e6ddd0] bg-[#faf4eb] px-3.5 py-3 text-xs text-[#3d332c] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="font-bold">Live availability for {business.business_name}</p>
                    <p className="mt-0.5 text-[#7c3e21]">
                      Pick any open window below. Booked or passed slots are marked automatically.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0 text-[11px] font-semibold">
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white border border-[#e6ddd0] text-[#3d332c]">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      Open
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700">
                      <span className="w-2 h-2 rounded-full bg-rose-500" />
                      Booked
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#f3ece1] border border-[#e6ddd0] text-[#8c7e73]">
                      <span className="w-2 h-2 rounded-full bg-[#a89b8e]" />
                      Passed
                    </span>
                  </div>
                </div>

                {slotsLoading ? (
                  <div className="rounded-2xl bg-[#faf7f2] border border-[#e6ddd0] p-8 flex flex-col items-center justify-center gap-2 text-[#62564d]">
                    <Loader2 className="w-5 h-5 text-[#b8643c] animate-spin" />
                    <p className="text-xs font-medium">Calculating available openings...</p>
                  </div>
                ) : availableSlots.length === 0 ? (
                  <div className="rounded-2xl bg-[#faf7f2] border border-dashed border-[#d6cbc0] p-8 text-center">
                    <p className="text-sm font-semibold text-[#181310]">
                      No available slots on this date
                    </p>
                    <p className="text-xs text-[#62564d] mt-1">
                      The studio is closed on this day or no working hours are set. Please pick another date.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {openSlotsCount === 0 && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-medium text-amber-800">
                        No open slots remain on {formatDateReadable(selectedDate)}. All slots below are already booked or have passed—please choose another date.
                      </div>
                    )}
                    {[
                      { label: 'Morning', items: groupedSlots.morning },
                      { label: 'Afternoon', items: groupedSlots.afternoon },
                      { label: 'Evening', items: groupedSlots.evening },
                    ]
                      .filter((g) => g.items.length > 0)
                      .map((group) => (
                        <div key={group.label}>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#8c7e73] mb-2">
                            {group.label}
                          </p>
                          <div role="list" aria-label={`${group.label} available times`} className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {group.items.map((slot) => {
                              const isBooked = slot.status === 'booked';
                              const isPassed = slot.status === 'passed';
                              const isDisabled = isBooked || isPassed;
                              const active = !isDisabled && selectedSlot?.start_time === slot.start_time;
                              return (
                                <button
                                  key={slot.start_time}
                                  type="button"
                                  disabled={isDisabled}
                                  onClick={() => !isDisabled && setSelectedSlot(slot)}
                                  aria-pressed={active}
                                  aria-label={`${slot.label} to ${formatTime12h(slot.end_time)}${
                                    isBooked ? ', already booked' : isPassed ? ', time passed' : active ? ', selected' : ''
                                  }`}
                                  className={`py-2.5 px-2 rounded-xl text-xs font-semibold border transition-all flex flex-col items-center justify-center gap-0.5 ${
                                    isBooked
                                      ? 'bg-rose-50 border-rose-200 text-rose-700 cursor-not-allowed'
                                      : isPassed
                                      ? 'bg-[#f3ece1]/70 border-[#e6ddd0] text-[#9c8f83] cursor-not-allowed opacity-75'
                                      : active
                                      ? 'bg-gradient-to-r from-[#b8643c] to-[#d99b52] border-[#b8643c] text-white shadow-sm shadow-[#b8643c]/25 cursor-pointer'
                                      : 'bg-white border-[#e6ddd0] text-[#3d332c] hover:border-[#b8643c] hover:bg-[#faf4eb] cursor-pointer'
                                  }`}
                                >
                                  <span className={isPassed ? 'line-through' : ''}>{slot.label}</span>
                                  {isBooked && (
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600">
                                      Booked
                                    </span>
                                  )}
                                  {isPassed && (
                                    <span className="text-[10px] font-medium uppercase tracking-wider text-[#9c8f83]">
                                      Passed
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                  </div>
                )}

                <div className="pt-3 border-t border-[#f0e8dc] flex items-center justify-between">
                  <div className="text-xs text-[#62564d]">
                    {selectedSlot ? (
                      <>
                        Reserved window:{' '}
                        <span className="font-semibold text-[#181310]">
                          {selectedSlot.label} – {formatTime12h(selectedSlot.end_time)}
                        </span>
                      </>
                    ) : (
                      'Pick a time slot to continue'
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={!selectedSlot}
                    onClick={() => setStep(3)}
                    className="btn-primary px-5 text-xs cursor-pointer"
                  >
                    Continue
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </section>
            </div>
          </section>
        )}

        {/* STEP 3: Customer Details Form */}
        {step === 3 && selectedService && selectedSlot && (
          <section className="animate-fade-up grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 bg-white rounded-2xl border border-[#e6ddd0] p-6 shadow-2xs">
              <div className="flex items-center justify-between mb-5">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#181310]">
                    3. Your Contact Details
                  </h2>
                  <p className="text-xs text-[#62564d] mt-0.5">
                    We’ll send your approval email and calendar invite immediately.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#62564d] hover:text-[#9a4e2b] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
              </div>

              {conflictError && (
                <div className="mb-5 p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="text-xs font-bold text-rose-900">Booking Conflict Detected</p>
                    <p className="text-xs text-rose-700 mt-0.5">{conflictError}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setConflictError('');
                        setSelectedSlot(null);
                        setStep(2);
                      }}
                      className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-rose-800 underline cursor-pointer"
                    >
                      Pick another open slot →
                    </button>
                  </div>
                </div>
              )}

              <form onSubmit={handleConfirmBooking} className="space-y-4">
                <div>
                  <label htmlFor="full-name" className="block text-xs font-semibold text-[#3d332c] mb-1.5">
                    Full Name *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#8c7e73] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="full-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={100}
                      autoComplete="name"
                      value={form.full_name}
                      onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                      placeholder="Clara Beaumont"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#b8643c]/25 focus:border-[#b8643c]"
                    />
                  </div>
                  {formErrors.full_name && (
                    <p className="text-[11px] text-rose-600 mt-1">{formErrors.full_name}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="email-address" className="block text-xs font-semibold text-[#3d332c] mb-1.5">
                      Email Address *
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#8c7e73] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="email-address"
                        type="email"
                        required
                        maxLength={150}
                        autoComplete="email"
                        value={form.email}
                        onChange={(e) => setForm({ ...form, email: e.target.value })}
                        placeholder="clara@example.com"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#b8643c]/25 focus:border-[#b8643c]"
                      />
                    </div>
                    {formErrors.email && (
                      <p className="text-[11px] text-rose-600 mt-1">{formErrors.email}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="phone-number" className="block text-xs font-semibold text-[#3d332c] mb-1.5">
                      Phone Number *
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-[#8c7e73] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="phone-number"
                        type="tel"
                        required
                        minLength={7}
                        maxLength={25}
                        pattern="[0-9+\-\s().]{7,25}"
                        title="Enter 7 to 15 digits"
                        autoComplete="tel"
                        value={form.phone}
                        onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        placeholder="+1 (512) 555-0199"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#b8643c]/25 focus:border-[#b8643c]"
                      />
                    </div>
                    {formErrors.phone && (
                      <p className="text-[11px] text-rose-600 mt-1">{formErrors.phone}</p>
                    )}
                  </div>
                </div>

                <div>
                  <label htmlFor="booking-notes" className="block text-xs font-semibold text-[#3d332c] mb-1.5">
                    Styling Notes for {business.business_name} (Optional)
                  </label>
                  <div className="relative">
                    <FileText className="w-4 h-4 text-[#8c7e73] absolute left-3.5 top-3" />
                    <textarea
                      id="booking-notes"
                      rows={3}
                      maxLength={500}
                      value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      placeholder="Any color preferences, sensitivities, or styling goals..."
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#b8643c]/25 focus:border-[#b8643c]"
                    />
                  </div>
                </div>

                {/* Anti-Spam Verification + Optional Turnstile */}
                <div className="p-3.5 rounded-xl bg-[#faf7f2] border border-[#e6ddd0] space-y-2.5">
                  <label className="flex items-center gap-2.5 text-xs font-medium text-[#3d332c] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.humanVerified}
                      onChange={(e) => setForm({ ...form, humanVerified: e.target.checked })}
                      className="rounded border-[#d6cbc0] accent-[#b8643c]"
                    />
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Protected PostgreSQL slot lock & instant reservation</span>
                  </label>
                  {formErrors.humanVerified && (
                    <p className="text-[11px] text-rose-600">{formErrors.humanVerified}</p>
                  )}

                  {isDemoEnabled && (
                    <label className="flex items-center gap-2 text-[11px] text-[#62564d] cursor-pointer pt-1 border-t border-[#e6ddd0]">
                      <input
                        type="checkbox"
                        checked={simulateConflict}
                        onChange={(e) => setSimulateConflict(e.target.checked)}
                        className="rounded border-[#d6cbc0] accent-amber-600"
                      />
                      <span>Sandbox test: Simulate concurrent race-condition conflict on submit</span>
                    </label>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 py-3.5 rounded-xl bg-gradient-to-r from-[#b8643c] to-[#d99b52] hover:from-[#9a4e2b] hover:to-[#b8643c] disabled:opacity-60 text-white text-sm font-bold shadow-md shadow-[#b8643c]/25 transition-all cursor-pointer"
                >
                  {submitting ? 'Confirming appointment...' : 'Confirm Appointment'}
                  <CheckCircle2 className="w-4 h-4" />
                </button>
              </form>
            </div>

            {/* Sticky Summary Card */}
            <aside className="lg:col-span-5 bg-white rounded-2xl border border-[#e6ddd0] p-6 shadow-2xs space-y-4 lg:sticky lg:top-20">
              <div className="flex items-center justify-between border-b border-[#f0e8dc] pb-3">
                <h3 className="text-sm font-display font-bold text-[#181310]">Booking Summary</h3>
                <span className="text-[11px] font-semibold text-[#9a4e2b] bg-[#faf0e6] px-2.5 py-0.5 rounded-full">
                  Atomic Lock
                </span>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <p className="text-[#8c7e73] font-medium">Business</p>
                  <p className="font-bold text-[#181310] text-sm mt-0.5">{business.business_name}</p>
                </div>
                <div>
                  <p className="text-[#8c7e73] font-medium">Service</p>
                  <p className="font-semibold text-[#181310] mt-0.5">{selectedService.name}</p>
                  <p className="text-[#62564d]">{selectedService.duration_minutes} minutes</p>
                </div>
                <div>
                  <p className="text-[#8c7e73] font-medium">Date & Time</p>
                  <p className="font-semibold text-[#181310] mt-0.5">
                    {formatDateReadable(selectedDate)}
                  </p>
                  <p className="text-[#9a4e2b] font-semibold">
                    {selectedSlot.label} – {formatTime12h(selectedSlot.end_time)}
                  </p>
                </div>
              </div>

              <div className="pt-4 border-t border-[#f0e8dc] flex items-center justify-between">
                <span className="text-xs font-semibold text-[#62564d]">Total Due at Visit</span>
                <span className="text-xl font-display font-extrabold text-[#181310]">
                  {formatCurrency(selectedService.price)}
                </span>
              </div>
            </aside>
          </section>
        )}

        {/* STEP 4: Confirmation & Approval Email Screen */}
        {step === 4 && confirmation && (
          <section className="animate-fade-up max-w-2xl mx-auto bg-white rounded-3xl border border-[#e6ddd0] shadow-xl shadow-[#181310]/10 overflow-hidden">
            <div className="bg-gradient-to-r from-[#1f6f5b] via-[#26846c] to-[#1f6f5b] px-6 py-8 text-center text-white">
              <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center mx-auto mb-3">
                <CheckCircle2 className="w-8 h-8 text-white" />
              </div>
              <h2 className="text-2xl font-display font-extrabold">
                Appointment Approved & Confirmed!
              </h2>
              <p className="text-emerald-50 text-sm mt-1">
                Reference ID:{' '}
                <span className="font-mono font-bold bg-white/15 px-2 py-0.5 rounded-md">
                  #{confirmation.booking.id}
                </span>
              </p>
              <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-xs font-semibold text-white">
                <MailCheck className="w-3.5 h-3.5" />
                Confirmed in PostgreSQL for {confirmation.customer.email}
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              <div className="rounded-2xl bg-[#faf7f2] border border-[#e6ddd0] p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <p className="text-[#8c7e73] font-semibold uppercase tracking-wider">Service</p>
                  <p className="text-sm font-bold text-[#181310] mt-1">
                    {confirmation.service.name}
                  </p>
                  <p className="text-[#62564d] mt-0.5">
                    {confirmation.service.duration_minutes} mins •{' '}
                    {formatCurrency(confirmation.service.price)}
                  </p>
                </div>

                <div>
                  <p className="text-[#8c7e73] font-semibold uppercase tracking-wider">
                    Date & Time
                  </p>
                  <p className="text-sm font-bold text-[#181310] mt-1">
                    {formatDateReadable(confirmation.booking.appointment_date)}
                  </p>
                  <p className="text-[#9a4e2b] font-semibold mt-0.5">
                    {formatTime12h(confirmation.booking.start_time)} –{' '}
                    {formatTime12h(confirmation.booking.end_time)}
                  </p>
                </div>

                <div>
                  <p className="text-[#8c7e73] font-semibold uppercase tracking-wider">Client</p>
                  <p className="font-semibold text-[#181310] mt-1">
                    {confirmation.customer.full_name}
                  </p>
                  <p className="text-[#62564d]">{confirmation.customer.email}</p>
                </div>

                <div>
                  <p className="text-[#8c7e73] font-semibold uppercase tracking-wider">Location</p>
                  <p className="font-semibold text-[#181310] mt-1">{business.business_name}</p>
                  <p className="text-[#62564d]">{business.location}</p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() =>
                    downloadBookingICS({
                      referenceId: confirmation.booking.id,
                      businessName: business.business_name,
                      serviceName: confirmation.service.name,
                      appointmentDate: confirmation.booking.appointment_date,
                      startTime: confirmation.booking.start_time,
                      endTime: confirmation.booking.end_time,
                      customerName: confirmation.customer.full_name,
                      notes: confirmation.booking.notes,
                    })
                  }
                  className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-[#b8643c] to-[#d99b52] hover:from-[#9a4e2b] hover:to-[#b8643c] text-white text-xs font-bold shadow-md shadow-[#b8643c]/20 transition-all cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Add to Calendar (.ics)
                </button>
                <button
                  type="button"
                  onClick={handleResetFlow}
                  className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-[#e6ddd0] hover:bg-[#f3ece1] text-[#3d332c] text-xs font-bold transition-all cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[#b8643c]" />
                  Book Another Appointment
                </button>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
