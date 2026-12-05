"use client";
import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import * as nextNavigation from "next/navigation";
import { useRouter } from "next/navigation";
import { Menu } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { nav } from "./navigation";
import { api } from "@/lib/api/client";
import type { Person, Role } from "@/types";
import { usePaymentAudio } from "@/context/payment-audio-context";
import { SoundboxNotificationToast } from "@/components/soundbox/SoundboxNotificationToast";
import { SoundboxSettingsModal } from "@/components/soundbox/SoundboxSettingsModal";
import { Sidebar, SidebarBackdrop } from "./sidebar";
import { AppHeader } from "./app-header";
import { MainContent } from "./main-content";
import {
  WorkspaceSessionProvider,
  useSyncedPerson,
} from "./workspace-session-context";

const useOptionalPathname: () => string | null =
  "usePathname" in nextNavigation &&
  typeof nextNavigation.usePathname === "function"
    ? (nextNavigation.usePathname as () => string | null)
    : () => null;

export interface ShellProps {
  role: Role;
  section?: string;
  me: Person | null;
  mock: boolean;
  children: React.ReactNode;
}

export function Shell(props: ShellProps) {
  return (
    <WorkspaceSessionProvider initialMe={props.me}>
      <ShellInner {...props} />
    </WorkspaceSessionProvider>
  );
}

