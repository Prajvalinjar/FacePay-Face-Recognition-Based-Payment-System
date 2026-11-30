# FacePay — AI-Powered Facial Recognition Payment System

> *"Your Face. Your Identity. Your Payment."*

FacePay is an enterprise-grade biometric payment platform powered by deep convolutional facial recognition (InsightFace ArcFace) and pretrained multi-scale presentation-attack detection (MiniFASNet V2 & V1SE). The system enables seamless, zero-contact, anti-spoofing retail checkout backed by an ACID double-entry transactional ledger.

---

## 🏛️ Platform Architecture

The platform connects four dedicated user experiences to a single unified backend and ledger database:

1. **Customer Portal (`/user/dashboard`)**:
   - Biometric face enrollment with real-time pose and quality feedback.
   - Digital FacePay ID badge with biometric credential status.
   - Live double-entry wallet balance and transaction ledger.
   - Biometric Scan & Pay with decoupled transaction confirmation.
   - Top-up wallet and P2P funds transfer.

2. **Merchant Portal (`/store/dashboard`)**:
   - Contactless payment request terminal (`/store/payments`).
   - Counter POS billing desk with camera scanner integration.
   - Live retail payment feed with real-time transaction updates.
   - Daily sales telemetry, transaction volume, and settlement management.
   - Refund processing and hardware node diagnostics.

3. **Field Registration Agent Portal (`/agent/dashboard`)**:
   - Field agent registration workstation.
   - Doorstep biometric home visit appointments queue.
   - Offline & online field registration schedule.
   - Certified portable biometric scanner fleet telemetry.

4. **Super Admin Platform Command Center (`/admin/dashboard`)**:
   - Real-time biometric ledger telemetry across retail merchants and enrollment lounges.
   - Active terminal nodes, hourly retail volume graphs, and geographic density clusters.
   - Biometric model training and performance evaluation.
   - Fraud & Risk Radar monitoring presentation attacks and spoof attempts.
   - Cryptographic audit trail and system governance.

---

## 🛡️ Biometric & Anti-Spoofing Pipeline

FacePay executes a strict 8-stage fail-closed biometric authorization pipeline:

```
Camera Frame(s) 
  → SCRFD Face Detection (InsightFace det_500m; exactly 1 face enforced)
  → Face Quality & Geometry Gate (Focus, Illumination, Head Pose yaw/pitch)
  → Multi-Scale Patch Extraction (CropImage 2.7x context & 4.0x expanded background)
  → Neural Presentation Attack Detection (MiniFASNet V2 & MiniFASNet V1SE CPU Ensemble)
  → Optical Artifact Validation (2D FFT Moiré spectrum, HSV chromatic compression, screen bezel detection)
  → Multi-Frame Temporal Stability & Freeze Replay Verification
  → ArcFace Canonical Alignment (112×112) & 512-d Embedding Extraction
  → 1:N Identity Matching & Cryptographic Nonce Authorization (Zero-debit fail-closed gate)
```

### Presentation Attack Detection (PAD) Defenses
- **Printed Photographs**: Detects color gamut compression in HSV space, reduced saturation standard deviation, flat paper reflectance, and high-frequency texture cutoff.
- **Electronic Screen Displays**: Identifies optical Moiré interference harmonics via 2D Fourier transforms (frequency peak-to-mean ratio $> 4.5$), RGB polarized clipping/specular glare, and electronic device bezels.
- **Video Replays**: Multi-frame sequence analysis checks inter-frame temporal variance ($\Delta_{\text{frame}}$) to immediately block static frame resubmission and video freeze replays.
- **Explicit Decision Codes**: `LIVE`, `SPOOF`, `INCONCLUSIVE`, `MODEL_UNAVAILABLE`.
- **Zero Wallet Debit**: Any non-`LIVE` or inconclusive scan immediately halts execution with **zero wallet deduction**.

---

## ⚡ Tech Stack

