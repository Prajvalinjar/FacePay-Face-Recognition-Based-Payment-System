"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ScanFace,
  CreditCard,
  Send,
  PlusCircle,
  ShieldCheck,
  ArrowRight,
  TrendingUp,
  History,
  CheckCircle2,
  Clock,
  AlertTriangle,
} from "lucide-react";
import { api } from "@/lib/api/client";
import type { Person } from "@/types";
import { Loading, Failure } from "@/components/ui/common";

const BIO_LABELS: Record<string, string> = {
  NOT_ENROLLED: "Enroll Your Face",
  ENROLLMENT_IN_PROGRESS: "Enrollment in Progress",
  PENDING_REVIEW: "Enrollment successful — Verification pending",
  ACTIVE: "Face identity active",
  REJECTED: "Enrollment rejected",
  REVOKED: "Enrollment revoked",
  SUSPENDED: "Biometric Access Suspended",
  RE_ENROLLMENT_REQUIRED: "Re-enrollment required",
};

export function CustomerOverview({ me }: { me?: Person | null }) {
  const walletQuery = useQuery({
    queryKey: ["wallet", me?.id],
    queryFn: () => api.wallet(),
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
    staleTime: 8000,
  });

  const historyQuery = useQuery({
    queryKey: ["walletHistory", me?.id],
    queryFn: () => api.walletHistory(),
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
    staleTime: 8000,
  });

  const bioQuery = useQuery({
    queryKey: ["biometricStatus", me?.id],
    queryFn: () => api.biometricStatus(),
    refetchInterval: 12000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 8000,
  });

  const wallet = walletQuery.data;
  const history = historyQuery.data?.transactions || [];
  const bio = bioQuery.data;

  const totalTransactions = history.length;

  // Authoritative spending metric: completed customer debit entries excluding top-ups, refunds, and opening reconciliations
  const debitTransactions = history.filter((tx) => {
    const dir = tx.direction ?? tx.entries?.[0]?.entry_type;
    return (
      tx.status === "completed" &&
      dir === "debit" &&
      tx.transaction_type !== "topup" &&
      tx.transaction_type !== "refund" &&
      tx.transaction_type !== "opening_balance"
    );
  });
  const totalSpent = debitTransactions.reduce((sum, tx) => sum + tx.amount_rupees, 0);

  const recentTxs = history.slice(0, 5);

  // Separate KYC / identity verification state from biometric enrollment state
  const contactVerified = Boolean(
    bio?.email_verified ?? bio?.phone_verified ?? me?.email_verified ?? me?.phone_verified
  );
  const identityVerified = Boolean(bio?.identity_verified ?? me?.identity_verified);
  const verificationBadge = identityVerified
    ? { label: "KYC VERIFIED", bg: "rgba(16, 185, 129, 0.15)", color: "#10b981", border: "rgba(16, 185, 129, 0.35)" }
    : contactVerified
      ? { label: "IDENTITY PROOFING PENDING", bg: "rgba(245, 158, 11, 0.15)", color: "#fbbf24", border: "rgba(245, 158, 11, 0.35)" }
      : { label: "CONTACT VERIFICATION PENDING", bg: "rgba(245, 158, 11, 0.15)", color: "#fbbf24", border: "rgba(245, 158, 11, 0.35)" };

  const bioCanonical: string =
    bio?.canonical_status || me?.biometric_canonical_status || "NOT_ENROLLED";
  const bioLabel: string =
    bio?.display_label || BIO_LABELS[bioCanonical] || "Enroll Your Face";
  const isBioActive = bioCanonical === "ACTIVE";
  const paymentEligible = Boolean(
    (bio?.payment_eligible ?? me?.payment_eligible) && isBioActive
  );

  const bioDotColor = isBioActive
    ? "#10b981"
    : bioCanonical === "REJECTED" || bioCanonical === "REVOKED" || bioCanonical === "SUSPENDED"
      ? "#ef4444"
      : "#fbbf24";

  const enrollActionLabel =
    bioCanonical === "ACTIVE"
      ? "Manage Face Enrollment"
      : bioCanonical === "PENDING_REVIEW" || bioCanonical === "ENROLLMENT_IN_PROGRESS"
        ? "View Enrollment Status"
        : bioCanonical === "RE_ENROLLMENT_REQUIRED" || bioCanonical === "REJECTED" || bioCanonical === "REVOKED"
          ? "Re-enroll Face"
          : "Enroll Your Face";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem", minWidth: 0 }}>
      {/* Top Welcome Header */}
      <div
        className="fintech-card"
        style={{
          background: "linear-gradient(135deg, #0f172a 0%, #1e1b4b 60%, #312e81 100%)",
          color: "#ffffff",
          border: "1px solid rgba(255, 255, 255, 0.12)",
          padding: "1.75rem 2rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "1.25rem",
          boxShadow: "0 10px 25px -5px rgba(15, 23, 42, 0.25)",
        }}
      >
        <div style={{ minWidth: "240px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.08em", color: "#a5b4fc", textTransform: "uppercase" }}>
              CUSTOMER WORKSPACE
            </span>
            <span
              style={{
                fontSize: "0.68rem",
                fontWeight: 700,
                padding: "0.2rem 0.6rem",
                borderRadius: "9999px",
                background: verificationBadge.bg,
                color: verificationBadge.color,
                border: `1px solid ${verificationBadge.border}`,
              }}
            >
              {verificationBadge.label}
            </span>
            <span
              style={{
                fontSize: "0.68rem",
                fontWeight: 700,
                padding: "0.2rem 0.6rem",
                borderRadius: "9999px",
                background: paymentEligible ? "rgba(16, 185, 129, 0.2)" : "rgba(148, 163, 184, 0.2)",
                color: paymentEligible ? "#34d399" : "#cbd5e1",
                border: paymentEligible ? "1px solid rgba(16, 185, 129, 0.35)" : "1px solid rgba(148, 163, 184, 0.3)",
              }}
            >
              {paymentEligible ? "BIOMETRIC CHECKOUT READY" : "CHECKOUT PENDING"}
            </span>
          </div>

          <h1 style={{ fontSize: "clamp(1.4rem, 2.8vw, 2rem)", fontWeight: 800, margin: "0 0 0.35rem", letterSpacing: "-0.02em" }}>
            Welcome back, {me?.name || "Customer"}
          </h1>
          <p style={{ margin: 0, fontSize: "0.85rem", color: "#cbd5e1" }}>
            Biometric payment wallet with real-time double-entry ledger &amp; ArcFace authorization.
          </p>
        </div>

        {/* Right Status Card */}
        <div
          style={{
            background: "rgba(255, 255, 255, 0.08)",
            border: "1px solid rgba(255, 255, 255, 0.15)",
            backdropFilter: "blur(12px)",
            borderRadius: "0.875rem",
            padding: "1rem 1.25rem",
            display: "flex",
            alignItems: "center",
            gap: "1rem",
          }}
        >
          <div
            style={{
              width: "2.75rem",
              height: "2.75rem",
              borderRadius: "0.75rem",
              background: "rgba(124, 58, 237, 0.3)",
              color: "#c4b5fd",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <ScanFace size={24} />
          </div>
          <div>
            <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#94a3b8", letterSpacing: "0.06em", textTransform: "uppercase" }}>
              FACEPAY ID
            </div>
            <div style={{ fontSize: "0.95rem", fontWeight: 700, fontFamily: "monospace", color: "#ffffff", marginTop: "0.1rem" }}>
              {bioQuery.isLoading ? "LOADING..." : bio?.masked_id || "NOT ASSIGNED"}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.75rem", color: bioDotColor, marginTop: "0.15rem", fontWeight: 600 }}>
              <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: bioDotColor, display: "inline-block" }} />
              <span>{bioLabel}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Live Biometric Policy Notice Banner */}
      {!bioQuery.isLoading && bioCanonical !== "NOT_ENROLLED" && (
        <div
          data-testid="overview-biometric-policy-banner"
          data-canonical-status={bioCanonical}
          style={{
            padding: "1rem 1.25rem",
            borderRadius: "0.875rem",
            background:
              bioCanonical === "ACTIVE"
                ? "#f0fdf4"
                : bioCanonical === "REJECTED" || bioCanonical === "REVOKED" || bioCanonical === "SUSPENDED"
                  ? "#fef2f2"
                  : "#fffbeb",
            border:
              bioCanonical === "ACTIVE"
                ? "1px solid #86efac"
                : bioCanonical === "REJECTED" || bioCanonical === "REVOKED" || bioCanonical === "SUSPENDED"
                  ? "1px solid #fecaca"
                  : "1px solid #fde68a",
            color:
              bioCanonical === "ACTIVE"
                ? "#14532d"
                : bioCanonical === "REJECTED" || bioCanonical === "REVOKED" || bioCanonical === "SUSPENDED"
                  ? "#7f1d1d"
                  : "#78350f",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.85rem",
          }}
        >
          <div style={{ display: "grid", gap: "0.25rem", maxWidth: "780px" }}>
            <strong style={{ fontSize: "0.92rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
              {bioCanonical === "ACTIVE" ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
              {bioCanonical === "ACTIVE"
                ? "Face Enrollment Successful"
                : bioCanonical === "PENDING_REVIEW"
                  ? "Enrollment successful — Verification pending"
                  : bioLabel}
            </strong>
            <span style={{ fontSize: "0.82rem", lineHeight: 1.5 }}>
              {bioCanonical === "ACTIVE"
                ? paymentEligible
                  ? `Linked biometric identity ${bio?.masked_id || ""} is active. Biometric retail checkout is authorized alongside standard wallet features.`
                  : `Face Enrollment Successful. Linked biometric template ${bio?.masked_id || ""} is Active and AES-256-GCM encrypted. Retail biometric wallet debits remain separately protected until administrator authorization; standard wallet top-ups, transfers, and ledger history are available.`
                : bioCanonical === "PENDING_REVIEW"
                  ? "Face enrollment submitted successfully. Supervised administrator approval is reviewing quality and anti-spoofing before retail payments are unlocked."
                  : bio?.review_reason || "Complete face enrollment to activate biometric payments."}
            </span>
          </div>
          <Link
            href={bioCanonical === "PENDING_REVIEW" || bioCanonical === "ACTIVE" ? "/user/biometric-id" : "/user/enroll"}
            style={{
              padding: "0.5rem 0.95rem",
              borderRadius: "0.5rem",
              background: "#ffffff",
              color: "#0f172a",
              border: "1px solid rgba(15, 23, 42, 0.15)",
              fontWeight: 700,
              fontSize: "0.82rem",
              textDecoration: "none",
              whiteSpace: "nowrap",
              boxShadow: "0 1px 3px rgba(0, 0, 0, 0.05)",
            }}
          >
            {bioCanonical === "ACTIVE"
              ? "View Face Identity"
              : bioCanonical === "PENDING_REVIEW"
                ? "View Verification Details"
                : "Re-enroll Face"}
          </Link>
        </div>
      )}

      {/* 4 Summary Cards — Consistent Height, Padding & Alignment */}
      <div className="grid-4" style={{ gap: "1.25rem" }}>
        {/* Card 1: Available Balance */}
        <div className="stat-card-modern">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ color: "var(--muted)", fontSize: "0.82rem", fontWeight: 600 }}>Available Balance</span>
            <div style={{ width: "2rem", height: "2rem", borderRadius: "0.5rem", background: "rgba(124, 58, 237, 0.12)", color: "#7c3aed", display: "grid", placeItems: "center" }}>
              <CreditCard size={16} />
            </div>
          </div>
          <div style={{ margin: "0.5rem 0" }}>
            {walletQuery.isLoading ? (
              <Loading label="Loading balance…" />
            ) : walletQuery.isError ? (
              <Failure error={walletQuery.error} retry={() => walletQuery.refetch()} />
            ) : (
              <div data-testid="overview-wallet-balance" style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text)", letterSpacing: "-0.02em" }}>
                ₹{wallet!.balance_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            )}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.75rem" }}>
            <span style={{ color: "#10b981", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
              <TrendingUp size={13} /> Double-Entry Ledger
            </span>
            <Link href="/user/wallet?topup=1" style={{ color: "#7c3aed", fontWeight: 700, textDecoration: "none" }}>
              + Add Money
            </Link>
          </div>
        </div>

        {/* Card 2: Total Spending */}
        <div className="stat-card-modern">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ color: "var(--muted)", fontSize: "0.82rem", fontWeight: 600 }}>Total Spending</span>
            <div style={{ width: "2rem", height: "2rem", borderRadius: "0.5rem", background: "rgba(245, 158, 11, 0.12)", color: "#f59e0b", display: "grid", placeItems: "center" }}>
              <ArrowRight size={16} />
            </div>
          </div>
          <div style={{ margin: "0.5rem 0" }}>
            {historyQuery.isLoading ? (
              <Loading label="Loading…" />
            ) : historyQuery.isError ? (
              <Failure error={historyQuery.error} retry={() => historyQuery.refetch()} />
            ) : (
              <div data-testid="overview-total-spending" style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text)", letterSpacing: "-0.02em" }}>
                ₹{totalSpent.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            )}
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
            Across <strong>{debitTransactions.length}</strong> completed purchases
          </div>
        </div>

        {/* Card 3: Biometric Identity Status */}
        <div className="stat-card-modern">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ color: "var(--muted)", fontSize: "0.82rem", fontWeight: 600 }}>Biometric Identity</span>
            <div
              style={{
                width: "2rem",
                height: "2rem",
                borderRadius: "0.5rem",
                background: isBioActive ? "rgba(16, 185, 129, 0.12)" : "rgba(245, 158, 11, 0.12)",
                color: isBioActive ? "#10b981" : "#f59e0b",
                display: "grid",
                placeItems: "center",
              }}
            >
              <ScanFace size={16} />
            </div>
          </div>
          <div style={{ margin: "0.5rem 0" }}>
            {bioQuery.isLoading ? (
              <Loading label="Checking…" />
            ) : bioQuery.isError ? (
              <Failure error={bioQuery.error} retry={() => bioQuery.refetch()} />
            ) : (
              <div
                data-testid="overview-biometric-status"
                style={{
                  fontSize: "1.25rem",
                  fontWeight: 800,
                  color: isBioActive ? "#10b981" : bioCanonical === "REJECTED" ? "#ef4444" : "#f59e0b",
                  letterSpacing: "-0.01em",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {bioLabel}
              </div>
            )}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.75rem" }}>
            <span style={{ color: "var(--muted)" }}>AES-256 Vault</span>
            <Link href="/user/biometric-id" style={{ color: "#7c3aed", fontWeight: 700, textDecoration: "none" }}>
              Details →
            </Link>
          </div>
        </div>

        {/* Card 4: Total Transactions */}
        <div className="stat-card-modern">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ color: "var(--muted)", fontSize: "0.82rem", fontWeight: 600 }}>Total Transactions</span>
            <div style={{ width: "2rem", height: "2rem", borderRadius: "0.5rem", background: "rgba(59, 130, 246, 0.12)", color: "#3b82f6", display: "grid", placeItems: "center" }}>
              <History size={16} />
            </div>
          </div>
          <div style={{ margin: "0.5rem 0" }}>
            <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text)", letterSpacing: "-0.02em" }}>
              {historyQuery.isLoading ? "…" : totalTransactions}
            </div>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.75rem" }}>
            <span style={{ color: "#10b981", fontWeight: 600 }}>PAD Protected</span>
            <Link href="/user/transactions" style={{ color: "#7c3aed", fontWeight: 700, textDecoration: "none" }}>
              View History →
            </Link>
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="fintech-card" style={{ padding: "1.35rem 1.5rem" }}>
        <h3 style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.08em", margin: "0 0 1rem" }}>
          QUICK ACTIONS
        </h3>
        <div className="grid-4" style={{ gap: "1rem" }}>
          <Link href="/user/enroll" className="action-card-modern">
            <div style={{ width: "2.5rem", height: "2.5rem", borderRadius: "0.6rem", background: "#7c3aed", color: "#ffffff", display: "grid", placeItems: "center", flexShrink: 0 }}>
              <ScanFace size={18} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: "0.88rem" }}>{enrollActionLabel}</div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Front-camera biometric capture</div>
            </div>
          </Link>

          <Link href="/user/wallet?topup=1" className="action-card-modern">
            <div style={{ width: "2.5rem", height: "2.5rem", borderRadius: "0.6rem", background: "rgba(124, 58, 237, 0.12)", color: "#7c3aed", display: "grid", placeItems: "center", flexShrink: 0 }}>
              <PlusCircle size={18} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: "0.88rem" }}>Add Money to Wallet</div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Instant simulated top-up</div>
            </div>
          </Link>

          <Link href="/user/send-money" className="action-card-modern">
            <div style={{ width: "2.5rem", height: "2.5rem", borderRadius: "0.6rem", background: "rgba(59, 130, 246, 0.12)", color: "#3b82f6", display: "grid", placeItems: "center", flexShrink: 0 }}>
              <Send size={18} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: "0.88rem" }}>Send Money (P2P)</div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Ledger transfer to peer</div>
            </div>
          </Link>

          <Link href="/user/biometric-id" className="action-card-modern">
            <div style={{ width: "2.5rem", height: "2.5rem", borderRadius: "0.6rem", background: "rgba(16, 185, 129, 0.12)", color: "#10b981", display: "grid", placeItems: "center", flexShrink: 0 }}>
              <ShieldCheck size={18} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: "0.88rem" }}>Digital Biometric ID</div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Credentials &amp; security policy</div>
            </div>
          </Link>
        </div>
      </div>

      {/* Balanced Bottom Section: Recent Transactions (65%) & Biometric Status (35%) */}
      <div className="split-grid" style={{ gap: "1.5rem", alignItems: "start" }}>
        {/* Left: Recent Transactions Table */}
        <div className="fintech-card" style={{ padding: "1.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", flexWrap: "wrap", gap: "0.5rem" }}>
            <div>
              <h3 style={{ fontSize: "1.05rem", fontWeight: 700, margin: "0 0 0.2rem" }}>Recent Transactions</h3>
              <p style={{ fontSize: "0.78rem", color: "var(--muted)", margin: 0 }}>
                Real-time ledger updates &amp; biometric authorizations
              </p>
            </div>
            <Link href="/user/transactions" style={{ fontSize: "0.82rem", fontWeight: 700, color: "#7c3aed", textDecoration: "none" }}>
              View All History →
            </Link>
          </div>

          {historyQuery.isLoading ? (
            <Loading label="Loading ledger records…" />
          ) : historyQuery.isError ? (
            <Failure error={historyQuery.error} retry={() => historyQuery.refetch()} />
          ) : recentTxs.length === 0 ? (
            <div style={{ padding: "3rem 1rem", textAlign: "center", color: "var(--muted)", fontSize: "0.875rem" }}>
              No transactions recorded yet. Add demo funds in Wallet &amp; Ledger or complete a store FacePay checkout.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
              {recentTxs.map((tx) => {
                const dir = tx.direction ?? tx.entries?.[0]?.entry_type ?? "debit";
                const isCredit = dir === "credit";
                const title = tx.counterparty || tx.display_description || tx.description;
                const refCode = tx.reference || `TXN-${tx.id.slice(0, 8).toUpperCase()}`;

                return (
                  <div
                    key={tx.id}
                    style={{
                      padding: "0.9rem 1rem",
                      borderRadius: "0.75rem",
                      background: "var(--hover)",
                      border: "1px solid var(--line)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.75rem",
                      transition: "background 0.15s ease",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
                      <div
                        style={{
                          width: "2.4rem",
                          height: "2.4rem",
                          borderRadius: "0.5rem",
                          background: isCredit ? "rgba(16, 185, 129, 0.12)" : "rgba(124, 58, 237, 0.12)",
                          color: isCredit ? "#10b981" : "#7c3aed",
                          display: "grid",
                          placeItems: "center",
                          flexShrink: 0,
                        }}
                      >
                        <ScanFace size={18} />
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>{title}</div>
                        <div style={{ fontSize: "0.72rem", color: "var(--muted)", marginTop: "0.1rem" }}>
                          <span style={{ fontFamily: "monospace" }}>{refCode}</span> •{" "}
                          {new Date(tx.created_at).toLocaleString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                      </div>
                    </div>

                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontWeight: 800, fontSize: "0.98rem", color: isCredit ? "#10b981" : "#0f172a" }}>
                        {isCredit ? "+" : "-"}₹{tx.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div style={{ fontSize: "0.72rem", color: tx.biometric_verified ? "#10b981" : "var(--muted)", fontWeight: 600, display: "flex", alignItems: "center", gap: "0.25rem", justifyContent: "flex-end", marginTop: "0.1rem" }}>
                        <span style={{ width: "5px", height: "5px", borderRadius: "50%", background: tx.biometric_verified ? "#10b981" : "#94a3b8" }} />
                        <span>{tx.biometric_verified ? "Biometric" : dir.toUpperCase()}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Digital Biometric ID Overview Card */}
        <div className="fintech-card" style={{ padding: "1.5rem", display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
              BIOMETRIC IDENTITY CREDENTIAL
            </span>
            <span
              style={{
                fontSize: "0.7rem",
                fontWeight: 700,
                padding: "2px 8px",
                borderRadius: "9999px",
                background: isBioActive ? "rgba(16, 185, 129, 0.15)" : "rgba(245, 158, 11, 0.15)",
                color: isBioActive ? "#10b981" : "#f59e0b",
              }}
            >
              {bioCanonical}
            </span>
          </div>

          <div
            style={{
              background: "linear-gradient(135deg, #1e1b4b 0%, #312e81 100%)",
              borderRadius: "0.875rem",
              padding: "1.25rem",
              color: "#ffffff",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div style={{ position: "absolute", right: "-10px", bottom: "-10px", opacity: 0.1, pointerEvents: "none" }}>
              <ScanFace size={100} />
            </div>
            <div style={{ fontSize: "0.7rem", color: "#a5b4fc", textTransform: "uppercase", letterSpacing: "0.06em" }}>
              FacePay Biometric Card
            </div>
            <div style={{ fontSize: "1.1rem", fontWeight: 800, margin: "0.4rem 0 0.8rem", fontFamily: "monospace" }}>
              {bio?.masked_id || "NOT-ENROLLED"}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", fontSize: "0.75rem" }}>
              <div>
                <div style={{ color: "#94a3b8", fontSize: "0.68rem" }}>CARDHOLDER</div>
                <div style={{ fontWeight: 700, color: "#f8fafc" }}>{me?.name || "Customer"}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ color: "#94a3b8", fontSize: "0.68rem" }}>SECURITY</div>
                <div style={{ fontWeight: 700, color: "#34d399" }}>AES-256 GCM</div>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem", fontSize: "0.82rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
              <span style={{ color: "var(--muted)" }}>Liveness Detection</span>
              <span style={{ fontWeight: 600, color: "#10b981" }}>MiniFASNet V2+V1SE</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
              <span style={{ color: "var(--muted)" }}>Feature Dimension</span>
              <span style={{ fontWeight: 600, fontFamily: "monospace" }}>512-d ArcFace</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--muted)" }}>Retail Checkout</span>
              <span style={{ fontWeight: 700, color: paymentEligible ? "#10b981" : "#f59e0b" }}>
                {paymentEligible ? "● Active" : "○ Verification Pending"}
              </span>
            </div>
          </div>

          <Link
            href="/user/biometric-id"
            className="btn"
            style={{
              width: "100%",
              padding: "0.65rem",
              background: "#7c3aed",
              color: "#ffffff",
              borderRadius: "0.5rem",
              fontWeight: 700,
              fontSize: "0.85rem",
              textAlign: "center",
              textDecoration: "none",
              boxShadow: "0 2px 6px rgba(124, 58, 237, 0.25)",
            }}
          >
            Manage Biometric ID Credentials
          </Link>
        </div>
      </div>
    </div>
  );
}
