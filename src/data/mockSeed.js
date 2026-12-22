import { addDaysISO, getLocalISODate } from '../utils/bookingUtils';

const today = getLocalISODate();
const tomorrow = addDaysISO(today, 1);
const dayAfter = addDaysISO(today, 2);
const yesterday = addDaysISO(today, -1);

function buildDefaultSchedule(businessId, customOverrides = {}) {
  return [0, 1, 2, 3, 4, 5, 6].map((day) => {
    const isSunday = day === 0;
    const isSaturday = day === 6;
    const override = customOverrides[day] || {};
    return {
      id: `sched-${businessId}-${day}`,
      business_id: businessId,
      day_of_week: day,
      start_time: override.start_time || (isSaturday ? '10:00' : '09:00'),
      end_time: override.end_time || (isSaturday ? '15:00' : '18:00'),
      is_closed: override.is_closed !== undefined ? override.is_closed : isSunday,
    };
  });
}

export const INITIAL_SEED = {
  businesses: [
    {
      id: 'biz-brightsmile',
      owner_email: 'dr.sarah@brightsmile.io',
      business_name: 'BrightSmile Dental Studio',
      slug: 'brightsmile-dental',
      category: 'Dental Clinic',
      tagline: 'Modern preventive & cosmetic dentistry with zero waiting room friction.',
      location: 'Suite 402, Health Plaza, Austin TX',
      subscription_tier: 'free',
      created_at: '2026-11-12T09:00:00Z',
    },
    {
      id: 'biz-lumiere',
      owner_email: 'studio@lumieresalon.co',
      business_name: 'Lumière Hair & Aesthetics',
      slug: 'lumiere-salon',
      category: 'Salon & Spa',
      tagline: 'Precision cuts, botanical color treatments, and scalp rituals.',
      location: '218 Mercer Ave, Downtown',
      subscription_tier: 'premium',
      created_at: '2026-11-18T10:30:00Z',
    },
    {
      id: 'biz-apex',
      owner_email: 'advisory@apexconsult.io',
      business_name: 'Apex Strategy & Tax Advisory',
      slug: 'apex-consulting',
      category: 'Consultant',
      tagline: '1-on-1 startup financial modeling, tax strategy, and fractional CFO sessions.',
      location: 'Remote / Google Meet & San Francisco',
      subscription_tier: 'premium',
      created_at: '2026-11-22T14:00:00Z',
    },
  ],

  services: [
    // BrightSmile Dental
    {
      id: 'srv-bs-1',
      business_id: 'biz-brightsmile',
      name: 'Comprehensive Dental Exam & Cleaning',
      description: 'Digital X-rays, ultrasonic scaling, polish, and personalized oral care plan.',
      duration_minutes: 45,
      price: 120,
      is_active: true,
    },
    {
      id: 'srv-bs-2',
      business_id: 'biz-brightsmile',
      name: 'LED Laser Teeth Whitening',
      description: 'In-chair sensitivity-free enamel brightening up to 6 shades in one visit.',
      duration_minutes: 60,
      price: 240,
      is_active: true,
    },
    {
      id: 'srv-bs-3',
      business_id: 'biz-brightsmile',
      name: 'Invisalign & Clear Aligner Consult',
      description: '3D intraoral scan with instant digital smile simulation and timeline estimate.',
      duration_minutes: 30,
      price: 65,
      is_active: true,
    },
    {
      id: 'srv-bs-4',
      business_id: 'biz-brightsmile',
      name: 'Emergency Toothache Relief',
      description: 'Same-day diagnostic exam, pain management, and urgent stabilization.',
      duration_minutes: 30,
      price: 95,
      is_active: true,
    },
    {
      id: 'srv-bs-5',
      business_id: 'biz-brightsmile',
      name: 'Seasonal Fluoride Booster (Archived)',
      description: 'Quick mineral varnish add-on for pediatric and adult patients.',
      duration_minutes: 15,
      price: 35,
      is_active: false,
    },

    // Lumiere Salon
    {
      id: 'srv-lum-1',
      business_id: 'biz-lumiere',
      name: 'Signature Cut & Blowout',
      description: 'Tailored consultation, relaxing wash ritual, precision haircut, and silk finish.',
      duration_minutes: 60,
      price: 95,
      is_active: true,
    },
    {
      id: 'srv-lum-2',
      business_id: 'biz-lumiere',
      name: 'Balayage & Gloss Treatment',
      description: 'Hand-painted dimensional color paired with bond-building botanical gloss.',
      duration_minutes: 120,
      price: 220,
      is_active: true,
    },
    {
      id: 'srv-lum-3',
      business_id: 'biz-lumiere',
      name: 'Keratin Express Smoothing',
      description: 'Frizz-control amino treatment lasting up to 10 weeks with mirror shine.',
      duration_minutes: 90,
      price: 175,
      is_active: true,
    },

    // Apex Consulting
    {
      id: 'srv-apx-1',
      business_id: 'biz-apex',
      name: 'Startup Financial Strategy Call',
      description: 'Deep-dive review of burn rate, unit economics, and investor readiness.',
      duration_minutes: 45,
      price: 180,
      is_active: true,
    },
    {
      id: 'srv-apx-2',
      business_id: 'biz-apex',
      name: 'Quarterly Tax Optimization Audit',
      description: 'Entity structuring, R&D credits review, and quarterly filing roadmap.',
      duration_minutes: 60,
      price: 250,
      is_active: true,
    },
  ],

  availability_schedules: [
    ...buildDefaultSchedule('biz-brightsmile', {
      6: { start_time: '09:30', end_time: '14:30', is_closed: false },
    }),
    ...buildDefaultSchedule('biz-lumiere', {
      1: { start_time: '10:00', end_time: '19:00', is_closed: true },
      6: { start_time: '09:00', end_time: '18:00', is_closed: false },
    }),
    ...buildDefaultSchedule('biz-apex', {
      6: { start_time: '10:00', end_time: '14:00', is_closed: true },
    }),
  ],

  customers: [
    {
      id: 'cust-1',
      business_id: 'biz-brightsmile',
      full_name: 'Elena Rostova',
      email: 'elena.rostova@gmail.com',
      phone: '+1 (512) 555-0148',
      created_at: '2026-10-14T11:20:00Z',
    },
    {
      id: 'cust-2',
      business_id: 'biz-brightsmile',
      full_name: 'Marcus Vance',
      email: 'mvance@outlook.com',
      phone: '+1 (512) 555-0192',
      created_at: '2026-10-29T15:45:00Z',
    },
    {
      id: 'cust-3',
      business_id: 'biz-brightsmile',
      full_name: 'Ayesha Siddiqui',
      email: 'ayesha.s@proton.me',
      phone: '+1 (512) 555-0174',
      created_at: '2026-11-04T09:10:00Z',
    },
    {
      id: 'cust-4',
      business_id: 'biz-brightsmile',
      full_name: 'Daniel Brooks',
      email: 'dbrooks.tx@yahoo.com',
      phone: '+1 (512) 555-0123',
      created_at: '2026-11-20T16:00:00Z',
    },
    {
      id: 'cust-5',
      business_id: 'biz-lumiere',
      full_name: 'Clara Beaumont',
      email: 'clara.b@icloud.com',
      phone: '+1 (212) 555-0188',
      created_at: '2026-11-25T13:15:00Z',
    },
  ],

  appointments: [
    {
      id: 'SB-8041',
      business_id: 'biz-brightsmile',
      service_id: 'srv-bs-1',
      customer_id: 'cust-1',
      appointment_date: today,
      start_time: '09:30',
      end_time: '10:15',
      status: 'completed',
      notes: 'Requested gentle ultrasonic scaling.',
      created_at: '2026-12-05T10:00:00Z',
    },
    {
      id: 'SB-8042',
      business_id: 'biz-brightsmile',
      service_id: 'srv-bs-2',
      customer_id: 'cust-2',
      appointment_date: today,
      start_time: '11:00',
      end_time: '12:00',
      status: 'confirmed',
      notes: 'First time teeth whitening before wedding.',
      created_at: '2026-12-06T14:22:00Z',
    },
    {
      id: 'SB-8043',
      business_id: 'biz-brightsmile',
      service_id: 'srv-bs-3',
      customer_id: 'cust-3',
      appointment_date: today,
      start_time: '14:30',
      end_time: '15:00',
      status: 'pending',
      notes: 'Interested in 6-month upper arch alignment.',
      created_at: '2026-12-07T09:15:00Z',
    },
    {
      id: 'SB-8044',
      business_id: 'biz-brightsmile',
      service_id: 'srv-bs-4',
      customer_id: 'cust-4',
      appointment_date: today,
      start_time: '16:00',
      end_time: '16:30',
      status: 'confirmed',
      notes: 'Mild cold sensitivity on lower right molar.',
      created_at: '2026-12-08T08:05:00Z',
    },
    {
      id: 'SB-8045',
      business_id: 'biz-brightsmile',
      service_id: 'srv-bs-1',
      customer_id: 'cust-1',
      appointment_date: tomorrow,
      start_time: '10:00',
      end_time: '10:45',
      status: 'confirmed',
      notes: 'Follow-up checkup.',
      created_at: '2026-12-08T11:30:00Z',
    },
    {
      id: 'SB-8046',
      business_id: 'biz-brightsmile',
      service_id: 'srv-bs-2',
      customer_id: 'cust-3',
      appointment_date: dayAfter,
      start_time: '13:00',
      end_time: '14:00',
      status: 'pending',
      notes: '',
      created_at: '2026-12-08T13:45:00Z',
    },
    {
      id: 'SB-8040',
      business_id: 'biz-brightsmile',
      service_id: 'srv-bs-1',
      customer_id: 'cust-2',
      appointment_date: yesterday,
      start_time: '15:00',
      end_time: '15:45',
      status: 'completed',
      notes: 'Routine 6-month hygiene visit.',
      created_at: '2026-12-01T12:00:00Z',
    },
    {
      id: 'SB-9012',
      business_id: 'biz-lumiere',
      service_id: 'srv-lum-1',
      customer_id: 'cust-5',
      appointment_date: today,
      start_time: '12:00',
      end_time: '13:00',
      status: 'confirmed',
      notes: 'Prefers warm copper gloss finish.',
      created_at: '2026-12-07T16:10:00Z',
    },
  ],
};
