"use client";

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

export function OverviewVolumeChart({
  data,
}: {
  data: Array<{ label: string; matched: number; unknown: number }>;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <AreaChart
        data={data}
        margin={{ top: 12, right: 8, left: -20, bottom: 0 }}
      >
        <defs>
          <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#00a985" stopOpacity={0.23} />
            <stop offset="100%" stopColor="#00a985" stopOpacity={0.01} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 4" />
        <XAxis
          dataKey="label"
          axisLine={false}
          tickLine={false}
          minTickGap={28}
          tick={{ fontSize: 11, fill: "var(--muted)" }}
          dy={6}
        />
        <YAxis
          axisLine={false}
          tickLine={false}
          allowDecimals={false}
          tick={{ fontSize: 11, fill: "var(--muted)" }}
        />
        <Tooltip
          contentStyle={{
            background: "var(--panel)",
            borderColor: "var(--line)",
            borderRadius: 8,
          }}
        />
        <Area
          name="Matched"
          isAnimationActive={false}
          type="monotone"
          dataKey="matched"
          stroke="#079a79"
          strokeWidth={2.7}
          fill="url(#areaFill)"
        />
        <Area
          name="Other outcomes"
          isAnimationActive={false}
          type="monotone"
          dataKey="unknown"
          stroke="#9282c1"
          strokeDasharray="4 3"
          strokeWidth={2}
          fill="none"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
