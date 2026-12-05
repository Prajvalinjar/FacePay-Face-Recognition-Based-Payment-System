"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, MonitorSmartphone, Plus } from "lucide-react";
import { api } from "@/lib/api/client";
import type { Item } from "@/types";
import { Badge, Empty, Failure, Loading } from "@/components/ui/common";

type TerminalDraft = {
  id?: string;
  name: string;
  storeId: string;
  detail: string;
  status: string;
};

const EMPTY_DRAFT: TerminalDraft = {
  name: "",
  storeId: "",
  detail: "browser-rgb",
  status: "Active",
};

export function MerchantTerminalsSection() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<TerminalDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const devicesQuery = useQuery({
    queryKey: ["records", "admin", "devices", "merchant-network"],
    queryFn: () =>
      api.records(
        "devices",
        new URLSearchParams({ page: "1", size: "25", sort: "name" }),
      ),
    staleTime: 30_000,
  });

  const storesQuery = useQuery({
    queryKey: ["records", "admin", "stores", "terminal-lookup"],
    queryFn: () =>
      api.records(
        "stores",
        new URLSearchParams({ page: "1", size: "50", sort: "name" }),
      ),
    staleTime: 120_000,
    retry: false,
  });

  const stores = storesQuery.data?.items ?? [];
  const storeNameById = new Map(stores.map((s) => [s.id, s.name]));

  const items: Item[] = devicesQuery.data?.items ?? [];
  const totalCount = devicesQuery.data?.total ?? items.length;
  const activeCount = items.filter(
    (d) => String(d.status).toLowerCase() === "active",
  ).length;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const trimmedName = editing.name.trim();
    if (trimmedName.length < 2) {
      setSaveError("Terminal name must be at least 2 characters.");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await api.saveRecord(
        "devices",
        {
          name: trimmedName,
          storeId: editing.storeId.trim() || undefined,
          detail: editing.detail.trim() || "browser-rgb",
          status: editing.status || "Active",
        },
        editing.id,
      );
      setEditing(null);
      await qc.invalidateQueries({ queryKey: ["records", "admin", "devices"] });
      await qc.invalidateQueries({ queryKey: ["adminOverview"] });
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Could not save POS terminal.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card stack-md" style={{ padding: "1.25rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: "1rem",
          flexWrap: "wrap",
        }}
      >
        <div className="stack-xs">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              flexWrap: "wrap",
            }}
          >
            <MonitorSmartphone size={18} style={{ color: "var(--accent)" }} />
            <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
              Merchant POS Terminals
            </h2>
            {!devicesQuery.isLoading && !devicesQuery.isError && (
              <>
                <Badge value={activeCount > 0 ? "Active" : "Offline"} />
                <span className="muted" style={{ fontSize: "0.8rem" }}>
                  {activeCount}/{totalCount} online
                </span>
              </>
            )}
          </div>
          <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
            Registered optical payment terminals linked to FacePay merchant stores.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn ghost"
            onClick={() => void devicesQuery.refetch()}
            disabled={devicesQuery.isFetching}
          >
            <RefreshCw size={14} /> Refresh
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              setSaveError(null);
              setEditing({
                ...EMPTY_DRAFT,
                storeId: stores[0]?.id ?? "",
              });
            }}
          >
            <Plus size={14} /> Add terminal
          </button>
        </div>
      </div>

      {editing && (
        <form
          onSubmit={handleSave}
          style={{
            padding: "1rem",
            borderRadius: "10px",
            border: "1px solid var(--border)",
            background: "var(--surface-muted)",
            display: "grid",
            gap: "0.75rem",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <strong style={{ fontSize: "0.92rem" }}>
              {editing.id ? `Edit Terminal (${editing.id})` : "Register POS Terminal"}
            </strong>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setEditing(null);
                setSaveError(null);
              }}
            >
              Cancel
            </button>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: "0.75rem",
            }}
          >
            <label className="stack-xs">
              <span className="muted" style={{ fontSize: "0.78rem" }}>
                Terminal Name
              </span>
              <input
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="POS Terminal A1"
                required
              />
            </label>

            <label className="stack-xs">
              <span className="muted" style={{ fontSize: "0.78rem" }}>
                Assigned Merchant Store
              </span>
              {stores.length > 0 ? (
                <select
                  value={editing.storeId}
                  onChange={(e) =>
                    setEditing({ ...editing, storeId: e.target.value })
                  }
                >
                  <option value="">Select store...</option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.id})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={editing.storeId}
                  onChange={(e) =>
                    setEditing({ ...editing, storeId: e.target.value })
                  }
                  placeholder="Store ID (e.g. STR-...)"
                />
              )}
            </label>

            <label className="stack-xs">
              <span className="muted" style={{ fontSize: "0.78rem" }}>
                Hardware / Channel
              </span>
              <input
                value={editing.detail}
                onChange={(e) => setEditing({ ...editing, detail: e.target.value })}
                placeholder="browser-rgb"
              />
            </label>

            <label className="stack-xs">
              <span className="muted" style={{ fontSize: "0.78rem" }}>
                Status
              </span>
              <select
                value={editing.status}
                onChange={(e) => setEditing({ ...editing, status: e.target.value })}
              >
                <option value="Active">Active</option>
                <option value="Offline">Offline</option>
                <option value="Maintenance">Maintenance</option>
              </select>
            </label>
          </div>

          {saveError && (
            <p style={{ margin: 0, color: "var(--danger)", fontSize: "0.85rem" }}>
              {saveError}
            </p>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
            <button type="submit" className="btn primary" disabled={saving}>
              {saving
                ? "Saving..."
                : editing.id
                  ? "Update terminal"
                  : "Create terminal"}
            </button>
          </div>
        </form>
      )}

      {devicesQuery.isLoading ? (
        <Loading label="Loading registered POS terminals..." />
      ) : devicesQuery.isError ? (
        <Failure
          error={devicesQuery.error}
          retry={() => void devicesQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <Empty>No POS terminals registered yet.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Terminal</th>
                <th>Merchant Store</th>
                <th>Details</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((d) => {
                const statusLower = String(d.status || "offline").toLowerCase();
                const badgeVal =
                  statusLower === "active"
                    ? "Active"
                    : statusLower === "maintenance"
                      ? "Maintenance"
                      : "Offline";
                const storeLabel = d.storeId
                  ? storeNameById.get(d.storeId) ?? d.storeId
                  : "Unassigned";
                return (
                  <tr key={d.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{d.name || d.id}</div>
                      <div
                        className="muted"
                        style={{ fontSize: "0.76rem", fontFamily: "monospace" }}
                      >
                        {d.id}
                      </div>
                    </td>
                    <td>{storeLabel}</td>
                    <td className="muted">{d.detail || "—"}</td>
                    <td>
                      <Badge value={badgeVal} />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => {
                          setSaveError(null);
                          setEditing({
                            id: d.id,
                            name: d.name || "",
                            storeId: d.storeId || "",
                            detail: d.detail || "browser-rgb",
                            status: badgeVal,
                          });
                        }}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
