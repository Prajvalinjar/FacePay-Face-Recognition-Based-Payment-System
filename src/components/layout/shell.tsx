"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  PanelLeft,
  ChevronRight,
  Menu,
  X,
  Moon,
  Sun,
  LogOut,
  LogIn,
} from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Brand, Simulated, Failure } from "@/components/ui/common";
import { Button } from "@/components/ui/button";
import { roleTitles } from "@/lib/config";
import { nav } from "./navigation";
import { api } from "@/lib/api/client";
import type { Person, Role } from "@/types";

export function Shell({
  role,
  section,
  me,
  mock,
  children,
}: {
  role: Role;
  section: string;
  me: Person | null;
  mock: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const [dark, setDark] = useState(false);
  const [error, setError] = useState("");
  const toggle = useRef<HTMLButtonElement>(null);
  const cache = useQueryClient();
  const router = useRouter();

  const isCustomer = role === "user" && Boolean(me) && !mock;

  const sidebarWallet = useQuery({
    queryKey: ["wallet", me?.id],
    queryFn: () => api.wallet(),
    enabled: isCustomer,
    refetchInterval: 10000,
    staleTime: 0,
  });

  const sidebarBio = useQuery({
    queryKey: ["biometricStatus", me?.id],
    queryFn: () => api.biometricStatus(),
    enabled: isCustomer,
    staleTime: 0,
  });

  const pendingApprovals = useQuery({
    queryKey: ["pendingApprovals", me?.id],
    queryFn: async () => {
      try {
        return await api.pendingApprovals();
      } catch {
        return [];
      }
    },
    enabled: isCustomer,
    refetchInterval: 4000,
    staleTime: 0,
  });

  const [approvalNotice, setApprovalNotice] = useState<string>("");

  const customerApprovalMutation = useMutation({
    mutationFn: async (input: {
      item: import("@/types").PendingPaymentApproval;
      confirmed: boolean;
      idempotencyKey: string;
    }) =>
      api.authorizePayment(
        input.item.session_id,
        input.confirmed,
        undefined,
        input.item.capture_auth_token,
        {
          expected_amount_paise: input.item.amount_paise,
          expected_merchant_id: input.item.merchant_user_id,
          expected_store_id: input.item.store_id,
          idempotency_key: input.idempotencyKey,
        },
      ),
    onSuccess: (res, vars) => {
      void cache.invalidateQueries({ queryKey: ["pendingApprovals"] });
      void cache.invalidateQueries({ queryKey: ["wallet"] });
      void cache.invalidateQueries({ queryKey: ["walletHistory"] });
      if (vars.confirmed && res.status === "SUCCEEDED") {
        setApprovalNotice(
          `Approved ₹${res.amount_rupees.toFixed(2)} payment (${res.receipt?.receipt_number || res.id}).`,
        );
      } else if (!vars.confirmed) {
        setApprovalNotice("Payment request declined. Zero debit occurred.");
      } else if (res.failure_reason) {
        setApprovalNotice(res.failure_reason);
      }
    },
    onError: (err: unknown) => {
      setError(err instanceof Error ? err.message : "Could not process approval.");
      void cache.invalidateQueries({ queryKey: ["pendingApprovals"] });
    },
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    if (open) document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!me) return;
    const expire = () => {
      cache.clear();
      router.replace("/login?expired=1");
      router.refresh();
    };
    const check = () => {
      if (document.visibilityState === "visible")
        void api.session().catch(() => {});
    };
    const timer = window.setInterval(check, 60000);
    window.addEventListener("facepay:expired", expire);
    window.addEventListener("focus", check);

    // Real-Time Server-Sent Events (SSE) Listener for Atomic Ledger Synchronization
    let es: EventSource | null = null;
    try {
      es = new EventSource("/api/events");
      es.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          const evType = payload.type || payload.event_type;
          const evData = payload.data || {};
          const relevantCustomer =
            !me?.id ||
            evData.customer_id === me.id ||
            evData.user_id === me.id ||
            role !== "user";

          if (evType === "PAYMENT_APPROVAL_REQUESTED") {
            if (relevantCustomer) {
              void cache.invalidateQueries({ queryKey: ["pendingApprovals"] });
            }
          } else if (evType === "PAYMENT_SUCCEEDED" || evType === "PAYMENT_REFUNDED" || evType === "PAYMENT_CANCELLED") {
            if (relevantCustomer) {
              void cache.invalidateQueries({ queryKey: ["wallet"] });
              void cache.invalidateQueries({ queryKey: ["walletHistory"] });
              void cache.invalidateQueries({ queryKey: ["pendingApprovals"] });
            }
            void cache.invalidateQueries({ queryKey: ["merchantTransactions"] });
            void cache.invalidateQueries({ queryKey: ["merchantAnalytics"] });
            void cache.invalidateQueries({ queryKey: ["adminOverview"] });
            void cache.invalidateQueries({ queryKey: ["adminTransactions"] });
          } else if (evType === "WALLET_UPDATED") {
            if (relevantCustomer) {
              void cache.invalidateQueries({ queryKey: ["wallet"] });
              void cache.invalidateQueries({ queryKey: ["walletHistory"] });
            }
          } else if (evType === "APPOINTMENT_UPDATED") {
            void cache.invalidateQueries({ queryKey: ["myAppointments"] });
            void cache.invalidateQueries({ queryKey: ["agentAssignments"] });
            void cache.invalidateQueries({ queryKey: ["agentOverview"] });
          }
        } catch {}
      };
    } catch {}

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("facepay:expired", expire);
      window.removeEventListener("focus", check);
      if (es) es.close();
    };
  }, [me, role, cache, router]);

  const groups = nav[role];
  const current =
    groups.flatMap((g) => g.items).find((i) => i.slug === section)?.label ||
    "Overview";

  function theme() {
    const on = document.documentElement.dataset.theme !== "dark";
    document.documentElement.dataset.theme = on ? "dark" : "light";
    setDark(on);
    try {
      localStorage.setItem("facepay-theme", on ? "dark" : "light");
    } catch {}
  }

  async function logout() {
    try {
      await api.logout();
      cache.clear();
      router.replace("/login");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const bioCanonical =
    sidebarBio.data?.canonical_status ||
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
    <div
      className={
        "shell" + (compact ? " compact" : "") + (open ? " drawer-open" : "")
      }
      data-role={role}
    >
      {open && (
        <button
          aria-label="Close navigation"
          className="scrim"
          onClick={() => setOpen(false)}
        />
      )}
      <aside className="sidebar" id="workspace-navigation">
        <Link
          href={me ? "/" + role + "/dashboard" : "/"}
          className="brand-link"
        >
          <Brand />
        </Link>
        <button
          className="mobile-close"
          aria-label="Close navigation"
          onClick={() => {
            setOpen(false);
            toggle.current?.focus();
          }}
        >
          <X />
        </button>

        {/* Role-Specific Credential & Status Card */}
        <div
          style={{
            margin: "10px 12px 14px",
            padding: "10px 12px",
            background: "rgba(255, 255, 255, 0.05)",
            borderRadius: "10px",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            fontSize: "0.78rem",
          }}
        >
          {role === "user" ? (
            <div>
              <div
                style={{
                  color: "#94a3b8",
                  fontSize: "0.7rem",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <span>Available Balance</span>
                <span style={{ color: "#a78bfa", fontWeight: 700 }}>INR</span>
              </div>
              <div
                data-testid="sidebar-wallet-balance"
                style={{
                  fontSize: "1.05rem",
                  fontWeight: 700,
                  color: sidebarWallet.isError ? "#fca5a5" : "#f8fafc",
                  margin: "2px 0 4px",
                }}
              >
                {mock
                  ? "₹0.00"
                  : sidebarWallet.isLoading
                    ? "Loading…"
                    : sidebarWallet.isError
                      ? "Unavailable"
                      : `₹${sidebarWallet.data!.balance_rupees.toLocaleString("en-IN", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}`}
              </div>
              <div
                style={{
                  fontSize: "0.7rem",
                  color: "#cbd5e1",
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <span>FacePay ID</span>
                <span style={{ fontFamily: "monospace", color: bioShortColor, fontWeight: 700 }}>
                  {bioShortTag}
                </span>
              </div>
            </div>
          ) : role === "store" ? (
            <div>
              <div
                style={{
                  color: "#94a3b8",
                  fontSize: "0.7rem",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span>Store Terminal</span>
                <span style={{ color: "#10b981", fontWeight: 700, fontSize: "0.68rem" }}>
                  • ONLINE
                </span>
              </div>
              <div style={{ fontSize: "0.92rem", fontWeight: 700, color: "#f8fafc", margin: "2px 0 2px" }}>
                D-Mart - Store 001
              </div>
              <div style={{ fontSize: "0.7rem", color: "#cbd5e1" }}>
                CODE: <span style={{ fontFamily: "monospace" }}>DMART-001</span>
              </div>
            </div>
          ) : role === "agent" ? (
            <div>
              <div style={{ color: "#94a3b8", fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                Agent Credentials
              </div>
              <div style={{ fontSize: "0.92rem", fontWeight: 700, color: "#f8fafc", margin: "2px 0 2px" }}>
                Vikram Patel
              </div>
              <div style={{ fontSize: "0.7rem", color: "#93c5fd" }}>
                ID: FP-AGT-4401 • L2 CERTIFIED
              </div>
            </div>
          ) : (
            <div>
              <div style={{ color: "#94a3b8", fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                Security Clearance
              </div>
              <div style={{ fontSize: "0.92rem", fontWeight: 700, color: "#f8fafc", margin: "2px 0 2px" }}>
                Priya Nair
              </div>
              <div style={{ fontSize: "0.7rem", color: "#c084fc" }}>
                ROLE: SUPER_ADMIN (LEVEL 5)
              </div>
            </div>
          )}
        </div>

        <nav aria-label="Workspace navigation">
          {groups.map((g) => (
            <div className="nav-group" key={g.title}>
              <h2>{g.title}</h2>
              {g.items.map((i) => (
                <Link
                  key={i.slug}
                  href={
                    !me && i.slug === "dashboard"
                      ? "/"
                      : "/" + role + "/" + i.slug
                  }
                  aria-current={section === i.slug ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  style={{ display: "flex", alignItems: "center", gap: "9px" }}
                >
                  <i.icon size={17} />
                  <span>{i.label}</span>
                  {i.badge && (
                    <span
                      className={
                        "nav-badge " +
                        (i.badge === "POS"
                          ? "nav-badge-pos"
                          : i.badge === "SCAN"
                            ? "nav-badge-scan"
                            : "nav-badge-radar")
                      }
                    >
                      {i.badge}
                    </span>
                  )}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-bottom">
          <div className="avatar">
            {(me?.name || "User")
              .split(" ")
              .slice(0, 2)
              .map((x) => x[0])
              .join("")}
          </div>
          <div>
            <strong>{me?.name || "Workspace"}</strong>
            <small>{me ? roleTitles[role] : "Read-only overview"}</small>
          </div>
          {me ? (
            <button aria-label="Sign out" onClick={logout}>
              <LogOut size={16} />
            </button>
          ) : (
            <Link href="/login" aria-label="Sign in">
              <LogIn size={16} />
            </Link>
          )}
        </div>
      </aside>
      <div className="content-area" inert={open}>
        <div className="topbar">
          <div className="bread">
            <button
              ref={toggle}
              className="mobile-trigger"
              aria-label="Open navigation"
              aria-expanded={open}
              aria-controls="workspace-navigation"
              onClick={() => setOpen(true)}
            >
              <Menu size={20} />
            </button>
            <button
              className="desktop-trigger"
              aria-label="Toggle sidebar"
              onClick={() => setCompact(!compact)}
            >
              <PanelLeft size={17} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>{current}</strong>

            <div className="topbar-telemetry">
              {role === "admin" && (
                <span style={{ color: "#818cf8" }}>((•)) SUPER ADMIN COMMAND CENTER • LIVE TELEMETRY</span>
              )}
              {role === "store" && (
                <span style={{ color: "#10b981" }}>((•)) TERMINAL #001 ACTIVE (FACEPAY POS READY)</span>
              )}
              {role === "agent" && (
                <span style={{ color: "#60a5fa" }}>((•)) PORTABLE STATION #AGT-04 ONLINE</span>
              )}
            </div>
          </div>
          <div className="tools">
            {role === "store" && (
              <Link
                href="/store/payments"
                className="btn sm"
                style={{
                  padding: "6px 12px",
                  fontSize: "0.8rem",
                  background: "#059669",
                  color: "#ffffff",
                  borderRadius: "6px",
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                + New Payment
              </Link>
            )}
            {role === "user" && (
              <>
                <Link
                  href="/user/wallet?topup=1"
                  className="btn outline"
                  style={{
                    padding: "5px 10px",
                    fontSize: "0.8rem",
                    borderRadius: "6px",
                    color: "#7c3aed",
                    borderColor: "rgba(124, 58, 237, 0.4)",
                  }}
                >
                  + Add Money
                </Link>
                <Link
                  href="/user/enroll"
                  className="btn sm"
                  style={{
                    padding: "5px 12px",
                    fontSize: "0.8rem",
                    background: "#7c3aed",
                    color: "#ffffff",
                    borderRadius: "6px",
                    fontWeight: 600,
                  }}
                >
                  {bioCanonical === "ACTIVE" ? "Manage Face" : "Enroll Face"}
                </Link>
              </>
            )}
            {mock && <Simulated />}
            <button
              className="theme-btn"
              aria-label="Toggle color theme"
              onClick={theme}
            >
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <Link
              href="/welcome"
              className="btn outline topbar-public-link"
              style={{
                padding: "5px 10px",
                fontSize: "0.8rem",
                borderRadius: "6px",
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
              }}
            >
              Public Site
            </Link>
            {!me && (
              <Button asChild size="sm" variant="outline">
                <Link href="/login">Sign in</Link>
              </Button>
            )}
          </div>
        </div>
        <main id="main" className="main">
          {error && <Failure error={error} />}
          {isCustomer && approvalNotice && (
            <div
              role="status"
              style={{
                marginBottom: "1rem",
                padding: "0.85rem 1rem",
                borderRadius: "0.75rem",
                background: "#ecfdf5",
                border: "1px solid #86efac",
                color: "#065f46",
                fontSize: "0.875rem",
                fontWeight: 600,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.75rem",
              }}
            >
              <span>{approvalNotice}</span>
              <button
                type="button"
                onClick={() => setApprovalNotice("")}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "#065f46",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Dismiss
              </button>
            </div>
          )}
          {isCustomer &&
            pendingApprovals.data &&
            pendingApprovals.data.length > 0 && (
              <section
                aria-label="Pending FacePay payment approvals"
                data-testid="customer-pending-approval-banner"
                style={{
                  marginBottom: "1.25rem",
                  padding: "1.1rem 1.25rem",
                  borderRadius: "0.9rem",
                  background: "linear-gradient(135deg, #eff6ff 0%, #f5f3ff 100%)",
                  border: "2px solid #7c3aed",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.85rem",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
                  <strong style={{ color: "#3b0764", fontSize: "0.95rem" }}>
                    FacePay Checkout Approval Required (Demo Wallet)
                  </strong>
                  <span style={{ fontSize: "0.72rem", fontWeight: 700, padding: "2px 8px", borderRadius: "999px", background: "#ede9fe", color: "#5b21b6" }}>
                    Simulated Wallet
                  </span>
                </div>
                {pendingApprovals.data.map((item) => (
                  <div
                    key={item.session_id}
                    style={{
                      background: "#ffffff",
                      border: "1px solid #ddd6fe",
                      borderRadius: "0.75rem",
                      padding: "0.95rem 1rem",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "0.85rem",
                    }}
                  >
                    <div style={{ display: "grid", gap: "0.2rem" }}>
                      <strong style={{ fontSize: "1rem", color: "#0f172a" }}>
                        Pay ₹{item.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })} to {item.store_name}
                      </strong>
                      <span style={{ fontSize: "0.78rem", color: "#475569", fontFamily: "monospace" }}>
                        Session: {item.session_id} · Store: {item.store_id} · Terminal: {item.device_id}
                      </span>
                      <span style={{ fontSize: "0.74rem", color: "#64748b" }}>
                        Expires: {new Date(item.token_expires_at || item.expires_at).toLocaleTimeString()}
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        disabled={customerApprovalMutation.isPending}
                        onClick={() =>
                          customerApprovalMutation.mutate({
                            item,
                            confirmed: true,
                            idempotencyKey: `CUST-APP-${item.session_id}-${crypto.randomUUID().slice(0, 8)}`,
                          })
                        }
                        style={{
                          padding: "0.6rem 1.05rem",
                          borderRadius: "0.55rem",
                          border: "none",
                          background: "#059669",
                          color: "#ffffff",
                          fontWeight: 700,
                          fontSize: "0.85rem",
                          cursor: "pointer",
                        }}
                      >
                        {customerApprovalMutation.isPending
                          ? "Authorizing…"
                          : `Approve & Pay ₹${item.amount_rupees.toFixed(2)}`}
                      </button>
                      <button
                        type="button"
                        disabled={customerApprovalMutation.isPending}
                        onClick={() =>
                          customerApprovalMutation.mutate({
                            item,
                            confirmed: false,
                            idempotencyKey: `CUST-DEC-${item.session_id}`,
                          })
                        }
                        style={{
                          padding: "0.6rem 0.95rem",
                          borderRadius: "0.55rem",
                          border: "1px solid #cbd5e1",
                          background: "#ffffff",
                          color: "#334155",
                          fontWeight: 700,
                          fontSize: "0.85rem",
                          cursor: "pointer",
                        }}
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </section>
            )}
          {children}
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav className="mobile-bottom-nav" aria-label="Mobile quick navigation">
          {groups
            .flatMap((g) => g.items)
            .slice(0, 4)
            .map((i) => (
              <Link
                key={`mob-${i.slug}`}
                href={!me && i.slug === "dashboard" ? "/" : "/" + role + "/" + i.slug}
                aria-current={section === i.slug ? "page" : undefined}
              >
                <i.icon size={18} />
                <span>{i.label.split(" ")[0]}</span>
              </Link>
            ))}
          <button
            type="button"
            aria-label="Open full navigation"
            onClick={() => setOpen(true)}
          >
            <Menu size={18} />
            <span>More</span>
          </button>
        </nav>
      </div>

      {/* Floating Demo Environment Badge */}
      <div className="demo-env-floating-pill">
        <span className="pulse-dot" />
        <span>DEMO ENV (Academic Prototype v3.1 - ACID Verified)</span>
      </div>
    </div>
  );
}
