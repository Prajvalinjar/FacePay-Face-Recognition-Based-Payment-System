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
  Layers3,
  LogIn,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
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
  const router = useRouter();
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
          if (payload.event_type === "PAYMENT_SUCCEEDED") {
            void cache.invalidateQueries({ queryKey: ["wallet"] });
            void cache.invalidateQueries({ queryKey: ["walletHistory"] });
            void cache.invalidateQueries({ queryKey: ["merchantTransactions"] });
            void cache.invalidateQueries({ queryKey: ["merchantAnalytics"] });
            void cache.invalidateQueries({ queryKey: ["adminOverview"] });
            void cache.invalidateQueries({ queryKey: ["adminTransactions"] });
          } else if (payload.event_type === "WALLET_UPDATED") {
            void cache.invalidateQueries({ queryKey: ["wallet"] });
            void cache.invalidateQueries({ queryKey: ["walletHistory"] });
          } else if (payload.event_type === "APPOINTMENT_UPDATED") {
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
  }, [me, cache, router]);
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
        <div style={{ margin: "10px 12px 14px", padding: "10px 12px", background: "rgba(255, 255, 255, 0.05)", borderRadius: "10px", border: "1px solid rgba(255, 255, 255, 0.08)", fontSize: "0.78rem" }}>
          {role === "user" ? (
            <div>
              <div style={{ color: "#94a3b8", fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: "0.04em", display: "flex", justifyContent: "space-between" }}>
                <span>Available Balance</span>
                <span style={{ color: "#a78bfa", fontWeight: 700 }}>INR</span>
              </div>
              <div style={{ fontSize: "1.05rem", fontWeight: 700, color: "#f8fafc", margin: "2px 0 4px" }}>
                ₹10,00,250.00
              </div>
              <div style={{ fontSize: "0.7rem", color: "#cbd5e1", display: "flex", justifyContent: "space-between" }}>
                <span>Palm / Face ID</span>
                <span style={{ fontFamily: "monospace", color: "#a78bfa" }}>••••EC5F</span>
              </div>
            </div>
          ) : role === "store" ? (
            <div>
              <div style={{ color: "#94a3b8", fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: "0.04em", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>Store Terminal</span>
                <span style={{ color: "#10b981", fontWeight: 700, fontSize: "0.68rem" }}>• ONLINE</span>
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
                ID: PP-AGT-4401 • L2 CERTIFIED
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
                          : i.badge === "PAY"
                          ? "nav-badge-pay"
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
            {(me?.name || "Demo Admin")
              .split(" ")
              .slice(0, 2)
              .map((x) => x[0])
              .join("")}
          </div>
          <div>
            <strong>{me?.name || "Demo workspace"}</strong>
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

            {/* Role Header Telemetry Indicator */}
            <div style={{ marginLeft: "1.25rem", display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.75rem", fontWeight: 600 }}>
              {role === "admin" && (
                <span style={{ color: "#818cf8" }}>((•)) SUPER ADMIN COMMAND CENTER • 342 TERMINAL NODES LIVE</span>
              )}
              {role === "store" && (
                <span style={{ color: "#10b981" }}>((•)) TERMINAL #001 ACTIVE (850nm NIR READY)</span>
              )}
              {role === "agent" && (
                <span style={{ color: "#60a5fa" }}>((•)) PORTABLE SCANNER #AGT-04 ONLINE (BATTERY 94%)</span>
              )}
            </div>
          </div>
          <div className="tools">
            {role === "store" && (
              <Link
                href="/store/payments"
                className="btn sm"
                style={{
                  padding: "5px 12px",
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
                + New Payment Request
              </Link>
            )}
            {role === "user" && (
              <>
                <Link
                  href="/user/wallet"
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
                  href="/user/scan-pay"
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
                  Scan & Pay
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
              className="btn outline"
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
          {error && <Failure error={error} />} {children}
        </main>
      </div>

      {/* Floating Demo Environment Badge */}
      <div className="demo-env-floating-pill">
        <span className="pulse-dot" />
        <span>DEMO ENV (Academic Prototype v3.0 - ACID Verified)</span>
      </div>
    </div>
  );
}
