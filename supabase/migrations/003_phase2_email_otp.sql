-- Phase 2: email OTP verification for registration and every owner portal unlock.

CREATE TABLE IF NOT EXISTS public.portal_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('portal', 'password_reset')),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  wrong_attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_portal_otps_user_purpose_created
  ON public.portal_otps (user_id, purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS public.verified_sessions (
  session_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.portal_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verified_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.portal_otps FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.verified_sessions FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.portal_unlocked()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.verified_sessions
    WHERE session_id = NULLIF(auth.jwt() ->> 'session_id', '')::UUID
      AND user_id = auth.uid()
      AND expires_at > now()
  );
$$;

REVOKE ALL ON FUNCTION public.portal_unlocked() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portal_unlocked() TO authenticated;

-- Restrictive policies are combined with the existing tenant policies from 001.
CREATE POLICY "Portal unlock required for customer access"
  ON public.customers AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.portal_unlocked())
  WITH CHECK (public.portal_unlocked());

CREATE POLICY "Portal unlock required for appointment access"
  ON public.appointments AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.portal_unlocked())
  WITH CHECK (public.portal_unlocked());

CREATE POLICY "Portal unlock required for business access"
  ON public.businesses AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.portal_unlocked())
  WITH CHECK (public.portal_unlocked());

CREATE POLICY "Portal unlock required for service access"
  ON public.services AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.portal_unlocked())
  WITH CHECK (public.portal_unlocked());

CREATE POLICY "Portal unlock required for schedule access"
  ON public.availability_schedules AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.portal_unlocked())
  WITH CHECK (public.portal_unlocked());
