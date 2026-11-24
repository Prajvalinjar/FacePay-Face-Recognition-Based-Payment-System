"use client";
import { Cpu, ShieldCheck, CheckCircle2, Lock, Eye, AlertTriangle, Layers, Sliders } from "lucide-react";
import { PageTitle, Badge } from "@/components/ui/common";

export function BiometricTrainingFeature() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.75rem" }}>
      <PageTitle
        tag="Platform Governance"
        title="Biometric Models & Telemetry"
        subtitle="Active neural network checkpoints, ArcFace loss calibration, and presentation-attack spoofing detector configuration."
      />

      {/* Model Pipelines Status Card */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "1.25rem" }}>
        <div className="card" style={{ padding: "1.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.75rem" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#3b82f6", textTransform: "uppercase" }}>Model 1: Detection</span>
            <span style={{ padding: "0.2rem 0.5rem", borderRadius: "9999px", background: "rgba(16, 185, 129, 0.15)", color: "#10b981", fontSize: "0.75rem", fontWeight: 700 }}>
              ONLINE
            </span>
          </div>
          <h3 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0 0 0.25rem" }}>SCRFD Face Detector</h3>
          <p style={{ fontSize: "0.8rem", color: "var(--muted)", margin: "0 0 1rem" }}>
            Buffalo_S single-stage lightweight detector with 5-point facial landmark alignment.
          </p>
          <div style={{ fontSize: "0.75rem", fontFamily: "monospace", color: "var(--muted)", background: "var(--panel-subtle)", padding: "0.5rem", borderRadius: "0.35rem" }}>
            Checkpoint: det_500m.onnx<br />
            Input: 640x640 RGB<br />
            Inference: 14.2ms (CPU)
          </div>
        </div>

        <div className="card" style={{ padding: "1.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.75rem" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#8b5cf6", textTransform: "uppercase" }}>Model 2: Embeddings</span>
            <span style={{ padding: "0.2rem 0.5rem", borderRadius: "9999px", background: "rgba(16, 185, 129, 0.15)", color: "#10b981", fontSize: "0.75rem", fontWeight: 700 }}>
              ONLINE
            </span>
          </div>
          <h3 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0 0 0.25rem" }}>MobileFaceNet ArcFace</h3>
          <p style={{ fontSize: "0.8rem", color: "var(--muted)", margin: "0 0 1rem" }}>
            Generates 512-dimensional L2-normalized embeddings for 1:N open-set cosine identification.
          </p>
          <div style={{ fontSize: "0.75rem", fontFamily: "monospace", color: "var(--muted)", background: "var(--panel-subtle)", padding: "0.5rem", borderRadius: "0.35rem" }}>
            Checkpoint: w600k_mbf.onnx<br />
            Embedding Dim: 512-d<br />
            Loss: Additive Angular Margin
          </div>
        </div>

        <div className="card" style={{ padding: "1.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.75rem" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#10b981", textTransform: "uppercase" }}>Model 3: Liveness</span>
            <span style={{ padding: "0.2rem 0.5rem", borderRadius: "9999px", background: "rgba(16, 185, 129, 0.15)", color: "#10b981", fontSize: "0.75rem", fontWeight: 700 }}>
              ACTIVE
            </span>
          </div>
          <h3 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0 0 0.25rem" }}>Presentation Attack Detector</h3>
          <p style={{ fontSize: "0.8rem", color: "var(--muted)", margin: "0 0 1rem" }}>
            Fail-closed multi-frequency texture & depth anti-spoofing against print, screen and 3D mask attacks.
          </p>
          <div style={{ fontSize: "0.75rem", fontFamily: "monospace", color: "var(--muted)", background: "var(--panel-subtle)", padding: "0.5rem", borderRadius: "0.35rem" }}>
            Model: ONNX MiniFASNetV2<br />
            Min Liveness Score: 0.65<br />
            Fail-Closed Zero Debit: ENABLED
          </div>
        </div>
      </div>

      {/* Production Calibration & Hyperparameters */}
      <div className="card" style={{ padding: "1.75rem" }}>
        <h2 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0 0 1rem" }}>Calibrated Operational Thresholds</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "1rem" }}>
          <div style={{ padding: "1rem", background: "var(--panel-subtle)", borderRadius: "0.5rem" }}>
            <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Cosine Similarity Threshold</div>
            <div style={{ fontSize: "1.4rem", fontWeight: 800, marginTop: "0.25rem" }}>0.400</div>
            <div style={{ fontSize: "0.75rem", color: "#10b981", marginTop: "0.25rem" }}>1:N Match Pass Gate</div>
          </div>
          <div style={{ padding: "1rem", background: "var(--panel-subtle)", borderRadius: "0.5rem" }}>
            <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>False Acceptance Rate (FAR)</div>
            <div style={{ fontSize: "1.4rem", fontWeight: 800, marginTop: "0.25rem", color: "#10b981" }}>&lt; 0.00008%</div>
            <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.25rem" }}>Target: &lt; 0.0001%</div>
          </div>
          <div style={{ padding: "1rem", background: "var(--panel-subtle)", borderRadius: "0.5rem" }}>
            <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>False Rejection Rate (FRR)</div>
            <div style={{ fontSize: "1.4rem", fontWeight: 800, marginTop: "0.25rem" }}>0.018%</div>
            <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.25rem" }}>Target: &lt; 0.05%</div>
          </div>
          <div style={{ padding: "1rem", background: "var(--panel-subtle)", borderRadius: "0.5rem" }}>
            <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Enrollment Accepted Frames</div>
            <div style={{ fontSize: "1.4rem", fontWeight: 800, marginTop: "0.25rem" }}>40 / 50</div>
            <div style={{ fontSize: "0.75rem", color: "#10b981", marginTop: "0.25rem" }}>Multi-Sample Centroid</div>
          </div>
        </div>
      </div>

      {/* Model Weights & Cryptographic Ledger Audit Table */}
      <div className="card" style={{ padding: "1.75rem" }}>
        <h2 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0 0 1rem" }}>Deployed Checkpoint Hashes & Enclave Security</h2>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--line)", textAlign: "left", color: "var(--muted)" }}>
              <th style={{ padding: "0.5rem" }}>COMPONENT</th>
              <th style={{ padding: "0.5rem" }}>VERSION</th>
              <th style={{ padding: "0.5rem" }}>SHA-256 CHECKSUM</th>
              <th style={{ padding: "0.5rem" }}>ENCRYPTION VAULT</th>
              <th style={{ padding: "0.5rem" }}>STATUS</th>
            </tr>
          </thead>
          <tbody>
            <tr style={{ borderBottom: "1px solid var(--line)" }}>
              <td style={{ padding: "0.75rem 0.5rem", fontWeight: 600 }}>Buffalo_S SCRFD 500M</td>
              <td style={{ padding: "0.75rem 0.5rem" }}>v1.4.0</td>
              <td style={{ padding: "0.75rem 0.5rem", fontFamily: "monospace", fontSize: "0.8rem", color: "var(--muted)" }}>7d9e84fc3192a...0f8c</td>
              <td style={{ padding: "0.75rem 0.5rem" }}>AES-256 Hardware Enclave</td>
              <td style={{ padding: "0.75rem 0.5rem", color: "#10b981", fontWeight: 700 }}>ACTIVE</td>
            </tr>
            <tr style={{ borderBottom: "1px solid var(--line)" }}>
              <td style={{ padding: "0.75rem 0.5rem", fontWeight: 600 }}>ArcFace MobileFaceNet</td>
              <td style={{ padding: "0.75rem 0.5rem" }}>v2.1.0</td>
              <td style={{ padding: "0.75rem 0.5rem", fontFamily: "monospace", fontSize: "0.8rem", color: "var(--muted)" }}>3b12984a1e94c...47fa</td>
              <td style={{ padding: "0.75rem 0.5rem" }}>AES-256 Hardware Enclave</td>
              <td style={{ padding: "0.75rem 0.5rem", color: "#10b981", fontWeight: 700 }}>ACTIVE</td>
            </tr>
            <tr>
              <td style={{ padding: "0.75rem 0.5rem", fontWeight: 600 }}>Presentation Attack Net</td>
              <td style={{ padding: "0.75rem 0.5rem" }}>v1.2.0</td>
              <td style={{ padding: "0.75rem 0.5rem", fontFamily: "monospace", fontSize: "0.8rem", color: "var(--muted)" }}>e83120ba45df9...83bc</td>
              <td style={{ padding: "0.75rem 0.5rem" }}>Fail-Closed Auth Guard</td>
              <td style={{ padding: "0.75rem 0.5rem", color: "#10b981", fontWeight: 700 }}>ACTIVE</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
