const fs = require('fs');
const path = require('path');

const cssPath = path.resolve(__dirname, '../src/app/globals.css');
const originalCss = fs.readFileSync(cssPath, 'utf8');

const marker = 'PUBLIC LANDING PAGE STYLES';
const markerPos = originalCss.indexOf(marker);
if (markerPos === -1) {
  console.error('Marker not found!');
  process.exit(1);
}

// Find the start comment before it
const startIndex = originalCss.lastIndexOf('/*', markerPos);
const endMarker = '/* FacePay Biometric Reticle & Face Guide Overlay */';
const endIndex = originalCss.indexOf(endMarker);

if (startIndex === -1 || endIndex === -1) {
  console.error('Indices not found! startIndex:', startIndex, 'endIndex:', endIndex);
  process.exit(1);
}

console.log('Replacing from', startIndex, 'to', endIndex);

const newPublicCss = `/* ==========================================================================
   PUBLIC LANDING PAGE STYLES (FACEPAY PUBLIC PORTAL)
   Professional Colour System: Teal (#0DB7A8), Navy (#11182D), Lavender (#B99AE8)
   ========================================================================== */

:root {
  --fp-teal: #0DB7A8;
  --fp-deep-teal: #079E91;
  --fp-dark-navy: #11182D;
  --fp-sec-navy: #202B48;
  --fp-lavender: #B99AE8;
  --fp-purple: #8054D6;
  --fp-bg-white: #FFFFFF;
  --fp-bg-alt: #F7F9FC;
  --fp-bg-mint: #E7F8F5;
  --fp-bg-lavender: #F4EFFB;
  --fp-text-muted: #64748B;
  --fp-border: #E2E8F0;
}

.public-landing {
  background-color: var(--fp-bg-white);
  min-height: 100vh;
  color: var(--fp-dark-navy);
  font-family: inherit;
  overflow-x: hidden;
  line-height: 1.5;
}

/* Base Sections */
.public-landing .content-section {
  padding: 84px 24px;
  background-color: var(--fp-bg-white);
}

.public-landing .content-section.alt-bg {
  background-color: var(--fp-bg-alt);
}

.public-landing .section-container {
  max-width: 1200px;
  margin: 0 auto;
}

.public-landing .section-header {
  text-align: center;
  max-width: 720px;
  margin: 0 auto 54px;
}

.public-landing .section-eyebrow {
  display: inline-block;
  font-size: 0.76rem;
  font-weight: 750;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--fp-deep-teal);
  background-color: var(--fp-bg-mint);
  border: 1px solid rgba(13, 183, 168, 0.25);
  padding: 5px 14px;
  border-radius: 9999px;
  margin-bottom: 14px;
}

.public-landing .section-header h2 {
  font-size: clamp(1.9rem, 3.6vw, 2.5rem);
  font-weight: 800;
  color: var(--fp-dark-navy);
  letter-spacing: -0.025em;
  line-height: 1.22;
  margin: 0 0 16px;
}

.public-landing .section-header p {
  font-size: 1.05rem;
  color: var(--fp-text-muted);
  line-height: 1.65;
  margin: 0;
}

/* ==========================================================================
   2. TECH HIGHLIGHTS METRIC STRIP
   ========================================================================== */
.tech-highlights-strip {
  padding: 34px 24px;
  background-color: var(--fp-bg-mint);
  border-top: 1px solid rgba(13, 183, 168, 0.16);
  border-bottom: 1px solid rgba(13, 183, 168, 0.16);
}

.tech-highlights-strip .hero-metrics-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 20px;
  max-width: 1200px;
  margin: 0 auto;
}

.tech-highlights-strip .metric-box {
  background: var(--fp-bg-white);
  border: 1px solid rgba(13, 183, 168, 0.22);
  border-radius: 14px;
  padding: 22px 20px;
  text-align: center;
  box-shadow: 0 4px 18px rgba(13, 183, 168, 0.06);
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}

.tech-highlights-strip .metric-box:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 24px rgba(13, 183, 168, 0.12);
}

.tech-highlights-strip .metric-val {
  display: block;
  font-size: clamp(1.5rem, 2.5vw, 1.85rem);
  font-weight: 850;
  color: var(--fp-teal);
  letter-spacing: -0.02em;
  margin-bottom: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.tech-highlights-strip .metric-label {
  display: block;
  font-size: 0.86rem;
  font-weight: 650;
  color: var(--fp-dark-navy);
}

/* ==========================================================================
   3. HOW FACEPAY WORKS (6-STEP WORKFLOW)
   ========================================================================== */
.workflow-steps-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 24px;
}

.workflow-step-card {
  position: relative;
  background: var(--fp-bg-white);
  border: 1px solid var(--fp-border);
  border-radius: 16px;
  padding: 34px 28px 28px;
  display: flex;
  flex-direction: column;
  transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.25s ease, border-color 0.25s ease;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.03);
}

.workflow-step-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 12px 32px rgba(13, 183, 168, 0.12);
  border-color: rgba(13, 183, 168, 0.35);
}

.workflow-step-num {
  position: absolute;
  top: 22px;
  right: 24px;
  font-size: 1.75rem;
  font-weight: 900;
  color: rgba(17, 24, 45, 0.08);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  pointer-events: none;
}

.workflow-step-icon {
  width: 50px;
  height: 50px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  margin-bottom: 20px;
}

.workflow-step-card.accent-teal .workflow-step-icon {
  background: var(--fp-bg-mint);
  color: var(--fp-teal);
}

.workflow-step-card.accent-lavender .workflow-step-icon {
  background: var(--fp-bg-lavender);
  color: var(--fp-purple);
}

.workflow-step-card h3 {
  font-size: 1.2rem;
  font-weight: 750;
  color: var(--fp-dark-navy);
  margin: 0 0 10px;
  letter-spacing: -0.01em;
}

.workflow-step-card p {
  font-size: 0.93rem;
  line-height: 1.6;
  color: var(--fp-text-muted);
  margin: 0;
}

/* ==========================================================================
   4. USER JOURNEYS (DUAL ENROLLMENT & POS CHECKOUT)
   ========================================================================== */
.journey-dual-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 32px;
}

.journey-card {
  background: var(--fp-bg-white);
  border: 1px solid var(--fp-border);
  border-radius: 18px;
  padding: 38px 34px;
  display: flex;
  flex-direction: column;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.04);
  transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.25s ease;
}

.journey-card:hover {
  transform: translateY(-3px);
  box-shadow: 0 14px 36px rgba(17, 24, 45, 0.08);
}

.journey-enrollment-card {
  border-top: 4px solid var(--fp-teal);
}

.journey-pos-card {
  border-top: 4px solid var(--fp-purple);
}

.journey-badge {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.78rem;
  font-weight: 750;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  padding: 6px 14px;
  border-radius: 9999px;
  margin-bottom: 20px;
  width: fit-content;
}

.journey-badge.user-badge {
  background-color: var(--fp-bg-mint);
  color: var(--fp-deep-teal);
  border: 1px solid rgba(13, 183, 168, 0.25);
}

.journey-badge.store-badge {
  background-color: var(--fp-bg-lavender);
  color: var(--fp-purple);
  border: 1px solid rgba(128, 84, 214, 0.25);
}

.journey-card h3 {
  font-size: 1.45rem;
  font-weight: 780;
  color: var(--fp-dark-navy);
  margin: 0 0 12px;
  letter-spacing: -0.015em;
}

.journey-desc {
  font-size: 0.96rem;
  color: var(--fp-text-muted);
  line-height: 1.62;
  margin: 0 0 26px;
}

.journey-steps {
  list-style: none;
  padding: 0;
  margin: 0 0 32px 0;
  display: flex;
  flex-direction: column;
  gap: 15px;
}

.journey-steps li {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  font-size: 0.93rem;
  color: var(--fp-sec-navy);
  line-height: 1.5;
}

.step-check-icon {
  flex-shrink: 0;
  margin-top: 2px;
}

.step-check-icon.text-teal {
  color: var(--fp-teal);
}

.step-check-icon.text-purple {
  color: var(--fp-purple);
}

.journey-link {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.95rem;
  font-weight: 750;
  color: var(--fp-deep-teal);
  margin-top: auto;
  text-decoration: none;
  transition: gap 0.2s ease, color 0.15s ease;
  width: fit-content;
}

.journey-link:hover {
  gap: 12px;
  color: var(--fp-teal);
}

.journey-link-purple {
  color: var(--fp-purple);
}

.journey-link-purple:hover {
  color: var(--fp-lavender);
}

/* ==========================================================================
   5. SECURITY & PRIVACY
   ========================================================================== */
.security-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 24px;
  margin-bottom: 38px;
}

.security-item {
  background: var(--fp-bg-white);
  border: 1px solid var(--fp-border);
  border-radius: 16px;
  padding: 30px 24px;
  display: flex;
  flex-direction: column;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}

.security-item:hover {
  transform: translateY(-3px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.05);
}

.security-item.mint-accent {
  border-top: 3.5px solid var(--fp-teal);
}

.security-item.lavender-accent {
  border-top: 3.5px solid var(--fp-purple);
}

.security-icon {
  width: 38px;
  height: 38px;
  margin-bottom: 18px;
}

.security-icon.icon-teal {
  color: var(--fp-teal);
}

.security-icon.icon-purple {
  color: var(--fp-purple);
}

.security-item h4 {
  font-size: 1.12rem;
  font-weight: 750;
  color: var(--fp-dark-navy);
  margin: 0 0 10px;
  letter-spacing: -0.01em;
}

.security-item p {
  font-size: 0.91rem;
  color: var(--fp-text-muted);
  line-height: 1.6;
  margin: 0;
}

.compliance-disclaimer {
  background: var(--fp-bg-lavender);
  border: 1px solid rgba(185, 154, 232, 0.45);
  border-radius: 14px;
  padding: 20px 24px;
  text-align: center;
}

.compliance-disclaimer p {
  font-size: 0.9rem;
  color: var(--fp-sec-navy);
  line-height: 1.6;
  margin: 0;
}

.compliance-disclaimer strong {
  color: var(--fp-dark-navy);
  font-weight: 750;
}

/* ==========================================================================
   6. BENEFITS & COMPARISON TABLE
   ========================================================================== */
.benefits-cards-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 24px;
  margin-bottom: 48px;
}

.benefit-feature-card {
  background: var(--fp-bg-white);
  border: 1px solid var(--fp-border);
  border-radius: 16px;
  padding: 28px 24px;
  display: flex;
  flex-direction: column;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.03);
}

.benefit-feature-card:hover {
  transform: translateY(-3px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.06);
}

.benefit-feature-icon {
  width: 46px;
  height: 46px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  margin-bottom: 18px;
}

.benefit-feature-card.feature-teal .benefit-feature-icon {
  background: var(--fp-bg-mint);
  color: var(--fp-teal);
}

.benefit-feature-card.feature-lavender .benefit-feature-icon {
  background: var(--fp-bg-lavender);
  color: var(--fp-purple);
}

.benefit-feature-card h4 {
  font-size: 1.12rem;
  font-weight: 750;
  color: var(--fp-dark-navy);
  margin: 0 0 10px;
  letter-spacing: -0.01em;
}

.benefit-feature-card p {
  font-size: 0.92rem;
  color: var(--fp-text-muted);
  line-height: 1.6;
  margin: 0;
}

.benefits-table-wrapper {
  overflow-x: auto;
  background: var(--fp-bg-white);
  border: 1px solid var(--fp-border);
  border-radius: 16px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.03);
}

.benefits-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.94rem;
  text-align: left;
}

.benefits-table th {
  background: var(--fp-bg-alt);
  padding: 18px 22px;
  font-weight: 750;
  color: var(--fp-dark-navy);
  border-bottom: 2px solid var(--fp-border);
}

.benefits-table td {
  padding: 18px 22px;
  border-bottom: 1px solid var(--fp-border);
  color: var(--fp-sec-navy);
}

.benefits-table tbody tr:last-child td {
  border-bottom: none;
}

.benefits-table .highlight-col {
  background: rgba(13, 183, 168, 0.06);
  font-weight: 650;
  color: var(--fp-deep-teal);
}

/* ==========================================================================
   7. INTERACTIVE FAQ ACCORDION
   ========================================================================== */
.faq-accordion-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 820px;
  margin: 0 auto;
}

.faq-accordion-card {
  background: var(--fp-bg-white);
  border: 1px solid var(--fp-border);
  border-radius: 14px;
  overflow: hidden;
  transition: border-color 0.25s ease, box-shadow 0.25s ease;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.02);
}

.faq-accordion-card:hover {
  border-color: rgba(13, 183, 168, 0.4);
}

.faq-accordion-card.active {
  border-color: var(--fp-teal);
  box-shadow: 0 6px 24px rgba(13, 183, 168, 0.14);
}

.faq-accordion-header {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 24px;
  background: transparent;
  border: none;
  cursor: pointer;
  text-align: left;
  gap: 16px;
}

.faq-question-text {
  font-size: 1.06rem;
  font-weight: 720;
  color: var(--fp-dark-navy);
  letter-spacing: -0.01em;
  line-height: 1.4;
}

.faq-accordion-icon {
  display: grid;
  place-items: center;
  color: var(--fp-teal);
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: var(--fp-bg-mint);
  flex-shrink: 0;
  transition: all 0.2s ease;
}

.faq-accordion-card.active .faq-accordion-icon {
  background: var(--fp-teal);
  color: var(--fp-bg-white);
}

.faq-accordion-body {
  padding: 0 24px 22px;
  animation: faqFadeIn 0.25s ease-out;
}

.faq-accordion-body p {
  font-size: 0.95rem;
  line-height: 1.65;
  color: var(--fp-text-muted);
  margin: 0;
}

@keyframes faqFadeIn {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* ==========================================================================
   8. FINAL CALL TO ACTION (CTA BANNER)
   ========================================================================== */
.cta-banner {
  padding: 86px 24px;
  text-align: center;
  background: linear-gradient(135deg, #11182D 0%, #172445 60%, #1F2E54 100%);
  position: relative;
  overflow: hidden;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.cta-banner::before {
  content: "";
  position: absolute;
  top: -120px;
  left: 20%;
  width: 480px;
  height: 480px;
  background: radial-gradient(circle, rgba(13, 183, 168, 0.16) 0%, transparent 70%);
  pointer-events: none;
}

.cta-banner::after {
  content: "";
  position: absolute;
  bottom: -120px;
  right: 20%;
  width: 440px;
  height: 440px;
  background: radial-gradient(circle, rgba(185, 154, 232, 0.14) 0%, transparent 70%);
  pointer-events: none;
}

.cta-content {
  max-width: 780px;
  margin: 0 auto;
  position: relative;
  z-index: 2;
}

.cta-eyebrow-pill {
  display: inline-block;
  font-size: 0.76rem;
  font-weight: 750;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--fp-teal);
  background: rgba(13, 183, 168, 0.16);
  border: 1px solid rgba(13, 183, 168, 0.32);
  padding: 6px 16px;
  border-radius: 9999px;
  margin-bottom: 20px;
}

.cta-content h2 {
  font-size: clamp(2.1rem, 4.2vw, 2.85rem);
  font-weight: 850;
  color: #FFFFFF;
  letter-spacing: -0.025em;
  line-height: 1.2;
  margin: 0 0 16px;
}

.cta-content p {
  font-size: 1.08rem;
  color: #94A3B8;
  line-height: 1.65;
  margin: 0 auto 36px;
  max-width: 660px;
}

.cta-buttons {
  display: flex;
  gap: 14px;
  justify-content: center;
  flex-wrap: wrap;
}

.btn-cta-primary {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  background: linear-gradient(135deg, var(--fp-teal), var(--fp-deep-teal));
  color: #FFFFFF;
  font-weight: 750;
  font-size: 0.96rem;
  padding: 14px 26px;
  border-radius: 12px;
  text-decoration: none;
  box-shadow: 0 8px 24px rgba(13, 183, 168, 0.38);
  transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.25s ease;
}

.btn-cta-primary:hover {
  transform: translateY(-2px);
  box-shadow: 0 14px 34px rgba(13, 183, 168, 0.48);
}

.btn-cta-secondary {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  background: #FFFFFF;
  color: var(--fp-dark-navy);
  font-weight: 750;
  font-size: 0.96rem;
  padding: 14px 24px;
  border-radius: 12px;
  text-decoration: none;
  border: 1px solid var(--fp-border);
  transition: all 0.2s ease;
}

.btn-cta-secondary:hover {
  background: var(--fp-bg-mint);
  color: var(--fp-deep-teal);
  border-color: var(--fp-teal);
}

.btn-cta-ghost {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  background: var(--fp-bg-lavender);
  color: var(--fp-dark-navy);
  font-weight: 750;
  font-size: 0.96rem;
  padding: 14px 24px;
  border-radius: 12px;
  text-decoration: none;
  border: 1px solid var(--fp-lavender);
  transition: all 0.2s ease;
}

.btn-cta-ghost:hover {
  background: #eae0f7;
  color: var(--fp-purple);
}

/* ==========================================================================
   9. FOOTER
   ========================================================================== */
.public-footer {
  padding: 68px 24px 34px;
  background: var(--fp-dark-navy);
  color: #94A3B8;
  font-size: 0.88rem;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.footer-container {
  max-width: 1200px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: 2.2fr 1fr 1fr 1.2fr;
  gap: 44px;
  margin-bottom: 48px;
}

.footer-brand-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
}

.footer-brand-header .brand-logo {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: linear-gradient(135deg, var(--fp-teal), var(--fp-deep-teal));
  display: grid;
  place-items: center;
  color: #FFFFFF;
}

.footer-brand {
  font-size: 1.3rem;
  font-weight: 800;
  color: #FFFFFF;
  letter-spacing: -0.01em;
}

.footer-desc {
  font-size: 0.86rem;
  color: #94A3B8;
  line-height: 1.6;
  max-width: 330px;
  margin: 0 0 18px;
}

.footer-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.78rem;
  font-weight: 650;
  color: var(--fp-bg-mint);
  background: rgba(13, 183, 168, 0.16);
  padding: 5px 12px;
  border-radius: 9999px;
  border: 1px solid rgba(13, 183, 168, 0.28);
  width: fit-content;
}

.status-live-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--fp-teal);
  box-shadow: 0 0 8px var(--fp-teal);
}

.footer-col h5 {
  font-size: 0.86rem;
  font-weight: 750;
  color: #FFFFFF;
  margin: 0 0 18px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.footer-col a {
  display: block;
  color: #94A3B8;
  text-decoration: none;
  margin-bottom: 10px;
  font-size: 0.88rem;
  transition: color 0.15s ease;
}

.footer-col a:hover {
  color: var(--fp-teal);
}

.footer-col span {
  display: block;
  color: #94A3B8;
  margin-bottom: 10px;
  font-size: 0.88rem;
}

.footer-bottom {
  max-width: 1200px;
  margin: 0 auto;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  padding-top: 24px;
  text-align: center;
  font-size: 0.82rem;
  color: #64748B;
}

/* ==========================================================================
   RESPONSIVE LAYOUT ADJUSTMENTS
   ========================================================================== */
@media (max-width: 1024px) {
  .workflow-steps-grid {
    grid-template-columns: repeat(2, 1fr);
  }
  .security-grid {
    grid-template-columns: repeat(2, 1fr);
  }
  .benefits-cards-grid {
    grid-template-columns: repeat(2, 1fr);
  }
  .tech-highlights-strip .hero-metrics-grid {
    grid-template-columns: repeat(2, 1fr);
  }
  .footer-container {
    grid-template-columns: 1fr 1fr;
    gap: 32px;
  }
}

@media (max-width: 768px) {
  .public-landing .content-section {
    padding: 60px 16px;
  }
  .tech-highlights-strip {
    padding: 24px 16px;
  }
  .tech-highlights-strip .hero-metrics-grid {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .workflow-steps-grid {
    grid-template-columns: 1fr;
    gap: 16px;
  }
  .journey-dual-grid {
    grid-template-columns: 1fr;
    gap: 20px;
  }
  .journey-card {
    padding: 28px 20px;
  }
  .security-grid {
    grid-template-columns: 1fr;
    gap: 16px;
  }
  .benefits-cards-grid {
    grid-template-columns: 1fr;
    gap: 16px;
  }
  .benefits-table th,
  .benefits-table td {
    padding: 14px 16px;
    font-size: 0.86rem;
  }
  .faq-accordion-header {
    padding: 16px 18px;
  }
  .faq-accordion-body {
    padding: 0 18px 18px;
  }
  .cta-banner {
    padding: 60px 16px;
  }
  .cta-buttons {
    flex-direction: column;
    align-items: stretch;
  }
  .btn-cta-primary,
  .btn-cta-secondary,
  .btn-cta-ghost {
    justify-content: center;
  }
  .footer-container {
    grid-template-columns: 1fr;
    gap: 28px;
  }
}
`;

const updatedCss = originalCss.slice(0, startIndex) + newPublicCss + '\n\n' + originalCss.slice(endIndex);
fs.writeFileSync(cssPath, updatedCss, 'utf8');
console.log('Successfully updated globals.css with new Public Landing CSS!');
