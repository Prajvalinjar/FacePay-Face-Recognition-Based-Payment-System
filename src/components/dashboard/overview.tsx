"use client";
import Link from "next/link";
import Image from "next/image";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  ScanFace,
  Users,
  ShieldCheck,
  ScanLine,
  CalendarDays,
  Radio,
  Activity,
  ArrowUpRight,
  ArrowDownRight,
  Layers,
  Hand,
  ClipboardList,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { type Dashboard, type Person, type Role } from "@/types";
import { formatNumber, dateText } from "@/lib/utils";
import {
  Badge,
  Empty,
  PageTitle,
  Failure,
  Loading,
} from "@/components/ui/common";
import { Button } from "@/components/ui/button";
export function Overview({
  role,
  me,
  initial,
  preview = false,
}: {
  role: Role;
  me?: Person | null;
  initial?: Dashboard;
  preview?: boolean;
}) {
  const [days, setDays] = useState(7);
  const query = useQuery({
    queryKey: ["dashboard", role, me?.id, days, preview],
    queryFn: () => api.dashboard(days, preview),
    initialData: days === 7 ? initial : undefined,
  });
  const d = query.data;
  const root = "/" + role + "/";
  const pct = d?.checks ? (100 * d.matched) / d.checks : 0;
  const delta = d?.previousChecks
    ? Math.round((100 * (d.checks - d.previousChecks)) / d.previousChecks)
    : null;
  const stats = d
    ? [
        {
          name: "Identifications",
          value: formatNumber(d.checks),
          icon: ScanFace,
          color: "mint",
          foot:
            delta === null
              ? "No previous period"
              : Math.abs(delta) + "% vs. previous period",
          trend: delta,
        },
        {
          name: "Match rate",
          value: pct.toFixed(1) + "%",
          icon: ShieldCheck,
          color: "violet",
          foot: "Across selected period",
        },
        {
          name:
            role === "admin"
              ? "Registered users"
              : role === "store"
                ? "Active devices"
                : "Active templates",
          value: formatNumber(
            role === "admin"
              ? d.users
              : role === "store"
                ? d.active
                : d.enrolled,
          ),
          icon: role === "admin" ? Users : Layers,
          color: "blue",
          foot:
            role === "admin"
              ? "Workspace directory"
              : role === "store"
                ? "Available at your stores"
                : "Your enrollment records",
        },
        {
          name:
            role === "admin"
              ? "Active devices"
              : role === "store"
                ? "Unmatched scans"
                : "Enrollment status",
          value:
            role === "admin"
              ? d.active + " / " + d.devices
              : role === "store"
                ? formatNumber(d.checks - d.matched)
                : d.enrolled
                  ? "Enrolled"
                  : "Pending",
          icon: role === "user" ? ScanFace : ScanLine,
          color: "amber",
          foot:
            role === "admin"
              ? "Registered scanner fleet"
              : role === "store"
                ? "Across selected period"
                : "Current template status",
        },
      ]
    : [];
  return (
    <>
      <PageTitle
        tag="Operations console"
        title={
          role === "admin"
            ? "System overview"
            : role === "store"
              ? "Store overview"
              : "My dashboard"
        }
        subtitle={
          role === "admin"
            ? "Monitor identification activity, enrollment, and device health."
            : role === "store"
              ? "Manage your scanners and review store identification activity."
              : "Manage your face biometric identity and review your recent activity."
        }
      >
        <label className="period">
          <CalendarDays size={16} />
          <select
            aria-label="Dashboard period"
            value={days}
            onChange={(e) => setDays(+e.target.value)}
          >
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
        </label>
      </PageTitle>
      {query.isError ? (
        <Failure error={query.error} retry={() => query.refetch()} />
      ) : !d ? (
        <Loading />
      ) : (
        <>
          <section className="fleet-banner">
            <div className="technical-grid" />
            <div className="banner-copy">
              <div className="banner-kicker">
                <Radio size={14} />
                {role === "user" ? "Enrollment station" : "Device network"}
              </div>
              <h2>
                {role === "user"
                  ? "Face enrollment"
                  : role === "store"
                    ? "Identification station"
                    : "Scanner fleet"}
              </h2>
              <p>
                {role === "user" ? (
                  "Capture and review your facial biometric identity."
                ) : (
                  <>
                    <span className="lit-dot" />
                    {d.active} of {d.devices} registered devices active
                  </>
                )}
              </p>
              <Link
                href={
                  root +
                  (role === "user"
                    ? "enroll"
                    : role === "store"
                      ? "identify"
                      : "devices")
                }
                className="banner-link"
              >
                {role === "user"
                  ? "Open enrollment"
                  : role === "store"
                    ? "Start identification"
                    : "View devices"}
                <Chevron />
              </Link>
            </div>
            <div className="scanner-frame">
              <Image
                src="/scanner.webp"
                alt="Concept desktop FacePay terminal scanner"
                width={780}
                height={500}
                priority
                unoptimized
              />
            </div>
            <div className="banner-target" aria-hidden="true">
              ⌖
            </div>
          </section>
          <section className="stats" aria-label="Workspace metrics">
            {stats.map((s) => (
              <article className="stat card" key={s.name}>
                <div className="stat-name">
                  <span className={"glyph " + s.color}>
                    <s.icon size={17} />
                  </span>
                  {s.name}
                </div>
                <strong>{s.value}</strong>
                <small>
                  {s.trend != null &&
                    (s.trend >= 0 ? (
                      <ArrowUpRight className="up" size={14} />
                    ) : (
                      <ArrowDownRight size={14} />
                    ))}
                  {s.foot}
                </small>
              </article>
            ))}
          </section>
          <div className="chart-grid">
            <section className="card chart-card">
              <div className="panel-title">
                <div>
                  <span className="kicker">Analytics</span>
                  <h2>Identification activity</h2>
                </div>
                <Activity className="muted" size={18} />
              </div>
              <div className="legend">
                <span>
                  <i className="mint-dot" />
                  Matched
                </span>
                <span>
                  <i className="purple-dot" />
                  Other outcomes
                </span>
              </div>
              <div
                className="chart"
                role="img"
                aria-label={
                  "Identification activity over " +
                  days +
                  " days. " +
                  d.matched +
                  " matched out of " +
                  d.checks +
                  " attempts."
                }
              >
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <AreaChart
                    data={d.series}
                    margin={{ top: 12, right: 8, left: -20, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="0%"
                          stopColor="#00a985"
                          stopOpacity={0.23}
                        />
                        <stop
                          offset="100%"
                          stopColor="#00a985"
                          stopOpacity={0.01}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      vertical={false}
                      stroke="var(--line)"
                      strokeDasharray="3 4"
                    />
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
              </div>
            </section>
            <section className="card breakdown">
              <div className="panel-title">
                <div>
                  <span className="kicker">Results</span>
                  <h2>Match distribution</h2>
                </div>
                <ScanFace size={18} className="muted" />
              </div>
              <div
                className="ring"
                style={{
                  background:
                    "conic-gradient(#16a881 0 " +
                    pct +
                    "%, var(--ring-rest) " +
                    pct +
                    "% 100%)",
                }}
              >
                <div>
                  <strong>
                    {pct.toFixed(1)}
                    <small>%</small>
                  </strong>
                  <span>Match rate</span>
                </div>
              </div>
              <div className="break-item">
                <span>
                  <i className="mint-dot" />
                  Matched
                </span>
                <b>{formatNumber(d.matched)}</b>
              </div>
              <div className="break-item">
                <span>
                  <i className="purple-dot" />
                  Other outcomes
                </span>
                <b>{formatNumber(d.checks - d.matched)}</b>
              </div>
            </section>
          </div>
          <section className="card">
            <div className="panel-title table-head">
              <div>
                <span className="kicker">Activity log</span>
                <h2>Recent identifications</h2>
              </div>
              {role !== "user" && (
                <Button asChild size="sm" variant="outline">
                  <Link href={root + "identifications"}>View logs</Link>
                </Button>
              )}
            </div>
            {!d.recent.length ? (
              <Empty>No identification activity in this period.</Empty>
            ) : (
              <div
                className="table-scroll"
                tabIndex={0}
                role="region"
                aria-label="Recent identification records"
              >
                <table>
                  <thead>
                    <tr>
                      <th>Identity</th>
                      <th>Store</th>
                      <th>Device</th>
                      <th>Time (IST)</th>
                      <th>Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.recent.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <span className="identity">
                            <span className="tiny-avatar">
                              {r.status === "Matched"
                                ? r.name
                                    .split(" ")
                                    .slice(0, 2)
                                    .map((n) => n[0])
                                    .join("")
                                : "?"}
                            </span>
                            {r.name}
                          </span>
                        </td>
                        <td>{r.detail}</td>
                        <td className="mono">{r.deviceId}</td>
                        <td>{dateText(r.created, true)}</td>
                        <td>
                          <Badge value={r.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {role === "user" && (
            <Button asChild variant="outline">
              <Link href="/user/enrollments">
                <ClipboardList size={16} />
                Enrollment history
              </Link>
            </Button>
          )}
        </>
      )}
    </>
  );
}
function Chevron() {
  return <span aria-hidden="true">›</span>;
}
