-- Enable direct PostgreSQL public booking RPC, username-based portal ownership,
-- explicit role table privileges for authenticated owners, and immediate schema reload.

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS owner_username TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_businesses_owner_username
  ON public.businesses (lower(owner_username))
  WHERE owner_username IS NOT NULL;

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Businesses & Services (column-restricted writes for authenticated owners)
GRANT SELECT ON public.businesses, public.services, public.availability_schedules TO anon, authenticated;
GRANT INSERT (id, business_name, slug, category, tagline, location, time_zone, owner_username)
  ON public.businesses TO authenticated;
GRANT UPDATE (business_name, slug, category, tagline, location, time_zone, owner_username)
  ON public.businesses TO authenticated;
GRANT DELETE ON public.services TO authenticated;

-- Availability Schedules, Customers & Appointments (RLS enforces auth.uid() = business_id)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.availability_schedules TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.appointments TO authenticated;

-- Allow frontend public booking directly through the PostgreSQL atomic booking RPC
GRANT EXECUTE ON FUNCTION public.get_public_available_slots(UUID, UUID, DATE)
  TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_booking(UUID, UUID, DATE, TIME, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO anon, authenticated;

-- Seed default Mon-Fri 09:00-17:00 schedules for any existing business missing schedules
INSERT INTO public.availability_schedules (business_id, day_of_week, start_time, end_time, is_closed)
SELECT b.id, d.day, '09:00'::time, '17:00'::time, (d.day IN (0, 6))
FROM public.businesses b
CROSS JOIN (VALUES (0), (1), (2), (3), (4), (5), (6)) AS d(day)
WHERE NOT EXISTS (
  SELECT 1 FROM public.availability_schedules s WHERE s.business_id = b.id
)
ON CONFLICT (business_id, day_of_week) DO NOTHING;

-- Force PostgREST to reload its schema cache immediately.
NOTIFY pgrst, 'reload schema';