function ShellInner({
  role,
  section,
  me,
  mock,
  children,
}: ShellProps) {
  const activeMe = useSyncedPerson(me);
  const pathname = useOptionalPathname();
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const [dark, setDark] = useState(false);
  const [error, setError] = useState("");
  const toggleRef = useRef<HTMLButtonElement>(null);
  const lastSessionCheckRef = useRef<number>(Date.now());
  const cache = useQueryClient();
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;
  const { handlePaymentSucceededEvent, handleCustomerRecognizedEvent } = usePaymentAudio();
  const audioHandlersRef = useRef({
    handlePaymentSucceededEvent,
    handleCustomerRecognizedEvent,
  });
  audioHandlersRef.current = {
    handlePaymentSucceededEvent,
    handleCustomerRecognizedEvent,
  };

  const rolePrefix = `/${role}/`;
  const pathSection = pathname?.startsWith(rolePrefix)
    ? pathname.slice(rolePrefix.length).split("/")[0] || ""
    : "";
  const resolvedSection = pathSection || section || "dashboard";

  const activeUserId = activeMe?.id ?? null;
  const isCustomer = role === "user" && Boolean(activeUserId) && !mock;

  // Shared live queries for customer sidebar (kept fresh via SSE + mutations + 10s interval)
  const sidebarWallet = useQuery({
    queryKey: ["wallet", activeUserId],
    queryFn: () => api.wallet(),
    enabled: isCustomer,
    refetchInterval: 10000,
    staleTime: 8000,
  });

  const sidebarBio = useQuery({
    queryKey: ["biometricStatus", activeUserId],
    queryFn: () => api.biometricStatus(),
    enabled: isCustomer,
    staleTime: 15000,
  });

  // Handle escape key and body scroll lock for mobile drawer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    if (open) {
      document.addEventListener("keydown", onKey);
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  // Persistent session & SSE listener keyed on stable userId + role (never reconnects on navigation)
  useEffect(() => {
    if (!activeUserId) return;
    const expire = () => {
      cache.clear();
      routerRef.current.replace("/login?expired=1");
      routerRef.current.refresh();
    };
    const check = (force = false) => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (!force && now - lastSessionCheckRef.current < 60000) return;
      lastSessionCheckRef.current = now;
      void api.session().catch(() => {});
    };
    const timer = window.setInterval(() => check(true), 60000);
    const onFocus = () => check(false);
    window.addEventListener("facepay:expired", expire);
    window.addEventListener("focus", onFocus);

    // Real-Time Server-Sent Events (SSE) Listener for Atomic Ledger Synchronization
    const onCustomPayment = (e: Event) => {
      const customEvt = e as CustomEvent;
      if (customEvt.detail) {
        audioHandlersRef.current.handlePaymentSucceededEvent(customEvt.detail, activeUserId);
      }
    };
    window.addEventListener("facepay:payment-success-test", onCustomPayment);

    let es: EventSource | null = null;
    try {
      es = new EventSource("/api/events");
      es.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          const evType = payload.type || payload.event_type;
          const evData = payload.data || {};
          const relevantCustomer =
            !activeUserId ||
            evData.customer_id === activeUserId ||
            evData.user_id === activeUserId ||
            role !== "user";

          if (evType === "PAYMENT_SUCCEEDED" || evType === "PAYMENT_REFUNDED") {
            if (relevantCustomer) {
              void cache.invalidateQueries({ queryKey: ["wallet"] });
              void cache.invalidateQueries({ queryKey: ["walletHistory"] });
            }
            void cache.invalidateQueries({ queryKey: ["merchantTransactions"] });
            void cache.invalidateQueries({ queryKey: ["merchantAnalytics"] });
            void cache.invalidateQueries({ queryKey: ["adminOverview"] });
            void cache.invalidateQueries({ queryKey: ["adminTransactions"] });

            // Store Owner Soundbox Chime & Floating Notification
            if (role === "store" && evType === "PAYMENT_SUCCEEDED") {
              audioHandlersRef.current.handlePaymentSucceededEvent(evData, activeUserId);
            }
          } else if (evType === "CUSTOMER_RECOGNIZED") {
            if (role === "store") {
              audioHandlersRef.current.handleCustomerRecognizedEvent(evData, activeUserId);
            }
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
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("facepay:payment-success-test", onCustomPayment);
      if (es) es.close();
    };
  }, [activeUserId, role, cache]);

  const groups = nav[role];
  const current =
    groups.flatMap((g) => g.items).find((i) => i.slug === resolvedSection)?.label ||
    "Overview";

  function toggleTheme() {
    const on = document.documentElement.dataset.theme !== "dark";
    document.documentElement.dataset.theme = on ? "dark" : "light";
    setDark(on);
    try {
      localStorage.setItem("facepay-theme", on ? "dark" : "light");
    } catch {}
  }

  async function handleLogout() {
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
    activeMe?.biometric_canonical_status ||
    "NOT_ENROLLED";

  return (
    <div
      className={
        "shell" + (compact ? " compact" : "") + (open ? " drawer-open" : "")
      }
      data-role={role}
    >
      {/* 1. Mobile Backdrop */}
      <SidebarBackdrop open={open} onClose={() => setOpen(false)} />

      {/* 2. Unified Reusable Sidebar */}
      <Sidebar
        role={role}
        section={resolvedSection}
        groups={groups}
        me={activeMe}
        mock={mock}
        sidebarWallet={sidebarWallet}
        sidebarBio={sidebarBio}
        onClose={() => setOpen(false)}
        onLogout={handleLogout}
      />

      {/* 3. Main Content Area */}
      <div className="content-area" inert={open ? true : undefined}>
        {/* Top Header */}
        <AppHeader
          ref={toggleRef}
          role={role}
          currentLabel={current}
          open={open}
          compact={compact}
          onToggleMobile={() => setOpen((prev) => !prev)}
          onToggleCompact={() => setCompact((prev) => !prev)}
          dark={dark}
          onToggleTheme={toggleTheme}
          mock={mock}
          me={activeMe}
          bioCanonical={bioCanonical}
        />

        {/* Main Section */}
        <MainContent error={error}>{children}</MainContent>

        {/* Mobile Quick Navigation Bar (Customer Portal) */}
        {role === "user" && (
          <nav className="mobile-bottom-nav" aria-label="Customer mobile quick navigation">
            {groups
              .flatMap((g) => g.items)
              .slice(0, 4)
              .map((i) => (
                <Link
                  key={`mob-${i.slug}`}
                  href={!activeMe && i.slug === "dashboard" ? "/" : "/" + role + "/" + i.slug}
                  aria-current={resolvedSection === i.slug ? "page" : undefined}
                >
                  <i.icon size={18} />
                  <span>{i.label.split(" ")[0]}</span>
                </Link>
              ))}
            <button
              type="button"
              aria-label="Open full navigation drawer"
              onClick={() => setOpen(true)}
            >
              <Menu size={18} />
              <span>More</span>
            </button>
          </nav>
        )}
      </div>

      {/* Floating Demo Environment Badge */}
      <div className="demo-env-floating-pill">
        <span className="pulse-dot" />
        <span>DEMO ENV (Academic Prototype v3.1 - ACID Verified)</span>
      </div>

      {/* Store Soundbox Overlays */}
      {role === "store" && (
        <>
          <SoundboxNotificationToast />
          <SoundboxSettingsModal />
        </>
      )}
    </div>
  );
}

// Named aliases matching requested architecture
export { Shell as AppLayout, Shell as AppShell, Shell as SidebarLayout };
export type { ShellProps as AppLayoutProps, ShellProps as AppShellProps, ShellProps as SidebarLayoutProps };
