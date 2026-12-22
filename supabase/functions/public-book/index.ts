// Supabase Edge Function: public-book
// Public booking gateway enforcing optional Turnstile CAPTCHA verification, IP/email rate-limit checks,
// atomic reservation via public.create_public_booking RPC, and immediate approval email delivery.

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { buildBookingEmailHtml, corsHeaders, hasOperatorKey } from '../_shared/otp.ts';

const MAX_BODY_BYTES = 100 * 1024; // 100kb payload cap

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const TURNSTILE_SECRET_KEY = Deno.env.get('TURNSTILE_SECRET_KEY')?.trim() ?? '';
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')?.trim() ?? '';
const EMAIL_FROM = Deno.env.get('EMAIL_FROM')?.trim() ?? 'SmartBook AI <bookings@smartbook.ai>';

serve(async (req: Request) => {
  const headers = corsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers });
  }

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return new Response(
      JSON.stringify({ code: 'CONFIGURATION_ERROR', error: 'Booking service is not configured.' }),
      { status: 503, headers: { ...headers, 'Content-Type': 'application/json' } }
    );
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }

  try {
    const contentLength = Number(req.headers.get('content-length') || 0);
    if (contentLength > MAX_BODY_BYTES) {
      return new Response(JSON.stringify({ code: 'PAYLOAD_TOO_LARGE', error: 'Payload exceeds 100KB limit.' }), {
        status: 413,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();

    // Block NoSQL/operator injection payloads like {"email": {"$ne": null}}
    if (!body || typeof body !== 'object' || hasOperatorKey(body)) {
      return new Response(
        JSON.stringify({ code: 'INJECTION_BLOCKED', error: 'Invalid or prohibited request payload.' }),
        { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }

    const requiredStrings = ['business_id', 'service_id', 'appointment_date', 'start_time', 'full_name', 'email', 'phone'];
    for (const field of requiredStrings) {
      if (typeof body[field] !== 'string' || !body[field].trim()) {
        return new Response(
          JSON.stringify({ code: 'VALIDATION_ERROR', error: `Invalid or missing field: ${field}.` }),
          { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } }
        );
      }
    }
    const clientIp =
      req.headers.get('cf-connecting-ip') ||
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      'unknown-ip';

    // Verify Turnstile only when TURNSTILE_SECRET_KEY is configured
    if (TURNSTILE_SECRET_KEY) {
      if (!body.captcha_token) {
        return new Response(
          JSON.stringify({ code: 'CAPTCHA_REQUIRED', error: 'Please complete security verification.' }),
          { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } }
        );
      }

      const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          secret: TURNSTILE_SECRET_KEY,
          response: body.captcha_token,
          remoteip: clientIp,
        }),
      });
      const verifyJson = await verifyRes.json();
      if (!verifyJson.success) {
        return new Response(
          JSON.stringify({ code: 'CAPTCHA_FAILED', error: 'Anti-bot verification failed.' }),
          { status: 403, headers: { ...headers, 'Content-Type': 'application/json' } }
        );
      }
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });

    const cleanEmail = String(body.email ?? '').trim().toLowerCase();
    const cleanName = String(body.full_name ?? '').trim();
    const ipKey = `ip:${clientIp}`;
    const emailKey = `email:${cleanEmail}`;

    const { error: rateError } = await supabase.rpc('reserve_public_booking_rate_limits', {
      p_business_id: body.business_id,
      p_ip_key: ipKey,
      p_email_key: emailKey,
    });
    if (rateError) {
      const rateMessage = rateError.message || '';
      if (rateMessage.includes('RATE_LIMIT')) {
        return new Response(
          JSON.stringify({
            code: 'RATE_LIMIT',
            error: 'Too many booking requests. Please wait a few minutes before trying again.',
          }),
          { status: 429, headers: { ...headers, 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ code: 'BOOKING_ERROR', error: 'Unable to process booking.' }),
        { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }

    const { data, error } = await supabase.rpc('create_public_booking', {
      p_business_id: body.business_id,
      p_service_id: body.service_id,
      p_appointment_date: body.appointment_date,
      p_start_time: body.start_time,
      p_full_name: body.full_name,
      p_email: body.email,
      p_phone: body.phone,
      p_notes: body.notes ?? null,
      p_client_fingerprint: clientIp,
    });

    if (error) {
      const msg = error.message || 'Booking failed';
      if (msg.includes('SLOT_CONFLICT')) {
        return new Response(
          JSON.stringify({
            code: 'SLOT_CONFLICT',
            error: 'This time slot was just reserved by another client. Please choose another time.',
          }),
          { status: 409, headers: { ...headers, 'Content-Type': 'application/json' } }
        );
      }
      if (msg.includes('RATE_LIMIT')) {
        return new Response(
          JSON.stringify({
            code: 'RATE_LIMIT',
            error: 'Too many booking requests. Please wait a few minutes before trying again.',
          }),
          { status: 429, headers: { ...headers, 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          code: 'BOOKING_ERROR',
          error: 'Unable to process booking. Please check the selected slot and try again.',
        }),
        { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }

    const [{ data: service }, { data: business }] = await Promise.all([
      supabase
        .from('services')
        .select('id, name, duration_minutes, price')
        .eq('id', body.service_id)
        .eq('business_id', body.business_id)
        .maybeSingle(),
      supabase
        .from('businesses')
        .select('business_name, location')
        .eq('id', body.business_id)
        .maybeSingle(),
    ]);

    // Send immediate appointment approval email to the customer
    let emailSent = false;
    if (RESEND_API_KEY && cleanEmail && business && service && data) {
      const refCode = data.reference_code || data.id;
      const html = buildBookingEmailHtml({
        eventLabel: 'Approved & Confirmed',
        customerName: cleanName || 'Valued Guest',
        businessName: business.business_name,
        referenceCode: refCode,
        serviceName: service.name,
        durationMinutes: service.duration_minutes,
        price: service.price,
        appointmentDate: data.appointment_date,
        startTime: data.start_time,
        endTime: data.end_time,
        location: business.location,
      });

      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: EMAIL_FROM,
          to: [cleanEmail],
          subject: `Appointment Approved & Confirmed — ${business.business_name} (#${refCode})`,
          html,
        }),
      });
      emailSent = resendRes.ok;
    }

    return new Response(JSON.stringify({ booking: data, service, emailSent }), {
      status: 201,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(
      JSON.stringify({ code: 'BOOKING_ERROR', error: 'Unable to process booking right now.' }),
      { status: 500, headers: { ...headers, 'Content-Type': 'application/json' } }
    );
  }
});
