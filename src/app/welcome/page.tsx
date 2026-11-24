import Link from "next/link";
import {
  ScanFace,
  ShieldCheck,
  Zap,
  CheckCircle2,
  Lock,
  ArrowRight,
  Activity,
  Layers,
  ChevronRight,
  EyeOff,
  Cpu,
  Store,
  UserCheck,
} from "lucide-react";

export const metadata = {
  title: "FacePay — Pay with Your Face. Seamless & Secure.",
  description:
    "Next-generation contactless facial recognition biometric identification and payment platform powered by deep ArcFace embeddings.",
};

export default function WelcomePage() {
  return (
    <div className="public-landing">
      {/* Navigation Header */}
      <header className="public-nav">
        <div className="nav-container">
          <Link href="/" className="public-brand">
            <div className="brand-logo">
              <ScanFace size={22} className="brand-icon" />
            </div>
            <div className="brand-text">
              <span className="brand-name">FacePay</span>
              <span className="brand-sub">Biometric Payment System</span>
            </div>
          </Link>

          <nav className="nav-links">
            <a href="#how-it-works">How It Works</a>
            <a href="#enrollment">Enrollment</a>
            <a href="#identification">Identification</a>
            <a href="#security">Security & Privacy</a>
            <a href="#benefits">Benefits</a>
            <a href="#faq">FAQ</a>
          </nav>

          <div className="nav-actions">
            <Link href="/login" className="btn-secondary">
              Sign In
            </Link>
            <Link href="/register" className="btn-primary">
              Register <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="hero-section">
        <div className="hero-container">
          <div className="hero-pill">
            <span className="pill-dot" />
            Deep ArcFace Biometrics & Double-Entry Ledger
          </div>
          <h1 className="hero-title">
            Your Face. Your Identity. <br />
            <span className="gradient-text">Your Payment.</span>
          </h1>
          <p className="hero-lead">
            FacePay delivers enterprise-grade, contactless facial biometric
            checkout and identity verification. Powered by SCRFD landmark detection,
            112×112 canonical alignment, and MobileFaceNet 512-dimensional ArcFace unit embeddings.
          </p>

          <div className="hero-ctas">
            <Link href="/register?role=user" className="btn-hero-primary">
              <UserCheck size={18} />
              Enroll Face as a User
            </Link>
            <Link href="/register?role=store" className="btn-hero-secondary">
              <Store size={18} />
              Register Store POS Terminal
            </Link>
            <Link href="/" className="btn-hero-ghost">
              <Activity size={18} />
              View Live Demo Dashboard
            </Link>
          </div>

          <div className="hero-metrics-grid">
            <div className="metric-box">
              <span className="metric-val">&lt; 150ms</span>
              <span className="metric-label">Inference & Match Latency</span>
            </div>
            <div className="metric-box">
              <span className="metric-val">512-d ArcFace</span>
              <span className="metric-label">L2-Normalized Embedding</span>
            </div>
            <div className="metric-box">
              <span className="metric-val">Zero</span>
              <span className="metric-label">Raw Image Retention</span>
            </div>
            <div className="metric-box">
              <span className="metric-val">AES-256</span>
              <span className="metric-label">Encrypted Reference Templates</span>
            </div>
          </div>
        </div>
      </section>

      {/* How FacePay Works */}
      <section id="how-it-works" className="content-section dark-alt">
        <div className="section-container">
          <div className="section-header">
            <span className="section-eyebrow">Biometric Pipeline</span>
            <h2>How Deep Facial Recognition Works</h2>
            <p>
              FacePay replaces vulnerable coordinate-only heuristics with deep neural
              representation learning for robust open-set 1:N biometric identification.
            </p>
          </div>

          <div className="pipeline-grid">
            <div className="pipeline-card">
              <div className="card-number">01</div>
              <Cpu className="card-icon" />
              <h3>YuNet Deep Detection</h3>
              <p>
                Real-time convolutional detector locates bounding boxes and 5 key
                landmarks (eyes, nose, mouth corners) with confidence filtering.
              </p>
            </div>

            <div className="pipeline-card">
              <div className="card-number">02</div>
              <Activity className="card-icon" />
              <h3>Quality & Pose Validation</h3>
              <p>
                Strict optical checks reject motion blur (Laplacian variance),
                extreme yaw/pitch rotations, multi-face frames, and spoof attempts.
              </p>
            </div>

            <div className="pipeline-card">
              <div className="card-number">03</div>
              <Layers className="card-icon" />
              <h3>112×112 Canonical Alignment</h3>
              <p>
                Similarity transformation warps the face into a standardized 112×112
                ArcFace coordinate space, invariant to scale and in-plane tilt.
              </p>
            </div>

            <div className="pipeline-card">
              <div className="card-number">04</div>
              <Lock className="card-icon" />
              <h3>128-d ArcFace Embedding</h3>
              <p>
                Pretrained SFace backbone extracts a 128-dimensional unit vector
                for calibrated cosine matching (threshold 0.45) and zero-knowledge template storage.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Enrollment & Identification Journeys */}
      <section id="enrollment" className="content-section">
        <div className="section-container">
          <div className="journey-dual-grid">
            {/* Enrollment */}
            <div className="journey-card">
              <div className="journey-badge user-badge">
                <UserCheck size={16} /> User Journey
              </div>
              <h3>Biometric Face Enrollment</h3>
              <p className="journey-desc">
                Users perform a structured 25-sample capture collecting varied angles
                (frontal, slight left, slight right, slight tilt) into a representative medoid template.
              </p>
              <ul className="journey-steps">
                <li>
                  <CheckCircle2 size={16} className="text-teal" />
                  <span>Acknowledge biometric consent & privacy terms</span>
                </li>
                <li>
                  <CheckCircle2 size={16} className="text-teal" />
                  <span>Align face within the biometric oval guide</span>
                </li>
                <li>
                  <CheckCircle2 size={16} className="text-teal" />
                  <span>Real-time pose guidance with quality & liveness checks</span>
                </li>
                <li>
                  <CheckCircle2 size={16} className="text-teal" />
                  <span>25 quality samples fused into AES-256 encrypted master template</span>
                </li>
              </ul>
              <Link href="/user/enroll" className="journey-link">
                Try Enrollment Flow <ChevronRight size={16} />
              </Link>
            </div>

            {/* Identification */}
            <div id="identification" className="journey-card">
              <div className="journey-badge store-badge">
                <Store size={16} /> Store Kiosk & POS
              </div>
              <h3>Point-of-Sale Face Checkout</h3>
              <p className="journey-desc">
                Store clerks enter the sale amount. Customer faces the scanner for
                instant 1:N identification and double-entry ledger settlement.
              </p>
              <ul className="journey-steps">
                <li>
                  <CheckCircle2 size={16} className="text-teal" />
                  <span>Merchant enters purchase amount on POS terminal</span>
                </li>
                <li>
                  <CheckCircle2 size={16} className="text-teal" />
                  <span>Single-face detection with real-time liveness analysis</span>
                </li>
                <li>
                  <CheckCircle2 size={16} className="text-teal" />
                  <span>Calibrated cosine match against active database templates</span>
                </li>
                <li>
                  <CheckCircle2 size={16} className="text-teal" />
                  <span>Atomic demo wallet transfer & printed cryptographic receipt</span>
                </li>
              </ul>
              <Link href="/store/terminal" className="journey-link">
                Try POS Face Checkout <ChevronRight size={16} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Security & Privacy */}
      <section id="security" className="content-section dark-alt">
        <div className="section-container">
          <div className="section-header">
            <span className="section-eyebrow">Trust Architecture</span>
            <h2>Privacy by Design & Cryptographic Integrity</h2>
            <p>
              FacePay combines deep representation learning with zero-retention raw image
              processing and double-entry cryptographic financial ledger accounting.
            </p>
          </div>

          <div className="security-grid">
            <div className="security-item">
              <ShieldCheck className="security-icon" />
              <h4>Presentation Attack Rejection</h4>
              <p>
                FFT frequency distribution and specular saturation heuristics reject
                low-resolution screen replay and static paper print presentations.
              </p>
            </div>

            <div className="security-item">
              <EyeOff className="security-icon" />
              <h4>Zero Raw Image Storage</h4>
              <p>
                Raw camera frames are destroyed immediately after 128-d vectorization.
                Only AES-256 encrypted embedding templates are persisted.
              </p>
            </div>

            <div className="security-item">
              <Lock className="security-icon" />
              <h4>One-Way Irreversible Embeddings</h4>
              <p>
                ArcFace feature representations cannot be mathematically reversed to
                reconstruct the original face photograph.
              </p>
            </div>

            <div className="security-item">
              <Activity className="security-icon" />
              <h4>Fail-Closed Financial Safety</h4>
              <p>
                Zero debits on unvalidated biometrics or unknown faces. Double-entry
                atomic transactions guarantee auditability and prevent double-spending.
              </p>
            </div>
          </div>

          <div className="compliance-disclaimer">
            <p>
              <strong>Security Disclaimer:</strong> FacePay is an academic and
              enterprise biometric payment prototype. In accordance with
              responsible engineering standards, all transactions operate on simulated
              demo balances with strict double-entry ledger validation.
            </p>
          </div>
        </div>
      </section>

      {/* Benefits */}
      <section id="benefits" className="content-section">
        <div className="section-container">
          <div className="section-header">
            <span className="section-eyebrow">Value Proposition</span>
            <h2>Why Organizations Choose FacePay</h2>
          </div>

          <div className="benefits-table-wrapper">
            <table className="benefits-table">
              <thead>
                <tr>
                  <th>Capability</th>
                  <th>Traditional PINs / Cards</th>
                  <th>Fingerprint Scanners</th>
                  <th>FacePay Deep Biometrics</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Contactless Experience</strong></td>
                  <td>❌ Requires touch / PIN pad</td>
                  <td>❌ Physical scanner plate</td>
                  <td>✅ 100% Hands-Free Camera Scan</td>
                </tr>
                <tr>
                  <td><strong>Spoof Resistance</strong></td>
                  <td>❌ Stolen, shared, skimmed</td>
                  <td>⚠️ Latent prints on surfaces</td>
                  <td>✅ Deep ArcFace margin discrimination</td>
                </tr>
                <tr>
                  <td><strong>Wear & Environmental Invariance</strong></td>
                  <td>N/A</td>
                  <td>❌ Calluses, cuts, moisture fail</td>
                  <td>✅ Canonical landmark alignment</td>
                </tr>
                <tr>
                  <td><strong>Verification Speed</strong></td>
                  <td>10 - 20 seconds manual entry</td>
                  <td>1 - 2 seconds</td>
                  <td>⚡ Sub-150 milliseconds</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="content-section dark-alt">
        <div className="section-container">
          <div className="section-header">
            <span className="section-eyebrow">Common Questions</span>
            <h2>Frequently Asked Questions</h2>
          </div>

          <div className="faq-grid">
            <div className="faq-card">
              <h4>Do facial landmark coordinates alone represent my identity?</h4>
              <p>
                No. Coordinate landmarks are used strictly for 112×112 geometric
                canonical alignment. Identity is determined by deep 128-dimensional
                ArcFace hyperspherical feature embeddings.
              </p>
            </div>

            <div className="faq-card">
              <h4>Is a new ML model trained when a customer registers?</h4>
              <p>
                No. The deep convolutional backbone remains static. User registration
                extracts reference embeddings stored in the encrypted biometric template
                store, allowing instant 1:N open-set recognition without retraining.
              </p>
            </div>

            <div className="faq-card">
              <h4>What happens if the customer is not recognized?</h4>
              <p>
                The system fails closed: UNKNOWN_USER status is returned, and absolutely
                zero funds are debited from any wallet. The POS terminal prompts a retry.
              </p>
            </div>

            <div className="faq-card">
              <h4>Are financial payments real currency?</h4>
              <p>
                No. FacePay uses a full-featured simulated double-entry wallet ledger
                (in INR Paise) with complete atomic transaction guarantees for academic
                and enterprise proof-of-concept testing.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Call to Action */}
      <section className="cta-banner">
        <div className="cta-content">
          <h2>Ready to experience the future of biometric payments?</h2>
          <p>
            Try our interactive demo workspaces for Administrators, Store
            Owners, and End Users.
          </p>
          <div className="cta-buttons">
            <Link href="/" className="btn-hero-primary">
              Launch Demo Workspace
            </Link>
            <Link href="/login" className="btn-hero-secondary">
              Account Login
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="public-footer">
        <div className="footer-container">
          <div className="footer-col">
            <div className="brand-logo">
              <ScanFace size={18} className="brand-icon" />
              <span className="footer-brand">FacePay</span>
            </div>
            <p className="footer-desc">
              Face Recognition Biometric Identification and Payment Platform.
              Built with Next.js, FastAPI, OpenCV YuNet, and ArcFace SFace.
            </p>
          </div>
          <div className="footer-col">
            <h5>Workspaces</h5>
            <Link href="/user/dashboard">User Workspace</Link>
            <Link href="/store/dashboard">Store Owner Workspace</Link>
            <Link href="/admin/dashboard">Administrator Console</Link>
          </div>
          <div className="footer-col">
            <h5>Technical</h5>
            <Link href="/docs">Architecture & SRS</Link>
            <Link href="/welcome#security">Cryptographic Pipeline</Link>
            <Link href="/welcome#how-it-works">ArcFace Model Pipeline</Link>
          </div>
          <div className="footer-col">
            <h5>Compliance</h5>
            <span>WCAG 2.2 AA Compliant</span>
            <span>Zero Raw Biometric Storage</span>
            <span>Academic Prototype 2026</span>
          </div>
        </div>
        <div className="footer-bottom">
          <p>© 2026 FacePay Biometric Payment Systems. All Rights Reserved.</p>
        </div>
      </footer>
    </div>
  );
}
