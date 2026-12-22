import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  decodeJwtPayload,
  getBearerToken,
  hasPasswordAmr,
  hmacCode,
  jsonResponse,
  readSafeJson,
  timingSafeEquals,
  withSafeEdgeHandler,
} from '../_shared/otp.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const OTP_HMAC_SECRET = Deno.env.get('OTP_HMAC_SECRET') ?? '';

serve(
  withSafeEdgeHandler(async (req, headers) => {
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !OTP_HMAC_SECRET) {
      return jsonResponse({ code: 'CONFIGURATION_ERROR', error: 'OTP service is not configured.' }, 503, headers);
    }

    const token = getBearerToken(req);
    if (!token || !hasPasswordAmr(token)) {
      return jsonResponse({ code: 'UNAUTHORIZED', error: 'Password authentication is required.' }, 401, headers);
    }

    const bodyResult = await readSafeJson(req, headers);
    if (!bodyResult.ok) return bodyResult.response;

    const code = typeof bodyResult.data.code === 'string' ? bodyResult.data.code.trim() : '';
    if (!/^[0-9]{6}$/.test(code)) {
      return jsonResponse({ code: 'VALIDATION_ERROR', error: 'Verification code must be 6 digits.' }, 400, headers);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { data: userData, error: userErr } = await admin.auth.getUser(token);
    const user = userData?.user;
    if (userErr || !user?.id) {
      return jsonResponse({ code: 'UNAUTHORIZED', error: 'Invalid or expired authentication token.' }, 401, headers);
    }

    const { data: otp } = await admin
      .from('portal_otps')
      .select('id, code_hash, expires_at, wrong_attempts')
      .eq('user_id', user.id)
      .eq('purpose', 'portal')
      .is('used_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!otp || new Date(otp.expires_at) <= new Date()) {
      return jsonResponse({ code: 'INVALID_OTP', error: 'This code is invalid or expired.' }, 400, headers);
    }

    const hash = await hmacCode(code, OTP_HMAC_SECRET);
    if (!timingSafeEquals(hash, otp.code_hash)) {
      const nextAttempts = (otp.wrong_attempts ?? 0) + 1;
      await admin
        .from('portal_otps')
        .update({ wrong_attempts: nextAttempts, used_at: nextAttempts >= 5 ? new Date().toISOString() : null })
        .eq('id', otp.id);
      return jsonResponse(
        {
          code: nextAttempts >= 5 ? 'RATE_LIMITED' : 'INVALID_OTP',
          error: nextAttempts >= 5 ? 'Too many incorrect attempts. Request a new code.' : 'Incorrect verification code.',
        },
        nextAttempts >= 5 ? 429 : 400,
        headers
      );
    }

    const sessionId = String(decodeJwtPayload(token)?.session_id ?? '');
    if (!sessionId) {
      return jsonResponse({ code: 'UNAUTHORIZED', error: 'Authentication session is invalid.' }, 401, headers);
    }

    await admin.from('portal_otps').update({ used_at: new Date().toISOString() }).eq('id', otp.id);
    const { error } = await admin.from('verified_sessions').upsert({
      session_id: sessionId,
      user_id: user.id,
      expires_at: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
    });
    if (error) {
      return jsonResponse({ code: 'SERVER_ERROR', error: 'Unable to unlock the portal.' }, 500, headers);
    }

    return jsonResponse({ verified: true }, 200, headers);
  })
);
