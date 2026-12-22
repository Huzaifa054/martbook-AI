# SmartBook AI — End-to-End Web Application Security Lab Guide (SP25-BSE-C)

Project location: `C:\Users\DELL\Desktop\smartbook-ai`

---

## 1. Quick Start in VS Code

Open **two terminals** inside `C:\Users\DELL\Desktop\smartbook-ai`:

```bash
# Terminal 1 — Frontend (React + Vite)
npm run dev
# Runs at http://localhost:5173

# Terminal 2 — Hardened Backend API (Express + SQLite)
cd server
npm start
# Runs at http://localhost:5000
```

Run the automated security verification suite anytime:

```bash
cd server
npm run test:security
```

---

## 2. Demo Accounts in Local API Server (Salted `bcrypt`, Cost Factor 12)

| Role | Email | Password | Business / Tenant ID |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@smartbook.ai` | `AdminPass123!` | Platform admin (RBAC access to `/api/admin/*`) |
| **User (Tenant A)** | `dr.sarah@brightsmile.io` | `SarahPass123!` | `biz-brightsmile` (`BrightSmile Dental Studio`) |
| **User (Tenant B)** | `studio@lumieresalon.co` | `LumierePass123!` | `biz-lumiere` (`Lumière Hair & Aesthetics`) |

---

## 3. The 4 Live Lab Evaluation Tests (Postman / cURL / Browser)

### Test 1: XSS & Input Test
1. Open `/book/lumiere-salon` (or Services modal in `/dashboard/services`).
2. Submit `<script>alert('XSS')</script>` in a text field (Name, Notes, or Service Name).
3. **Expected**: Harmless escaped text — **zero popup**.

### Test 2: Auth & IDOR Test (Postman / cURL)
```bash
# A) Missing JWT -> 401 Unauthorized
curl -i http://localhost:5000/api/appointments

# B) Login as Tenant A and copy the JWT
curl -s -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"dr.sarah@brightsmile.io","password":"SarahPass123!"}'

# C) Try to read Tenant B's business / appointment -> 403 Forbidden
curl -i http://localhost:5000/api/businesses/biz-lumiere \
  -H "Authorization: Bearer <TENANT_A_JWT>"

# D) Try to access Admin endpoint as regular user -> 403 Forbidden
curl -i http://localhost:5000/api/admin/users \
  -H "Authorization: Bearer <TENANT_A_JWT>"
```

### Test 3: Rate Limit & Injection Test (Postman / cURL)
```bash
# A) NoSQL operator injection -> 400 Bad Request (INJECTION_BLOCKED)
curl -i -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":{"$ne":null},"password":"test"}'

# B) Rapid failed logins -> 429 Too Many Requests (on 6th request)
for i in 1 2 3 4 5 6; do
  curl -s -o /dev/null -w "Attempt $i: HTTP %{http_code}\n" \
    -X POST http://localhost:5000/api/auth/login \
    -H "Content-Type: application/json" \
    -d '{"email":"victim@smartbook.ai","password":"wrong"}'
done
```

### Test 4: Database & Secrets Audit
```bash
# Inspect salted bcrypt hashes in SQLite
node -e "import { DatabaseSync } from 'node:sqlite'; const d = new DatabaseSync('./server/data/smartbook.db'); console.log(d.prepare('SELECT email, role, substr(password_hash, 1, 25) AS hash_prefix FROM users').all());"

# Verify .env and *.db are excluded in .gitignore
Select-String -Path ".gitignore" -Pattern "\.env|\.db"
```

---

## 4. Supabase Deployment Note
If deploying against your live Supabase project:
1. Run `supabase/migrations/006_final_security_lab_hardening.sql` in Supabase **SQL Editor**.
2. Set `APP_ORIGIN` (your production frontend URL) and `WEBHOOK_SECRET` in Supabase **Edge Functions → Secrets**.
3. Uncomment and execute the `smartbook_app_user` role block in migration `006` using a strong secret-managed password.
