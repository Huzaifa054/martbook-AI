import { z } from 'zod';

const timeHHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be in HH:MM (24h) format');
const dateISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');
const safeId = z
  .string()
  .min(2)
  .max(80)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid identifier format');
const slugSchema = z
  .string()
  .min(3)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain only lowercase letters, numbers, and single hyphens');
const phoneSchema = z
  .string()
  .min(7)
  .max(25)
  .refine((val) => /^\d{7,15}$/.test(val.replace(/[\s\-().+]/g, '')), {
    message: 'Phone number must contain 7 to 15 digits',
  });

const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be 128 characters or fewer')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/\d/, 'Password must include a number');

export const authSchemas = {
  register: {
    body: z.object({
      email: z.string().trim().toLowerCase().email('Invalid email format').max(150),
      password: strongPasswordSchema,
      full_name: z.string().trim().min(2).max(100),
      business_name: z.string().trim().min(2).max(100),
      slug: slugSchema,
      category: z.string().trim().min(2).max(60).optional(),
      location: z.string().trim().max(120).optional(),
      tagline: z.string().trim().max(200).optional(),
    }).strict(), // Rejects unexpected fields like `role: "admin"` (mass-assignment defense)
  },
  login: {
    body: z.object({
      email: z.string().trim().toLowerCase().email('Invalid email format').max(150),
      password: z.string().min(1, 'Password is required').max(128),
    }).strict(),
  },
  resetPassword: {
    body: z.object({
      email: z.string().trim().toLowerCase().email('Invalid email format').max(150),
    }).strict(),
  },
};

export const idParamSchema = {
  params: z.object({
    id: safeId,
  }),
};

export const businessSchemas = {
  update: {
    params: z.object({ id: safeId }),
    body: z
      .object({
        business_name: z.string().trim().min(2).max(100).optional(),
        category: z.string().trim().min(2).max(60).optional(),
        tagline: z.string().trim().max(200).optional(),
        location: z.string().trim().max(120).optional(),
      })
      .strict(), // Prevents tampering with owner_id or subscription_tier
  },
};

export const serviceSchemas = {
  create: {
    body: z
      .object({
        name: z.string().trim().min(2).max(100),
        description: z.string().trim().max(500).optional().default(''),
        duration_minutes: z.number().int().min(5).max(480),
        price: z.number().finite().min(0).max(100000),
        is_active: z.boolean().optional().default(true),
      })
      .strict(),
  },
  update: {
    params: z.object({ id: safeId }),
    body: z
      .object({
        name: z.string().trim().min(2).max(100).optional(),
        description: z.string().trim().max(500).optional(),
        duration_minutes: z.number().int().min(5).max(480).optional(),
        price: z.number().finite().min(0).max(100000).optional(),
        is_active: z.boolean().optional(),
      })
      .strict(),
  },
};

export const customerSchemas = {
  create: {
    body: z
      .object({
        full_name: z.string().trim().min(2).max(100),
        email: z.string().trim().toLowerCase().email().max(150),
        phone: phoneSchema,
      })
      .strict(),
  },
};

export const appointmentSchemas = {
  updateStatus: {
    params: z.object({ id: safeId }),
    body: z
      .object({
        status: z.enum(['pending', 'confirmed', 'completed', 'cancelled']),
      })
      .strict(),
  },
};

export const availabilitySchemas = {
  update: {
    body: z
      .object({
        days: z
          .array(
            z
              .object({
                day_of_week: z.number().int().min(0).max(6),
                start_time: timeHHMM,
                end_time: timeHHMM,
                is_closed: z.boolean(),
              })
              .strict()
              .refine((d) => d.is_closed || d.end_time > d.start_time, {
                message: 'Closing time must be after opening time',
              })
          )
          .min(1)
          .max(7),
      })
      .strict(),
  },
};

export const publicSchemas = {
  bySlug: {
    params: z.object({ slug: slugSchema }),
  },
  slots: {
    query: z.object({
      business_id: safeId,
      service_id: safeId,
      date: dateISO,
    }),
  },
  booking: {
    body: z
      .object({
        business_id: safeId,
        service_id: safeId,
        appointment_date: dateISO,
        start_time: timeHHMM,
        full_name: z.string().trim().min(2).max(100),
        email: z.string().trim().toLowerCase().email().max(150),
        phone: phoneSchema,
        notes: z.string().trim().max(500).optional().default(''),
      })
      .strict(),
  },
};
