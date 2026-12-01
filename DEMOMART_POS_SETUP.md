# DemoMart POS for FacePay — architecture, security & Express workflow

**DemoMart POS (`/demo-pos`) is a simulated retail checkout portal integrated into the FacePay Next.js and FastAPI platform.** It operates strictly against simulated educational wallet balances (`REAL_MONEY_PAYMENTS_ENABLED=False`).

## Key files

- `src/app/demo-pos/page.tsx` — protected merchant-only Next.js route (`/demo-pos`).
- `src/features/demo-pos/demo-mart-pos.tsx` — catalog, server-validated invoice creation, live contactless **FacePay Express** checkout, receipt rendering, and merchant history.
- `src/features/demo-pos/demo-mart-pos.module.css` — responsive checkout styling.
- `backend/app/api/v1/endpoints/merchant.py` — server-priced `POST /merchant/pos/invoices`, single-use nonce `/scan`, non-mobile `POST /merchant/payments/{id}/express-consent`, gesture-verified `POST /merchant/payments/{id}/express-authorize`, mobile `/authorize` fallback, and atomic ledger settlement.

## Demo checkout walkthrough (FacePay Express default)

1. Open `http://localhost:3000/demo-pos` signed in as a merchant (`store` or `admin`).
2. Add items to the bill (prices are calculated authoritatively on the backend from `DEMOMART_CATALOG`).
3. Select a registered merchant terminal device and click **Pay ₹… with FacePay**. `POST /merchant/pos/invoices` locks the server invoice total and creates a `PaymentSession` (`AWAITING_SCAN`) with a single-use `challenge_nonce`.
4. The browser camera opens automatically and runs SCRFD face detection, MiniFASNet anti-spoofing (PAD), and ArcFace 1:N recognition via `/merchant/payments/{session_id}/scan`.
5. **Identification never debits funds.** Once matched to an active, `payment_eligible` customer with valid biometric/payment consent and amount within the simulated Express cap (`FACEPAY_EXPRESS_MAX_AMOUNT_PAISE`, default `₹2,000.00`), the backend **automatically issues a fresh randomized contactless head-gesture challenge** (`HEAD_NOD`, `HEAD_TURN`, or `HEAD_TILT`) — no customer dashboard toggle or phone login is required.
6. The live camera stays open and captures a multi-frame burst verified by `/merchant/payments/{session_id}/express-authorize` (checking live PAD per frame, ArcFace identity continuity, temporal pixel motion, gesture displacement, HMAC challenge binding, and anti-replay before atomic ledger debit/credit).
7. If an existing customer lacks prior recorded biometric/payment consent, they are never silently opted in — a one-time POS consent prompt verifies live camera presence via `/merchant/payments/{session_id}/express-consent` before issuing the gesture challenge.
8. For bills above the Express cap, accounts that opted out of Express, or non-demo (`production`) configuration, checkout cleanly falls back to customer-authenticated approval on `/user/dashboard` (cashier-terminal password fallback remains disabled).

`UPI`, `Card`, and `Cash` remain display-only placeholders; only simulated FacePay ledger transfers settle invoices.

## Security, compatibility & maintenance safeguards

- `settings.is_express_checkout_enabled()` disables Express whenever `PAYMENT_MODE=production`, `REAL_MONEY_PAYMENTS_ENABLED=True`, `FACEPAY_DEMO_MODE=False`, or `FACEPAY_EXPRESS_ENABLED=False`.
- Single-frame `/scan` always requires a separate randomized active-liveness gesture (`HEAD_NOD` / `HEAD_TURN` / `HEAD_TILT`) via `/merchant/payments/{id}/verify-liveness` (or `/express-authorize` for consented Express transactions) before any customer authorization or wallet debit occurs.
- Settlement runs through `_settle_payment_atomically` with deterministic `SELECT ... FOR UPDATE` wallet locks on PostgreSQL / `BEGIN IMMEDIATE` on SQLite, balanced double-entry `LedgerEntry` rows, idempotency protection, and single-use nonce burning before ML inference.
- Incompatible legacy or corrupted biometric templates are isolated per-record so valid `512`-d ArcFace enrollments continue matching normally while affected users see a targeted re-enrollment prompt (`python -m backend.app.db.repair_biometrics` for dry-run audit).
- Production Supabase and live deployments remain untouched until explicitly promoted via [DEPLOYMENT_ROLLOUT_PLAN.md](./DEPLOYMENT_ROLLOUT_PLAN.md).
