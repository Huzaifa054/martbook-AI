import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { config } from './config.js';

// Ensure database directory exists
fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

export const db = new DatabaseSync(config.dbPath);

// Enforce relational integrity and concurrency hygiene
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

/**
 * Schema with strict constraints:
 * - NOT NULL, UNIQUE indexes, CHECK constraints (enum, length, numeric bounds)
 * - Foreign Keys with ON DELETE CASCADE / RESTRICT
 * - Sensitive fields (password_hash) are excluded by explicit projections in every route
 */
export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE
        CHECK (length(email) >= 5 AND length(email) <= 150 AND email LIKE '%@%.%'),
      password_hash TEXT NOT NULL CHECK (length(password_hash) >= 50),
      full_name TEXT NOT NULL CHECK (length(trim(full_name)) >= 2 AND length(full_name) <= 100),
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS revoked_tokens (
      jti TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL,
      revoked_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS businesses (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      business_name TEXT NOT NULL CHECK (length(trim(business_name)) >= 2 AND length(business_name) <= 100),
      slug TEXT NOT NULL UNIQUE CHECK (length(slug) >= 3 AND length(slug) <= 64),
      category TEXT NOT NULL DEFAULT 'Consultant',
      tagline TEXT CHECK (tagline IS NULL OR length(tagline) <= 200),
      location TEXT CHECK (location IS NULL OR length(location) <= 120),
      subscription_tier TEXT NOT NULL DEFAULT 'free' CHECK (subscription_tier IN ('free', 'premium')),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS services (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL CHECK (length(trim(name)) >= 2 AND length(name) <= 100),
      description TEXT CHECK (description IS NULL OR length(description) <= 500),
      duration_minutes INTEGER NOT NULL CHECK (duration_minutes >= 5 AND duration_minutes <= 480),
      price REAL NOT NULL CHECK (price >= 0 AND price <= 100000),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS availability_schedules (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
      start_time TEXT NOT NULL DEFAULT '09:00',
      end_time TEXT NOT NULL DEFAULT '17:00',
      is_closed INTEGER NOT NULL DEFAULT 0 CHECK (is_closed IN (0, 1)),
      CHECK (is_closed = 1 OR end_time > start_time),
      UNIQUE (business_id, day_of_week)
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL CHECK (length(trim(full_name)) >= 2 AND length(full_name) <= 100),
      email TEXT NOT NULL COLLATE NOCASE CHECK (length(email) >= 5 AND length(email) <= 150),
      phone TEXT NOT NULL CHECK (length(phone) >= 7 AND length(phone) <= 25),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (business_id, email)
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY,
      reference_code TEXT NOT NULL UNIQUE,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      service_id TEXT NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
      customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      appointment_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'confirmed'
        CHECK (status IN ('pending', 'confirmed', 'completed', 'cancelled')),
      notes TEXT CHECK (notes IS NULL OR length(notes) <= 500),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (end_time > start_time)
    );

    CREATE INDEX IF NOT EXISTS idx_services_business ON services(business_id);
    CREATE INDEX IF NOT EXISTS idx_customers_business ON customers(business_id);
    CREATE INDEX IF NOT EXISTS idx_appointments_business_date ON appointments(business_id, appointment_date, status);
  `);
}

/**
 * Seed demo tenants using salted bcrypt hashes (minimum cost factor 10, default 12).
 * Idempotent: skips if users already exist.
 */
export function seedDemoUsers() {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (existing.count > 0) return;

  const saltRounds = config.bcryptSaltRounds;
  const adminHash = bcrypt.hashSync('AdminPass123!', saltRounds);
  const sarahHash = bcrypt.hashSync('SarahPass123!', saltRounds);
  const lumiereHash = bcrypt.hashSync('LumierePass123!', saltRounds);

  const insertUser = db.prepare(`
    INSERT INTO users (id, email, password_hash, full_name, role)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertBusiness = db.prepare(`
    INSERT INTO businesses (id, owner_id, business_name, slug, category, tagline, location, subscription_tier)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertService = db.prepare(`
    INSERT INTO services (id, business_id, name, description, duration_minutes, price, is_active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);
  const insertSchedule = db.prepare(`
    INSERT INTO availability_schedules (id, business_id, day_of_week, start_time, end_time, is_closed)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertCustomer = db.prepare(`
    INSERT INTO customers (id, business_id, full_name, email, phone)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertAppt = db.prepare(`
    INSERT INTO appointments (id, reference_code, business_id, service_id, customer_id, appointment_date, start_time, end_time, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    // 1. Admin account (RBAC testing)
    insertUser.run('usr-admin', 'admin@smartbook.ai', adminHash, 'SmartBook Admin', 'admin');

    // 2. Tenant A — BrightSmile Dental Studio (regular user role)
    insertUser.run('usr-sarah', 'dr.sarah@brightsmile.io', sarahHash, 'Dr. Sarah Chen', 'user');
    insertBusiness.run(
      'biz-brightsmile',
      'usr-sarah',
      'BrightSmile Dental Studio',
      'brightsmile-dental',
      'Dental Clinic',
      'Modern preventive & cosmetic dentistry with zero waiting room friction.',
      'Suite 402, Health Plaza, Austin TX',
      'free'
    );
    insertService.run(
      'srv-bs-1',
      'biz-brightsmile',
      'Comprehensive Dental Exam & Cleaning',
      'Digital X-rays, ultrasonic scaling, polish, and personalized oral care plan.',
      45,
      120
    );
    insertService.run(
      'srv-bs-2',
      'biz-brightsmile',
      'LED Laser Teeth Whitening',
      'In-chair sensitivity-free enamel brightening.',
      60,
      240
    );
    for (let day = 0; day <= 6; day += 1) {
      insertSchedule.run(`sched-bs-${day}`, 'biz-brightsmile', day, '09:00', '17:00', day === 0 ? 1 : 0);
    }
    insertCustomer.run('cust-bs-1', 'biz-brightsmile', 'Elena Rostova', 'elena.rostova@gmail.com', '+15125550148');
    insertAppt.run(
      'appt-bs-1',
      'SB-8041',
      'biz-brightsmile',
      'srv-bs-1',
      'cust-bs-1',
      new Date().toISOString().slice(0, 10),
      '10:00',
      '10:45',
      'confirmed',
      'Routine checkup.'
    );

    // 3. Tenant B — Lumière Salon (IDOR target tenant — Tenant A must get 403 accessing Tenant B!)
    insertUser.run('usr-lumiere', 'studio@lumieresalon.co', lumiereHash, 'Claire Moreau', 'user');
    insertBusiness.run(
      'biz-lumiere',
      'usr-lumiere',
      'Lumière Hair & Aesthetics',
      'lumiere-salon',
      'Salon & Spa',
      'Precision cuts, botanical color treatments, and scalp rituals.',
      '218 Mercer Ave, Downtown',
      'premium'
    );
    insertService.run(
      'srv-lum-1',
      'biz-lumiere',
      'Signature Cut & Blowout',
      'Tailored consultation, wash ritual, precision haircut, and silk finish.',
      60,
      95
    );
    for (let day = 0; day <= 6; day += 1) {
      insertSchedule.run(`sched-lum-${day}`, 'biz-lumiere', day, '09:00', '18:00', day === 0 ? 1 : 0);
    }
    insertCustomer.run('cust-lum-1', 'biz-lumiere', 'Clara Beaumont', 'clara.b@icloud.com', '+12125550188');
    insertAppt.run(
      'appt-lum-1',
      'SB-9012',
      'biz-lumiere',
      'srv-lum-1',
      'cust-lum-1',
      new Date().toISOString().slice(0, 10),
      '12:00',
      '13:00',
      'confirmed',
      'Prefers warm copper gloss finish.'
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function generateId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function purgeExpiredRevokedTokens() {
  const nowSec = Math.floor(Date.now() / 1000);
  db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').run(nowSec);
}

initSchema();
seedDemoUsers();
