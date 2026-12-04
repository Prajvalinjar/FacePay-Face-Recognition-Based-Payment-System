"use client";
import type { Person, Role } from "@/types";

export function SidebarContextCard({
  role,
  me,
  mock,
  sidebarWallet,
  sidebarBio,
}: {
  role: Role;
  me: Person | null;
  mock: boolean;
  sidebarWallet?: {
    isLoading: boolean;
    isError: boolean;
    data?: { balance_rupees: number };
  };
  sidebarBio?: {
    data?: { canonical_status?: string | null };
  };
}) {
  const bioCanonical =
    sidebarBio?.data?.canonical_status ||
    me?.biometric_canonical_status ||
    "NOT_ENROLLED";

  const bioShortTag =
    bioCanonical === "ACTIVE"
      ? "ACTIVE"
      : bioCanonical === "PENDING_REVIEW"
        ? "REVIEW"
        : bioCanonical === "REJECTED"
          ? "ATTENTION"
          : bioCanonical === "ENROLLMENT_IN_PROGRESS"
            ? "IN PROGRESS"
            : bioCanonical === "SUSPENDED"
              ? "SUSPENDED"
              : bioCanonical === "RE_ENROLLMENT_REQUIRED"
                ? "UPDATE"
                : "ENROLL";

  const bioShortColor =
    bioCanonical === "ACTIVE"
      ? "#10b981"
      : bioCanonical === "REJECTED" || bioCanonical === "SUSPENDED"
        ? "#f87171"
        : "#a78bfa";

  return (
    <div className="sidebar-context-card" role="region" aria-label="Portal context summary">
      {role === "user" ? (
        <div>
          <div className="context-kicker">
            <span>Available Balance</span>
            <span className="context-badge-accent">INR</span>
          </div>
          <div data-testid="sidebar-wallet-balance" className="context-balance-value">
            {mock
              ? "₹0.00"
              : sidebarWallet?.isLoading
                ? "Loading…"
                : sidebarWallet?.isError
                  ? "Unavailable"
                  : `₹${(sidebarWallet?.data?.balance_rupees ?? 0).toLocaleString("en-IN", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}`}
          </div>
          <div className="context-subtext">
            <span>FacePay ID</span>
            <span
              style={{
                fontFamily: "ui-monospace, monospace",
                color: bioShortColor,
                fontWeight: 700,
              }}
            >
              {bioShortTag}
            </span>
          </div>
        </div>
      ) : role === "store" ? (
        <div>
          <div className="context-kicker">
            <span>Store Terminal</span>
            <span className="context-online-indicator">
              <span className="pulse-dot-sm" />
              ONLINE
            </span>
          </div>
          <div className="context-title" title={me?.workspace || me?.name || "Merchant Store"}>
            {me?.workspace || me?.name || "Merchant Store"}
          </div>
          <div className="context-mono-id">
            AUTHORIZED MERCHANT POS
          </div>
        </div>
      ) : role === "agent" ? (
        <div>
          <div className="context-kicker">
            <span>Agent Credentials</span>
          </div>
          <div className="context-title" title={me?.name || "Vikram Patel"}>
            {me?.name || "Vikram Patel"}
          </div>
          <div className="context-mono-id" style={{ color: "#93c5fd" }}>
            ID: FP-AGT-4401 • L2 CERTIFIED
          </div>
        </div>
      ) : (
        <div>
          <div className="context-kicker">
            <span>Security Clearance</span>
          </div>
          <div className="context-title" title={me?.name || "Priya Nair"}>
            {me?.name || "Priya Nair"}
          </div>
          <div className="context-mono-id" style={{ color: "#c084fc" }}>
            ROLE: SUPER_ADMIN (LEVEL 5)
          </div>
        </div>
      )}
    </div>
  );
}
