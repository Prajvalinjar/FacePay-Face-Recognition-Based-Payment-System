# FacePay Production Rollout, Database Backup/Restore & Migration Plan

This document covers safe promotion of DemoMart POS (`/demo-pos`), FacePay Express, Admin Merchant Approvals, and Resend Email OTP onto the existing production Vercel + Railway + Supabase deployment without disrupting existing users, face templates, or simulated wallet balances.

---

## 1. Deployment Architecture & Environment Verification

### Vercel (Frontend — Next.js 16)
- `vercel.json`: runs `npm install` and `npm run build`, sets `Cache-Control: no-store` on `/api/(.*)` and `no-cache, no-transform` on `/api/events`.
- Required production variables in **Vercel → Project Settings → Environment Variables**:
  - `FASTAPI_BASE_URL=https://<production-railway-backend>.up.railway.app` (no trailing slash; **must point to the production Railway backend**, NOT staging!)
  - `NEXT_PUBLIC_MOCK_MODE=false`
  - `NEXT_PUBLIC_CASHFREE_MODE=sandbox`
- `src/app/api/[...path]/route.ts` forwards all `/api/*` calls exclusively through `FASTAPI_BASE_URL` using the `facepay_session` `HttpOnly` cookie and enforces the strict route allowlist + Zod response schemas in `src/lib/api/protocol.ts`.

### Railway (Backend — FastAPI + ML + Alembic)
- `railway.json`:
  - `builder: DOCKERFILE` (`backend/Dockerfile`)
  - `preDeployCommand: ["alembic", "upgrade", "head"]`
  - `healthcheckPath: /health`
- Required production variables in **Railway → Production Service → Variables**:
  - `DATABASE_URL=<production Supabase pooler URL>` (`?sslmode=require`, same Supabase database containing existing customer registrations, enrolled face templates, stores, devices, and simulated wallets)
  - `FRONTEND_URL=https://<production-vercel-domain>` (no trailing slash)
  - `ALLOWED_ORIGINS=https://<production-vercel-domain>,https://<custom-domain-if-any>` (comma-separated URLs with **no trailing slashes**; optionally set `ALLOWED_ORIGIN_REGEX` only for scoped preview deployments)
  - `FACEPAY_ENV=production`
  - `COOKIE_SECURE=true`
  - `EXPOSE_DEV_OTP=false` (never expose OTPs in API responses or logs)
  - `REAL_MONEY_PAYMENTS_ENABLED=false` (hardcoded `False` in `Settings`)
  - `PAYMENT_MODE=sandbox`
  - `FACEPAY_DEMO_MODE=true`
  - `FACEPAY_EXPRESS_ENABLED=true`
  - `FACEPAY_EXPRESS_MAX_AMOUNT_PAISE=200000` (₹2,000.00 Express cap)
  - `AUTOMATIC_WALLET_SETTLEMENT_ENABLED=false`
  - `BIOMETRIC_PAYMENT_ENABLED=false`
  - `REMOTE_AUTO_ACTIVATE_ELIGIBILITY=false`
  - **Resend Email OTP (Production-specific)**:
    - `RESEND_API_KEY=<production Resend API key>`
    - `EMAIL_FROM=FacePay <noreply@<verified-production-domain>>`
    - *Important*: Resend's sandbox sender (`onboarding@resend.dev`) returns HTTP 403 for any recipient email other than the Resend account owner. Verify your production sender domain in the Resend dashboard before enabling production registration OTP emails.

---

## 2. Database Migrations Review (`alembic upgrade head`)

Production Supabase is ahead of initial schema (`04ab43da23e7` .. `e7b9a4c2d801`). The four new migrations on `fix/demomart-payment-security` are strictly additive / guarded:

1. **`f1a2b3c4d5e6_add_pos_invoices_and_payment_auth_fields.py`**
   - Adds 5 nullable columns to `payment_sessions` (`pos_invoice_id`, `auth_token_expires_at`, `authorized_at`, `authorized_by_user_id`, `auth_idempotency_key`) + index.
   - Creates `pos_invoices` table with positive-amount check constraints and FK bindings.
   - Zero impact on existing `users`, `wallets`, `biometric_templates`, `ledger_transactions`, or `stores`.

2. **`a2b3c4d5e6f7_add_facepay_express_fields.py`**
   - Adds `users.express_checkout_enabled` (`NOT NULL DEFAULT FALSE`) and `users.express_max_amount_paise` (`NOT NULL DEFAULT 200000`).
   - Adds 4 nullable Express challenge/pose columns to `payment_sessions`.
   - PostgreSQL 11+ executes `ADD COLUMN ... DEFAULT` as an instant metadata operation without locking or rewriting existing rows.

