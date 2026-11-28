"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History, Download, Search, CheckCircle2, FileText, ArrowUpRight, Filter } from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Loading, Badge } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

export function MerchantTransactionsFeature() {
  const [search, setSearch] = useState("");
  const txQuery = useQuery({
    queryKey: ["merchantTransactions"],
    queryFn: () => api.merchantTransactions(),
  });

  const txs = txQuery.data || [];
  const filtered = txs.filter(
    (t) =>
      (t.customer_name || "").toLowerCase().includes(search.toLowerCase()) ||
      (t.session_id || "").toLowerCase().includes(search.toLowerCase()),
  );

  const totalVolume = filtered.reduce((acc, t) => acc + (t.amount_rupees || 0), 0);

  return (
    <div style={{ display: "grid", gap: "1.5rem" }}>
      <PageTitle
        tag="Store Management"
        title="Store Transactions Log"
        subtitle="All biometric checkouts and customer authorizations processed at this retail store."
      />

      <div className="fintech-card" style={{ padding: "1.5rem" }}>
        {/* Search & Stats Bar */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "1rem",
            marginBottom: "1.25rem",
          }}
        >
          <div style={{ position: "relative", width: "100%", maxWidth: "360px" }}>
            <Search
              size={16}
              style={{
                position: "absolute",
                left: "0.85rem",
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--muted)",
              }}
            />
            <input
              type="text"
              placeholder="Search customer name or transaction ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: "100%",
                padding: "0.6rem 0.8rem 0.6rem 2.4rem",
                borderRadius: "0.5rem",
                border: "1px solid var(--line)",
                fontSize: "0.88rem",
                background: "var(--panel)",
                color: "var(--text)",
              }}
            />
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "1rem", fontSize: "0.85rem", color: "var(--muted)" }}>
            <span>
              Showing <strong style={{ color: "var(--text)" }}>{filtered.length}</strong> transactions
            </span>
            <span>•</span>
            <span>
              Volume: <strong style={{ color: "#059669" }}>₹{totalVolume.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
            </span>
          </div>
        </div>

        {txQuery.isLoading ? (
          <div style={{ padding: "4rem", textAlign: "center" }}>
            <Loading label="Loading store transactions..." />
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ textAlign: "center", padding: "4rem 1rem", color: "var(--muted)" }}>
            <History size={42} style={{ margin: "0 auto 0.75rem", opacity: 0.35 }} />
            <p style={{ margin: 0, fontSize: "0.95rem" }}>No matching store transactions found.</p>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.88rem" }}>
              <thead>
                <tr
                  style={{
                    borderBottom: "1px solid var(--line)",
                    textAlign: "left",
                    color: "var(--muted)",
                    fontSize: "0.74rem",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                  }}
                >
                  <th style={{ padding: "0.85rem 1rem" }}>ORDER ID &amp; DATE</th>
                  <th style={{ padding: "0.85rem 1rem" }}>CUSTOMER NAME</th>
                  <th style={{ padding: "0.85rem 1rem" }}>TERMINAL NODE</th>
                  <th style={{ padding: "0.85rem 1rem", textAlign: "right" }}>AMOUNT</th>
                  <th style={{ padding: "0.85rem 1rem", textAlign: "center" }}>STATUS</th>
                  <th style={{ padding: "0.85rem 1rem", textAlign: "center" }}>RECEIPT</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => (
                  <tr
                    key={t.id}
                    style={{
                      borderBottom: "1px solid var(--line)",
                      transition: "background 0.15s ease",
                    }}
                  >
                    <td style={{ padding: "1rem" }}>
                      <div style={{ fontFamily: "monospace", fontSize: "0.82rem", fontWeight: 700 }}>
                        PP-TXN-{t.session_id ? t.session_id.slice(0, 8).toUpperCase() : t.id.slice(0, 8).toUpperCase()}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.2rem" }}>
                        {new Date(t.created_at).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                    </td>
                    <td style={{ padding: "1rem" }}>
                      <div style={{ fontWeight: 700, color: "var(--text)" }}>{t.customer_name || "Enrolled Customer"}</div>
                      <div
                        style={{
                          fontSize: "0.75rem",
                          color: "#059669",
                          display: "flex",
                          alignItems: "center",
                          gap: "0.3rem",
                          marginTop: "0.15rem",
                        }}
                      >
                        <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#059669" }} />
                        <span>Biometric Verified</span>
                      </div>
                    </td>
                    <td style={{ padding: "1rem", fontFamily: "monospace", fontSize: "0.82rem", color: "var(--muted)" }}>
                      {t.device_id || "PALMPAY-TERM-001"}
                    </td>
                    <td style={{ padding: "1rem", textAlign: "right", fontWeight: 800, fontSize: "1rem", color: "#059669" }}>
                      +₹{t.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td style={{ padding: "1rem", textAlign: "center" }}>
                      <Badge value={t.status || "SUCCEEDED"} />
                    </td>
                    <td style={{ padding: "1rem", textAlign: "center" }}>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.35rem",
                          fontSize: "0.76rem",
                          color: "var(--muted)",
                          fontFamily: "monospace",
                        }}
                      >
                        <FileText size={14} />
                        {t.receipt_number || `REC-${t.id.slice(0, 6).toUpperCase()}`}
                      </span>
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
