// Shared security utilities for ALL SmartBook AI Supabase Edge Functions
// Provides: strict single-origin CORS, security headers, centralized safe error handler,
//           100KB payload cap, NoSQL/operator injection blocking, constant-time compare.

const APP_ORIGIN = Deno.env.get('APP_ORIGIN')?.trim() || 'http://localhost:5173';
const MAX_BODY_BYTES = 100 * 1024; // 100KB cap

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};

/**
 * Strict CORS — allows EXCLUSIVELY the approved frontend origin (APP_ORIGIN).
 * Never emits wildcard '*', never reflects arbitrary origins, never permits arbitrary localhost ports.
 */
export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const isApproved = origin === APP_ORIGIN;
  return {
    'Access-Control-Allow-Origin': isApproved ? origin : APP_ORIGIN,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Credentials': 'true',
    Vary: 'Origin',
    ...SECURITY_HEADERS,
  };
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...SECURITY_HEADERS, ...extraHeaders },
  });
}

/**
 * Centralized safe error handler wrapper for all Edge Functions.
 * Guarantees clean JSON error messages with zero stack traces, file paths, or raw DB errors.
 */
export function withSafeEdgeHandler(
  handler: (req: Request, headers: Record<string, string>) => Promise<Response>
): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    const headers = corsHeaders(req);
    if (req.method === 'OPTIONS') {
      return new Response('ok', { headers });
    }
    if (req.method !== 'POST') {
      return jsonResponse({ code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' }, 405, headers);
    }
    try {
      return await handler(req, headers);
    } catch {
      return jsonResponse(
        { code: 'SERVER_ERROR', error: 'An unexpected server error occurred. Please try again later.' },
        500,
        headers
      );
    }
  };
}

/**
 * Recursively detect NoSQL / operator injection keys (`$ne`, `$gt`, dotted paths, `__proto__`).
 */
export function hasOperatorKey(value: unknown, depth = 0): boolean {
  if (depth > 8 || !value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((item) => hasOperatorKey(item, depth + 1));
  return Object.entries(value as Record<string, unknown>).some(
    ([k, v]) =>
      k.startsWith('$') ||
      k.includes('.') ||
      k === '__proto__' ||
      k === 'constructor' ||
      k === 'prototype' ||
      hasOperatorKey(v, depth + 1)
  );
}

/**
 * Safely parse JSON with 100KB payload size cap and operator-injection rejection.
 */
export async function readSafeJson(
  req: Request,
  headers: Record<string, string>
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: Response }> {
  const contentLength = Number(req.headers.get('content-length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse(
        { code: 'PAYLOAD_TOO_LARGE', error: 'Request payload exceeds the 100KB limit.' },
        413,
        headers
      ),
    };
  }

  let parsed: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) {
      return {
        ok: false,
        response: jsonResponse(
          { code: 'PAYLOAD_TOO_LARGE', error: 'Request payload exceeds the 100KB limit.' },
          413,
          headers
        ),
      };
    }
    parsed = text ? JSON.parse(text) : {};
  } catch {
    return {
      ok: false,
      response: jsonResponse({ code: 'INVALID_JSON', error: 'Malformed JSON request body.' }, 400, headers),
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      response: jsonResponse({ code: 'VALIDATION_ERROR', error: 'Request body must be a JSON object.' }, 400, headers),
    };
  }

  if (hasOperatorKey(parsed)) {
    return {
      ok: false,
      response: jsonResponse(
        { code: 'INJECTION_BLOCKED', error: 'Prohibited query operator or key detected and rejected.' },
        400,
        headers
      ),
    };
  }

  return { ok: true, data: parsed as Record<string, unknown> };
}

export function isValidEmail(email: unknown): email is string {
  return typeof email === 'string' && email.length <= 150 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export function timingSafeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

export function getBearerToken(req: Request): string | null {
  const value = req.headers.get('authorization') ?? '';
  return value.startsWith('Bearer ') ? value.slice(7).trim() : null;
}

export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')));
  } catch {
    return null;
  }
}

