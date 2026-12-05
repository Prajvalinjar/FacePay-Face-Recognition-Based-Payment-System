"use client";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ScanLine, Store } from "lucide-react";
import { api } from "@/lib/api/client";
import { Badge, Empty, Failure, Loading, PageTitle } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

export function MerchantTerminalsFeature() {
  const queryClient = useQueryClient();
  const [terminalName, setTerminalName] = useState("");
  const [selectedStoreId, setSelectedStoreId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const devicesQuery = useQuery({
    queryKey: ["merchantDevices"],
    queryFn: () => api.merchantDevices(),
    staleTime: 30_000,
  });

  const stores = devicesQuery.data?.stores ?? [];
  const devices = devicesQuery.data?.devices ?? [];

  useEffect(() => {
    if (stores.length > 0 && !stores.some((s) => s.id === selectedStoreId)) {
      setSelectedStoreId(stores[0].id);
    }
  }, [stores, selectedStoreId]);

  const registerMutation = useMutation({
    mutationFn: () =>
      api.registerMerchantDevice({
        name: terminalName.trim(),
        store_id: selectedStoreId || stores[0]?.id,
        device_type: "browser-rgb",
      }),
    onSuccess: async () => {
      setTerminalName("");
      setFormError(null);
      await queryClient.invalidateQueries({ queryKey: ["merchantDevices"] });
      await queryClient.invalidateQueries({ queryKey: ["records"] });
    },
    onError: (err: unknown) => {
      setFormError(
        err instanceof Error && err.message
          ? err.message
          : "Failed to register POS terminal.",
      );
    },
  });

  function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (terminalName.trim().length < 2) {
      setFormError("Enter a descriptive terminal name (at least 2 characters).");
      return;
    }
    setFormError(null);
    registerMutation.mutate();
  }

  return (
    <div style={{ display: "grid", gap: "1.5rem" }}>
      <PageTitle
        tag="Store Management"
        title="POS Terminals"
        subtitle="Manage registered POS terminals and assigned stores for Browser Camera checkouts."
      />

      {/* Register POS Terminal */}
      <div className="fintech-card" style={{ padding: "1.5rem", maxWidth: "680px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.75rem" }}>
          <Plus size={18} style={{ color: "#0d9488" }} />
          <h2 style={{ fontSize: "1.02rem", fontWeight: 700, margin: 0, color: "var(--text)" }}>
            Register New POS Terminal
          </h2>
        </div>

        <form onSubmit={handleRegisterSubmit} style={{ display: "grid", gap: "0.85rem" }}>
          <div>
            <label htmlFor="store-terminal-name" style={{ fontSize: "0.8rem", fontWeight: 700, display: "block", marginBottom: "0.3rem" }}>
              Terminal Name
            </label>
            <input
              id="store-terminal-name"
              type="text"
              value={terminalName}
              onChange={(e) => setTerminalName(e.target.value)}
              placeholder="e.g. Front Counter Web POS"
              style={{
                width: "100%",
                padding: "0.6rem 0.75rem",
                borderRadius: "0.5rem",
                border: "1px solid var(--line)",
                background: "var(--panel)",
                color: "var(--text)",
                fontSize: "0.88rem",
              }}
            />
          </div>

          {stores.length > 0 && (
            <div>
              <label htmlFor="store-terminal-store" style={{ fontSize: "0.8rem", fontWeight: 700, display: "block", marginBottom: "0.3rem" }}>
                Assigned Store
              </label>
              <select
                id="store-terminal-store"
                value={selectedStoreId}
                onChange={(e) => setSelectedStoreId(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.6rem 0.75rem",
                  borderRadius: "0.5rem",
                  border: "1px solid var(--line)",
                  background: "var(--panel)",
                  color: "var(--text)",
                  fontSize: "0.88rem",
                }}
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.id}) • {s.status}
                  </option>
                ))}
              </select>
            </div>
          )}

          {formError && (
            <div style={{ fontSize: "0.8rem", color: "#dc2626", fontWeight: 600 }}>
              {formError}
            </div>
          )}

          <div>
            <Button
              type="submit"
              disabled={registerMutation.isPending || stores.length === 0}
              style={{ background: "#0d9488", color: "#ffffff" }}
            >
              <ScanLine size={15} />
              {registerMutation.isPending ? "Registering…" : "Register POS Terminal"}
            </Button>
          </div>
        </form>
      </div>

      {/* Registered POS Terminals Table */}
      <div className="fintech-card" style={{ padding: "1.5rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "0.75rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Store size={18} style={{ color: "#0d9488" }} />
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0, color: "var(--text)" }}>
              Registered POS Terminals ({devices.length})
            </h2>
          </div>
          <span style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
            Terminal activation toggles are governed by platform administrators.
          </span>
        </div>

        {devicesQuery.isPending ? (
          <Loading label="Loading registered POS terminals…" />
        ) : devicesQuery.isError ? (
          <Failure error={devicesQuery.error} retry={() => void devicesQuery.refetch()} />
        ) : devices.length === 0 ? (
          <Empty>No POS terminals registered yet. Use the form above to add one for your store.</Empty>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Terminal Name &amp; ID</th>
                  <th>Assigned Store</th>
                  <th>Device Type</th>
                  <th>Status</th>
                  <th>Terminal Note</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((dev) => (
                  <tr key={dev.id}>
                    <td>
                      <strong>{dev.name}</strong>
                      <small className="cell-id">{dev.id}</small>
                    </td>
                    <td>{dev.store_name || dev.store_id}</td>
                    <td style={{ fontFamily: "monospace", fontSize: "0.82rem" }}>
                      {dev.device_type}
                    </td>
                    <td>
                      <Badge value={dev.status || "Inactive"} />
                    </td>
                    <td style={{ color: "var(--muted)", fontSize: "0.84rem" }}>
                      {dev.message || "Ready for Browser Camera checkout"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
