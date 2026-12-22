import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import mongoSanitize from 'express-mongo-sanitize';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { config } from './config.js';
import { db, generateId } from './db.js';
import {
  globalSafeErrorHandler,
  loginLimiter,
  publicBookingLimiter,
  registerLimiter,
  rejectNoSqlInjection,
  requireRole,
  resetPasswordLimiter,
  sanitizeServerText,
  validate,
  verifyToken,
} from './middleware/security.js';
import {
  appointmentSchemas,
  authSchemas,
  availabilitySchemas,
  businessSchemas,
  customerSchemas,
  idParamSchema,
  publicSchemas,
  serviceSchemas,
} from './validation/schemas.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// ============================================================================
// RECOMMENDED MIDDLEWARE ORDER (End-to-End Web Application Security Lab)
// ============================================================================

// 1. Secure HTTP headers (clickjacking, MIME-sniffing, HSTS, CSP defaults)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

// 2. Strict CORS — exclusively allow configured frontend origin(s), never '*'
app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin / Postman / cURL requests with no Origin header
      if (!origin || config.allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('CORS_NOT_ALLOWED'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// 3. Body parser with strict payload size cap (100kb)
app.use(express.json({ limit: '100kb' }));

// 4. Block & strip $ / . NoSQL operators before route/DB logic
app.use(rejectNoSqlInjection);
app.use(mongoSanitize({ replaceWith: '_' }));

// 5. Public Health Check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'SmartBook AI Hardened API',
    timestamp: new Date().toISOString(),
  });
});

// Helper: Issue signed JWT with unique jti for revocation on logout
function signAuthToken(user) {
  const jti = crypto.randomUUID();
  const token = jwt.sign(
    { sub: user.id, role: user.role, jti },
    config.jwtSecret,
    { algorithm: 'HS256', expiresIn: config.jwtExpiresIn }
  );
  return token;
}

// ============================================================================
// AUTHENTICATION ROUTES (Rate-limited + bcrypt >= 10 + Zod validated)
// ============================================================================