- **Frontend**: Next.js 16 (App Router), React 19, Tailwind CSS, Lucide React, TanStack Query, Radix UI.
- **Backend**: Python 3.12+ / 3.14, FastAPI, SQLAlchemy 2.0 (Async), PostgreSQL / SQLite.
- **Biometrics & ML**: InsightFace `buffalo_s` (`det_500m.onnx` SCRFD face detector, `w600k_mbf.onnx` MobileFaceNet ArcFace 512-d embeddings), OpenCV, ONNX Runtime.
- **Anti-Spoofing (PAD)**: Official pretrained `MiniFASNetV2` (scale 2.7) and `MiniFASNetV1SE` (scale 4.0) PyTorch checkpoints from Minivision [Silent-Face-Anti-Spoofing](https://github.com/minivision-ai/Silent-Face-Anti-Spoofing) (Apache-2.0 License).
- **Security & Cryptography**: AES-256 biometric template encryption, SHA-256 capture hashing, single-use cryptographic session nonces, short-lived authorization tokens.

---

## 🚀 Getting Started

### Prerequisites
- Node.js 20+ LTS or Node.js 24 LTS
- Python 3.10+ (with PyTorch, torchvision, onnxruntime, opencv-python, insightface)

### Installation

1. **Clone the repository**:
   ```bash
   git clone https://github.com/Prajvalinjar/FacePay-Face-Recognition-Based-Payment-System.git
   cd FacePay-Face-Recognition-Based-Payment-System
   ```

2. **Install frontend dependencies**:
   ```bash
   npm install
   ```

3. **Install backend dependencies**:
   ```bash
   pip install -r backend/requirements.txt
   ```

4. **Environment Setup**:
   ```bash
   cp .env.example .env.local
   ```

### Running Locally

1. **Start the FastAPI backend server**:
   ```bash
   python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
   ```

2. **Start the Next.js frontend application**:
   ```bash
   npm run dev
   ```

Open [http://localhost:3000](http://localhost:3000) in your browser. For the simulated DemoMart retail checkout portal, sign in as a store owner or admin and open [http://localhost:3000/demo-pos](http://localhost:3000/demo-pos) (see [DEMOMART_POS_SETUP.md](./DEMOMART_POS_SETUP.md)).

### Docker Compose (Local Production Simulation)
1. Ensure required secrets (`SECRET_KEY`, `BIOMETRIC_ENCRYPTION_KEY`, `POSTGRES_PASSWORD`) are configured in `.env`.
2. Start PostgreSQL, Alembic migrations, FastAPI ML backend, and Next.js frontend in dependency order:
   ```bash
   docker compose up --build
   ```
   The `backend` service waits for `postgres` readiness, runs `alembic upgrade head`, warms SCRFD / ArcFace / MiniFASNet graphs on startup, and exposes `/health` and `/health/ready`.

---

## 🔧 Recognition, Compatibility & Maintenance

- **Model warm-up & vectorized matching**: `backend/app/main.py` warms ONNXRuntime and MiniFASNet inference graphs on boot; `MLBiometricAdapter.get_enrolled_templates_cached` fetches lightweight template metadata first and caches decrypted unit-normalized `512`-d ArcFace vectors in memory with automatic invalidation on enrollment, review, or revocation.
- **Biometric compatibility audit & targeted repair** (non-destructive; never deletes accounts or wallets):
  ```bash
  # Dry-run audit report
  python -m backend.app.db.repair_biometrics
  # Supersede duplicate active copies and flag legacy/corrupted templates as ReEnrollmentRequired
  python -m backend.app.db.repair_biometrics --apply
  ```
- **Environment variables & production deployment**: See [.env.example](./.env.example), [backend/.env.example](./backend/.env.example), and [DEPLOYMENT_ROLLOUT_PLAN.md](./DEPLOYMENT_ROLLOUT_PLAN.md) for Vercel + Railway + Supabase variables, backup/restore checks, and Resend domain setup.

---

## 🧪 Testing

Run backend presentation attack, security, Alembic migration, and biometric test suites:
```bash
python -m pytest backend/tests/test_presentation_attack_and_spoof_detection.py backend/tests/test_facepay_biometrics_and_payments.py backend/tests/test_demomart_pos_payment_security.py backend/tests/test_alembic_migrations_safety.py -v
```

Run frontend integration, camera stability, and component tests:
```bash
npm run test
```

Typecheck and verify production build:
```bash
npm run typecheck && npm run build
```

---

## 🔍 Troubleshooting

- **Browser camera fails on mobile LAN IP**: `navigator.mediaDevices.getUserMedia` requires a secure context (`https://`) or `localhost`. Access deployed builds over HTTPS.
- **Legacy enrolled customer sees `RE_ENROLLMENT_REQUIRED`**: Accounts whose templates were generated under an obsolete model or corrupted ciphertext cannot be compared in the `512`-d ArcFace space and are routed cleanly to targeted re-enrollment while preserving wallet balances and account history.
- **Production Resend email OTP returns HTTP 403**: Ensure `RESEND_API_KEY` is paired with a verified custom sender domain in `EMAIL_FROM` (sandbox sender `onboarding@resend.dev` cannot send to external addresses).

---

## 📄 License

This project is licensed under the Apache License 2.0. Pretrained MiniFASNet models courtesy of [Minivision Silent-Face-Anti-Spoofing](https://github.com/minivision-ai/Silent-Face-Anti-Spoofing).
