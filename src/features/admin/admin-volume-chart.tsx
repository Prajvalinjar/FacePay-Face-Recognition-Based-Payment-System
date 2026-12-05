"use client";

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";

export function AdminVolumeChart({
  data,
}: {
  data: Array<{ hour: string; amount_rupees: number; transaction_count?: number }>;
}) {
  return (
    <div style={{ width: "100%", height: "230px" }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="adminVolumeGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#7c3aed" stopOpacity={0.3} />
              <stop offset="95%" stopColor="#7c3aed" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
          <XAxis dataKey="hour" tick={{ fontSize: 11, fill: "#64748b" }} />
          <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
          <Tooltip
            formatter={(val) => [`₹${Number(val || 0).toLocaleString("en-IN")} (Demo)`, "Cleared Volume"]}
          />
          <Area
            type="monotone"
            dataKey="amount_rupees"
            stroke="#7c3aed"
            strokeWidth={2.5}
            fillOpacity={1}
            fill="url(#adminVolumeGrad)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
