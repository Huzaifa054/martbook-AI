-- Enable direct tenant RLS access for native Supabase Email OTP sessions.
-- Safe to run whether or not 003_phase2_email_otp.sql was applied previously.

DROP POLICY IF EXISTS "Portal unlock required for customer access" ON public.customers;
DROP POLICY IF EXISTS "Portal unlock required for appointment access" ON public.appointments;
DROP POLICY IF EXISTS "Portal unlock required for business access" ON public.businesses;
DROP POLICY IF EXISTS "Portal unlock required for service access" ON public.services;
DROP POLICY IF EXISTS "Portal unlock required for schedule access" ON public.availability_schedules;