export function hasPasswordAmr(token: string): boolean {
  const amr = decodeJwtPayload(token)?.amr;
  return Array.isArray(amr) && amr.some((entry) => (typeof entry === 'string' ? entry : entry?.method) === 'password');
}

export function randomCode(): string {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return String(bytes[0] % 1_000_000).padStart(6, '0');
}

export async function hmacCode(code: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(code));
  return Array.from(new Uint8Array(signature)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildBookingEmailHtml(params: {
  eventLabel: 'Approved & Confirmed' | 'Cancelled';
  customerName: string;
  businessName: string;
  referenceCode: string;
  serviceName: string;
  durationMinutes: number;
  price?: number | string | null;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  location?: string | null;
}): string {
  const isCancelled = params.eventLabel === 'Cancelled';
  const accentBg = isCancelled ? '#fef2f2' : '#f5efe6';
  const accentText = isCancelled ? '#b91c1c' : '#9a5434';
  const badgeText = isCancelled ? 'Appointment Cancelled' : 'Appointment Approved & Confirmed';

  return `
    <div style="font-family: Inter, Arial, sans-serif; max-width: 580px; margin: 0 auto; background: #faf7f2; padding: 28px 20px;">
      <div style="background: #ffffff; border: 1px solid #e7dfd3; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 30px rgba(24, 18, 14, 0.06);">
        <div style="background: linear-gradient(135deg, #161210 0%, #2a201b 100%); padding: 26px 28px; color: #faf7f2;">
          <span style="display: inline-block; padding: 5px 12px; border-radius: 999px; background: ${accentBg}; color: ${accentText}; font-size: 11px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase;">
            ${escapeHtml(badgeText)}
          </span>
          <h1 style="margin: 14px 0 4px; font-size: 22px; font-weight: 700; color: #ffffff;">
            ${escapeHtml(params.businessName)}
          </h1>
          <p style="margin: 0; font-size: 13px; color: #d6ccc2;">
            Booking Reference #${escapeHtml(params.referenceCode)}
          </p>
        </div>

        <div style="padding: 26px 28px; color: #2b2420;">
          <p style="margin: 0 0 12px; font-size: 15px;">Hello <strong>${escapeHtml(params.customerName)}</strong>,</p>
          <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #574c45;">
            ${
              isCancelled
                ? `Your scheduled appointment with <strong>${escapeHtml(params.businessName)}</strong> has been cancelled.`
                : `Great news — your appointment with <strong>${escapeHtml(params.businessName)}</strong> is officially approved and confirmed.`
            }
          </p>

          <div style="background: #faf7f2; border: 1px solid #ece3d7; border-radius: 14px; padding: 18px 20px; font-size: 14px;">
            <p style="margin: 6px 0;"><strong>Service:</strong> ${escapeHtml(params.serviceName)} (${params.durationMinutes} min)</p>
            ${params.price !== undefined && params.price !== null ? `<p style="margin: 6px 0;"><strong>Price:</strong> $${escapeHtml(String(params.price))}</p>` : ''}
            <p style="margin: 6px 0;"><strong>Date:</strong> ${escapeHtml(params.appointmentDate)}</p>
            <p style="margin: 6px 0;"><strong>Time:</strong> ${escapeHtml(params.startTime.slice(0, 5))} – ${escapeHtml(params.endTime.slice(0, 5))}</p>
            ${params.location ? `<p style="margin: 6px 0;"><strong>Location:</strong> ${escapeHtml(params.location)}</p>` : ''}
          </div>

          <p style="margin: 22px 0 0; font-size: 12px; color: #8c7e73;">
            Sent automatically by SmartBook AI • Multi-Tenant Appointment Platform
          </p>
        </div>
      </div>
    </div>
  `;
}
