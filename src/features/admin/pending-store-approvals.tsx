"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, RefreshCw, Store, X, XCircle } from "lucide-react";
import { api } from "@/lib/api/client";
import { dateText } from "@/lib/utils";
import { Badge, Empty, Failure, Loading } from "@/components/ui/common";
import { Button } from "@/components/ui/button";
import type { PendingStoreRegistration } from "@/types";

type ModalState =
  | { kind: "approve"; store: PendingStoreRegistration }
  | { kind: "reject"; store: PendingStoreRegistration }
  | null;

export function PendingStoreApprovals() {
  const qc = useQueryClient();
  const [modal, setModal] = useState<ModalState>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const pendingQuery = useQuery({
    queryKey: ["pendingStores"],
    queryFn: () => api.pendingStores(),
    staleTime: 15_000,
  });

  const invalidateRelated = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["pendingStores"] }),
      qc.invalidateQueries({ queryKey: ["records"] }),
      qc.invalidateQueries({ queryKey: ["record-options"] }),
      qc.invalidateQueries({ queryKey: ["dashboard"] }),
      qc.invalidateQueries({ queryKey: ["adminOverview"] }),
    ]);
  };

  const approveMutation = useMutation({
    mutationFn: (userId: string) => api.approveStore(userId),
    onSuccess: async (res) => {
      setFeedback(res.message || `Store '${res.name}' approved and activated.`);
      setModal(null);
      await invalidateRelated();
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ userId, reason }: { userId: string; reason: string }) =>
      api.rejectStore(userId, reason),
    onSuccess: async (res) => {
      setFeedback(res.message || `Store '${res.name}' registration rejected.`);
      setModal(null);
      setRejectReason("");
      setReasonError(null);
      await invalidateRelated();
    },
  });

  const isMutating = approveMutation.isPending || rejectMutation.isPending;
  const stores = pendingQuery.data ?? [];

  function openApprove(store: PendingStoreRegistration) {
    approveMutation.reset();
    rejectMutation.reset();
    setFeedback(null);
    setModal({ kind: "approve", store });
  }

  function openReject(store: PendingStoreRegistration) {
    approveMutation.reset();
    rejectMutation.reset();
    setFeedback(null);
    setRejectReason("");
    setReasonError(null);
    setModal({ kind: "reject", store });
  }

  function submitReject(e: React.FormEvent) {
    e.preventDefault();
    if (!modal || modal.kind !== "reject") return;
    const cleaned = rejectReason.trim();
    if (cleaned.length < 3) {
      setReasonError("Please provide a rejection reason (at least 3 characters).");
      return;
    }
    setReasonError(null);
    rejectMutation.mutate({ userId: modal.store.user_id, reason: cleaned });
  }

  return (
    <section
      className="card"
      style={{ padding: "1.25rem", marginBottom: "1rem" }}
      data-testid="pending-store-approvals"
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.75rem",
          marginBottom: "0.9rem",
        }}
      >
        <div>
          <h2
            style={{
              margin: 0,
              fontSize: "1.08rem",
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
            }}
          >
            <Store size={18} />
            Pending Store Approvals
            {!pendingQuery.isPending && !pendingQuery.isError && (
              <span
                className="badge neutral"
                data-testid="pending-store-count"
                style={{ fontSize: "0.75rem" }}
              >
                {stores.length} pending
              </span>
            )}
          </h2>
          <p style={{ margin: "0.25rem 0 0", fontSize: "0.84rem", color: "var(--muted)" }}>
            Review newly registered store accounts before granting Merchant Portal access.
          </p>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={() => void pendingQuery.refetch()}
          disabled={pendingQuery.isFetching}
        >
          <RefreshCw size={14} className={pendingQuery.isFetching ? "spin" : undefined} />
          Refresh
        </Button>
      </div>

      {feedback && (
        <div
          className="notice success"
          style={{ marginBottom: "0.85rem" }}
          role="status"
          data-testid="store-approval-feedback"
        >
          <CheckCircle2 size={16} />
          <span>{feedback}</span>
        </div>
      )}

      {approveMutation.isError && <Failure error={approveMutation.error} />}
      {rejectMutation.isError && <Failure error={rejectMutation.error} />}

      {pendingQuery.isPending ? (
        <Loading label="Loading pending store registrations…" />
      ) : pendingQuery.isError ? (
        <Failure error={pendingQuery.error} retry={() => void pendingQuery.refetch()} />
      ) : stores.length === 0 ? (
        <Empty>No pending store registrations right now.</Empty>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Pending store registrations">
          <table>
            <thead>
              <tr>
                <th>Store Name</th>
                <th>Email</th>
                <th>Registration Date (IST)</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {stores.map((s) => (
                <tr key={s.user_id} data-testid={`pending-store-row-${s.user_id}`}>
                  <td>
                    <strong>{s.store_name || s.name}</strong>
                    <small className="cell-id">
                      {s.store_id ? `${s.store_id} · ` : ""}
                      {s.user_id}
                    </small>
                  </td>
                  <td>{s.email}</td>
                  <td>{dateText(s.registered_at, true)}</td>
                  <td>
                    <Badge value={s.status === "pending" ? "Pending" : s.status} />
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                      <Button
                        size="sm"
                        disabled={isMutating}
                        onClick={() => openApprove(s)}
                        data-testid={`approve-store-${s.user_id}`}
                      >
                        <CheckCircle2 size={14} />
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isMutating}
                        onClick={() => openReject(s)}
                        data-testid={`reject-store-${s.user_id}`}
                      >
                        <XCircle size={14} />
                        Reject
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="store-decision-dialog-title"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 60,
            background: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem",
          }}
        >
          <div
            className="card"
            style={{
              width: "100%",
              maxWidth: "460px",
              padding: "1.25rem",
              background: "var(--panel)",
              border: "1px solid var(--line)",
            }}
          >
            <div className="dialog-head" style={{ marginBottom: "0.75rem" }}>
              <h3 id="store-decision-dialog-title" style={{ margin: 0, fontSize: "1.05rem" }}>
                {modal.kind === "approve"
                  ? "Confirm Store Approval"
                  : "Reject Store Registration"}
              </h3>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close dialog"
                disabled={isMutating}
                onClick={() => setModal(null)}
              >
                <X size={18} />
              </Button>
            </div>

            {modal.kind === "approve" ? (
              <div className="stack">
                <p style={{ margin: 0, fontSize: "0.9rem" }}>
                  Approve store registration for <strong>{modal.store.name}</strong> (
                  <span className="mono">{modal.store.email}</span>)? This activates their merchant
                  account and provisions an active store terminal.
                </p>
                {approveMutation.isError && <Failure error={approveMutation.error} />}
                <div className="actions">
                  <Button
                    disabled={approveMutation.isPending}
                    onClick={() => approveMutation.mutate(modal.store.user_id)}
                    data-testid="confirm-approve-store"
                  >
                    {approveMutation.isPending ? "Approving…" : "Confirm Approval"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={approveMutation.isPending}
                    onClick={() => setModal(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <form className="stack" onSubmit={submitReject} noValidate>
                <p style={{ margin: 0, fontSize: "0.9rem" }}>
                  Provide a reason for rejecting <strong>{modal.store.name}</strong> (
                  <span className="mono">{modal.store.email}</span>). The account record is
                  preserved for audit history, and login remains blocked.
                </p>
                <label className="field">
                  Rejection Reason
                  <textarea
                    rows={3}
                    placeholder="e.g., Unverified business details or duplicate registration"
                    value={rejectReason}
                    onChange={(e) => {
                      setRejectReason(e.target.value);
                      if (reasonError) setReasonError(null);
                    }}
                    disabled={rejectMutation.isPending}
                    data-testid="reject-store-reason"
                  />
                </label>
                {reasonError && (
                  <p role="alert" style={{ color: "#b91c1c", margin: 0, fontSize: "0.84rem" }}>
                    {reasonError}
                  </p>
                )}
                {rejectMutation.isError && <Failure error={rejectMutation.error} />}
                <div className="actions">
                  <Button
                    type="submit"
                    disabled={rejectMutation.isPending}
                    data-testid="confirm-reject-store"
                  >
                    {rejectMutation.isPending ? "Rejecting…" : "Confirm Rejection"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={rejectMutation.isPending}
                    onClick={() => setModal(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
