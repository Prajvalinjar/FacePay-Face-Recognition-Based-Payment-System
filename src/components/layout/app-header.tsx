"use client";
import React from "react";
import Link from "next/link";
import { PanelLeft, ChevronRight, Menu, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Simulated } from "@/components/ui/common";
import { SoundboxTopbarPill } from "@/components/soundbox/SoundboxTopbarPill";
import type { Person, Role } from "@/types";

export interface AppHeaderProps {
  role: Role;
  currentLabel: string;
  open: boolean;
  compact: boolean;
  onToggleMobile: () => void;
  onToggleCompact: () => void;
  dark: boolean;
  onToggleTheme: () => void;
  mock: boolean;
  me: Person | null;
  bioCanonical?: string;
}

export const AppHeader = React.forwardRef<HTMLButtonElement, AppHeaderProps>(
  function AppHeader(
    {
      role,
      currentLabel,
      open,
      compact,
      onToggleMobile,
      onToggleCompact,
      dark,
      onToggleTheme,
      mock,
      me,
      bioCanonical,
    },
    ref,
  ) {
    const portalTitle =
      role === "user"
        ? "Customer Portal"
        : role === "store"
          ? "Store Owner Portal"
          : role === "admin"
            ? "Admin Console"
            : "Agent Station";

    return (
      <header className="topbar">
        <div className="bread">
          <button
            ref={ref}
            type="button"
            className="mobile-trigger"
            aria-label="Open navigation drawer"
            aria-expanded={open}
            aria-controls="workspace-navigation"
            onClick={onToggleMobile}
          >
            <Menu size={20} />
          </button>
          <button
            type="button"
            className="desktop-trigger"
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            onClick={onToggleCompact}
          >
            <PanelLeft size={17} />
          </button>

          <span className="topbar-portal-name">{portalTitle}</span>
          <ChevronRight size={13} className="bread-chevron" />
          <strong className="topbar-section-name">{currentLabel}</strong>

          <div className="topbar-telemetry">
            {role === "admin" && (
              <span style={{ color: "#818cf8" }}>
                ((•)) SUPER ADMIN COMMAND CENTER • LIVE TELEMETRY
              </span>
            )}
            {role === "store" && (
              <span
                style={{
                  color: "#34d399",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                }}
              >
                <span
                  style={{
                    width: "6px",
                    height: "6px",
                    borderRadius: "50%",
                    background: "#10b981",
                    display: "inline-block",
                  }}
                />
                STORE POS PORTAL • WEB BIOMETRIC CHECKOUT
              </span>
            )}
            {role === "user" && (
              <span
                style={{
                  color: "#a78bfa",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                }}
              >
                <span
                  style={{
                    width: "6px",
                    height: "6px",
                    borderRadius: "50%",
                    background: "#7c3aed",
                    display: "inline-block",
                  }}
                />
                BIOMETRIC LEDGER PROTECTED
              </span>
            )}
            {role === "agent" && (
              <span style={{ color: "#60a5fa" }}>
                ((•)) PORTABLE STATION #AGT-04 ONLINE
              </span>
            )}
          </div>
        </div>

        <div className="tools">
          {role === "store" && (
            <>
              <SoundboxTopbarPill />
              <Link
                href="/store/payments"
                className="btn sm"
                style={{
                  height: "36px",
                  padding: "0 14px",
                  fontSize: "0.82rem",
                  background: "#7c3aed",
                  color: "#ffffff",
                  borderRadius: "8px",
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  boxShadow: "0 2px 6px rgba(124, 58, 237, 0.3)",
                  whiteSpace: "nowrap",
                  boxSizing: "border-box",
                }}
              >
                + New Payment
              </Link>
            </>
          )}

          {role === "user" && (
            <>
              <Link
                href="/user/wallet?topup=1"
                className="btn outline"
                style={{
                  height: "36px",
                  padding: "0 12px",
                  fontSize: "0.82rem",
                  borderRadius: "8px",
                  color: "#7c3aed",
                  borderColor: "rgba(124, 58, 237, 0.4)",
                  background: "rgba(124, 58, 237, 0.04)",
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  whiteSpace: "nowrap",
                  boxSizing: "border-box",
                }}
              >
                + Add Money
              </Link>
              <Link
                href="/user/enroll"
                className="btn sm"
                style={{
                  height: "36px",
                  padding: "0 14px",
                  fontSize: "0.82rem",
                  background: "#7c3aed",
                  color: "#ffffff",
                  borderRadius: "8px",
                  fontWeight: 600,
                  boxShadow: "0 2px 6px rgba(124, 58, 237, 0.3)",
                  display: "inline-flex",
                  alignItems: "center",
                  whiteSpace: "nowrap",
                  boxSizing: "border-box",
                }}
              >
                {bioCanonical === "ACTIVE" ? "Manage Face ID" : "Enroll Face"}
              </Link>
            </>
          )}

          {mock && <Simulated />}

          <button
            type="button"
            className="theme-btn"
            aria-label="Toggle color theme"
            onClick={onToggleTheme}
            style={{
              height: "36px",
              width: "36px",
              borderRadius: "8px",
              border: "1px solid var(--line)",
              background: "var(--panel)",
              color: "var(--text)",
              display: "grid",
              placeItems: "center",
              boxSizing: "border-box",
              cursor: "pointer",
            }}
          >
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </button>

          <Link
            href="/welcome"
            prefetch={false}
            className="btn outline topbar-public-link"
            style={{
              height: "36px",
              padding: "0 12px",
              fontSize: "0.8rem",
              borderRadius: "8px",
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              border: "1px solid var(--line)",
              color: "var(--text)",
              background: "var(--panel)",
              whiteSpace: "nowrap",
              boxSizing: "border-box",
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
      </header>
    );
  },
);
