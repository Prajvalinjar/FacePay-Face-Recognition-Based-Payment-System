const fs = require('fs');
const path = require('path');

const cssPath = path.resolve(__dirname, '../src/app/globals.css');
let originalCss = fs.readFileSync(cssPath, 'utf8');

// Check if already added
if (originalCss.includes('FACEPAY LIVE FACE ENROLLMENT & CAMERA TERMINAL STYLES')) {
  console.log('Enrollment CSS already present, removing old version...');
  const marker = '/* ==========================================================================\n   FACEPAY LIVE FACE ENROLLMENT & CAMERA TERMINAL STYLES';
  const idx = originalCss.indexOf('FACEPAY LIVE FACE ENROLLMENT & CAMERA TERMINAL STYLES');
  const startIdx = originalCss.lastIndexOf('/*', idx);
  originalCss = originalCss.slice(0, startIdx);
}

const enrollmentCss = `
/* ==========================================================================
   FACEPAY LIVE FACE ENROLLMENT & CAMERA TERMINAL STYLES
   Professional Biometric Fintech Layout, Camera Preview, and Progress UI
   ========================================================================== */

/* Main Terminal Shell */
.face-enrollment-terminal {
  background: #FFFFFF;
  border: 1px solid #E2E8F0;
  border-radius: 16px;
  padding: 1.5rem;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.04);
  box-sizing: border-box;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

/* Panel Header */
.enrollment-panel-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding-bottom: 1.1rem;
  border-bottom: 1px solid #E2E8F0;
  flex-wrap: wrap;
  gap: 1rem;
}

.enrollment-header-left {
  display: flex;
  align-items: center;
  gap: 0.85rem;
}

.enrollment-header-icon {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: linear-gradient(135deg, #0DB7A8, #079E91);
  display: grid;
  place-items: center;
  color: #FFFFFF;
  box-shadow: 0 4px 14px rgba(13, 183, 168, 0.28);
  flex-shrink: 0;
}

.enrollment-header-titles h2 {
  font-size: 1.25rem;
  font-weight: 800;
  color: #17233B;
  letter-spacing: -0.02em;
  margin: 0 0 0.2rem;
  line-height: 1.2;
}

.enrollment-header-titles p {
  font-size: 0.84rem;
  color: #64748B;
  margin: 0;
  line-height: 1.4;
}

.enrollment-header-badges {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
}

/* Status Badges */
.status-badge-modern {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.74rem;
  font-weight: 700;
  padding: 0.35rem 0.75rem;
  border-radius: 9999px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  transition: all 0.25s ease;
}

.status-badge-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  display: inline-block;
}

.status-badge-modern.status-ready {
  background: #E7F8F5;
  color: #079E91;
  border: 1px solid rgba(13, 183, 168, 0.3);
}
.status-badge-modern.status-ready .status-badge-dot {
  background: #0DB7A8;
  box-shadow: 0 0 6px #0DB7A8;
}

.status-badge-modern.status-active {
  background: #ECFDF5;
  color: #059669;
  border: 1px solid rgba(5, 150, 105, 0.3);
}
.status-badge-modern.status-active .status-badge-dot {
  background: #10B981;
  box-shadow: 0 0 8px #10B981;
  animation: statusPulse 1.5s infinite;
}

.status-badge-modern.status-connecting {
  background: #FFFBEB;
  color: #D97706;
  border: 1px solid rgba(217, 119, 6, 0.3);
}
.status-badge-modern.status-connecting .status-badge-dot {
  background: #F59E0B;
  animation: statusPulse 1.2s infinite;
}

.status-badge-modern.status-paused {
  background: #FFFBEB;
  color: #D97706;
  border: 1px solid rgba(217, 119, 6, 0.3);
}
.status-badge-modern.status-paused .status-badge-dot {
  background: #F59E0B;
}

.status-badge-modern.status-error {
  background: #FEF2F2;
  color: #DC2626;
  border: 1px solid rgba(220, 38, 38, 0.3);
}
.status-badge-modern.status-error .status-badge-dot {
  background: #EF4444;
}

@keyframes statusPulse {
  0% { transform: scale(0.95); opacity: 0.8; }
  50% { transform: scale(1.25); opacity: 1; }
  100% { transform: scale(0.95); opacity: 0.8; }
}

/* Controls Strip (Capture Method & Lens Selector) */
.camera-controls-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.capture-method-segmented {
  display: inline-flex;
  background: #F1F5F9;
  padding: 4px;
  border-radius: 10px;
  border: 1px solid #E2E8F0;
  gap: 4px;
}

.capture-method-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  border-radius: 7px;
  font-size: 0.82rem;
  font-weight: 650;
  border: none;
  background: transparent;
  color: #64748B;
  cursor: pointer;
  transition: all 0.18s ease;
}

.capture-method-btn:hover {
  color: #11182D;
}

.capture-method-btn.active {
  background: #FFFFFF;
  color: #11182D;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.06);
}

.lens-selector-wrapper {
  display: flex;
  align-items: center;
  gap: 8px;
}

.lens-select-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #FFFFFF;
  border: 1px solid #E2E8F0;
  border-radius: 8px;
  padding: 6px 12px;
  font-size: 0.82rem;
  font-weight: 600;
  color: #11182D;
  cursor: pointer;
  transition: border-color 0.15s ease;
}

.lens-select-field:hover,
.lens-select-field:focus {
  border-color: #0DB7A8;
  outline: none;
}

.preview-toolbar-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.preview-tool-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.78rem;
  font-weight: 650;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid #E2E8F0;
  background: #FFFFFF;
  color: #11182D;
  cursor: pointer;
  transition: all 0.18s ease;
}

.preview-tool-btn:hover {
  background: #F8FAFC;
  border-color: #0DB7A8;
  color: #079E91;
}

/* ==========================================================================
   CAMERA PREVIEW VIEWPORT & RETICLE
   ========================================================================== */
.camera-preview-modern {
  position: relative;
  background: #0B1120;
  border-radius: 14px;
  overflow: hidden;
  border: 1px solid rgba(226, 232, 240, 0.9);
  box-shadow: 0 8px 30px rgba(17, 24, 45, 0.08);
  min-height: 440px;
  display: flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 4 / 3;
  width: 100%;
}

.camera-video-stream {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

/* Biometric Reticle Guide */
.face-guide-reticle {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: clamp(180px, 32vw, 225px);
  height: clamp(240px, 42vw, 300px);
  border-radius: 50% / 60%;
  border: 2px dashed rgba(13, 183, 168, 0.65);
  box-shadow: 0 0 0 9999px rgba(11, 18, 32, 0.38), inset 0 0 20px rgba(13, 183, 168, 0.2);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.face-guide-reticle.detected {
  border: 2.5px solid #0DB7A8;
  box-shadow: 0 0 0 9999px rgba(11, 18, 32, 0.32), 0 0 30px rgba(13, 183, 168, 0.45), inset 0 0 25px rgba(13, 183, 168, 0.25);
}

.face-guide-reticle.warning {
  border: 2.5px solid #F59E0B;
  box-shadow: 0 0 0 9999px rgba(11, 18, 32, 0.36), 0 0 25px rgba(245, 158, 11, 0.4);
}

.face-guide-reticle.paused {
  border: 2px dashed #D97706;
  box-shadow: 0 0 0 9999px rgba(11, 18, 32, 0.48);
}

/* Corner Alignment Brackets */
.reticle-corner-bracket {
  position: absolute;
  width: 18px;
  height: 18px;
  border-color: #0DB7A8;
  border-style: solid;
  pointer-events: none;
}
.bracket-tl {
  top: 14px;
  left: 14px;
  border-width: 2.5px 0 0 2.5px;
  border-top-left-radius: 6px;
}
.bracket-tr {
  top: 14px;
  right: 14px;
  border-width: 2.5px 2.5px 0 0;
  border-top-right-radius: 6px;
}
.bracket-bl {
  bottom: 14px;
  left: 14px;
  border-width: 0 0 2.5px 2.5px;
  border-bottom-left-radius: 6px;
}
.bracket-br {
  bottom: 14px;
  right: 14px;
  border-width: 0 2.5px 2.5px 0;
  border-bottom-right-radius: 6px;
}

/* Animated Reticle Scan Line */
.reticle-scan-beam {
  position: absolute;
  left: 15%;
  right: 15%;
  height: 2px;
  background: linear-gradient(90deg, transparent 0%, #0DB7A8 50%, transparent 100%);
  box-shadow: 0 0 10px #0DB7A8, 0 0 20px #0DB7A8;
  animation: faceGuideScan 2.4s ease-in-out infinite;
  pointer-events: none;
}

@keyframes faceGuideScan {
  0% { top: 14%; opacity: 0; }
  15% { opacity: 0.9; }
  85% { opacity: 0.9; }
  100% { top: 86%; opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .reticle-scan-beam {
    animation: none;
    display: none;
  }
}

/* Real-Time Instruction Overlay Pill */
.camera-instruction-pill {
  position: absolute;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  background: rgba(17, 24, 45, 0.88);
  backdrop-filter: blur(8px);
  color: #FFFFFF;
  padding: 8px 18px;
  border-radius: 9999px;
  font-size: 0.82rem;
  font-weight: 650;
  letter-spacing: -0.01em;
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28);
  display: inline-flex;
  align-items: center;
  gap: 8px;
  z-index: 15;
  pointer-events: none;
  white-space: nowrap;
  max-width: 90%;
}

.instruction-pulse-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #0DB7A8;
  box-shadow: 0 0 8px #0DB7A8;
}
.instruction-pulse-dot.dot-amber {
  background: #F59E0B;
  box-shadow: 0 0 8px #F59E0B;
}

/* Camera Action Buttons (Below Preview) */
.camera-actions-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.btn-capture-teal {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: linear-gradient(135deg, #0DB7A8 0%, #079E91 100%);
  color: #FFFFFF;
  font-weight: 750;
  font-size: 0.92rem;
  padding: 12px 24px;
  border-radius: 10px;
  border: none;
  cursor: pointer;
  box-shadow: 0 4px 16px rgba(13, 183, 168, 0.35);
  transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s ease, opacity 0.2s ease;
  flex: 1;
  min-width: 170px;
}

.btn-capture-teal:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 8px 24px rgba(13, 183, 168, 0.45);
}

.btn-capture-teal:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  transform: none;
  box-shadow: none;
}

.btn-camera-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: #FFFFFF;
  color: #11182D;
  font-weight: 700;
  font-size: 0.92rem;
  padding: 12px 20px;
  border-radius: 10px;
  border: 1px solid #E2E8F0;
  cursor: pointer;
  transition: all 0.2s ease;
}

.btn-camera-secondary:hover:not(:disabled) {
  background: #F8FAFC;
  border-color: #CBD5E1;
  color: #079E91;
}

/* Fullscreen / Modal Expanded Preview */
.camera-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  background: rgba(11, 18, 32, 0.88);
  backdrop-filter: blur(14px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  animation: modalFadeIn 0.22s ease-out;
}

@keyframes modalFadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

.camera-modal-container {
  max-width: 920px;
  width: 100%;
  background: #FFFFFF;
  border-radius: 20px;
  padding: 24px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-height: 94vh;
  overflow-y: auto;
}

.camera-modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 12px;
  border-bottom: 1px solid #E2E8F0;
}

.camera-modal-close-btn {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  border: 1px solid #E2E8F0;
  background: #FFFFFF;
  display: grid;
  place-items: center;
  color: #11182D;
  cursor: pointer;
  transition: all 0.15s ease;
}

.camera-modal-close-btn:hover {
  background: #F1F5F9;
  color: #DC2626;
}

/* ==========================================================================
   PROGRESS & TELEMETRY COMPONENTS (LEFT PANEL)
   ========================================================================== */
.enrollment-progress-card {
  background: #FFFFFF;
  border: 1px solid #E2E8F0;
  border-radius: 14px;
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.progress-header-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.progress-header-title {
  font-size: 0.95rem;
  font-weight: 750;
  color: #11182D;
}

.progress-header-percent {
  font-size: 1.05rem;
  font-weight: 850;
  color: #0DB7A8;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.progress-bar-track {
  width: 100%;
  height: 9px;
  background: #F1F5F9;
  border-radius: 9999px;
  overflow: hidden;
  border: 1px solid #E2E8F0;
}

.progress-bar-fill {
  height: 100%;
  background: linear-gradient(90deg, #0DB7A8 0%, #079E91 100%);
  border-radius: 9999px;
  transition: width 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.progress-stats-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.progress-stat-pill {
  background: #F7F9FC;
  border: 1px solid #E2E8F0;
  border-radius: 10px;
  padding: 10px 12px;
  text-align: center;
}

.stat-pill-label {
  display: block;
  font-size: 0.72rem;
  font-weight: 650;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #64748B;
  margin-bottom: 2px;
}

.stat-pill-val {
  display: block;
  font-size: 1.12rem;
  font-weight: 800;
  color: #11182D;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

/* Quality Meter */
.quality-meter-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-radius: 10px;
  background: #F7F9FC;
  border: 1px solid #E2E8F0;
  font-size: 0.84rem;
}

.quality-rating-badge {
  font-size: 0.76rem;
  font-weight: 750;
  padding: 3px 10px;
  border-radius: 9999px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.quality-rating-badge.excellent {
  background: #ECFDF5;
  color: #059669;
  border: 1px solid rgba(5, 150, 105, 0.25);
}

.quality-rating-badge.good {
  background: #E7F8F5;
  color: #079E91;
  border: 1px solid rgba(13, 183, 168, 0.25);
}

.quality-rating-badge.poor {
  background: #FFFBEB;
  color: #D97706;
  border: 1px solid rgba(217, 119, 6, 0.25);
}

/* Dynamic Quality Checklist */
.quality-checklist-card {
  background: #FFFFFF;
  border: 1px solid #E2E8F0;
  border-radius: 14px;
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.checklist-header {
  font-size: 0.92rem;
  font-weight: 750;
  color: #11182D;
  display: flex;
  align-items: center;
  gap: 8px;
}

.checklist-items-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.quality-checklist-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: 8px;
  background: #F8FAFC;
  border: 1px solid #E2E8F0;
  font-size: 0.82rem;
  transition: all 0.2s ease;
}

.quality-checklist-item.verified {
  background: #F0FDF4;
  border-color: #BBF7D0;
  color: #166534;
}

.quality-checklist-item.pending {
  color: #64748B;
}

.checklist-item-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
}

/* Responsive Overrides */
@media (max-width: 1024px) {
  .camera-preview-modern {
    min-height: 380px;
  }
}

@media (max-width: 768px) {
  .face-enrollment-terminal {
    padding: 1rem;
    gap: 1rem;
  }
  .enrollment-panel-header {
    flex-direction: column;
    align-items: stretch;
  }
  .camera-controls-strip {
    flex-direction: column;
    align-items: stretch;
  }
  .capture-method-segmented {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .capture-method-btn {
    justify-content: center;
  }
  .camera-preview-modern {
    min-height: 320px;
    aspect-ratio: 1 / 1;
  }
  .camera-actions-row {
    flex-direction: column;
  }
  .btn-capture-teal,
  .btn-camera-secondary {
    width: 100%;
  }
  .progress-stats-grid {
    grid-template-columns: 1fr;
    gap: 6px;
  }
}
`;

fs.writeFileSync(cssPath, originalCss + '\n' + enrollmentCss, 'utf8');
console.log('Successfully appended FacePay live enrollment CSS to globals.css!');
