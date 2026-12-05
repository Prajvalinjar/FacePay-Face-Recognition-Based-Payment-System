"use client";

import { BarChart3 } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from "recharts";

export interface DailyTrendPoint {
  date: string;
  completedVolume: number;
  succeededCount: number;
  failedCount: number;
}

export function MerchantReportsCharts({ dailyTrends }: { dailyTrends: DailyTrendPoint[] }) {
  return (
    <div className="pos-two-col">
      <div className="fintech-card" style={{ padding: "1.5rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem" }}>
          <BarChart3 size={18} style={{ color: "#059669" }} />
          <h2 style={{ fontSize: "1.02rem", fontWeight: 700, margin: 0, color: "var(--text)" }}>
            Daily Completed Payment Volume (INR)
          </h2>
        </div>
        <div style={{ width: "100%", height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dailyTrends}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip formatter={(value) => [`₹${Number(value ?? 0).toLocaleString("en-IN")}`, "Completed Volume"]} />
              <Bar dataKey="completedVolume" name="Completed Volume (INR)" fill="#0d9488" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="fintech-card" style={{ padding: "1.5rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem" }}>
          <BarChart3 size={18} style={{ color: "#7c3aed" }} />
          <h2 style={{ fontSize: "1.02rem", fontWeight: 700, margin: 0, color: "var(--text)" }}>
            Succeeded vs. Failed / Cancelled Count
          </h2>
        </div>
        <div style={{ width: "100%", height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dailyTrends}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="succeededCount" name="Succeeded" fill="#10b981" radius={[4, 4, 0, 0]} />
              <Bar dataKey="failedCount" name="Failed / Cancelled / Expired" fill="#ef4444" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
