import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  escapeHtml,
  getBearerToken,
  hasPasswordAmr,
  hmacCode,
  jsonResponse,
  randomCode,
  withSafeEdgeHandler,
} from '../_shared/otp.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const OTP_HMAC_SECRET = Deno.env.get('OTP_HMAC_SECRET') ?? '';
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? '';
const EMAIL_FROM = Deno.env.get('EMAIL_FROM') ?? '';

serve(
  withSafeEdgeHandler(async (req, headers) => {
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !OTP_HMAC_SECRET || !RESEND_API_KEY || !EMAIL_FROM) {
      return jsonResponse({ code: 'CONFIGURATION_ERROR', error: 'OTP service is not configured.' }, 503, headers);
    }

    const token = getBearerToken(req);
    if (!token || !hasPasswordAmr(token)) {
      return jsonResponse({ code: 'UNAUTHORIZED', error: 'Password authentication is required.' }, 401, headers);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { data: userData, error: userErr } = await admin.auth.getUser(token);
    const user = userData?.user;
    if (userErr || !user?.id || !user.email) {
      return jsonResponse({ code: 'UNAUTHORIZED', error: 'Authentication failed.' }, 401, headers);
    }

    const now = new Date();
    const { data: recent } = await admin
      .from('portal_otps')
      .select('created_at')
      .eq('user_id', user.id)
      .eq('purpose', 'portal')
      .gte('created_at', new Date(now.getTime() - 60 * 60 * 1000).toISOString());
    if ((recent ?? []).length >= 5) {
      return jsonResponse({ code: 'RATE_LIMITED', error: 'Too many code requests. Please try again later.' }, 429, headers);
    }

    const { data: last } = await admin
      .from('portal_otps')
      .select('created_at')
      .eq('user_id', user.id)
      .eq('purpose', 'portal')
      .gte('created_at', new Date(now.getTime() - 60 * 1000).toISOString())
      .limit(1)
      .maybeSingle();
    if (last) {
      return jsonResponse({ code: 'RATE_LIMITED', error: 'Please wait 60 seconds before requesting another code.' }, 429, headers);
    }

    const code = randomCode();
    const codeHash = await hmacCode(code, OTP_HMAC_SECRET);
    await admin
      .from('portal_otps')
      .update({ used_at: now.toISOString() })
      .eq('user_id', user.id)
      .eq('purpose', 'portal')
      .is('used_at', null);

    const { error: insertError } = await admin.from('portal_otps').insert({
      user_id: user.id,
      email: user.email,
      code_hash: codeHash,
      purpose: 'portal',
      expires_at: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
    });
    if (insertError) {
      return jsonResponse({ code: 'SERVER_ERROR', error: 'Unable to create a verification code.' }, 500, headers);
    }

    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [user.email],
        subject: 'Your SmartBook AI Business Owner Authorization Code',
        html: `<div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#faf7f2;border-radius:16px;border:1px solid #e7dfd3"><h2 style="margin:0 0 8px;color:#161210">Business Owner Authorization</h2><p style="color:#574c45;font-size:14px">Use this 6-digit verification code to unlock your SmartBook AI owner dashboard:</p><p style="font-size:32px;font-weight:800;letter-spacing:8px;color:#9a5434;margin:18px 0">${escapeHtml(code)}</p><p style="color:#8c7e73;font-size:12px">This code expires in 10 minutes.</p></div>`,
      }),
    });
    if (!emailRes.ok) {
      return jsonResponse({ code: 'EMAIL_ERROR', error: 'Unable to send the verification code.' }, 502, headers);
    }

    return jsonResponse({ sent: true }, 200, headers);
  })
);
