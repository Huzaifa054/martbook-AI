-- ============================================================================
-- SmartBook AI â€” Multi-Tenant SaaS Database Schema, Security & Atomic RPCs
-- Target: PostgreSQL 15+ / Supabase
-- ============================================================================

-- 1. Required Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 2. Custom Enum Types
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'subscription_tier_enum') THEN
    CREATE TYPE public.subscription_tier_enum AS ENUM ('free', 'premium');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'appointment_status_enum') THEN
    CREATE TYPE public.appointment_status_enum AS ENUM (
      'pending',
      'confirmed',
      'completed',
      'cancelled'
    );
  END IF;
END $$;

-- ============================================================================
-- 3. Security & Validation Helper Functions
-- ============================================================================

-- Sanitize plain text to neutralize HTML/XSS payloads before persistence
CREATE OR REPLACE FUNCTION public.sanitize_plain_text(p_input TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT NULLIF(
    btrim(
      regexp_replace(
        regexp_replace(COALESCE(p_input, ''), '<[^>]*>', '', 'g'),
        'javascript:',
        '',
        'gi'
      )
    ),
    ''
  );
$$;

-- Immutable timestamp range helper required by GIST exclusion constraints
CREATE OR REPLACE FUNCTION public.appointment_tsrange(
  p_date DATE,
  p_start TIME,
  p_end TIME
)
RETURNS tsrange
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT tsrange((p_date + p_start), (p_date + p_end), '[)');
$$;

-- ============================================================================
-- 4. Normalized Multi-Tenant Tables
-- ============================================================================

-- 4.1 Businesses (Tenants) â€” 1:1 with Supabase auth.users
CREATE TABLE IF NOT EXISTS public.businesses (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  business_name TEXT NOT NULL CHECK (char_length(btrim(business_name)) >= 2),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(slug) >= 3),
  category TEXT NOT NULL DEFAULT 'Consultant',
  tagline TEXT,
  location TEXT,
  subscription_tier public.subscription_tier_enum NOT NULL DEFAULT 'free',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4.2 Services offered by each business
CREATE TABLE IF NOT EXISTS public.services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) >= 2),
  description TEXT,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0 AND duration_minutes <= 480),
  price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4.3 Weekly Availability Schedules (0 = Sunday .. 6 = Saturday)
CREATE TABLE IF NOT EXISTS public.availability_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time TIME NOT NULL DEFAULT '09:00',
  end_time TIME NOT NULL DEFAULT '17:00',
  is_closed BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT chk_valid_hours CHECK (is_closed OR end_time > start_time),
  CONSTRAINT uq_business_day UNIQUE (business_id, day_of_week)
);

-- 4.4 Customers (Tenant-isolated CRM profiles)
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(btrim(full_name)) >= 2),
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Unique composite index preventing duplicate customer profiles per business
CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_business_email
  ON public.customers (business_id, lower(email));

-- 4.5 Appointments
CREATE TABLE IF NOT EXISTS public.appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE DEFAULT (
    'SB-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))
  ),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES public.services(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  appointment_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  status public.appointment_status_enum NOT NULL DEFAULT 'confirmed',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_appt_time_order CHECK (end_time > start_time),
  -- Race-Condition & Double-Booking Prevention at PostgreSQL Engine Level
  CONSTRAINT no_overlapping_appointments EXCLUDE USING gist (
    business_id WITH =,
    public.appointment_tsrange(appointment_date, start_time, end_time) WITH &&
  ) WHERE (status IN ('pending', 'confirmed'))
);

-- 4.6 Anti-Spam Rate-Limit Audit Log (Server-side protection)
CREATE TABLE IF NOT EXISTS public.booking_rate_limits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  client_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 5. Performance Indexes
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_businesses_slug ON public.businesses (slug);
CREATE INDEX IF NOT EXISTS idx_services_business_active ON public.services (business_id, is_active);
CREATE INDEX IF NOT EXISTS idx_schedules_business_day ON public.availability_schedules (business_id, day_of_week);
CREATE INDEX IF NOT EXISTS idx_customers_business_id ON public.customers (business_id);

