-- ============================================================================
-- SmartBook AI — Final Security Lab Hardening (Migration 006)
-- Class: SP25-BSE-C | End-to-End Web Application Security
-- ============================================================================

-- 1. Pin search_path on SQL helper functions (prevents search_path hijacking)
CREATE OR REPLACE FUNCTION public.sanitize_plain_text(p_input TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT NULLIF(
    pg_catalog.btrim(
      pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(
          pg_catalog.regexp_replace(COALESCE(p_input, ''), E'[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]', '', 'g'),
          '<[^>]*>',
          '',
          'g'
        ),
        '(javascript|vbscript)\s*:',
        '',
        'gi'
      )
    ),
    ''
  );
$$;

CREATE OR REPLACE FUNCTION public.appointment_tsrange(
  p_date DATE,
  p_start TIME,
  p_end TIME
)
RETURNS tsrange
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT tsrange((p_date + p_start), (p_date + p_end), '[)');
$$;

-- 2. Strict Schema-Level Constraints (lengths, formats, numeric upper bounds)
ALTER TABLE public.businesses
  DROP CONSTRAINT IF EXISTS chk_business_name_len,
  ADD CONSTRAINT chk_business_name_len CHECK (char_length(business_name) <= 100),
  DROP CONSTRAINT IF EXISTS chk_business_slug_len,
  ADD CONSTRAINT chk_business_slug_len CHECK (char_length(slug) <= 64),
  DROP CONSTRAINT IF EXISTS chk_business_tagline_len,
  ADD CONSTRAINT chk_business_tagline_len CHECK (tagline IS NULL OR char_length(tagline) <= 200),
  DROP CONSTRAINT IF EXISTS chk_business_location_len,
  ADD CONSTRAINT chk_business_location_len CHECK (location IS NULL OR char_length(location) <= 120);

ALTER TABLE public.services
  DROP CONSTRAINT IF EXISTS chk_service_name_len,
  ADD CONSTRAINT chk_service_name_len CHECK (char_length(name) <= 100),
  DROP CONSTRAINT IF EXISTS chk_service_desc_len,
  ADD CONSTRAINT chk_service_desc_len CHECK (description IS NULL OR char_length(description) <= 500),
  DROP CONSTRAINT IF EXISTS chk_service_price_max,
  ADD CONSTRAINT chk_service_price_max CHECK (price <= 100000);

ALTER TABLE public.customers
  DROP CONSTRAINT IF EXISTS chk_customer_name_len,
  ADD CONSTRAINT chk_customer_name_len CHECK (char_length(full_name) <= 100),
  DROP CONSTRAINT IF EXISTS chk_customer_email_format,
  ADD CONSTRAINT chk_customer_email_format CHECK (char_length(email) <= 150 AND email ~* '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$'),
  DROP CONSTRAINT IF EXISTS chk_customer_phone_len,
  ADD CONSTRAINT chk_customer_phone_len CHECK (char_length(phone) BETWEEN 7 AND 25);

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS chk_appointment_notes_len,
  ADD CONSTRAINT chk_appointment_notes_len CHECK (notes IS NULL OR char_length(notes) <= 500);

-- 3. Harden RLS Policies using `(select auth.uid())` & strict ownership (BOLA/IDOR defense)
DROP POLICY IF EXISTS "Public can view active businesses" ON public.businesses;
CREATE POLICY "Public can view active businesses"
  ON public.businesses FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR (select auth.uid()) = id);

DROP POLICY IF EXISTS "Owner can insert own business" ON public.businesses;
CREATE POLICY "Owner can insert own business"
  ON public.businesses FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = id AND subscription_tier = 'free');

DROP POLICY IF EXISTS "Owner can update own business" ON public.businesses;
CREATE POLICY "Owner can update own business"
  ON public.businesses FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = id)
  WITH CHECK ((select auth.uid()) = id);

DROP POLICY IF EXISTS "Public can view active services" ON public.services;
CREATE POLICY "Public can view active services"
  ON public.services FOR SELECT
  TO anon, authenticated
  USING (
    (is_active = true AND EXISTS (
      SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.is_active = true
    ))
    OR (select auth.uid()) = business_id
  );

DROP POLICY IF EXISTS "Owner can manage own services" ON public.services;
CREATE POLICY "Owner can manage own services"
  ON public.services FOR ALL
  TO authenticated
  USING ((select auth.uid()) = business_id)
  WITH CHECK ((select auth.uid()) = business_id);

DROP POLICY IF EXISTS "Owner can manage own schedules" ON public.availability_schedules;
CREATE POLICY "Owner can manage own schedules"
  ON public.availability_schedules FOR ALL
  TO authenticated
  USING ((select auth.uid()) = business_id)
  WITH CHECK ((select auth.uid()) = business_id);

