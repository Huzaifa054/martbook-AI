import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { db, purgeExpiredRevokedTokens } from '../db.js';

/**
 * Recursively detect dangerous NoSQL operator keys (`$ne`, `$gt`, `$where`, dotted paths, `__proto__`)
 * and explicitly reject the request with HTTP 400 Bad Request before it reaches any route/DB query.
 */
function hasDangerousKey(value, depth = 0) {
  if (depth > 8 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasDangerousKey(item, depth + 1));
  }
  for (const key of Object.keys(value)) {
    if (
      key.startsWith('$') ||
      key.includes('.') ||
      key === '__proto__' ||
      key === 'constructor' ||
      key === 'prototype'
    ) {
      return true;
    }
    if (hasDangerousKey(value[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

export function rejectNoSqlInjection(req, res, next) {
  if (hasDangerousKey(req.body) || hasDangerousKey(req.query) || hasDangerousKey(req.params)) {
    return res.status(400).json({
      code: 'INJECTION_BLOCKED',
      error: 'Malicious query operator or prohibited key detected and rejected.',
    });
  }
  return next();
}

/**
 * Rate limiters (HTTP 429 Too Many Requests) for brute-force & spam defense
 */
export const loginLimiter = rateLimit({
  windowMs: config.rateLimitWindowMs,
  max: config.loginRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'RATE_LIMITED',
    error: 'Too many login attempts. Please try again later.',
  },
});

export const registerLimiter = rateLimit({
  windowMs: config.rateLimitWindowMs,
  max: config.registerRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'RATE_LIMITED',
    error: 'Too many registration attempts. Please try again later.',
  },
});

export const resetPasswordLimiter = rateLimit({
  windowMs: config.rateLimitWindowMs,
  max: config.resetRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'RATE_LIMITED',
    error: 'Too many password reset requests. Please try again later.',
  },
});

export const publicBookingLimiter = rateLimit({
  windowMs: config.rateLimitWindowMs,
  max: config.bookingRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'RATE_LIMITED',
    error: 'Too many booking requests. Please wait a few minutes.',
  },
});

/**
 * Strict JWT authentication middleware.
 * Rejects missing, malformed, tampered, expired, or revoked tokens with HTTP 401 Unauthorized.
 */
export function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      code: 'UNAUTHORIZED',
      error: 'Authentication required. Please provide a valid Bearer token.',
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      code: 'UNAUTHORIZED',
      error: 'Authentication token is missing.',
    });
  }

  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });

    // Check server-side revocation list (logout invalidation)
    if (payload.jti) {
      purgeExpiredRevokedTokens();
      const revoked = db.prepare('SELECT jti FROM revoked_tokens WHERE jti = ?').get(payload.jti);
      if (revoked) {
        return res.status(401).json({
          code: 'TOKEN_REVOKED',
          error: 'Session has been logged out. Please sign in again.',
        });
      }
    }

    // Verify user still exists & is active (explicit safe projection: no password_hash!)
    const user = db
      .prepare('SELECT id, email, full_name, role, is_active FROM users WHERE id = ?')
      .get(payload.sub);

    if (!user || !user.is_active) {
      return res.status(401).json({
        code: 'UNAUTHORIZED',
        error: 'Account is invalid or deactivated.',
      });
    }

    const business = db
      .prepare('SELECT id, slug FROM businesses WHERE owner_id = ?')
      .get(user.id);

    req.user = {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      role: user.role,
      business_id: business?.id || null,
      jti: payload.jti || null,
      exp: payload.exp || null,
    };

    return next();
  } catch (err) {
    const isExpired = err?.name === 'TokenExpiredError';
    return res.status(401).json({
      code: isExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
      error: isExpired
        ? 'Your session has expired. Please sign in again.'
        : 'Invalid or tampered authentication token.',
    });
  }
}

/**
 * Role-Based Access Control (RBAC) guard.
 * Returns HTTP 403 Forbidden if user role is not permitted.
 */
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        code: 'UNAUTHORIZED',
        error: 'Authentication required.',
      });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        code: 'FORBIDDEN',
        error: 'Forbidden: you do not have permission to perform this action.',
      });
    }
    return next();
  };
}

/**
 * Strict server-side payload validation using Zod.
 * Returns HTTP 400 Bad Request for malformed payloads.
 */
export function validate(schemas) {
  return (req, res, next) => {
    const details = [];

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        result.error.issues.forEach((issue) => {
          details.push({ location: 'params', field: issue.path.join('.'), message: issue.message });
        });
      } else {
        req.params = result.data;
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        result.error.issues.forEach((issue) => {
          details.push({ location: 'query', field: issue.path.join('.'), message: issue.message });
        });
      } else {
        req.query = result.data;
      }
    }

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        result.error.issues.forEach((issue) => {
          details.push({ location: 'body', field: issue.path.join('.'), message: issue.message });
        });
      } else {
        req.body = result.data;
      }
    }

    if (details.length > 0) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: details[0].message || 'Invalid request payload.',
        details,
      });
    }

    return next();
  };
}

/**
 * Centralized safe global error handler.
 * Never leaks stack traces, server file paths, or raw database error objects to clients.
 */
// eslint-disable-next-line no-unused-vars
export function globalSafeErrorHandler(err, req, res, _next) {
  // Handle malformed JSON bodies cleanly
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      code: 'INVALID_JSON',
      error: 'Malformed JSON request body.',
    });
  }

  if (err?.type === 'entity.too.large') {
    return res.status(413).json({
      code: 'PAYLOAD_TOO_LARGE',
      error: 'Request payload exceeds the 100KB limit.',
    });
  }

  if (err?.message === 'CORS_NOT_ALLOWED') {
    return res.status(403).json({
      code: 'CORS_FORBIDDEN',
      error: 'Origin is not permitted by CORS policy.',
    });
  }

  // Log full diagnostic internally on server only — never return to client
  if (!config.isProduction) {
    console.error('[server-error]', err?.message || err);
  }

  return res.status(err?.statusCode && err.statusCode < 500 ? err.statusCode : 500).json({
    code: 'SERVER_ERROR',
    error: 'An unexpected error occurred. Please try again later.',
  });
}

/**
 * Sanitize plain string before storing in DB (neutralize control chars & script URL prefixes).
 * React frontend escapes HTML safely when rendering JSX.
 */
export function sanitizeServerText(value = '', maxLength = 500) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/vbscript\s*:/gi, '')
    .replace(/data\s*:\s*text\/html/gi, '')
    .trim()
    .slice(0, maxLength);
}