CREATE INDEX IF NOT EXISTS idx_appointments_business_id ON public.appointments (business_id);
CREATE INDEX IF NOT EXISTS idx_appointments_date ON public.appointments (appointment_date);
CREATE INDEX IF NOT EXISTS idx_appointments_status ON public.appointments (status);
CREATE INDEX IF NOT EXISTS idx_appointments_lookup
  ON public.appointments (business_id, appointment_date, status);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window
  ON public.booking_rate_limits (business_id, client_key, created_at DESC);

-- ============================================================================
-- 6. Row-Level Security (RLS) Multi-Tenant Isolation
-- ============================================================================

ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.availability_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_rate_limits ENABLE ROW LEVEL SECURITY;

-- 6.1 Businesses Policies
DROP POLICY IF EXISTS "Public can view active businesses" ON public.businesses;
CREATE POLICY "Public can view active businesses"
  ON public.businesses FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR auth.uid() = id);

DROP POLICY IF EXISTS "Owner can insert own business" ON public.businesses;
CREATE POLICY "Owner can insert own business"
  ON public.businesses FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Owner can update own business" ON public.businesses;
CREATE POLICY "Owner can update own business"
  ON public.businesses FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 6.2 Services Policies
DROP POLICY IF EXISTS "Public can view active services" ON public.services;
CREATE POLICY "Public can view active services"
  ON public.services FOR SELECT
  TO anon, authenticated
  USING (
    (is_active = true AND EXISTS (
      SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.is_active = true
    ))
    OR auth.uid() = business_id
  );

DROP POLICY IF EXISTS "Owner can manage own services" ON public.services;
CREATE POLICY "Owner can manage own services"
  ON public.services FOR ALL
  TO authenticated
  USING (auth.uid() = business_id)
  WITH CHECK (auth.uid() = business_id);

-- 6.3 Availability Schedules Policies
DROP POLICY IF EXISTS "Public can view business schedules" ON public.availability_schedules;
CREATE POLICY "Public can view business schedules"
  ON public.availability_schedules FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.is_active = true)
    OR auth.uid() = business_id
  );

DROP POLICY IF EXISTS "Owner can manage own schedules" ON public.availability_schedules;
CREATE POLICY "Owner can manage own schedules"
  ON public.availability_schedules FOR ALL
  TO authenticated
  USING (auth.uid() = business_id)
  WITH CHECK (auth.uid() = business_id);

-- 6.4 Customers Policies (STRICT: Zero Public Access to Customer PII)
DROP POLICY IF EXISTS "Owner can manage own customers" ON public.customers;
CREATE POLICY "Owner can manage own customers"
  ON public.customers FOR ALL
  TO authenticated
  USING (auth.uid() = business_id)
  WITH CHECK (auth.uid() = business_id);

-- 6.5 Appointments Policies (STRICT: Owners only; Public reads availability via RPC)
DROP POLICY IF EXISTS "Owner can manage own appointments" ON public.appointments;
CREATE POLICY "Owner can manage own appointments"
  ON public.appointments FOR ALL
  TO authenticated
  USING (auth.uid() = business_id)
  WITH CHECK (auth.uid() = business_id);

-- 6.6 Rate Limits (No direct client access; managed internally by SECURITY DEFINER RPC)
DROP POLICY IF EXISTS "Deny all direct access to rate limits" ON public.booking_rate_limits;
CREATE POLICY "Deny all direct access to rate limits"
  ON public.booking_rate_limits FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- ============================================================================
