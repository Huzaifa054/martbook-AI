import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  decodeJwtPayload,
  getBearerToken,
  jsonResponse,
  withSafeEdgeHandler,
} from '../_shared/otp.ts';

// Strictly authenticates the JWT signature via Supabase Auth before revoking the session.
// Prevents forged-token session revocation (IDOR / DoS).
serve(
  withSafeEdgeHandler(async (req, headers) => {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!supabaseUrl || !serviceKey) {
      return jsonResponse({ code: 'CONFIGURATION_ERROR', error: 'Service is not configured.' }, 503, headers);
    }

    const token = getBearerToken(req);
    if (!token) {
      return jsonResponse({ code: 'UNAUTHORIZED', error: 'Authentication token is required.' }, 401, headers);
    }

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data: userData, error: authError } = await admin.auth.getUser(token);
    if (authError || !userData?.user?.id) {
      return jsonResponse({ code: 'UNAUTHORIZED', error: 'Invalid or expired authentication token.' }, 401, headers);
    }

    const sessionId = String(decodeJwtPayload(token)?.session_id ?? '');
    if (!sessionId) {
      return jsonResponse({ code: 'INVALID_SESSION', error: 'Invalid session token.' }, 401, headers);
    }

    // Ownership predicate: only delete sessions owned by the authenticated user
    await admin
      .from('verified_sessions')
      .delete()
      .eq('session_id', sessionId)
      .eq('user_id', userData.user.id);

    return jsonResponse({ revoked: true }, 200, headers);
  })
);
