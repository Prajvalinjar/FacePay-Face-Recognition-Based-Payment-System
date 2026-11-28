"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Store as StoreIcon,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  MonitorSmartphone,
  Wallet,
} from "lucide-react";
import { api } from "@/lib/api/client";
import type {
  AdminMerchantApprovalItem,
  MerchantApprovalDecisionAction,
} from "@/types";
import { PageTitle, Loading, Failure } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

function merchantStatusStyle(status?: string) {
  const s = (status || "").toLowerCase();
  if (s === "active") {
    return { bg: "rgba(16, 185, 129, 0.14)", color: "#047857", border: "rgba(16, 185, 129, 0.35)" };
  }
  if (s === "rejected" || s === "suspended" || s === "disabled") {
    return { bg: "rgba(239, 68, 68, 0.12)", color: "#b91c1c", border: "rgba(239, 68, 68, 0.35)" };
  }
  return { bg: "rgba(245, 158, 11, 0.14)", color: "#b45309", border: "rgba(245, 158, 11, 0.35)" };
}

export function MerchantApprovalsFeature() {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<"pending" | "active" | "rejected" | "all">("pending");
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const merchantsQuery = useQuery({
    queryKey: ["adminMerchants", statusFilter],
    queryFn: () => api.adminMerchants(statusFilter),
    refetchInterval: 10000,
    staleTime: 0,
  });

  const decideMutation = useMutation({
    mutationFn: ({
      userId,
      decision,
      notes,
    }: {
      userId: string;
      decision: MerchantApprovalDecisionAction;
      notes?: string;
    }) => api.decideMerchantApproval(userId, { decision, notes }),
    onSuccess: (res) => {
      if (res.status === "active") {
        setActionMsg(
          `Approved merchant ${res.name} (${res.email}). Store ${res.store_id} and DemoMart POS terminal ${res.device_id} are active.`,
        );
      } else {
        setActionMsg(`Rejected merchant registration for ${res.name} (${res.email}).`);
      }
      void qc.invalidateQueries({ queryKey: ["adminMerchants"] });
      void qc.invalidateQueries({ queryKey: ["adminOverview"] });
    },
  });

  const items: AdminMerchantApprovalItem[] = merchantsQuery.data || [];

  return (
    <div className="stack" data-testid="admin-merchant-approvals-page">
      <PageTitle
        tag="Merchant Governance"
        title="Merchant Approvals"
        subtitle="Review pending store registrations, activate merchant accounts, and provision DemoMart Store & POS terminals with full audit logging."
      />

      <div className="card" style={{ padding: "1.35rem" }} data-testid="admin-merchant-approvals-queue">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
            marginBottom: "1rem",
          }}
        >
          <div>
            <h2
              style={{
                fontSize: "1.12rem",
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                margin: 0,
              }}
            >
              <Clock size={18} style={{ color: "#d97706" }} />
              Merchant Onboarding &amp; POS Provisioning Queue
            </h2>
            <p style={{ fontSize: "0.84rem", color: "var(--muted)", marginTop: "0.25rem" }}>
              Approving a merchant activates login access, provisions an active Store and authorized DemoMart POS terminal, and notifies the merchant.
            </p>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <div
              style={{
                display: "inline-flex",
                gap: "0.25rem",
                background: "var(--hover)",
                padding: "0.25rem",
                borderRadius: "0.5rem",
              }}
            >
              {(["pending", "active", "rejected", "all"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  data-testid={`merchant-filter-${tab}`}
                  onClick={() => setStatusFilter(tab)}
                  style={{
                    padding: "0.38rem 0.75rem",
                    borderRadius: "0.35rem",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "0.8rem",
                    fontWeight: 700,
                    textTransform: "capitalize",
                    background: statusFilter === tab ? "#7c3aed" : "transparent",
                    color: statusFilter === tab ? "#ffffff" : "var(--muted)",
                  }}
                >
                  {tab}
                </button>
              ))}
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void merchantsQuery.refetch()}
              disabled={merchantsQuery.isFetching}
            >
              <RefreshCw size={14} />
              Refresh
            </Button>
          </div>
        </div>

        {actionMsg && (
          <div className="notice success" style={{ marginBottom: "1rem" }} data-testid="merchant-approval-feedback">
            <CheckCircle2 size={16} />
            <span>{actionMsg}</span>
          </div>
        )}
        {merchantsQuery.isError && <Failure error={merchantsQuery.error} retry={() => merchantsQuery.refetch()} />}
        {decideMutation.error && <Failure error={decideMutation.error} />}

        {merchantsQuery.isLoading ? (
          <Loading label="Loading merchant registrations…" />
        ) : merchantsQuery.isError ? null : items.length === 0 ? (
          <div
            style={{
              padding: "2rem 1rem",
              textAlign: "center",
              borderRadius: "0.75rem",
              border: "1px dashed var(--line)",
              color: "var(--muted)",
            }}
          >
            No {statusFilter === "all" ? "" : statusFilter} merchant registrations found.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {items.map((item) => {
              const badge = merchantStatusStyle(item.status);
              const isPending = item.status === "pending";
              const isBusy = decideMutation.isPending && decideMutation.variables?.userId === item.user_id;
              return (
                <div
                  key={item.user_id}
                  data-testid={`merchant-approval-card-${item.user_id}`}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: "0.85rem",
                    padding: "1.1rem 1.25rem",
                    background: "var(--panel)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.85rem",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      flexWrap: "wrap",
                      gap: "0.75rem",
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
                        <StoreIcon size={17} style={{ color: "#7c3aed" }} />
                        <strong style={{ fontSize: "1rem" }}>{item.name}</strong>
                        <span
                          style={{
                            padding: "0.18rem 0.6rem",
                            borderRadius: "999px",
                            fontSize: "0.72rem",
                            fontWeight: 700,
                            textTransform: "uppercase",
                            background: badge.bg,
                            color: badge.color,
                            border: `1px solid ${badge.border}`,
                          }}
                        >
                          {item.status}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: "0.25rem" }}>
                        <span>{item.email}</span>
                        {item.workspace ? <span> · {item.workspace}</span> : null}
                      </div>
                    </div>

                    <div style={{ fontSize: "0.78rem", color: "var(--muted)", textAlign: "right" }}>
                      <div>ID: {item.user_id}</div>
                      {item.created_at && (
                        <div>Registered: {new Date(item.created_at).toLocaleString("en-IN")}</div>
                      )}
                    </div>
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                      gap: "0.65rem",
                      fontSize: "0.82rem",
                      background: "var(--hover)",
                      padding: "0.75rem 0.9rem",
                      borderRadius: "0.6rem",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                      <StoreIcon size={14} style={{ color: "#6d28d9" }} />
                      <span>
                        Store: <strong>{item.store_id ? `${item.store_name} (${item.store_id})` : "Not provisioned"}</strong>
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                      <MonitorSmartphone size={14} style={{ color: "#0284c7" }} />
                      <span>
                        POS Terminal: <strong>{item.device_id || "Pending assignment"}</strong>
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                      <Wallet size={14} style={{ color: "#059669" }} />
                      <span>
                        Wallet: <strong>{item.wallet_status || "missing"}</strong>
                      </span>
                    </div>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "0.65rem",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <input
                      type="text"
                      placeholder="Optional admin decision notes (recorded in audit log)..."
                      value={notesById[item.user_id] ?? ""}
                      onChange={(e) =>
                        setNotesById((prev) => ({ ...prev, [item.user_id]: e.target.value }))
                      }
                      style={{
                        flex: "1 1 260px",
                        minWidth: "200px",
                        padding: "0.5rem 0.75rem",
                        borderRadius: "0.5rem",
                        border: "1px solid var(--line)",
                        background: "var(--bg)",
                        color: "var(--text)",
                        fontSize: "0.84rem",
                      }}
                    />
                    <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                      <Button
                        size="sm"
                        disabled={isBusy || (item.status === "active" && Boolean(item.store_id) && Boolean(item.device_id))}
                        onClick={() =>
                          decideMutation.mutate({
                            userId: item.user_id,
                            decision: "approve",
                            notes: notesById[item.user_id],
                          })
                        }
                        data-testid={`approve-merchant-${item.user_id}`}
                      >
                        <CheckCircle2 size={14} />
                        {isPending
                          ? "Approve & Provision POS"
                          : item.status === "active"
                            ? "Approved"
                            : "Approve"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy || item.status === "rejected"}
                        onClick={() =>
                          decideMutation.mutate({
                            userId: item.user_id,
                            decision: "reject",
                            notes: notesById[item.user_id],
                          })
                        }
                        data-testid={`reject-merchant-${item.user_id}`}
                      >
                        <XCircle size={14} />
                        Reject
                      </Button>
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