-- 7. Dynamic Slot Calculation RPC (Zero PII Exposed)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_public_available_slots(
  p_business_id UUID,
  p_service_id UUID,
  p_selected_date DATE
)
RETURNS TABLE (
  start_time TIME,
  end_time TIME
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_duration INTEGER;
  v_day_of_week INTEGER;
  v_sched RECORD;
  v_step_minutes INTEGER;
  v_cursor TIME;
  v_slot_end TIME;
BEGIN
  -- Validate business & service
  SELECT s.duration_minutes
  INTO v_duration
  FROM public.services s
  JOIN public.businesses b ON b.id = s.business_id
  WHERE s.id = p_service_id
    AND s.business_id = p_business_id
    AND s.is_active = true
    AND b.is_active = true;

  IF v_duration IS NULL THEN
    RETURN;
  END IF;

  IF p_selected_date < CURRENT_DATE THEN
    RETURN;
  END IF;

  v_day_of_week := EXTRACT(DOW FROM p_selected_date)::INTEGER;

  SELECT *
  INTO v_sched
  FROM public.availability_schedules a
  WHERE a.business_id = p_business_id
    AND a.day_of_week = v_day_of_week;

  IF NOT FOUND OR v_sched.is_closed THEN
    RETURN;
  END IF;

  v_step_minutes := CASE WHEN v_duration < 30 THEN 15 ELSE 30 END;
  v_cursor := v_sched.start_time;

  WHILE (v_cursor + make_interval(mins => v_duration)) <= v_sched.end_time LOOP
    v_slot_end := (v_cursor + make_interval(mins => v_duration))::TIME;

    -- Skip past time slots if booking for today (15-min buffer)
    IF p_selected_date = CURRENT_DATE AND v_cursor <= (LOCALTIME + INTERVAL '15 minutes')::TIME THEN
      v_cursor := (v_cursor + make_interval(mins => v_step_minutes))::TIME;
      CONTINUE;
    END IF;

    -- Check non-cancelled appointment overlaps
    IF NOT EXISTS (
      SELECT 1
      FROM public.appointments ap
      WHERE ap.business_id = p_business_id
        AND ap.appointment_date = p_selected_date
        AND ap.status IN ('pending', 'confirmed')
        AND v_cursor < ap.end_time
        AND v_slot_end > ap.start_time
    ) THEN
      start_time := v_cursor;
      end_time := v_slot_end;
      RETURN NEXT;
    END IF;

    v_cursor := (v_cursor + make_interval(mins => v_step_minutes))::TIME;
  END LOOP;
END;
$$;

-- ============================================================================
-- 8. Atomic Public Booking RPC (FOR UPDATE Lock + XSS + Validation + Rate Limit)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_public_booking(
  p_business_id UUID,
  p_service_id UUID,
  p_appointment_date DATE,
  p_start_time TIME,
  p_full_name TEXT,
  p_email TEXT,
  p_phone TEXT,
  p_notes TEXT DEFAULT NULL,
  p_client_fingerprint TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_name TEXT;
  v_clean_email TEXT;
  v_clean_phone TEXT;
  v_clean_notes TEXT;
  v_rate_key TEXT;
  v_recent_attempts INTEGER;
  v_service RECORD;
  v_schedule RECORD;
  v_end_time TIME;
  v_customer_id UUID;
  v_appt RECORD;
BEGIN
  -- 1. Sanitize & Validate Inputs
  v_clean_name := public.sanitize_plain_text(p_full_name);
  v_clean_email := lower(btrim(COALESCE(p_email, '')));
  v_clean_phone := public.sanitize_plain_text(p_phone);
  v_clean_notes := public.sanitize_plain_text(p_notes);

  IF v_clean_name IS NULL OR char_length(v_clean_name) < 2 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Full name must be at least 2 characters.';
  END IF;

  IF v_clean_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid email format.';
  END IF;

  IF v_clean_phone IS NULL OR regexp_replace(v_clean_phone, '[^0-9]', '', 'g') !~ '^\d{7,15}$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid phone number format.';
  END IF;

  IF p_appointment_date < CURRENT_DATE THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Cannot book appointments in the past.';
  END IF;

  -- 2. Anti-Spam Rate Limiting (Max 5 public bookings per 15 mins per email/fingerprint)
  v_rate_key := COALESCE(NULLIF(btrim(p_client_fingerprint), ''), v_clean_email);
  SELECT count(*)
  INTO v_recent_attempts
  FROM public.booking_rate_limits
  WHERE business_id = p_business_id
    AND client_key = v_rate_key
    AND created_at > (now() - INTERVAL '15 minutes');

  IF v_recent_attempts >= 5 THEN
    RAISE EXCEPTION 'RATE_LIMIT: Too many booking requests. Please wait a few minutes before trying again.';
  END IF;

  INSERT INTO public.booking_rate_limits (business_id, client_key)
  VALUES (p_business_id, v_rate_key);

  -- 3. Verify Active Business & Service (never trust client price or end_time)
  SELECT s.*
  INTO v_service
  FROM public.services s
  JOIN public.businesses b ON b.id = s.business_id
  WHERE s.id = p_service_id
    AND s.business_id = p_business_id
    AND s.is_active = true
    AND b.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Selected service is unavailable.';
  END IF;

  -- Calculate end_time strictly server-side
  v_end_time := (p_start_time + make_interval(mins => v_service.duration_minutes))::TIME;

  -- 4. Lock the business schedule window FOR UPDATE to serialize concurrent bookings
  SELECT *
  INTO v_schedule
  FROM public.availability_schedules
  WHERE business_id = p_business_id
    AND day_of_week = EXTRACT(DOW FROM p_appointment_date)::INTEGER
  FOR UPDATE;

  IF NOT FOUND OR v_schedule.is_closed THEN
    RAISE EXCEPTION 'OUTSIDE_HOURS: Business is closed on the selected date.';
  END IF;

  IF p_start_time < v_schedule.start_time OR v_end_time > v_schedule.end_time THEN
    RAISE EXCEPTION 'OUTSIDE_HOURS: Selected time is outside business working hours.';
  END IF;

  -- 5. Verify no overlapping non-cancelled appointment exists
  IF EXISTS (
    SELECT 1
    FROM public.appointments ap
    WHERE ap.business_id = p_business_id
      AND ap.appointment_date = p_appointment_date
      AND ap.status IN ('pending', 'confirmed')
      AND p_start_time < ap.end_time
      AND v_end_time > ap.start_time
  ) THEN
    RAISE EXCEPTION 'SLOT_CONFLICT: This time slot was just reserved by another client.';
  END IF;

  -- 6. Upsert Customer Profile by (business_id, lower(email))
  INSERT INTO public.customers (business_id, full_name, email, phone)
  VALUES (p_business_id, v_clean_name, v_clean_email, v_clean_phone)
  ON CONFLICT (business_id, lower(email))
  DO UPDATE SET
    full_name = EXCLUDED.full_name,
    phone = EXCLUDED.phone
  RETURNING id INTO v_customer_id;

  -- 7. Insert Atomic Appointment
  INSERT INTO public.appointments (
    business_id,
    service_id,
    customer_id,
    appointment_date,
    start_time,
    end_time,
    status,
    notes
  )
  VALUES (
    p_business_id,
    p_service_id,
    v_customer_id,
    p_appointment_date,
    p_start_time,
    v_end_time,
    'confirmed',
    v_clean_notes
  )
  RETURNING * INTO v_appt;

  RETURN jsonb_build_object(
    'id', v_appt.id,
    'reference_code', v_appt.reference_code,
    'business_id', v_appt.business_id,
    'service_id', v_appt.service_id,
    'customer_id', v_appt.customer_id,
    'appointment_date', v_appt.appointment_date,
    'start_time', to_char(v_appt.start_time, 'HH24:MI'),
    'end_time', to_char(v_appt.end_time, 'HH24:MI'),
    'status', v_appt.status,
    'notes', v_appt.notes,
    'created_at', v_appt.created_at
  );

EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'SLOT_CONFLICT: This time slot was just reserved by another client.';
END;
$$;

-- Grant execution of public RPCs to anonymous & logged-in callers
GRANT EXECUTE ON FUNCTION public.get_public_available_slots(UUID, UUID, DATE) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_booking(UUID, UUID, DATE, TIME, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
-- Phase 1 security hardening. This migration intentionally leaves 001 unchanged.

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS time_zone TEXT NOT NULL DEFAULT 'Asia/Karachi';

-- Only service_role may execute the public booking RPC. The public-book Edge
-- Function is the only gateway and performs Turnstile + IP/email rate checks.
REVOKE EXECUTE ON FUNCTION public.create_public_booking(UUID, UUID, DATE, TIME, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_booking(UUID, UUID, DATE, TIME, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO service_role;

-- Keep public availability readable, but prevent callers from reading or writing
-- booking rate-limit rows directly.
REVOKE ALL ON TABLE public.booking_rate_limits FROM anon, authenticated;

-- Owners may edit business presentation fields only; subscription and activation
-- are server-controlled.
REVOKE INSERT, UPDATE ON public.businesses FROM authenticated;
GRANT INSERT (id, business_name, slug, category, tagline, location, time_zone)
  ON public.businesses TO authenticated;
GRANT UPDATE (business_name, slug, category, tagline, location, time_zone)
  ON public.businesses TO authenticated;

-- Service activation is changed only through the owner-checked RPC below.
REVOKE INSERT, UPDATE ON public.services FROM authenticated;
GRANT INSERT (business_id, name, description, duration_minutes, price)
  ON public.services TO authenticated;
GRANT UPDATE (name, description, duration_minutes, price)
  ON public.services TO authenticated;

CREATE OR REPLACE FUNCTION public.set_service_active(
  p_service_id UUID,
  p_is_active BOOLEAN
)
RETURNS public.services
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_service public.services;
BEGIN
  UPDATE public.services
  SET is_active = p_is_active
  WHERE id = p_service_id
    AND business_id = auth.uid()
  RETURNING * INTO v_service;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Service not found.';
  END IF;

  RETURN v_service;
END;
$$;

REVOKE ALL ON FUNCTION public.set_service_active(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_service_active(UUID, BOOLEAN) TO authenticated;

-- Rate-limit both dimensions in one service-role-only function.
CREATE OR REPLACE FUNCTION public.reserve_public_booking_rate_limits(
  p_business_id UUID,
  p_ip_key TEXT,
  p_email_key TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ip_attempts INTEGER;
  v_email_attempts INTEGER;
BEGIN
  SELECT count(*) INTO v_ip_attempts
  FROM public.booking_rate_limits
  WHERE business_id = p_business_id
    AND client_key = p_ip_key
    AND created_at > now() - INTERVAL '15 minutes';

  SELECT count(*) INTO v_email_attempts
  FROM public.booking_rate_limits
  WHERE business_id = p_business_id
    AND client_key = p_email_key
    AND created_at > now() - INTERVAL '15 minutes';

  IF v_ip_attempts >= 5 OR v_email_attempts >= 5 THEN
    RAISE EXCEPTION 'RATE_LIMIT: Too many booking requests. Please wait a few minutes before trying again.';
  END IF;

  INSERT INTO public.booking_rate_limits (business_id, client_key)
  VALUES (p_business_id, p_ip_key), (p_business_id, p_email_key);
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_public_booking_rate_limits(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_public_booking_rate_limits(UUID, TEXT, TEXT) TO service_role;

-- Rebuild the RPC with business-local time and an exact slot check. It remains
-- service-role-only and is called by public-book after gateway validation.
CREATE OR REPLACE FUNCTION public.create_public_booking(
  p_business_id UUID,
  p_service_id UUID,
  p_appointment_date DATE,
  p_start_time TIME,
  p_full_name TEXT,
  p_email TEXT,
  p_phone TEXT,
  p_notes TEXT DEFAULT NULL,
  p_client_fingerprint TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_name TEXT := public.sanitize_plain_text(p_full_name);
  v_clean_email TEXT := lower(btrim(COALESCE(p_email, '')));
  v_clean_phone TEXT := public.sanitize_plain_text(p_phone);
  v_clean_notes TEXT := public.sanitize_plain_text(p_notes);
  v_service RECORD;
  v_schedule RECORD;
  v_end_time TIME;
  v_customer_id UUID;
  v_appt RECORD;
  v_time_zone TEXT;
  v_local_now TIMESTAMP;
  v_local_date DATE;
  v_rate_key TEXT;
BEGIN
  IF v_clean_name IS NULL OR char_length(v_clean_name) < 2 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Full name must be at least 2 characters.';
  END IF;
  IF v_clean_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid email format.';
  END IF;
  IF v_clean_phone IS NULL OR regexp_replace(v_clean_phone, '[^0-9]', '', 'g') !~ '^\d{7,15}$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid phone number format.';
  END IF;

  SELECT b.time_zone
  INTO v_time_zone
  FROM public.businesses b
  WHERE b.id = p_business_id
    AND b.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Selected business is unavailable.';
  END IF;

  SELECT s.*
  INTO v_service
  FROM public.services s
  WHERE s.id = p_service_id
    AND s.business_id = p_business_id
    AND s.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Selected service is unavailable.';
  END IF;

  v_local_now := now() AT TIME ZONE COALESCE(NULLIF(v_time_zone, ''), 'Asia/Karachi');
  v_local_date := v_local_now::DATE;
  IF p_appointment_date < v_local_date
     OR (p_appointment_date = v_local_date AND p_start_time <= (v_local_now::TIME + INTERVAL '15 minutes')::TIME) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: This appointment time has already passed.';
  END IF;

  v_end_time := (p_start_time + make_interval(mins => v_service.duration_minutes))::TIME;

  SELECT * INTO v_schedule
  FROM public.availability_schedules
  WHERE business_id = p_business_id
    AND day_of_week = EXTRACT(DOW FROM p_appointment_date)::INTEGER
  FOR UPDATE;

  IF NOT FOUND OR v_schedule.is_closed THEN
    RAISE EXCEPTION 'OUTSIDE_HOURS: Business is closed on the selected date.';
  END IF;
  IF p_start_time < v_schedule.start_time OR v_end_time > v_schedule.end_time THEN
    RAISE EXCEPTION 'OUTSIDE_HOURS: Selected time is outside business working hours.';
  END IF;

  -- A valid slot must match the slot engine's 15/30 minute grid.
  IF MOD(
    EXTRACT(EPOCH FROM (p_start_time - v_schedule.start_time))::INTEGER / 60,
    CASE WHEN v_service.duration_minutes < 30 THEN 15 ELSE 30 END
  ) <> 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Selected time is not an available slot.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.appointments ap
    WHERE ap.business_id = p_business_id
      AND ap.appointment_date = p_appointment_date
      AND ap.status IN ('pending', 'confirmed')
      AND p_start_time < ap.end_time
      AND v_end_time > ap.start_time
  ) THEN
    RAISE EXCEPTION 'SLOT_CONFLICT: This time slot was just reserved by another client.';
  END IF;

  INSERT INTO public.customers (business_id, full_name, email, phone)
  VALUES (p_business_id, v_clean_name, v_clean_email, v_clean_phone)
  ON CONFLICT (business_id, lower(email)) DO UPDATE
    SET full_name = EXCLUDED.full_name, phone = EXCLUDED.phone
  RETURNING id INTO v_customer_id;

  INSERT INTO public.appointments (
    business_id, service_id, customer_id, appointment_date, start_time, end_time, status, notes
  ) VALUES (
    p_business_id, p_service_id, v_customer_id, p_appointment_date, p_start_time,
    v_end_time, 'confirmed', v_clean_notes
  ) RETURNING * INTO v_appt;

  RETURN jsonb_build_object(
    'id', v_appt.id,
    'reference_code', v_appt.reference_code,
    'business_id', v_appt.business_id,
    'service_id', v_appt.service_id,
    'customer_id', v_appt.customer_id,
    'appointment_date', v_appt.appointment_date,
    'start_time', to_char(v_appt.start_time, 'HH24:MI'),
    'end_time', to_char(v_appt.end_time, 'HH24:MI'),
    'status', v_appt.status,
    'notes', v_appt.notes,
    'created_at', v_appt.created_at
  );
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'SLOT_CONFLICT: This time slot was just reserved by another client.';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_public_booking(UUID, UUID, DATE, TIME, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_booking(UUID, UUID, DATE, TIME, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO service_role;
-- Enable direct tenant RLS access for native Supabase Email OTP sessions.
-- Safe to run whether or not 003_phase2_email_otp.sql was applied previously.

DROP POLICY IF EXISTS "Portal unlock required for customer access" ON public.customers;
DROP POLICY IF EXISTS "Portal unlock required for appointment access" ON public.appointments;
DROP POLICY IF EXISTS "Portal unlock required for business access" ON public.businesses;
DROP POLICY IF EXISTS "Portal unlock required for service access" ON public.services;
DROP POLICY IF EXISTS "Portal unlock required for schedule access" ON public.availability_schedules;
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
