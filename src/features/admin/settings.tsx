"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Sliders,
  Shield,
  Server,
  SunMoon,
  CheckCircle2,
  KeyRound,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { settingsSchema } from "@/lib/validation";
import type { Person, Settings as SettingsType } from "@/types";
import { Badge, Failure, Loading, PageTitle } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

export function Settings({ me }: { me?: Person | null }) {
  const qc = useQueryClient();
  const [workspace, setWorkspace] = useState("");
  const [pageSize, setPageSize] = useState("10");
  const [prefFeedback, setPrefFeedback] = useState<string | null>(null);
  const [prefError, setPrefError] = useState<string | null>(null);

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [resetFeedback, setResetFeedback] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.settings(),
    staleTime: 300_000,
  });

  const systemInfoQuery = useQuery({
    queryKey: ["adminSystemInfo"],
    queryFn: () => api.adminSystemInfo(),
    staleTime: 60_000,
  });

  useEffect(() => {
    if (settingsQuery.data) {
      setWorkspace(settingsQuery.data.workspace);
      setPageSize(String(settingsQuery.data.pageSize));
    }
  }, [settingsQuery.data]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("facepay-theme");
      const current =
        document.documentElement.dataset.theme === "dark" || saved === "dark"
          ? "dark"
          : "light";
      setTheme(current);
    } catch {
      setTheme("light");
    }
  }, []);

  const saveMutation = useMutation({
    mutationFn: (payload: SettingsType) => api.saveSettings(payload),
    onSuccess: async (updated) => {
      setWorkspace(updated.workspace);
      setPageSize(String(updated.pageSize));
      setPrefError(null);
      setPrefFeedback("Settings saved to database.");
      await qc.invalidateQueries({ queryKey: ["settings"] });
      await qc.invalidateQueries({ queryKey: ["records"] });
    },
    onError: (err) => {
      setPrefFeedback(null);
      setPrefError(err instanceof Error ? err.message : "Could not save settings.");
    },
  });

  function applyTheme(next: "light" | "dark") {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("facepay-theme", next);
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }

  function handleSavePreferences(e: React.FormEvent) {
    e.preventDefault();
    setPrefFeedback(null);
    setPrefError(null);
    const parsed = settingsSchema.safeParse({
      workspace,
      pageSize: Number(pageSize),
    });
    if (!parsed.success) {
      setPrefError(parsed.error.issues[0]?.message || "Invalid settings values.");
      return;
    }
    saveMutation.mutate(parsed.data);
  }

  async function handlePasswordResetTrigger() {
    const email = me?.email || systemInfoQuery.data?.admin_account.email;
    if (!email) {
      setResetError("No admin email address is associated with this session.");
      return;
    }
    setResetBusy(true);
    setResetError(null);
    setResetFeedback(null);
    try {
      await api.forgot(email);
      setResetFeedback(
        `Password reset request initiated for ${email}. Follow the Forgot Password flow to complete the update.`,
      );
    } catch (err) {
      setResetError(
        err instanceof Error ? err.message : "Could not initiate password reset.",
      );
    } finally {
      setResetBusy(false);
    }
  }

  const sysInfo = systemInfoQuery.data;
  const accountEmail = me?.email || sysInfo?.admin_account.email || "—";
  const accountName = me?.name || sysInfo?.admin_account.name || "FacePay Super Admin";
  const accountRole = me?.role || sysInfo?.admin_account.role || "admin";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      <PageTitle
        tag="Security & System"
        title="System Settings"
        subtitle="Manage workspace defaults, admin account security, theme preferences, and inspect runtime configuration."
      />

      {/* A. General Preferences */}
      <section className="card stack-md" style={{ padding: "1.35rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Sliders size={18} style={{ color: "var(--accent)" }} />
          <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
            General Preferences
          </h2>
        </div>

        {settingsQuery.isLoading ? (
          <Loading label="Loading saved workspace preferences..." />
        ) : settingsQuery.isError ? (
          <Failure
            error={settingsQuery.error}
            retry={() => void settingsQuery.refetch()}
          />
        ) : (
          <form onSubmit={handleSavePreferences} className="stack-md">
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                gap: "1rem",
              }}
            >
              <label className="stack-xs">
                <span style={{ fontWeight: 600, fontSize: "0.86rem" }}>Workspace name</span>
                <input
                  value={workspace}
                  onChange={(e) => setWorkspace(e.target.value)}
                  placeholder="FacePay Operations Console"
                  minLength={2}
                  maxLength={80}
                  required
                />
              </label>

              <label className="stack-xs">
                <span style={{ fontWeight: 600, fontSize: "0.86rem" }}>Records per page</span>
                <input
                  type="number"
                  min={5}
                  max={50}
                  value={pageSize}
                  onChange={(e) => setPageSize(e.target.value)}
                  required
                />
                <span className="muted" style={{ fontSize: "0.76rem" }}>
                  Applies to User Management and Merchant Network pagination (5–50).
                </span>
              </label>
            </div>

            {prefError && (
              <p style={{ margin: 0, color: "var(--danger)", fontSize: "0.86rem" }}>
                {prefError}
              </p>
            )}
            {prefFeedback && (
              <p
                style={{
                  margin: 0,
                  color: "#059669",
                  fontSize: "0.86rem",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.4rem",
                }}
              >
                <CheckCircle2 size={15} /> {prefFeedback}
              </p>
            )}

            <div>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? "Saving..." : "Save settings"}
              </Button>
            </div>
          </form>
        )}
      </section>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))",
          gap: "1.25rem",
        }}
      >
        {/* B. Account & Security */}
        <section className="card stack-md" style={{ padding: "1.35rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Shield size={18} style={{ color: "var(--accent)" }} />
            <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
              Account & Security
            </h2>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", fontSize: "0.86rem" }}>
            {[
              { label: "Signed-in Admin", value: accountName },
              { label: "Email Address", value: accountEmail },
              { label: "Assigned Role", value: accountRole.toUpperCase() },
              {
                label: "Session Lifetime",
                value: sysInfo
                  ? `${Math.round(sysInfo.session_max_age_seconds / 60)} minutes`
                  : "HTTP-only session cookie",
              },
            ].map((row) => (
              <div
                key={row.label}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "0.75rem",
                  padding: "0.5rem 0.75rem",
                  borderRadius: "0.55rem",
                  background: "var(--surface-muted)",
                  border: "1px solid var(--line)",
                }}
              >
                <span className="muted">{row.label}</span>
                <strong>{row.value}</strong>
              </div>
            ))}
          </div>

          {resetError && (
            <p style={{ margin: 0, color: "var(--danger)", fontSize: "0.84rem" }}>
              {resetError}
            </p>
          )}
          {resetFeedback && (
            <p style={{ margin: 0, color: "#059669", fontSize: "0.84rem" }}>
              {resetFeedback}
            </p>
          )}

          <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn secondary"
              onClick={() => void handlePasswordResetTrigger()}
              disabled={resetBusy}
            >
              <KeyRound size={14} /> {resetBusy ? "Requesting..." : "Request password reset"}
            </button>
            <Link href="/forgot-password" prefetch={false} className="btn ghost">
              Open Reset Flow
            </Link>
          </div>
        </section>

        {/* D. Display & Theme Preferences */}
        <section className="card stack-md" style={{ padding: "1.35rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <SunMoon size={18} style={{ color: "var(--accent)" }} />
            <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
              Display & Theme Preferences
            </h2>
          </div>

          <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
            Select the surface appearance for the FacePay Console. Saved locally in your browser.
          </p>

          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <button
              type="button"
              className={theme === "light" ? "btn primary" : "btn ghost"}
              onClick={() => applyTheme("light")}
            >
              Light Mode
            </button>
            <button
              type="button"
              className={theme === "dark" ? "btn primary" : "btn ghost"}
              onClick={() => applyTheme("dark")}
            >
              Dark Mode
            </button>
          </div>
        </section>
      </div>

      {/* C. System Configuration (Read-Only) */}
      <section className="card stack-md" style={{ padding: "1.35rem" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.5rem",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Server size={18} style={{ color: "var(--accent)" }} />
            <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
              System Configuration (Read-Only)
            </h2>
          </div>
          <Badge value="Read-Only" />
        </div>

        {systemInfoQuery.isLoading ? (
          <Loading label="Loading runtime environment metadata..." />
        ) : systemInfoQuery.isError || !sysInfo ? (
          <Failure
            error={
              systemInfoQuery.error ??
              "Could not load read-only system configuration."
            }
            retry={() => void systemInfoQuery.refetch()}
          />
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "0.75rem",
              fontSize: "0.85rem",
            }}
          >
            {[
              { label: "Environment", value: sysInfo.environment },
              { label: "Backend Version", value: sysInfo.backend_version },
              { label: "API Health", value: sysInfo.api_status },
              { label: "Database Status", value: sysInfo.database_status },
              { label: "Payment Mode", value: sysInfo.payment_mode },
              {
                label: "Real-Money Payments",
                value: sysInfo.real_money_payments_enabled ? "Enabled" : "Disabled (Academic Demo)",
              },
              {
                label: "Auto-Settlement",
                value: sysInfo.automatic_wallet_settlement_enabled ? "Enabled" : "Disabled",
              },
              {
                label: "Biometric Pipeline",
                value: sysInfo.biometric_recognition_ready ? "Ready" : "Unavailable / Partial",
              },
            ].map((item) => (
              <div
                key={item.label}
                style={{
                  padding: "0.7rem 0.85rem",
                  borderRadius: "0.65rem",
                  background: "var(--surface-muted)",
                  border: "1px solid var(--line)",
                }}
              >
                <div className="muted" style={{ fontSize: "0.75rem" }}>
                  {item.label}
                </div>
                <div style={{ fontWeight: 700, marginTop: "0.15rem" }}>{item.value}</div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
