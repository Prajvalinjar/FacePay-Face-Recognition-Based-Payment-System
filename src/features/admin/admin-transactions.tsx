"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History, ShieldCheck, Download, Search, CheckCircle2 } from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Loading, Badge } from "@/components/ui/common";

export function AdminTransactionsFeature() {
  const [search, setSearch] = useState("");
  const txQuery = useQuery({
    queryKey: ["adminTransactions"],
    queryFn: () => api.adminTransactions(),
  });

  const txs = txQuery.data || [];
  const filtered = txs.filter((t: any) =>
    (t.customer_name || "").toLowerCase().includes(search.toLowerCase()) ||
    (t.store_name || "").toLowerCase().includes(search.toLowerCase()) ||
    (t.session_id || "").toLowerCase().includes(search.toLowerCase())
  );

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
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: "100%",
                padding: "0.55rem 0.75rem 0.55rem 2.25rem",
                borderRadius: "0.5rem",
                border: "1px solid var(--line)",
                fontSize: "0.85rem",
              }}
            />
          </div>

          <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
            Showing <strong>{filtered.length}</strong> real-time authorizations
          </div>
        </div>

        {txQuery.isLoading ? (
          <div style={{ padding: "3rem", textAlign: "center" }}><Loading /></div>
        ) : filtered.length === 0 ? (
          <div style={{ textAlign: "center", padding: "4rem 1rem", color: "var(--muted)" }}>
            <History size={40} style={{ margin: "0 auto 0.75rem", opacity: 0.4 }} />
            <p>No transactions found matching your search.</p>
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
                  <th style={{ padding: "0.75rem 1rem", textAlign: "right" }}>AMOUNT</th>
                  <th style={{ padding: "0.75rem 1rem", textAlign: "center" }}>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t: any) => (
                  <tr key={t.id} style={{ borderBottom: "1px solid var(--line)" }}>
                    <td style={{ padding: "1rem" }}>
                      <div style={{ fontFamily: "monospace", fontSize: "0.8rem" }}>PP-TXN-{t.session_id ? t.session_id.slice(0, 8).toUpperCase() : t.id.slice(0, 8).toUpperCase()}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.15rem" }}>
                        {new Date(t.created_at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                      </div>
                    </td>
                    <td style={{ padding: "1rem", fontWeight: 600 }}>{t.store_name || "D-Mart Retail"}</td>
                    <td style={{ padding: "1rem" }}>
                      <div style={{ fontWeight: 600 }}>{t.customer_name || "Enrolled Customer"}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>{t.customer_email || "customer@facepay.local"}</div>
                    </td>
                    <td style={{ padding: "1rem", fontFamily: "monospace", fontSize: "0.8rem", color: "var(--muted)" }}>
                      {t.device_id || "FACEPAY-TERM-001"}
                    </td>
                    <td style={{ padding: "1rem", textAlign: "right", fontWeight: 800, fontSize: "0.95rem" }}>
                      ₹{t.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td style={{ padding: "1rem", textAlign: "center" }}>
                      <Badge value={t.status || "SUCCEEDED"} />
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