// POST /api/auth/register — creates user + business tenant atomically
app.post(
  '/api/auth/register',
  registerLimiter,
  validate(authSchemas.register),
  async (req, res, next) => {
    try {
      const { email, password, full_name, business_name, slug, category, location, tagline } =
        req.body;

      const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existingUser) {
        return res.status(409).json({
          code: 'EMAIL_EXISTS',
          error: 'An account with this email address already exists.',
        });
      }

      const existingSlug = db.prepare('SELECT id FROM businesses WHERE slug = ?').get(slug);
      if (existingSlug) {
        return res.status(409).json({
          code: 'SLUG_EXISTS',
          error: 'This booking URL slug is already taken.',
        });
      }

      // Cryptographic password hashing (minimum cost factor 10, default 12)
      const passwordHash = await bcrypt.hash(password, config.bcryptSaltRounds);
      const userId = generateId('usr');
      const businessId = generateId('biz');

      db.exec('BEGIN');
      try {
        // Hardcode role to 'user' — never trust client-supplied role
        db.prepare(
          `INSERT INTO users (id, email, password_hash, full_name, role)
           VALUES (?, ?, ?, ?, 'user')`
        ).run(userId, email, passwordHash, sanitizeServerText(full_name, 100));

        db.prepare(
          `INSERT INTO businesses (id, owner_id, business_name, slug, category, location, tagline, subscription_tier)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'free')`
        ).run(
          businessId,
          userId,
          sanitizeServerText(business_name, 100),
          slug,
          sanitizeServerText(category || 'Consultant', 60),
          sanitizeServerText(location || 'Online & In-Person', 120),
          sanitizeServerText(tagline || 'Book your next appointment online.', 200)
        );

        const insertSched = db.prepare(
          `INSERT INTO availability_schedules (id, business_id, day_of_week, start_time, end_time, is_closed)
           VALUES (?, ?, ?, '09:00', '17:00', ?)`
        );
        for (let day = 0; day <= 6; day += 1) {
          insertSched.run(generateId('sched'), businessId, day, day === 0 || day === 6 ? 1 : 0);
        }

        db.exec('COMMIT');
      } catch (dbErr) {
        db.exec('ROLLBACK');
        throw dbErr;
      }

      // Explicit safe projection — password_hash is NEVER returned
      const user = { id: userId, email, full_name: sanitizeServerText(full_name, 100), role: 'user', business_id: businessId };
      const token = signAuthToken(user);

      return res.status(201).json({ token, user });
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/auth/login — Brute-force rate-limited (429) + injection blocked (400)
app.post(
  '/api/auth/login',
  loginLimiter,
  validate(authSchemas.login),
  async (req, res, next) => {
    try {
      const { email, password } = req.body;

      // Explicit primitive type check (defense-in-depth beyond Zod & mongoSanitize)
      if (typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({
          code: 'INVALID_CREDENTIALS_FORMAT',
          error: 'Email and password must be plain strings.',
        });
      }

      // Parameterized prepared statement
      const userRow = db
        .prepare(
          `SELECT id, email, password_hash, full_name, role, is_active
           FROM users WHERE email = ?`
        )
        .get(email);

      // Constant-ish timing & generic error to prevent user enumeration
      const dummyHash = '$2a$12$C6UzMDM.H6dfI/f/IKxGhu6d2w4yY1d7q7bP6S1z4s2t3u4v5w6xK';
      const passwordMatches = await bcrypt.compare(password, userRow?.password_hash || dummyHash);

      if (!userRow || !userRow.is_active || !passwordMatches) {
        return res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          error: 'Invalid email or password.',
        });
      }

      const business = db
        .prepare('SELECT id, business_name, slug, subscription_tier FROM businesses WHERE owner_id = ?')
        .get(userRow.id);

      const safeUser = {
        id: userRow.id,
        email: userRow.email,
        full_name: userRow.full_name,
        role: userRow.role,
        business_id: business?.id || null,
      };
      const token = signAuthToken(safeUser);

      return res.json({ token, user: safeUser, business: business || null });
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/auth/reset-password — Rate-limited generic response (prevents enumeration)
app.post(
  '/api/auth/reset-password',
  resetPasswordLimiter,
  validate(authSchemas.resetPassword),
  (_req, res) => {
    return res.json({
      message: 'If an account matches that email, a password reset link has been queued.',
    });
  }
);

// POST /api/auth/logout — Revokes current JWT server-side via jti blocklist
app.post('/api/auth/logout', verifyToken, (req, res) => {
  if (req.user.jti && req.user.exp) {
    db.prepare(
      `INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)`
    ).run(req.user.jti, req.user.exp);
  }
  return res.json({ message: 'Logged out successfully. Token invalidated.' });
});

// GET /api/auth/me — Protected current-user profile (excludes password_hash)
app.get('/api/auth/me', verifyToken, (req, res) => {
  const business = req.user.business_id
    ? db
        .prepare(
          `SELECT id, business_name, slug, category, tagline, location, subscription_tier, is_active, created_at
           FROM businesses WHERE id = ?`
        )
        .get(req.user.business_id)
    : null;

  return res.json({
    user: {
      id: req.user.id,
      email: req.user.email,
      full_name: req.user.full_name,
      role: req.user.role,
      business_id: req.user.business_id,
    },
    business,
  });
});

// ============================================================================
// ADMIN RBAC ROUTES (Admin role strictly required — regular users get 403)
// ============================================================================

app.get('/api/admin/users', verifyToken, requireRole('admin'), (_req, res) => {
  // Explicit projection: password_hash is NEVER exposed even to admins
  const users = db
    .prepare('SELECT id, email, full_name, role, is_active, created_at FROM users ORDER BY created_at DESC')
    .all();
  return res.json({ users });
});

app.get('/api/admin/businesses', verifyToken, requireRole('admin'), (_req, res) => {
  const businesses = db
    .prepare(
      `SELECT id, owner_id, business_name, slug, category, subscription_tier, is_active, created_at
       FROM businesses ORDER BY created_at DESC`
    )
    .all();
  return res.json({ businesses });
});

// ============================================================================
// PROTECTED BUSINESS ROUTES (Auth 401 + Ownership/IDOR 403)
// ============================================================================

app.get('/api/businesses/:id', verifyToken, validate(idParamSchema), (req, res) => {
  const business = db
    .prepare(
      `SELECT id, owner_id, business_name, slug, category, tagline, location, subscription_tier, is_active, created_at
       FROM businesses WHERE id = ?`
    )
    .get(req.params.id);

  if (!business) {
    return res.status(404).json({ code: 'NOT_FOUND', error: 'Business not found.' });
  }

  // IDOR defense: reject access to another user's business with HTTP 403 Forbidden
  if (business.owner_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({
      code: 'FORBIDDEN',
      error: 'Forbidden: you cannot access another user\'s business record.',
    });
  }

  return res.json({ business });
});

app.patch('/api/businesses/:id', verifyToken, validate(businessSchemas.update), (req, res) => {
  const business = db
    .prepare('SELECT id, owner_id FROM businesses WHERE id = ?')
    .get(req.params.id);

  if (!business) {
    return res.status(404).json({ code: 'NOT_FOUND', error: 'Business not found.' });
  }

  if (business.owner_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({
      code: 'FORBIDDEN',
      error: 'Forbidden: you cannot modify another user\'s business.',
    });
  }

  const updates = req.body;
  const current = db.prepare('SELECT business_name, category, tagline, location FROM businesses WHERE id = ?').get(business.id);
  db.prepare(
    `UPDATE businesses
     SET business_name = ?, category = ?, tagline = ?, location = ?
     WHERE id = ?`
  ).run(
    updates.business_name !== undefined ? sanitizeServerText(updates.business_name, 100) : current.business_name,
    updates.category !== undefined ? sanitizeServerText(updates.category, 60) : current.category,
    updates.tagline !== undefined ? sanitizeServerText(updates.tagline, 200) : current.tagline,
    updates.location !== undefined ? sanitizeServerText(updates.location, 120) : current.location,
    business.id
  );

  const updated = db
    .prepare(
      `SELECT id, owner_id, business_name, slug, category, tagline, location, subscription_tier, is_active
       FROM businesses WHERE id = ?`
    )
    .get(business.id);

  return res.json({ business: updated });
});

// ============================================================================
// PROTECTED SERVICE ROUTES (Scoped to authenticated tenant + IDOR 403)
// ============================================================================

app.get('/api/services', verifyToken, (req, res) => {
  if (!req.user.business_id) return res.json({ services: [] });
  const services = db
    .prepare('SELECT * FROM services WHERE business_id = ? ORDER BY created_at DESC')
    .all(req.user.business_id);
  return res.json({ services });
});

app.get('/api/services/:id', verifyToken, validate(idParamSchema), (req, res) => {
  const service = db.prepare('SELECT * FROM services WHERE id = ?').get(req.params.id);
  if (!service) {
    return res.status(404).json({ code: 'NOT_FOUND', error: 'Service not found.' });
  }
  if (service.business_id !== req.user.business_id && req.user.role !== 'admin') {
    return res.status(403).json({
      code: 'FORBIDDEN',
      error: 'Forbidden: you cannot access another tenant\'s service.',
    });
  }
  return res.json({ service });
});

app.post('/api/services', verifyToken, validate(serviceSchemas.create), (req, res) => {
  if (!req.user.business_id) {
    return res.status(400).json({ code: 'NO_BUSINESS', error: 'Complete business onboarding first.' });
  }
  const id = generateId('srv');
  const { name, description, duration_minutes, price, is_active } = req.body;
  db.prepare(
    `INSERT INTO services (id, business_id, name, description, duration_minutes, price, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    req.user.business_id,
    sanitizeServerText(name, 100),
    sanitizeServerText(description, 500),
    duration_minutes,
    price,
    is_active ? 1 : 0
  );
  const service = db.prepare('SELECT * FROM services WHERE id = ?').get(id);
  return res.status(201).json({ service });
});

app.put('/api/services/:id', verifyToken, validate(serviceSchemas.update), (req, res) => {
  const existing = db.prepare('SELECT * FROM services WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ code: 'NOT_FOUND', error: 'Service not found.' });
  }
  if (existing.business_id !== req.user.business_id && req.user.role !== 'admin') {
    return res.status(403).json({
      code: 'FORBIDDEN',
      error: 'Forbidden: you cannot modify another tenant\'s service.',
    });
  }
  const u = req.body;
  db.prepare(
    `UPDATE services
     SET name = ?, description = ?, duration_minutes = ?, price = ?, is_active = ?
     WHERE id = ?`
  ).run(
    u.name !== undefined ? sanitizeServerText(u.name, 100) : existing.name,
    u.description !== undefined ? sanitizeServerText(u.description, 500) : existing.description,
    u.duration_minutes ?? existing.duration_minutes,
    u.price ?? existing.price,
    u.is_active !== undefined ? (u.is_active ? 1 : 0) : existing.is_active,
    existing.id
  );
  const service = db.prepare('SELECT * FROM services WHERE id = ?').get(existing.id);
  return res.json({ service });
});

app.delete('/api/services/:id', verifyToken, validate(idParamSchema), (req, res) => {
  const existing = db.prepare('SELECT id, business_id FROM services WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ code: 'NOT_FOUND', error: 'Service not found.' });
  }
  if (existing.business_id !== req.user.business_id && req.user.role !== 'admin') {
    return res.status(403).json({
      code: 'FORBIDDEN',
      error: 'Forbidden: you cannot delete another tenant\'s service.',
    });
  }
  try {
    db.prepare('DELETE FROM services WHERE id = ?').run(existing.id);
    return res.json({ deleted: true });
  } catch {
    return res.status(409).json({
      code: 'SERVICE_IN_USE',
      error: 'Services with existing appointments cannot be deleted.',
    });
  }
});

// ============================================================================
// PROTECTED CUSTOMERS ROUTES (Strict tenant isolation + IDOR 403)
// ============================================================================

app.get('/api/customers', verifyToken, (req, res) => {
  if (!req.user.business_id) return res.json({ customers: [] });
  const customers = db
    .prepare('SELECT * FROM customers WHERE business_id = ? ORDER BY created_at DESC')
    .all(req.user.business_id);
  return res.json({ customers });
});

app.get('/api/customers/:id', verifyToken, validate(idParamSchema), (req, res) => {
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id);
  if (!customer) {
    return res.status(404).json({ code: 'NOT_FOUND', error: 'Customer not found.' });
  }
  if (customer.business_id !== req.user.business_id && req.user.role !== 'admin') {
    return res.status(403).json({
      code: 'FORBIDDEN',
      error: 'Forbidden: you cannot access another tenant\'s customer record.',
    });
  }
  return res.json({ customer });
});

app.post('/api/customers', verifyToken, validate(customerSchemas.create), (req, res) => {
  if (!req.user.business_id) {
    return res.status(400).json({ code: 'NO_BUSINESS', error: 'Complete business onboarding first.' });
  }
  const { full_name, email, phone } = req.body;
  const id = generateId('cust');
  try {
    db.prepare(
      `INSERT INTO customers (id, business_id, full_name, email, phone)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, req.user.business_id, sanitizeServerText(full_name, 100), email, sanitizeServerText(phone, 25));
  } catch {
    return res.status(409).json({
      code: 'DUPLICATE_CUSTOMER',
      error: 'A customer with this email already exists in your directory.',
    });
  }
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  return res.status(201).json({ customer });
});

app.delete('/api/customers/:id', verifyToken, validate(idParamSchema), (req, res) => {
  const existing = db.prepare('SELECT id, business_id FROM customers WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ code: 'NOT_FOUND', error: 'Customer not found.' });
  }
  if (existing.business_id !== req.user.business_id && req.user.role !== 'admin') {
    return res.status(403).json({
      code: 'FORBIDDEN',
      error: 'Forbidden: you cannot delete another tenant\'s customer record.',
    });
  }
  db.prepare('DELETE FROM customers WHERE id = ?').run(existing.id);
  return res.json({ deleted: true });
});

// ============================================================================
// PROTECTED APPOINTMENTS ROUTES (Auth 401 + IDOR 403)
// ============================================================================

app.get('/api/appointments', verifyToken, (req, res) => {
  if (!req.user.business_id) return res.json({ appointments: [] });
  const appointments = db
    .prepare(
      `SELECT * FROM appointments WHERE business_id = ?
       ORDER BY appointment_date ASC, start_time ASC`
    )
    .all(req.user.business_id);
  return res.json({ appointments });
});

app.get('/api/appointments/:id', verifyToken, validate(idParamSchema), (req, res) => {
  const appointment = db.prepare('SELECT * FROM appointments WHERE id = ?').get(req.params.id);
  if (!appointment) {
    return res.status(404).json({ code: 'NOT_FOUND', error: 'Appointment not found.' });
  }
  if (appointment.business_id !== req.user.business_id && req.user.role !== 'admin') {
    return res.status(403).json({
      code: 'FORBIDDEN',
      error: 'Forbidden: you cannot view another tenant\'s appointment.',
    });
  }
  return res.json({ appointment });
});

app.patch(
  '/api/appointments/:id/status',
  verifyToken,
  validate(appointmentSchemas.updateStatus),
  (req, res) => {
    const existing = db.prepare('SELECT id, business_id FROM appointments WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ code: 'NOT_FOUND', error: 'Appointment not found.' });
    }
    if (existing.business_id !== req.user.business_id && req.user.role !== 'admin') {
      return res.status(403).json({
        code: 'FORBIDDEN',
        error: 'Forbidden: you cannot update another tenant\'s appointment.',
      });
    }
    db.prepare('UPDATE appointments SET status = ? WHERE id = ?').run(req.body.status, existing.id);
    const appointment = db.prepare('SELECT * FROM appointments WHERE id = ?').get(existing.id);
    return res.json({ appointment });
  }
);

app.delete('/api/appointments/:id', verifyToken, validate(idParamSchema), (req, res) => {
  const existing = db.prepare('SELECT id, business_id FROM appointments WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ code: 'NOT_FOUND', error: 'Appointment not found.' });
  }
  if (existing.business_id !== req.user.business_id && req.user.role !== 'admin') {
    return res.status(403).json({
      code: 'FORBIDDEN',
      error: 'Forbidden: you cannot delete another tenant\'s appointment.',
    });
  }
  db.prepare('DELETE FROM appointments WHERE id = ?').run(existing.id);
  return res.json({ deleted: true });
});

// ============================================================================
// PROTECTED AVAILABILITY ROUTES
// ============================================================================

app.get('/api/availability', verifyToken, (req, res) => {
  if (!req.user.business_id) return res.json({ schedules: [] });
  const schedules = db
    .prepare('SELECT * FROM availability_schedules WHERE business_id = ? ORDER BY day_of_week ASC')
    .all(req.user.business_id);
  return res.json({ schedules });
});

app.put('/api/availability', verifyToken, validate(availabilitySchemas.update), (req, res) => {
  if (!req.user.business_id) {
    return res.status(400).json({ code: 'NO_BUSINESS', error: 'Complete business onboarding first.' });
  }
  const upsert = db.prepare(
    `INSERT INTO availability_schedules (id, business_id, day_of_week, start_time, end_time, is_closed)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (business_id, day_of_week)
     DO UPDATE SET start_time = excluded.start_time, end_time = excluded.end_time, is_closed = excluded.is_closed`
  );
  db.exec('BEGIN');
  try {
    for (const day of req.body.days) {
      upsert.run(
        generateId('sched'),
        req.user.business_id,
        day.day_of_week,
        day.start_time,
        day.end_time,
        day.is_closed ? 1 : 0
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  const schedules = db
    .prepare('SELECT * FROM availability_schedules WHERE business_id = ? ORDER BY day_of_week ASC')
    .all(req.user.business_id);
  return res.json({ schedules });
});

// ============================================================================
// PUBLIC BOOKING STOREFRONT ROUTES (Zero PII exposed + rate-limited + validated)
// ============================================================================

app.get('/api/public/businesses/:slug', validate(publicSchemas.bySlug), (req, res) => {
  const business = db
    .prepare(
      `SELECT id, business_name, slug, category, tagline, location, subscription_tier
       FROM businesses WHERE slug = ? AND is_active = 1`
    )
    .get(req.params.slug);

  if (!business) {
    return res.status(404).json({ code: 'NOT_FOUND', error: 'Business not found.' });
  }

  const services = db
    .prepare(
      `SELECT id, business_id, name, description, duration_minutes, price, is_active
       FROM services WHERE business_id = ? AND is_active = 1`
    )
    .all(business.id);

  const schedules = db
    .prepare(
      `SELECT id, business_id, day_of_week, start_time, end_time, is_closed
       FROM availability_schedules WHERE business_id = ? ORDER BY day_of_week ASC`
    )
    .all(business.id);

  return res.json({ business, services, schedules });
});

app.get('/api/public/slots', validate(publicSchemas.slots), (req, res) => {
  const { business_id, service_id, date } = req.query;
  const service = db
    .prepare(
      `SELECT s.duration_minutes FROM services s
       JOIN businesses b ON b.id = s.business_id
       WHERE s.id = ? AND s.business_id = ? AND s.is_active = 1 AND b.is_active = 1`
    )
    .get(service_id, business_id);

  if (!service) return res.json({ slots: [] });

  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  const sched = db
    .prepare(
      `SELECT start_time, end_time, is_closed FROM availability_schedules
       WHERE business_id = ? AND day_of_week = ?`
    )
    .get(business_id, dow);

  if (!sched || sched.is_closed) return res.json({ slots: [] });

  const toMin = (hhmm) => {
    const [h, min] = hhmm.split(':').map(Number);
    return h * 60 + min;
  };
  const toHHMM = (mins) =>
    `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

  const booked = db
    .prepare(
      `SELECT start_time, end_time FROM appointments
       WHERE business_id = ? AND appointment_date = ? AND status IN ('pending', 'confirmed')`
    )
    .all(business_id, date)
    .map((b) => ({ start: toMin(b.start_time), end: toMin(b.end_time) }));

  const openMin = toMin(sched.start_time);
  const closeMin = toMin(sched.end_time);
  const step = service.duration_minutes < 30 ? 15 : 30;
  const slots = [];
  for (let start = openMin; start + service.duration_minutes <= closeMin; start += step) {
    const end = start + service.duration_minutes;
    const conflict = booked.some((b) => start < b.end && end > b.start);
    if (!conflict) {
      slots.push({ start_time: toHHMM(start), end_time: toHHMM(end) });
    }
  }
  return res.json({ slots });
});

app.post(
  '/api/public/bookings',
  publicBookingLimiter,
  validate(publicSchemas.booking),
  (req, res, next) => {
    try {
      const { business_id, service_id, appointment_date, start_time, full_name, email, phone, notes } =
        req.body;

      const service = db
        .prepare(
          `SELECT s.* FROM services s
           JOIN businesses b ON b.id = s.business_id
           WHERE s.id = ? AND s.business_id = ? AND s.is_active = 1 AND b.is_active = 1`
        )
        .get(service_id, business_id);

      if (!service) {
        return res.status(404).json({ code: 'NOT_FOUND', error: 'Selected service is unavailable.' });
      }

      const [h, min] = start_time.split(':').map(Number);
      const startMin = h * 60 + min;
      const endMin = startMin + service.duration_minutes;
      const endTime = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;

      db.exec('BEGIN IMMEDIATE');
      try {
        const booked = db
          .prepare(
            `SELECT start_time, end_time FROM appointments
             WHERE business_id = ? AND appointment_date = ? AND status IN ('pending', 'confirmed')`
          )
          .all(business_id, appointment_date);

        const overlap = booked.some((b) => {
          const [bh1, bm1] = b.start_time.split(':').map(Number);
          const [bh2, bm2] = b.end_time.split(':').map(Number);
          return startMin < bh2 * 60 + bm2 && endMin > bh1 * 60 + bm1;
        });
        if (overlap) {
          db.exec('ROLLBACK');
          return res.status(409).json({
            code: 'SLOT_CONFLICT',
            error: 'This time slot was just reserved by another client.',
          });
        }

        const existingCust = db
          .prepare('SELECT id FROM customers WHERE business_id = ? AND email = ?')
          .get(business_id, email);
        const customerId = existingCust ? existingCust.id : generateId('cust');
        if (existingCust) {
          db.prepare('UPDATE customers SET full_name = ?, phone = ? WHERE id = ?').run(
            sanitizeServerText(full_name, 100),
            sanitizeServerText(phone, 25),
            customerId
          );
        } else {
          db.prepare(
            'INSERT INTO customers (id, business_id, full_name, email, phone) VALUES (?, ?, ?, ?, ?)'
          ).run(customerId, business_id, sanitizeServerText(full_name, 100), email, sanitizeServerText(phone, 25));
        }

        const apptId = generateId('appt');
        const refCode = `SB-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        db.prepare(
          `INSERT INTO appointments (id, reference_code, business_id, service_id, customer_id, appointment_date, start_time, end_time, status, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)`
        ).run(
          apptId,
          refCode,
          business_id,
          service_id,
          customerId,
          appointment_date,
          start_time,
          endTime,
          sanitizeServerText(notes || '', 500)
        );

        db.exec('COMMIT');

        const booking = db
          .prepare(
            `SELECT id, reference_code, business_id, service_id, appointment_date, start_time, end_time, status, notes, created_at
             FROM appointments WHERE id = ?`
          )
          .get(apptId);
        return res.status(201).json({ booking });
      } catch (innerErr) {
        db.exec('ROLLBACK');
        throw innerErr;
      }
    } catch (err) {
      return next(err);
    }
  }
);

// 404 fallback
app.use((_req, res) => {
  res.status(404).json({ code: 'NOT_FOUND', error: 'Endpoint not found.' });
});

// 7. Global Safe Error Handler (ZERO stack traces or internal DB details leaked)
app.use(globalSafeErrorHandler);

export { app };

// Start server only when executed directly
const isMain = process.argv[1] && process.argv[1].endsWith('server.js');
if (isMain) {
  app.listen(config.port, () => {
    console.log(`[SmartBook AI API] Hardened server running on http://localhost:${config.port}`);
    console.log(`[SmartBook AI API] Allowed CORS origins: ${config.allowedOrigins.join(', ')}`);
  });
}
