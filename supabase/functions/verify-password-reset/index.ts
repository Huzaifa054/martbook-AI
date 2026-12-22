import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  hmacCode,
  isValidEmail,
  jsonResponse,
  readSafeJson,
  timingSafeEquals,
  withSafeEdgeHandler,
} from '../_shared/otp.ts';

function isStrongPassword(password: unknown): password is string {
  return (
    typeof password === 'string' &&
    password.length >= 10 &&
    password.length <= 128 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password)
  );
}

serve(
  withSafeEdgeHandler(async (req, headers) => {
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const secret = Deno.env.get('OTP_HMAC_SECRET') ?? '';
    if (!url || !key || !secret) {
      return jsonResponse({ code: 'CONFIGURATION_ERROR', error: 'Password reset is not configured.' }, 503, headers);
    }

    const bodyResult = await readSafeJson(req, headers);
    if (!bodyResult.ok) return bodyResult.response;

    const rawEmail = bodyResult.data.email;
    const rawCode = bodyResult.data.code;
    const rawPassword = bodyResult.data.password;

    if (!isValidEmail(rawEmail)) {
      return jsonResponse({ code: 'VALIDATION_ERROR', error: 'Enter a valid email address.' }, 400, headers);
    }
    const email = rawEmail.trim().toLowerCase();
    const code = typeof rawCode === 'string' ? rawCode.trim() : '';
    if (!/^[0-9]{6}$/.test(code)) {
      return jsonResponse({ code: 'VALIDATION_ERROR', error: 'Enter a valid 6-digit reset code.' }, 400, headers);
    }
    if (!isStrongPassword(rawPassword)) {
      return jsonResponse(
        {
          code: 'VALIDATION_ERROR',
          error: 'Password must be 10–128 characters and include uppercase, lowercase, and a number.',
        },
        400,
        headers
      );
    }

    const admin = createClient(url, key, { auth: { persistSession: false } });
    const { data: users, error: listErr } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listErr || !users) {
      return jsonResponse({ code: 'SERVER_ERROR', error: 'Unable to process password reset.' }, 500, headers);
    }
    const user = users.users.find((candidate) => candidate.email?.toLowerCase() === email);
    if (!user) {
      return jsonResponse({ code: 'INVALID_OTP', error: 'Invalid or expired reset code.' }, 400, headers);
    }

    const { data: otp } = await admin
      .from('portal_otps')
      .select('id, code_hash, expires_at, wrong_attempts')
      .eq('user_id', user.id)
      .eq('purpose', 'password_reset')
      .is('used_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!otp || new Date(otp.expires_at) <= new Date()) {
      return jsonResponse({ code: 'INVALID_OTP', error: 'Invalid or expired reset code.' }, 400, headers);
    }

    // Constant-time comparison + brute-force lockout after 5 wrong attempts
    const computedHash = await hmacCode(code, secret);
    if (!timingSafeEquals(computedHash, otp.code_hash)) {
      const nextAttempts = (otp.wrong_attempts ?? 0) + 1;
      await admin
        .from('portal_otps')
        .update({ wrong_attempts: nextAttempts, used_at: nextAttempts >= 5 ? new Date().toISOString() : null })
        .eq('id', otp.id);
      return jsonResponse(
        {
          code: nextAttempts >= 5 ? 'RATE_LIMITED' : 'INVALID_OTP',
          error: nextAttempts >= 5 ? 'Too many incorrect attempts. Request a new code.' : 'Invalid or expired reset code.',
        },
        nextAttempts >= 5 ? 429 : 400,
        headers
      );
    }

    await admin.from('portal_otps').update({ used_at: new Date().toISOString() }).eq('id', otp.id);
    const { error } = await admin.auth.admin.updateUserById(user.id, { password: rawPassword });
    if (error) {
      return jsonResponse({ code: 'SERVER_ERROR', error: 'Unable to update the password.' }, 500, headers);
    }

    return jsonResponse({ updated: true }, 200, headers);
  })
);
