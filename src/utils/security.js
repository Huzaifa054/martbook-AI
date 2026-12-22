import DOMPurify from 'dompurify';

/**
 * SmartBook AI — Frontend Security Utilities (Part 1: XSS, URL Hygiene & Session Cleanup)
 */

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

const PRIVATE_STORAGE_KEYS = [
  'smartbook_ai_jwt_v1',
  'smartbook_ai_session_v1',
  'smartbook_ai_db_v1',
  'smartbook_ai_user_v1',
  'smartbook_portal_unlocked_v1',
];

/**
 * Sanitize rich HTML strictly via DOMPurify (ONLY use when HTML markup is genuinely required).
 */
export function sanitizeHtml(dirtyHtml = '') {
  return DOMPurify.sanitize(String(dirtyHtml ?? ''), {
    ALLOWED_TAGS: ['b', 'i', 'em', 'strong', 'p', 'br', 'ul', 'ol', 'li', 'a', 'span'],
    ALLOWED_ATTR: ['href', 'target', 'rel', 'class'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'style'],
  });
}

/**
 * Normalize plain user-supplied text without executing scripts.
 * React JSX automatically escapes `<` and `>` as harmless literal text (no popup/execution).
 */
export function sanitizePlainText(value = '', maxLength = 500) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/vbscript\s*:/gi, '')
    .replace(/data\s*:\s*text\/html/gi, '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validate dynamic href/src URLs so `javascript:`, `vbscript:`, or `data:` payloads are rejected.
 */
export function isSafeUrl(rawUrl = '') {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('//')) return false;

  if (trimmed.startsWith('/') || trimmed.startsWith('#')) {
    return !/[\u0000-\u001F]/.test(trimmed);
  }

  try {
    const parsed = new URL(trimmed);
    return ALLOWED_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

export function getSafeHref(rawUrl = '', fallback = '#') {
  return isSafeUrl(rawUrl) ? rawUrl.trim() : fallback;
}

export function isValidSlug(slug = '') {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(slug)) && slug.length >= 3 && slug.length <= 64;
}

export function validatePasswordStrength(password = '') {
  if (typeof password !== 'string') return 'Password is required.';
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 128) return 'Password must be 128 characters or fewer.';
  if (!/[a-z]/.test(password)) return 'Password must include a lowercase letter.';
  if (!/[A-Z]/.test(password)) return 'Password must include an uppercase letter.';
  if (!/\d/.test(password)) return 'Password must include at least one number.';
  return null;
}

export function clearAllPrivateStorage() {
  try {
    for (const key of PRIVATE_STORAGE_KEYS) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }

    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('sb-') || k.startsWith('smartbook_'))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
    sessionStorage.clear();
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export function escapeICSField(value = '') {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .slice(0, 300);
}
