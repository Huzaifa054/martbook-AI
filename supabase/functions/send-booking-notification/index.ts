// Supabase Edge Function: send-booking-notification
// Triggered via Supabase Database Webhook OR authenticated Business Owner dashboard status change.
// Sends Appointment Approval / Confirmation / Cancellation emails to the customer via Resend (+ SMS via Twilio for Pro).

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { buildBookingEmailHtml, corsHeaders, getBearerToken, timingSafeEquals } from '../_shared/otp.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const WEBHOOK_SECRET = Deno.env.get('WEBHOOK_SECRET') ?? '';
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? '';
const EMAIL_FROM = Deno.env.get('EMAIL_FROM') ?? 'SmartBook AI <bookings@smartbook.ai>';
const TWILIO_ACCOUNT_SID = Deno.env.get('TWILIO_ACCOUNT_SID') ?? '';
const TWILIO_AUTH_TOKEN = Deno.env.get('TWILIO_AUTH_TOKEN') ?? '';
const TWILIO_FROM_NUMBER = Deno.env.get('TWILIO_FROM_NUMBER') ?? '';

interface WebhookPayload {
  type?: 'INSERT' | 'UPDATE' | 'DELETE';
  table?: string;
  appointment_id?: string;
  status?: 'pending' | 'confirmed' | 'completed' | 'cancelled';
  record?: {
    id: string;
    reference_code: string;
    business_id: string;
    service_id: string;
    customer_id: string;
    appointment_date: string;
    start_time: string;
    end_time: string;
    status: 'pending' | 'confirmed' | 'completed' | 'cancelled';
    notes?: string | null;
  };
  old_record?: {
    status?: string;
  } | null;
}

serve(async (req: Request) => {
  const headers = corsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return new Response(JSON.stringify({ error: 'Notification service is not configured.' }), {
      status: 503,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  try {
    const payload: WebhookPayload = await req.json();
    const headerSecret = req.headers.get('x-webhook-secret') ?? '';
    const bearerToken = getBearerToken(req);

    const isWebhookAuth = Boolean(WEBHOOK_SECRET && timingSafeEquals(headerSecret, WEBHOOK_SECRET));
    let ownerUserId: string | null = null;

    if (!isWebhookAuth) {
      if (!bearerToken) {
        return new Response(JSON.stringify({ error: 'Unauthorized notification request' }), {
          status: 401,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }
      const { data: userData } = await supabaseAdmin.auth.getUser(bearerToken);
      if (!userData.user?.id) {
        return new Response(JSON.stringify({ error: 'Invalid authentication token' }), {
          status: 401,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }
      ownerUserId = userData.user.id;
    }

    let record = payload.record;
    let shouldSend = false;

    if (ownerUserId && payload.appointment_id) {
      const { data: appt } = await supabaseAdmin
        .from('appointments')
        .select('*')
        .eq('id', payload.appointment_id)
        .eq('business_id', ownerUserId)
        .maybeSingle();

      if (!appt) {
        return new Response(JSON.stringify({ error: 'Appointment not found for this business' }), {
          status: 404,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }
      record = appt;
      shouldSend = appt.status === 'confirmed' || appt.status === 'cancelled';
    } else if (record) {
      const isNewBooking = payload.type === 'INSERT';
      const statusChangedToCancelled =
        payload.type === 'UPDATE' &&
        record.status === 'cancelled' &&
        payload.old_record?.status !== 'cancelled';
      const statusChangedToConfirmed =
        payload.type === 'UPDATE' &&
        record.status === 'confirmed' &&
        payload.old_record?.status === 'pending';

      shouldSend = isNewBooking || statusChangedToCancelled || statusChangedToConfirmed;
    }

    if (!record || !shouldSend) {
      return new Response(JSON.stringify({ skipped: 'Event does not require notification' }), {
        status: 200,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    const [{ data: business }, { data: service }, { data: customer }] = await Promise.all([
      supabaseAdmin
        .from('businesses')
        .select('business_name, subscription_tier, location')
        .eq('id', record.business_id)
        .single(),
      supabaseAdmin
        .from('services')
        .select('name, duration_minutes, price')
        .eq('id', record.service_id)
        .single(),
      supabaseAdmin
        .from('customers')
        .select('full_name, email, phone')
        .eq('id', record.customer_id)
        .single(),
    ]);

    if (!business || !service || !customer) {
      return new Response(JSON.stringify({ error: 'Related records not found' }), {
        status: 404,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    const isCancelled = record.status === 'cancelled';
    const eventLabel = isCancelled ? 'Cancelled' : 'Approved & Confirmed';
    const refCode = record.reference_code || record.id.slice(0, 8);
    const subject = isCancelled
      ? `Appointment Cancelled — ${business.business_name} (#${refCode})`
      : `Appointment Approved & Confirmed — ${business.business_name} (#${refCode})`;

    const htmlBody = buildBookingEmailHtml({
      eventLabel,
      customerName: customer.full_name,
      businessName: business.business_name,
      referenceCode: refCode,
      serviceName: service.name,
      durationMinutes: service.duration_minutes,
      price: service.price,
      appointmentDate: record.appointment_date,
      startTime: record.start_time,
      endTime: record.end_time,
      location: business.location,
    });

    const deliveryResults: Record<string, unknown> = {};

    if (RESEND_API_KEY) {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: EMAIL_FROM,
          to: [customer.email],
          subject,
          html: htmlBody,
        }),
      });
      deliveryResults.email = { ok: resendRes.ok, status: resendRes.status };
    } else {
      deliveryResults.email = { skipped: 'RESEND_API_KEY not configured' };
    }

    if (
      business.subscription_tier === 'premium' &&
      TWILIO_ACCOUNT_SID &&
      TWILIO_AUTH_TOKEN &&
      TWILIO_FROM_NUMBER &&
      customer.phone
    ) {
      const smsBody = `SmartBook AI (${business.business_name}): Hi ${customer.full_name}, your ${service.name} on ${record.appointment_date} at ${record.start_time.slice(0, 5)} is ${eventLabel.toLowerCase()}. Ref #${refCode}.`;
      const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`;
      const form = new URLSearchParams({
        To: customer.phone,
        From: TWILIO_FROM_NUMBER,
        Body: smsBody,
      });

      const twilioRes = await fetch(twilioUrl, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${btoa(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`)}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      deliveryResults.sms = { ok: twilioRes.ok, status: twilioRes.status };
    }

    return new Response(JSON.stringify({ success: true, deliveryResults }), {
      status: 200,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(
      JSON.stringify({ error: 'Unable to send notification right now.' }),
      { status: 500, headers: { ...headers, 'Content-Type': 'application/json' } }
    );
  }
});
