import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  escapeHtml,
  hmacCode,
  isValidEmail,
  jsonResponse,
  randomCode,
  readSafeJson,
  withSafeEdgeHandler,
} from '../_shared/otp.ts';

serve(
  withSafeEdgeHandler(async (req, headers) => {
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const secret = Deno.env.get('OTP_HMAC_SECRET') ?? '';
    const resendKey = Deno.env.get('RESEND_API_KEY') ?? '';
    const from = Deno.env.get('EMAIL_FROM') ?? '';
    if (!url || !key || !secret || !resendKey || !from) {
      return jsonResponse({ code: 'CONFIGURATION_ERROR', error: 'Password reset is not configured.' }, 503, headers);
    }

    const bodyResult = await readSafeJson(req, headers);
    if (!bodyResult.ok) return bodyResult.response;

    if (!isValidEmail(bodyResult.data.email)) {
      return jsonResponse({ code: 'VALIDATION_ERROR', error: 'Enter a valid email address.' }, 400, headers);
    }
    const email = bodyResult.data.email.trim().toLowerCase();

    const admin = createClient(url, key, { auth: { persistSession: false } });
    const { data: users, error: usersError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (usersError || !users) {
      return jsonResponse({ code: 'SERVER_ERROR', error: 'Unable to process the reset request.' }, 500, headers);
    }

    const user = users.users.find((candidate) => candidate.email?.toLowerCase() === email);
    // Generic response prevents user enumeration
    if (!user) return jsonResponse({ sent: true }, 200, headers);

    const now = new Date();
    const { data: recent } = await admin
      .from('portal_otps')
      .select('created_at')
      .eq('user_id', user.id)
      .eq('purpose', 'password_reset')
      .gte('created_at', new Date(now.getTime() - 60 * 60 * 1000).toISOString());
    if ((recent ?? []).length >= 5) {
      return jsonResponse({ code: 'RATE_LIMITED', error: 'Too many code requests. Please try again later.' }, 429, headers);
    }

    const { data: last } = await admin
      .from('portal_otps')
      .select('created_at')
      .eq('user_id', user.id)
      .eq('purpose', 'password_reset')
      .gte('created_at', new Date(now.getTime() - 60 * 1000).toISOString())
      .limit(1)
      .maybeSingle();
    if (last) {
      return jsonResponse({ code: 'RATE_LIMITED', error: 'Please wait 60 seconds before requesting another code.' }, 429, headers);
    }

    const code = randomCode();
    const { error: otpInsertError } = await admin.from('portal_otps').insert({
      user_id: user.id,
      email,
      code_hash: await hmacCode(code, secret),
      purpose: 'password_reset',
      expires_at: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
    });
    if (otpInsertError) {
      return jsonResponse({ code: 'SERVER_ERROR', error: 'Unable to create the reset code.' }, 500, headers);
    }

    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [email],
        subject: 'Your SmartBook AI password reset code',
        html: `<p>Your password reset code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${escapeHtml(code)}</p><p>This code expires in 10 minutes.</p>`,
      }),
    });
    if (!emailRes.ok) {
      return jsonResponse({ code: 'EMAIL_ERROR', error: 'Unable to send the reset code.' }, 502, headers);
    }

    return jsonResponse({ sent: true }, 200, headers);
  })
);
