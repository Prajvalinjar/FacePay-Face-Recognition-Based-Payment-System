"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { PendingPaymentApproval, Person } from "@/types";
import { Failure } from "@/components/ui/common";

/**
 * Renders an inline pending checkout approval banner on customer workspace pages
 * ONLY when an authenticated customer has pending DemoMart / POS approval requests.
 * Returns null otherwise so the default customer UI matches main verbatim.
 */
export function CustomerPendingApprovals({ me }: { me: Person | null }) {
  const cache = useQueryClient();
  const [approvalNotice, setApprovalNotice] = useState("");
  const [error, setError] = useState("");

  const pendingApprovals = useQuery({
    queryKey: ["pendingApprovals", me?.id],
    queryFn: async () => {
      try {
        return await api.pendingApprovals();
      } catch {
        return [];
      }
    },
    enabled: Boolean(me),
    refetchInterval: 6000,
    refetchIntervalInBackground: false,
    staleTime: 3000,
  });

  const customerApprovalMutation = useMutation({
    mutationFn: async (input: {
      item: PendingPaymentApproval;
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

  const hasPending = Boolean(pendingApprovals.data && pendingApprovals.data.length > 0);
  if (!error && !approvalNotice && !hasPending) return null;

  return (
    <>
      {error && <Failure error={error} />}
      {approvalNotice && (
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
      {hasPending && (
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
          {pendingApprovals.data!.map((item) => (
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
    </>
  );
}
