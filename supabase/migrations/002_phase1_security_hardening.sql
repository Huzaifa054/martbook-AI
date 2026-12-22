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
