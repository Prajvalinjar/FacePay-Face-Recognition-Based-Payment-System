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
    refetchInterval: 10000,
    staleTime: 0,
  });

  const historyQuery = useQuery({
    queryKey: ["walletHistory", me?.id],
    queryFn: () => api.walletHistory(),
    refetchInterval: 10000,
    staleTime: 0,
  });

  const bioQuery = useQuery({
    queryKey: ["biometricStatus", me?.id],
    queryFn: () => api.biometricStatus(),
    refetchInterval: 5000,
    refetchOnWindowFocus: true,
    staleTime: 0,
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
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      {/* Top Banner */}
      <div
        className="hero-banner"
        style={{
          background: "linear-gradient(135deg, #09090b 0%, #18181b 60%, #27272a 100%)",
          borderRadius: "1.25rem",
          padding: "1.75rem 2rem",
          color: "#ffffff",
          border: "1px solid rgba(255, 255, 255, 0.12)",
          boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.4)",
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", marginBottom: "0.45rem", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.08em", color: "#a1a1aa", textTransform: "uppercase" }}>
              WELCOME BACK
            </span>
            <span
              style={{
                fontSize: "0.7rem",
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
                fontSize: "0.7rem",
                fontWeight: 700,
                padding: "0.2rem 0.6rem",
                borderRadius: "9999px",
                background: paymentEligible ? "rgba(16, 185, 129, 0.12)" : "rgba(148, 163, 184, 0.16)",
                color: paymentEligible ? "#34d399" : "#cbd5e1",
                border: paymentEligible ? "1px solid rgba(16, 185, 129, 0.3)" : "1px solid rgba(148, 163, 184, 0.3)",
              }}
            >
              {paymentEligible ? "FACEPAY CHECKOUT READY" : "CHECKOUT NOT ACTIVE"}
            </span>
            {paymentEligible && (
              <Link
                href="/user/biometric-id"
                style={{
                  fontSize: "0.7rem",
                  fontWeight: 700,
                  padding: "0.2rem 0.6rem",
                  borderRadius: "9999px",
                  textDecoration: "none",
                  background: (bio?.express_checkout_enabled ?? me?.express_checkout_enabled ?? true)
                    ? "rgba(59, 130, 246, 0.16)"
                    : "rgba(148, 163, 184, 0.14)",
                  color: (bio?.express_checkout_enabled ?? me?.express_checkout_enabled ?? true) ? "#60a5fa" : "#cbd5e1",
                  border: (bio?.express_checkout_enabled ?? me?.express_checkout_enabled ?? true)
                    ? "1px solid rgba(96, 165, 250, 0.35)"
                    : "1px solid rgba(148, 163, 184, 0.25)",
                }}
              >
                {(bio?.express_checkout_enabled ?? me?.express_checkout_enabled ?? true)
                  ? "FACEPAY EXPRESS ACTIVE"
                  : "ENABLE FACEPAY EXPRESS"}
              </Link>
            )}
          </div>

          <h1 style={{ fontSize: "clamp(1.35rem, 3vw, 2rem)", fontWeight: 800, margin: "0 0 0.35rem", letterSpacing: "-0.01em" }}>
            {me?.name || "Customer Account"}
          </h1>
          <div style={{ fontSize: "0.78rem", color: "#94a3b8", fontFamily: "monospace", wordBreak: "break-all" }}>
            Account ID: {me?.id || "—"}
          </div>
        </div>

        {/* Right Linked Biometric ID Card */}
        <div
          style={{
            background: "rgba(39, 39, 42, 0.7)",
            border: "1px solid rgba(255, 255, 255, 0.1)",
            borderRadius: "0.75rem",
            padding: "0.9rem 1.25rem",
            display: "flex",
            alignItems: "center",
            gap: "0.85rem",
            flexWrap: "wrap",
          }}
        >
          <div
            style={{
              width: "2.5rem",
              height: "2.5rem",
              borderRadius: "0.6rem",
              background: "rgba(124, 58, 237, 0.2)",
              color: "#a78bfa",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <ShieldCheck size={22} />
          </div>
          <div>
            <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#a1a1aa", letterSpacing: "0.05em", textTransform: "uppercase" }}>
              LINKED FACEPAY ID
            </div>
            <div style={{ fontSize: "1rem", fontWeight: 700, fontFamily: "monospace", color: "#f4f4f5", marginTop: "0.15rem" }}>
              {bioQuery.isLoading ? "LOADING..." : bio?.masked_id || "NOT ASSIGNED"}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.75rem", color: bioDotColor, marginTop: "0.15rem" }}>
              <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: bioDotColor, display: "inline-block" }} />
              <span>{bioLabel}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Live Backend Enrollment & Checkout Eligibility Banner */}
      {!bioQuery.isLoading && bioCanonical !== "NOT_ENROLLED" && (
        <div
          data-testid="overview-biometric-policy-banner"
          data-canonical-status={bioCanonical}
          className="card"
          style={{
            padding: "1.05rem 1.25rem",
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
            gap: "0.75rem",
          }}
        >
          <div style={{ display: "grid", gap: "0.25rem", maxWidth: "740px" }}>
            <strong style={{ fontSize: "0.95rem" }}>
              {bioCanonical === "ACTIVE"
                ? "Face Enrollment Successful"
                : bioCanonical === "PENDING_REVIEW"
                  ? "Enrollment successful — Verification pending"
                  : bioCanonical === "RE_ENROLLMENT_REQUIRED"
                    ? "Re-enrollment required"
                    : bioCanonical === "REVOKED"
                      ? "Enrollment revoked"
                      : bioCanonical === "REJECTED"
                        ? "Enrollment rejected"
                        : bioLabel}
            </strong>
            <span style={{ fontSize: "0.83rem", lineHeight: 1.5 }}>
              {bioCanonical === "ACTIVE"
                ? paymentEligible
                  ? `Linked biometric identity ${bio?.masked_id || ""} is active. Biometric retail checkout is authorized alongside standard wallet features.`
                  : `Face Enrollment Successful. Linked biometric template ${bio?.masked_id || ""} is Active and AES-256-GCM encrypted. Retail biometric wallet debits remain separately protected until administrator authorization; standard wallet top-ups, transfers, and ledger history are available.`
                : bioCanonical === "PENDING_REVIEW"
                  ? "Face enrollment submitted successfully. Remote mobile/browser captures require administrator approval (confirming identity proofing, MiniFASNet anti-spoofing, and duplicate check) before merchant payments are unlocked. Wallet top-ups, transfers, and ledger history remain available."
                  : bio?.review_reason ||
                    "Your wallet balance and transaction history remain intact. Please complete a fresh live capture to activate FacePay merchant checkout."}
            </span>
          </div>
          <Link
            href={bioCanonical === "PENDING_REVIEW" || bioCanonical === "ACTIVE" ? "/user/biometric-id" : "/user/enroll"}
            style={{
              padding: "0.55rem 0.95rem",
              borderRadius: "0.55rem",
              background: "#ffffff",
              color: "#0f172a",
              border: "1px solid rgba(15, 23, 42, 0.15)",
              fontWeight: 700,
              fontSize: "0.82rem",
              textDecoration: "none",
              whiteSpace: "nowrap",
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

      {/* 4 Stat Cards */}
      <div className="grid-4">
        <div className="card" style={{ padding: "1.25rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "var(--muted)", fontSize: "0.82rem", marginBottom: "0.5rem" }}>
            <span>Available Balance</span>
            <CreditCard size={18} style={{ color: "#7c3aed" }} />
          </div>
          {walletQuery.isLoading ? (
            <Loading label="Loading balance…" />
          ) : walletQuery.isError ? (
            <Failure error={walletQuery.error} retry={() => walletQuery.refetch()} />
          ) : (
            <div data-testid="overview-wallet-balance" style={{ fontSize: "clamp(1.25rem, 3vw, 1.65rem)", fontWeight: 800, color: "var(--text)" }}>
              ₹{wallet!.balance_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          )}
          <div style={{ fontSize: "0.75rem", color: "#10b981", display: "flex", alignItems: "center", gap: "0.3rem", marginTop: "0.5rem" }}>
            <TrendingUp size={14} />
            <span>Live Double-Entry Ledger</span>
          </div>
        </div>

        <div className="card" style={{ padding: "1.25rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "var(--muted)", fontSize: "0.82rem", marginBottom: "0.5rem" }}>
            <span>Total Spending</span>
            <ArrowRight size={18} style={{ color: "#f59e0b" }} />
          </div>
          {historyQuery.isLoading ? (
            <Loading label="Loading…" />
          ) : historyQuery.isError ? (
            <Failure error={historyQuery.error} retry={() => historyQuery.refetch()} />
          ) : (
            <div data-testid="overview-total-spending" style={{ fontSize: "clamp(1.25rem, 3vw, 1.65rem)", fontWeight: 800, color: "var(--text)" }}>
              ₹{totalSpent.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          )}
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.5rem" }}>
            Across {debitTransactions.length} completed debit{debitTransactions.length === 1 ? "" : "s"}
          </div>
        </div>

        <div className="card" style={{ padding: "1.25rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "var(--muted)", fontSize: "0.82rem", marginBottom: "0.5rem" }}>
            <span>Biometric Identity</span>
            {bioCanonical === "REJECTED" || bioCanonical === "SUSPENDED" ? (
              <AlertTriangle size={18} style={{ color: "#ef4444" }} />
            ) : bioCanonical === "ACTIVE" ? (
              <CheckCircle2 size={18} style={{ color: "#10b981" }} />
            ) : (
              <Clock size={18} style={{ color: "#d97706" }} />
            )}
          </div>
          {bioQuery.isLoading ? (
            <Loading label="Checking…" />
          ) : bioQuery.isError ? (
            <Failure error={bioQuery.error} retry={() => bioQuery.refetch()} />
          ) : (
            <div
              data-testid="overview-biometric-status"
              style={{
                fontSize: "clamp(1rem, 2.2vw, 1.25rem)",
                fontWeight: 800,
                color: isBioActive ? "#10b981" : bioCanonical === "REJECTED" || bioCanonical === "SUSPENDED" ? "#dc2626" : "#d97706",
              }}
            >
              {bioLabel}
            </div>
          )}
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.5rem" }}>
            {bioCanonical.replace(/_/g, " ")} · AES-256-GCM Vault
          </div>
        </div>

        <div className="card" style={{ padding: "1.25rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "var(--muted)", fontSize: "0.82rem", marginBottom: "0.5rem" }}>
            <span>Total Transactions</span>
            <History size={18} style={{ color: "#3b82f6" }} />
          </div>
          <div style={{ fontSize: "clamp(1.25rem, 3vw, 1.65rem)", fontWeight: 800, color: "var(--text)" }}>
            {historyQuery.isLoading ? "…" : totalTransactions}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#10b981", marginTop: "0.5rem" }}>
            MiniFASNet PAD Protected
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="card" style={{ padding: "1.35rem" }}>
        <h3 style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.06em", margin: "0 0 1rem" }}>
          QUICK ACTIONS
        </h3>
        <div className="grid-4">
          <Link
            href="/user/enroll"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.5rem",
              padding: "0.85rem",
              borderRadius: "0.6rem",
              background: "#7c3aed",
              color: "#ffffff",
              fontWeight: 700,
              fontSize: "0.88rem",
              textDecoration: "none",
              boxShadow: "0 4px 10px rgba(124, 58, 237, 0.3)",
            }}
          >
            <ScanFace size={18} />
            {enrollActionLabel}
          </Link>

          <Link
            href="/user/wallet?topup=1"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.5rem",
              padding: "0.85rem",
              borderRadius: "0.6rem",
              background: "var(--panel-subtle, #f1f5f9)",
              color: "var(--text)",
              fontWeight: 600,
              fontSize: "0.9rem",
              textDecoration: "none",
              border: "1px solid var(--line, #e2e8f0)",
            }}
          >
            <PlusCircle size={18} style={{ color: "#7c3aed" }} />
            Wallet &amp; Add Money
          </Link>

          <Link
            href="/user/send-money"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.5rem",
              padding: "0.85rem",
              borderRadius: "0.6rem",
              background: "var(--panel-subtle, #f1f5f9)",
              color: "var(--text)",
              fontWeight: 600,
              fontSize: "0.9rem",
              textDecoration: "none",
              border: "1px solid var(--line, #e2e8f0)",
            }}
          >
            <Send size={18} style={{ color: "#3b82f6" }} />
            Send Money
          </Link>

          <Link
            href="/user/biometric-id"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.5rem",
              padding: "0.85rem",
              borderRadius: "0.6rem",
              background: "var(--panel-subtle, #f1f5f9)",
              color: "var(--text)",
              fontWeight: 600,
              fontSize: "0.9rem",
              textDecoration: "none",
              border: "1px solid var(--line, #e2e8f0)",
            }}
          >
            <ShieldCheck size={18} style={{ color: "#10b981" }} />
            View Biometric ID
          </Link>
        </div>
      </div>

      {/* Recent Transactions */}
      <div className="card" style={{ padding: "1.75rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", flexWrap: "wrap", gap: "0.5rem" }}>
          <div>
            <h3 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0 0 0.25rem" }}>Recent Transactions</h3>
            <p style={{ fontSize: "0.8rem", color: "var(--muted)", margin: 0 }}>
              Real-time ledger updates &amp; biometric authorization records
            </p>
          </div>
          <Link
            href="/user/transactions"
            style={{ fontSize: "0.85rem", fontWeight: 600, color: "#7c3aed", textDecoration: "none" }}
          >
            View All &gt;
          </Link>
        </div>

        {historyQuery.isLoading ? (
          <Loading label="Loading ledger records…" />
        ) : historyQuery.isError ? (
          <Failure error={historyQuery.error} retry={() => historyQuery.refetch()} />
        ) : recentTxs.length === 0 ? (
          <div style={{ padding: "2rem", textAlign: "center", color: "var(--muted)" }}>
            No transactions recorded yet. Add demo funds in Wallet &amp; Ledger or complete a store FacePay checkout.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {recentTxs.map((tx) => {
              const dir = tx.direction ?? tx.entries?.[0]?.entry_type ?? "debit";
              const isCredit = dir === "credit";
              const title = tx.counterparty || tx.display_description || tx.description;
              const refCode = tx.reference || `TXN-${tx.id.slice(0, 8).toUpperCase()}`;
              const subLabel = tx.biometric_verified
                ? "Biometric Verified"
                : tx.transaction_type === "topup"
                  ? "Demo Top-Up"
                  : tx.transaction_type === "transfer"
                    ? "P2P Ledger Transfer"
                    : tx.status.toUpperCase();

              return (
                <div
                  key={tx.id}
                  style={{
                    padding: "1rem 1.25rem",
                    borderRadius: "0.75rem",
                    background: "var(--panel-subtle, #f8fafc)",
                    border: "1px solid var(--line, #f1f5f9)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.75rem",
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
                    <div
                      style={{
                        width: "2.5rem",
                        height: "2.5rem",
                        borderRadius: "0.5rem",
                        background: isCredit ? "rgba(22, 163, 74, 0.1)" : "rgba(124, 58, 237, 0.1)",
                        color: isCredit ? "#16a34a" : "#7c3aed",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <ScanFace size={20} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                        {title}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.15rem" }}>
                        {tx.display_description && tx.display_description !== title ? `${tx.display_description} • ` : ""}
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
                    <div style={{ fontWeight: 800, fontSize: "1.05rem", color: isCredit ? "#16a34a" : "#dc2626" }}>
                      {isCredit ? "+" : "-"}₹{tx.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div style={{ fontSize: "0.75rem", color: tx.biometric_verified ? "#16a34a" : "var(--muted)", fontWeight: 600, display: "flex", alignItems: "center", gap: "0.3rem", justifyContent: "flex-end", marginTop: "0.15rem" }}>
                      <span style={{ width: "5px", height: "5px", borderRadius: "50%", background: tx.biometric_verified ? "#16a34a" : "#94a3b8" }} />
                      <span>{dir.toUpperCase()} · {subLabel}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
