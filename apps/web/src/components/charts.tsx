"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const axis = { stroke: "#52525b", fontSize: 12, tickLine: false, axisLine: false } as const;
const tooltipStyle = {
  contentStyle: { background: "#18181b", border: "1px solid #3f3f46", borderRadius: 8, fontSize: 12 },
  labelStyle: { color: "#a1a1aa" },
};

export function RevenueChart({ data, currency }: { data: { date: string; revenue: number; units: number }[]; currency: string }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <defs>
          <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity={0.4} />
            <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#27272a" vertical={false} />
        <XAxis dataKey="date" {...axis} />
        <YAxis {...axis} width={60} />
        <Tooltip
          {...tooltipStyle}
          formatter={(v: number, name: string) => (name === "revenue" ? [`${v.toFixed(2)} ${currency}`, "Выручка"] : [v, "Продажи, шт"])}
        />
        <Area type="monotone" dataKey="revenue" stroke="#10b981" fill="url(#rev)" strokeWidth={2} />
        <Area type="monotone" dataKey="units" stroke="#38bdf8" fill="transparent" strokeWidth={1.5} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function BarsChart({ data, label }: { data: { label: string; count: number }[]; label: string }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid stroke="#27272a" vertical={false} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} width={40} allowDecimals={false} />
        <Tooltip {...tooltipStyle} cursor={{ fill: "#27272a" }} formatter={(v: number) => [v, label]} />
        <Bar dataKey="count" fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function HistoryChart({
  data,
  lines,
  reversed = false,
}: {
  data: Record<string, string | number | null>[];
  lines: { key: string; label: string; color: string }[];
  reversed?: boolean;
}) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid stroke="#27272a" vertical={false} />
        <XAxis dataKey="t" {...axis} />
        <YAxis {...axis} width={50} reversed={reversed} allowDecimals={false} />
        <Tooltip {...tooltipStyle} />
        {lines.map((l) => (
          <Line key={l.key} type="stepAfter" dataKey={l.key} name={l.label} stroke={l.color} dot={false} strokeWidth={2} connectNulls isAnimationActive={false} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
