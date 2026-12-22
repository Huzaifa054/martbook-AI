/**
 * Automated Verification Suite — End-to-End Web Application Security Lab (SP25-BSE-C)
 * Runs against a live local instance of the SmartBook AI Express API and prints PASS/FAIL.
 */
import assert from 'node:assert/strict';
import { app } from './server.js';
import { db } from './db.js';

const server = await new Promise((resolve) => {
  const s = app.listen(0, () => resolve(s));
});
const { port } = server.address();
const BASE = `http://localhost:${port}/api`;

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  FAIL  ${name}\n        ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('\nRunning SmartBook AI Security Verification Suite...\n');

// 1. Security Headers (Helmet)
await test('Helmet security headers are present (nosniff, frameguard, no X-Powered-By)', async () => {
  const res = await fetch(`${BASE}/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(res.headers.get('x-frame-options'));
  assert.equal(res.headers.get('x-powered-by'), null);
});

// 2. Unauthenticated 401
await test('Protected route without JWT returns 401 Unauthorized', async () => {
  const res = await fetch(`${BASE}/appointments`);
  assert.equal(res.status, 401);
});

await test('Protected route with tampered JWT returns 401 Unauthorized', async () => {
  const res = await fetch(`${BASE}/appointments`, {
    headers: { Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.invalid' },
  });
  assert.equal(res.status, 401);
});

// 3. NoSQL / Operator Injection blocked
await test('NoSQL injection {"email": {"$ne": null}} is blocked with 400', async () => {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: { $ne: null }, password: 'x' }),
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.code, 'INJECTION_BLOCKED');
});

// 4. Malformed payload validation (400) & mass assignment rejection
await test('Strict Zod validation blocks malformed payloads & unexpected fields (400)', async () => {
  const res = await fetch(`${BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'not-an-email',
      password: 'weak',
      role: 'admin',
    }),
  });
  assert.equal(res.status, 400);
});

// 5. Valid login returns JWT & excludes password_hash
let sarahToken = '';
await test('Valid login returns JWT and never exposes password_hash', async () => {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'dr.sarah@brightsmile.io', password: 'SarahPass123!' }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.token);
  assert.equal(body.user.password_hash, undefined);
  assert.equal(body.user.role, 'user');
  sarahToken = body.token;
});

// 6. IDOR Defense (403)
await test('IDOR: Tenant A accessing Tenant B business returns 403 Forbidden', async () => {
  const res = await fetch(`${BASE}/businesses/biz-lumiere`, {
    headers: { Authorization: `Bearer ${sarahToken}` },
  });
  assert.equal(res.status, 403);
});

await test('IDOR: Tenant A accessing Tenant B appointment returns 403 Forbidden', async () => {
  const res = await fetch(`${BASE}/appointments/appt-lum-1`, {
    headers: { Authorization: `Bearer ${sarahToken}` },
  });
  assert.equal(res.status, 403);
});

await test('IDOR: Tenant A deleting Tenant B service returns 403 Forbidden', async () => {
  const res = await fetch(`${BASE}/services/srv-lum-1`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${sarahToken}` },
  });
  assert.equal(res.status, 403);
});

// 7. RBAC Defense (403)
await test('RBAC: Regular user calling /api/admin/users returns 403 Forbidden', async () => {
  const res = await fetch(`${BASE}/admin/users`, {
    headers: { Authorization: `Bearer ${sarahToken}` },
  });
  assert.equal(res.status, 403);
});

await test('RBAC: Admin user calling /api/admin/users succeeds without leaking password_hash', async () => {
  const loginRes = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@smartbook.ai', password: 'AdminPass123!' }),
  });
  assert.equal(loginRes.status, 200);
  const { token: adminToken } = await loginRes.json();

  const res = await fetch(`${BASE}/admin/users`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.users.length >= 3);
  for (const u of body.users) {
    assert.equal(u.password_hash, undefined);
  }
});

// 8. Database password hashes audit
await test('Database stores salted bcrypt hashes (cost >= 10), never plaintext', async () => {
  const rows = db.prepare('SELECT email, password_hash FROM users').all();
  assert.ok(rows.length >= 3);
  for (const row of rows) {
    assert.match(row.password_hash, /^\$2[aby]\$(1[0-9]|2[0-9])\$/);
  }
});

// 9. Logout token revocation
await test('Logout invalidates JWT server-side (subsequent request returns 401)', async () => {
  const logoutRes = await fetch(`${BASE}/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${sarahToken}` },
  });
  assert.equal(logoutRes.status, 200);

  const afterRes = await fetch(`${BASE}/auth/me`, {
    headers: { Authorization: `Bearer ${sarahToken}` },
  });
  assert.equal(afterRes.status, 401);
});

// 10. Malformed JSON safe error handler (no stack trace)
await test('Malformed JSON returns clean 400 error with no stack trace', async () => {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{broken-json',
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.stack, undefined);
});

// 11. Brute-force rate limiting (429) — run last since it exhausts login IP bucket
await test('Brute-force rapid failed logins trigger 429 Too Many Requests', async () => {
  let got429 = false;
  for (let i = 0; i < 6; i += 1) {
    const res = await fetch(`${BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'victim@smartbook.ai', password: `wrong-${i}` }),
    });
    if (res.status === 429) {
      got429 = true;
      break;
    }
  }
  assert.equal(got429, true);
});

server.close();
console.log(`\nCompleted: ${passed} security checks passed.\n`);