DROP POLICY IF EXISTS "Owner can manage own customers" ON public.customers;
CREATE POLICY "Owner can manage own customers"
  ON public.customers FOR ALL
  TO authenticated
  USING ((select auth.uid()) = business_id)
  WITH CHECK ((select auth.uid()) = business_id);

DROP POLICY IF EXISTS "Owner can manage own appointments" ON public.appointments;
CREATE POLICY "Owner can manage own appointments"
  ON public.appointments FOR ALL
  TO authenticated
  USING ((select auth.uid()) = business_id)
  WITH CHECK ((select auth.uid()) = business_id);

-- 4. Prevent client self-escalation of subscription_tier or is_active
CREATE OR REPLACE FUNCTION public.prevent_subscription_self_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (NEW.subscription_tier IS DISTINCT FROM OLD.subscription_tier
      OR NEW.is_active IS DISTINCT FROM OLD.is_active)
     AND current_setting('role', true) IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'FORBIDDEN: subscription_tier and is_active are server-controlled.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_subscription_escalation ON public.businesses;
CREATE TRIGGER trg_prevent_subscription_escalation
  BEFORE UPDATE ON public.businesses
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_subscription_self_escalation();

-- 5. Least-Privilege Grants & Revoke PUBLIC execute on SECURITY DEFINER RPCs
REVOKE ALL ON TABLE public.booking_rate_limits FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.get_public_available_slots(UUID, UUID, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_available_slots(UUID, UUID, DATE) TO anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.create_public_booking(UUID, UUID, DATE, TIME, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_public_booking(UUID, UUID, DATE, TIME, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- 6. Rebuild create_public_booking with in-RPC rate limiting + strict max-length bounds
-- (Protects direct anon/authenticated RPC calls enabled by migration 005)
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
  v_clean_name TEXT := left(COALESCE(public.sanitize_plain_text(p_full_name), ''), 100);
  v_clean_email TEXT := left(lower(btrim(COALESCE(p_email, ''))), 150);
  v_clean_phone TEXT := left(COALESCE(public.sanitize_plain_text(p_phone), ''), 25);
  v_clean_notes TEXT := NULLIF(left(COALESCE(public.sanitize_plain_text(p_notes), ''), 500), '');
  v_rate_key TEXT;
  v_recent_attempts INTEGER;
  v_service RECORD;
  v_schedule RECORD;
  v_end_time TIME;
  v_customer_id UUID;
  v_appt RECORD;
  v_time_zone TEXT;
  v_local_now TIMESTAMP;
  v_local_date DATE;
BEGIN
  IF char_length(v_clean_name) < 2 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Full name must be between 2 and 100 characters.';
  END IF;
  IF v_clean_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid email format.';
  END IF;
  IF regexp_replace(v_clean_phone, '[^0-9]', '', 'g') !~ '^\d{7,15}$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid phone number format.';
  END IF;

  -- Enforce rate limiting even when called directly via Supabase RPC
  v_rate_key := COALESCE(NULLIF(btrim(p_client_fingerprint), ''), 'email:' || v_clean_email);
  SELECT count(*) INTO v_recent_attempts
  FROM public.booking_rate_limits
  WHERE business_id = p_business_id
    AND client_key = v_rate_key
    AND created_at > now() - INTERVAL '15 minutes';

  IF v_recent_attempts >= 5 THEN
    RAISE EXCEPTION 'RATE_LIMIT: Too many booking requests. Please wait a few minutes before trying again.';
  END IF;

  INSERT INTO public.booking_rate_limits (business_id, client_key)
  VALUES (p_business_id, v_rate_key);

  SELECT b.time_zone INTO v_time_zone
  FROM public.businesses b
  WHERE b.id = p_business_id AND b.is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Selected business is unavailable.';
  END IF;

  SELECT s.* INTO v_service
  FROM public.services s
  WHERE s.id = p_service_id AND s.business_id = p_business_id AND s.is_active = true;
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

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- 7. Least-Privilege Dedicated Application DB User Template (Run as DB Admin)
-- Replace <STRONG_PASSWORD> via secret manager — NEVER commit real passwords.
-- ============================================================================
/*
CREATE ROLE smartbook_app_user WITH LOGIN PASSWORD '<STRONG_PASSWORD>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
REVOKE ALL ON DATABASE postgres FROM smartbook_app_user;
GRANT CONNECT ON DATABASE postgres TO smartbook_app_user;
GRANT USAGE ON SCHEMA public TO smartbook_app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.businesses,
  public.services,
  public.availability_schedules,
  public.customers,
  public.appointments
TO smartbook_app_user;
GRANT EXECUTE ON FUNCTION public.get_public_available_slots(UUID, UUID, DATE) TO smartbook_app_user;
GRANT EXECUTE ON FUNCTION public.create_public_booking(UUID, UUID, DATE, TIME, TEXT, TEXT, TEXT, TEXT, TEXT) TO smartbook_app_user;
*/