3. **`b3c4d5e6f7a8_default_express_enabled.py` (Hardened)**
   - Keeps SQL column `server_default=FALSE` on `users.express_checkout_enabled` so unverified/unconsented rows never default to Express enabled.
   - Only enables `express_checkout_enabled = TRUE` for existing customers who satisfy **all** safeguards:
     - `role = 'user' AND status = 'active'`
     - `payment_eligible = TRUE AND identity_verified = TRUE`
     - Have at least one `Active` `BiometricTemplate`
     - Have an explicit, unrevoked Express-specific `BiometricConsentRecord` (`purpose IN ('pos_kiosk_express_consent', 'facepay_express_opt_in')` with `consent_given = TRUE AND revoked_at IS NULL`); mobile enrollment consent (`mobile_self_enrollment`) or general privacy notice alone NEVER enables Express
     - Latest consent record is NOT revoked
     - No prior `user.express_preference_updated` audit opt-out
   - Normalizes `express_max_amount_paise = 200000` where `NULL` or `<= 0`.

4. **`c4d5e6f7a8b9_add_performance_indexes.py`**
   - Safely adds composite indexes (`CREATE INDEX IF NOT EXISTS`) on biometric template lookup, approvals/payment sessions, ledger entries, and notifications without modifying existing rows.

---

## 3. Pre-Migration Backup, Restore Verification & Rollout Procedure

**Do NOT run against production until PR #1 is reviewed and approved for release.**

### Step A — Pre-Migration Logical Backup (Production Supabase)
Check Supabase Dashboard → **Database → Backups** first to record whether managed daily backups / Point-in-Time Recovery (PITR) are active on the production plan. Regardless of managed schedule, take an independent encrypted/access-controlled custom-format logical backup using the direct non-pooler Postgres connection (`--schema=public` avoids Supabase internal platform schemas `auth`/`storage`/`vault`):

```bash
mkdir -p db_backups
TS=$(date +%Y%m%d-%H%M%S)
pg_dump "$PROD_DIRECT_DATABASE_URL" \
  --format=custom \
  --schema=public \
  --no-owner \
  --no-privileges \
  --file="db_backups/supabase_prod_pre_demomart_${TS}.dump"
```

Verify archive integrity immediately:
```bash
pg_restore --list "db_backups/supabase_prod_pre_demomart_${TS}.dump" | head -n 40
```

### Step B — Isolated Restore Test Before Production Migration
Restore the dump into a temporary isolated PostgreSQL test database (`facepay_restore_verify`, using `--clean --if-exists --exit-on-error` so existing `public` schema objects cleanly reset inside the disposable DB), run `alembic upgrade head`, and verify existing data invariants:

```bash
createdb facepay_restore_verify
pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error -d facepay_restore_verify "db_backups/supabase_prod_pre_demomart_${TS}.dump"
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/facepay_restore_verify" alembic upgrade head
```

Verify row counts and Express safety invariants on `facepay_restore_verify`:
```sql
SELECT count(*) AS users_total,
       count(*) FILTER (WHERE express_checkout_enabled) AS express_enabled,
       count(*) FILTER (WHERE express_checkout_enabled AND (NOT payment_eligible OR NOT identity_verified)) AS unsafe_express
FROM users;
-- unsafe_express MUST be 0

SELECT count(*) AS active_templates FROM biometric_templates WHERE status = 'Active';
SELECT wallet_type, count(*), sum(balance_paise) FROM wallets GROUP BY wallet_type;
```

Drop the isolated verification DB once verified:
```bash
dropdb facepay_restore_verify
```

### Step C — Production Rollout Sequence
1. Ensure production Railway env vars (Section 1) and verified Resend `EMAIL_FROM` domain are configured.
2. Confirm Step A backup file is stored safely outside git (`db_backups/` is gitignored).
3. Merge approved PR #1 to `main`.
4. Railway builds `backend/Dockerfile` and runs `preDeployCommand: alembic upgrade head`, then passes `/health`.
5. Vercel deploys `main` pointing `FASTAPI_BASE_URL` to production Railway.
6. Smoke checks after deploy:
   - `GET https://<prod-api>/health` -> 200 OK
   - `GET https://<prod-web>/welcome` -> unchanged original welcome page
   - Sign in as admin -> open `/admin/merchant-approvals` -> pending stores (including any pending `store@facepay.local`) appear cleanly
   - Approve merchant -> Store + DemoMart POS device provisioned -> open `/demo-pos` -> complete simulated ₹30 Express checkout -> verify receipt & wallet ledger delta.

### Step D — Rollback Procedure
If an unexpected issue occurs after migration:
1. Roll back Railway/Vercel deployment to commit `00b0ebc` (current `main` release).
2. Either downgrade the four migrations in reverse order:
   ```bash
   DATABASE_URL="$PROD_DIRECT_DATABASE_URL" alembic downgrade e7b9a4c2d801
   ```
   (Only safe if no new `pos_invoices` data needs retention; otherwise keep additive schema and roll back app code only.)
3. For full state restoration if needed: restore `db_backups/supabase_prod_pre_demomart_${TS}.dump` with `pg_restore --clean --if-exists --no-owner --no-privileges`. Note that a database restore overwrites any transactions or registrations created *after* the backup timestamp and must only be executed after halting live writes.
