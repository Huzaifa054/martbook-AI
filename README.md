# SmartBook — Multi-Tenant Online Appointment Booking Platform

A full-stack, multi-tenant cloud booking platform built with **React (Vite)**, **Tailwind CSS**, and **Supabase (PostgreSQL, Auth, RLS, RPCs)** for service-based businesses (salons, dental clinics, consultants, tutors).

---

## 1. Architecture & Security Highlights (Web Technologies Lab)

| Layer | Implementation | Security & Integrity Control |
| :--- | :--- | :--- |
| **Database** | Normalized PostgreSQL (`businesses`, `services`, `availability_schedules`, `customers`, `appointments`) | Strict Foreign Keys (`ON DELETE CASCADE` / `RESTRICT`), composite unique index on `(business_id, lower(email))` |
| **Multi-Tenancy** | Row-Level Security (RLS) on **all** tables | Business owners only access `auth.uid() = business_id`; customer PII is completely hidden from `anon` queries |
| **Concurrency** | `btree_gist` `EXCLUDE USING gist` constraint + `create_public_booking` (`FOR UPDATE`) | Prevents race-condition double bookings atomically at the database engine level |
| **Input & XSS** | `sanitize_plain_text()` in SQL + `sanitizeText()` in React + `escapeHtml()` in Edge Function | Strips `<[^>]*>` and `javascript:` payloads before storage and email rendering |
| **Anti-Spam** | `booking_rate_limits` window + `public-book` Edge Function (Cloudflare Turnstile) | Limits public booking flooding (`429`) and blocks automated bot spam |
| **Key Separation** | `VITE_SUPABASE_ANON_KEY` (browser) vs. `SUPABASE_SERVICE_ROLE_KEY` (Edge Functions only) | Service role key never ships in the frontend bundle |

---

## 2. Project Structure

```text
smartbook-ai/
├── supabase/
│   ├── migrations/
│   │   └── 001_smartbook_schema.sql      # Tables, indexes, btree_gist EXCLUDE, RLS, RPCs
│   └── functions/
│       ├── public-book/index.ts          # Turnstile + IP rate-limited booking endpoint
│       └── send-booking-notification/    # Resend Email & Twilio SMS webhook handler
├── src/
│   ├── lib/supabaseClient.js             # Conditional Supabase client + env detection
│   ├── context/AuthContext.jsx           # Dual-mode (Live Supabase + Demo Sandbox) store
│   ├── utils/bookingUtils.js             # Slot engine, validators, sanitizer, .ics generator
│   ├── components/                       # BrandLogo, ProtectedRoute, OnboardingModal, UpgradeModal
│   ├── layouts/BusinessLayout.jsx        # Protected portal shell
│   └── pages/                            # Landing, Auth, Dashboard views, PublicBookingPage
├── vercel.json                           # SPA routing rewrite for Vercel
└── .env.example                          # Client environment template
```

---

## 3. Running Locally

### Option A: Instant Demo Sandbox (Zero Backend Config)
```bash
npm install
npm run dev
```
Without `.env`, SmartBook AI automatically runs in **Demo Mode** (`localStorage`-backed multi-tenant data) so you can immediately explore `/`, `/login`, `/dashboard`, and `/book/brightsmile-dental`.

### Option B: Live Supabase Backend Mode
1. Create a new project in [Supabase](https://supabase.com).
2. Open the **SQL Editor** and run [`supabase/migrations/001_smartbook_schema.sql`](./supabase/migrations/001_smartbook_schema.sql).
3. Copy `.env.example` to `.env` and fill in your Project URL and Anon Key:
   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
   ```
4. Deploy the Edge Functions using the Supabase CLI:
   ```bash
   supabase functions deploy send-booking-notification
   supabase functions deploy public-book
   supabase secrets set RESEND_API_KEY=re_xxx WEBHOOK_SECRET=your_secret
   ```

### Live Username + Password Auth & PostgreSQL Booking

1. Run [`supabase/setup_smartbook_db.sql`](./supabase/setup_smartbook_db.sql) in the Supabase **SQL Editor** (creates all tables, RLS policies, and PostgreSQL atomic booking RPCs).
2. In Supabase **Authentication → Providers → Email**:
   - Ensure **Email** is enabled.
   - Disable **Confirm email** so Username + Password registrations activate immediately without paid SMTP or OTP delivery.
3. In `.env` (and Vercel project environment variables), set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_ENABLE_DEMO=false`. Never place `SUPABASE_SERVICE_ROLE_KEY` in frontend environment variables.
4. Run `npm run dev` — portal access uses Username + Password and public appointments book atomically through PostgreSQL (`create_public_booking`).
