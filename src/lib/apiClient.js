import { clearAllPrivateStorage } from '../utils/security';

/**
 * SmartBook AI — Hardened REST API Client
 * Attaches JWT Bearer tokens and handles 401 Unauthorized, 403 Forbidden, and 429 Rate Limits cleanly.
 * Note: Only public base URL (VITE_API_URL) is exposed; ZERO secrets live in frontend env vars.
 */

export const API_BASE_URL = (import.meta.env.VITE_API_URL?.trim() || '').replace(/\/+$/, '');
export const isApiServerConfigured = Boolean(API_BASE_URL);
export const AUTH_TOKEN_KEY = 'smartbook_ai_jwt_v1';

let unauthorizedHandler = null;

export function registerUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export function getStoredToken() {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function apiRequest(path, { method = 'GET', body, auth = true } = {}) {
  if (!API_BASE_URL) {
    return { ok: false, status: 0, error: 'Backend API URL is not configured.' };
  }

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (auth) {
    const token = getStoredToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      credentials: 'include',
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
      clearAllPrivateStorage();
      if (unauthorizedHandler && auth) {
        unauthorizedHandler();
      }
      return {
        ok: false,
        status: 401,
        code: data.code || 'UNAUTHORIZED',
        error: data.error || 'Session expired or unauthorized. Please sign in again.',
      };
    }

    if (response.status === 403) {
      return {
        ok: false,
        status: 403,
        code: data.code || 'FORBIDDEN',
        error: data.error || 'You do not have permission to access this resource.',
      };
    }

    if (response.status === 429) {
      return {
        ok: false,
        status: 429,
        code: data.code || 'RATE_LIMITED',
        error: data.error || 'Too many requests. Please wait a moment and try again.',
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        code: data.code || 'REQUEST_ERROR',
        error: data.error || 'Request failed. Please check your input.',
        details: data.details || null,
      };
    }

    return { ok: true, status: response.status, data };
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      error: 'Unable to reach the server. Please verify the API is running.',
    };
  }
}
