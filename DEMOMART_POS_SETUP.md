# DemoMart POS for FacePay — installation and verification

**This adds a new route to your existing FacePay Next.js website.** It does not create a new database, a separate API service, or a second login. The fake supermarket is called **DemoMart POS**, not DMart, and the UI repeatedly says **NO REAL MONEY**.

## Included files

- `src/app/demo-pos/page.tsx` — protected merchant-only Next.js route, `/demo-pos`.
- `src/features/demo-pos/demo-mart-pos.tsx` — product catalog, demo cart, checkout and payment state machine, receipt, backend transaction history.
- `src/features/demo-pos/demo-mart-pos.module.css` — responsive navy, blue and saffron design.

Only new files are included; existing FacePay source files and database tables are not overwritten.

## Install in Windows PowerShell

From the FacePay repository root (for example `PS E:\Downloads\PalmPass>`), extract the ZIP with its folder structure into the current directory:

```powershell
Expand-Archive -Path "E:\Downloads\FacePay_DemoMart_POS_Starter.zip" -DestinationPath . -Force
```

Adjust the ZIP path to wherever you saved it. `-Force` should not overwrite any existing FacePay files because this package contains only new paths, but check for conflicts before extracting if you already made a demo-pos feature.

Verify and run:

```powershell
git status --short
npm run typecheck
npm run test
npm run dev
```

If running the backend in a separate terminal:

```powershell
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

Then go to `http://localhost:3000/demo-pos` and sign in **once** using your existing `store` / Merchant account if needed. The login cookie is shared with FacePay, so subsequent bills do not require signing in again.

## Demo checkout walkthrough

1. Open `/demo-pos` using a merchant account.
2. Add demo Rice (₹320), Oil (₹150), Biscuits (₹30); the current bill shows ₹500.
3. Select a registered FacePay terminal. For browser-camera checkout, the terminal is still the registered backend device ID; the camera runs in the browser.
4. Click **Pay ₹500 with FacePay**. The existing FastAPI endpoint `/merchant/payments` creates a server-side payment session that fixes the amount and destination merchant.
5. Show the enrolled customer to the live front camera. Existing SCRFD/PAD/ArcFace processing remains in control of matching.
6. After successful matching and eligibility checks, the screen presents the backend-confirmed amount and requires **customer approval**. **Face identification itself never authorizes a charge.**
7. Only after explicit approval does the UI call `/merchant/payments/{session_id}/authorize`.
8. On a `SUCCEEDED` response, the portal shows the backend receipt/reference, lets you print/save it, and refreshes the merchant transaction history.

`UPI`, `Card`, and `Cash` are **display-only payment choices**: they do not create real or fake receipts. The only functional simulated payment method in this starter is FacePay.

## Important limitations and payment-security review

The new portal calls existing merchant endpoints; **it does not change or harden the backend**. During repository review, several existing backend gaps were identified. Do not merge this into a publicly enabled settlement workflow before reviewing them:

- `create_payment_session` selects a store via an unverified device ID and has a fallback store ID. Require device-to-merchant ownership and reject unregistered/mismatched devices.
- `scan_customer_face` and `get_payment_session` need explicit authorized merchant/customer session-access checks.
- `manual_authorize_payment` currently accepts a broadly authenticated caller and makes the capture authorization token optional. Bind approval to the correctly authenticated customer (or an independently verified, customer-controlled authorization channel), not a cashier-controlled checkbox alone.
- Settlement currently checks for an idempotency record but does not visibly lock the affected session and wallet rows. Add row locking, conditional claims, unique constraints and concurrent-request tests to prevent double debit/credit.
- `DEMO` mode must be enforced on the backend for this integration, and `REAL_MONEY_PAYMENTS_ENABLED` must remain disabled. A banner alone is not sufficient.
- Invoice product lines and quantities are illustrative client-side data and are not yet persisted to a POS invoice table. Backend payment amount/session/receipt/history are authoritative; local invoice item lines are not a permanent accounting record.

**Recommended next phase:** add a dedicated `POSInvoice` database model and merchant-scoped terminal authentication, create a payment session from an immutable server-validated invoice, and implement customer-controlled confirmation with safe concurrent settlement before any public demo with meaningful wallet balances.

## Actual tests performed for this package

- TypeScript/TSX **parser and transpilation diagnostics: passed** for both source files.
- Local CSS-module class usage checked against CSS declarations: **passed**.
- Full `npm run typecheck`, `npm run build`, backend integration tests, live mobile camera tests and simultaneous-settlement tests **not run** here because this session did not have a checkout of your complete repository or installed project dependencies. Run them locally and do not assume deployment readiness until they pass.

## Security and privacy

Don't paste real account passwords, UPI PINs, actual OTPs or real bank details into DemoMart. No demo POS payment should be real money. Keep existing FacePay files, production DB contents and deployed instances unchanged until reviewed and tested.
