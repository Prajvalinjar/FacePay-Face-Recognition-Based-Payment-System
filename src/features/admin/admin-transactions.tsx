"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History, Search, RefreshCw, ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Failure, Badge } from "@/components/ui/common";
import { DirectoryTableSkeleton } from "@/components/ui/skeletons";
import { Button } from "@/components/ui/button";

const PAGE_SIZE = 25;

export function AdminTransactionsFeature() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const txQuery = useQuery({
    queryKey: ["adminTransactions"],
    queryFn: () => api.adminTransactions(),
    staleTime: 20_000,
    placeholderData: (prev) => prev,
  });

  const txs = txQuery.data || [];
  const filtered = txs.filter((t) =>
    (t.customer_name || "").toLowerCase().includes(search.toLowerCase()) ||
    (t.store_name || "").toLowerCase().includes(search.toLowerCase()) ||
    (t.receipt_number || "").toLowerCase().includes(search.toLowerCase()) ||
    (t.session_id || t.id || "").toLowerCase().includes(search.toLowerCase())
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleTxs =
    filtered.length > PAGE_SIZE
      ? filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
      : filtered;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.75rem" }}>
      <PageTitle
        tag="Platform Governance"
        title="Live Retail Transactions Monitor"
        subtitle="Global cross-merchant biometric payment sessions with immutable double-entry ledger settlement."
      />

      <div className="card" style={{ padding: "1.25rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1.25rem" }}>
          <div style={{ position: "relative", width: "100%", maxWidth: "340px" }}>
            <Search size={16} style={{ position: "absolute", left: "0.75rem", top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }} />
            <input
              type="text"
              placeholder="Search store, customer, or transaction ID..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              style={{
                width: "100%",
                padding: "0.55rem 0.75rem 0.55rem 2.25rem",
                borderRadius: "0.5rem",
                border: "1px solid var(--line)",
                fontSize: "0.85rem",
              }}
            />
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", fontSize: "0.85rem", color: "var(--muted)" }}>
            <span>
              Showing <strong>{filtered.length}</strong> recorded demo authorizations
            </span>
            <button
              type="button"
              className="btn ghost"
              onClick={() => void txQuery.refetch()}
              disabled={txQuery.isFetching}
            >
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        </div>

        {txQuery.isLoading ? (
          <DirectoryTableSkeleton rows={6} />
        ) : txQuery.isError ? (
          <Failure
            error={txQuery.error}
            retry={() => void txQuery.refetch()}
          />
        ) : filtered.length === 0 ? (
          <div style={{ textAlign: "center", padding: "4rem 1rem", color: "var(--muted)" }}>
            <History size={40} style={{ margin: "0 auto 0.75rem", opacity: 0.4 }} />
            <p>{txs.length === 0 ? "No transactions recorded yet." : "No transactions found matching your search."}</p>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--line)", textAlign: "left", color: "var(--muted)", fontSize: "0.75rem", textTransform: "uppercase" }}>
                  <th style={{ padding: "0.75rem 1rem" }}>TXN ID & DATE</th>
                  <th style={{ padding: "0.75rem 1rem" }}>MERCHANT</th>
                  <th style={{ padding: "0.75rem 1rem" }}>CUSTOMER</th>
                  <th style={{ padding: "0.75rem 1rem" }}>TERMINAL NODE</th>
                  <th style={{ padding: "0.75rem 1rem", textAlign: "right" }}>AMOUNT (DEMO)</th>
                  <th style={{ padding: "0.75rem 1rem", textAlign: "center" }}>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {visibleTxs.map((t) => {
                  const displayRef = t.receipt_number || (t.session_id ? t.session_id.slice(0, 10).toUpperCase() : t.id.slice(0, 10).toUpperCase());
                  const merchantLabel = t.store_name || "—";
                  return (
                  <tr key={t.id} style={{ borderBottom: "1px solid var(--line)" }}>
                    <td style={{ padding: "1rem" }}>
                      <div style={{ fontFamily: "monospace", fontSize: "0.8rem" }}>{displayRef}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.15rem" }}>
                        {new Date(t.created_at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                      </div>
                    </td>
                    <td style={{ padding: "1rem", fontWeight: 600 }}>{merchantLabel}</td>
                    <td style={{ padding: "1rem" }}>
                      <div style={{ fontWeight: 600 }}>{t.customer_name || "—"}</div>
                      {t.customer_email && (
                        <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>{t.customer_email}</div>
                      )}
                    </td>
                    <td style={{ padding: "1rem", fontFamily: "monospace", fontSize: "0.8rem", color: "var(--muted)" }}>
                      {t.device_id || "—"}
                    </td>
                    <td style={{ padding: "1rem", textAlign: "right", fontWeight: 800, fontSize: "0.95rem" }}>
                      ₹{t.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td style={{ padding: "1rem", textAlign: "center" }}>
                      <Badge value={t.status || "—"} />
                    </td>
                  </tr>
                );
                })}
              </tbody>
            </table>
          </div>
        )}

        {filtered.length > PAGE_SIZE && (
          <footer className="pagination" style={{ marginTop: "1rem" }}>
            <span>
              Page {safePage} of {totalPages}
            </span>
            <div>
              <Button
                size="icon"
                variant="outline"
                aria-label="Previous transactions page"
                disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}
              >
                <ChevronLeft size={16} />
              </Button>
              <Button
                size="icon"
                variant="outline"
                aria-label="Next transactions page"
                disabled={safePage >= totalPages}
                onClick={() => setPage(safePage + 1)}
              >
                <ChevronRight size={16} />
              </Button>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}
