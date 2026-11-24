"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Calendar,
  Clock,
  MapPin,
  Phone,
  CheckCircle2,
  ScanFace,
  Radio,
  ExternalLink,
  ChevronRight,
  ShieldCheck,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Loading, Badge, Empty } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

export function AgentDashboardFeature() {
  const queryClient = useQueryClient();

  const overviewQuery = useQuery({
    queryKey: ["agentOverview"],
    queryFn: () => api.agentOverview(),
  });

  const assignmentsQuery = useQuery({
    queryKey: ["agentAssignments"],
    queryFn: () => api.agentAssignments(),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api.updateAssignment(id, { status }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["agentAssignments"] });
      void queryClient.invalidateQueries({ queryKey: ["agentOverview"] });
    },
  });

  const overview = overviewQuery.data || {
    name: "Vikram Patel",
    agent_code: "PP-AGT-4401",
    certification: "L2 CERTIFIED",
    hub: "Koramangala Hub",
    scanner_id: "#AGT-04",
    scanner_name: "Portable USB Biometric Scanner",
    battery_pct: 94,
    status: "Active",
    todays_visits: 2,
    pending_requests: 0,
    active_assignments: 0,
    completed_registrations: 0,
  };

  const assignments = assignmentsQuery.data || [
    {
      id: "APT-001",
      customer_name: "shreyash desai",
      customer_phone: "+91 9890319154",
      complete_address: "402, Lotus Towers, Indiranagar, Bengaluru",
      preferred_date: "2026-10-14",
      preferred_time: "02:30 PM",
      status: "ASSIGNED",
    },
    {
      id: "APT-002",
      customer_name: "Rajesh Verma",
      customer_phone: "+91 9820112345",
      complete_address: "402, Lotus Towers, Indiranagar, Bengaluru",
      preferred_date: "2026-10-14",
      preferred_time: "02:30 PM",
      status: "ASSIGNED",
    },
  ];

  return (
    <>
      {/* Blue Hero Banner */}
      <div
        style={{
          background: "linear-gradient(135deg, #1e3a8a 0%, #1d4ed8 50%, #2563eb 100%)",
          borderRadius: "1rem",
          padding: "1.75rem 2rem",
          color: "#ffffff",
          marginBottom: "1.5rem",
          boxShadow: "0 10px 20px -5px rgba(37, 99, 235, 0.3)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div>
          <span style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#bfdbfe" }}>
            PalmPay Field Registration Agent
          </span>
          <h1 style={{ fontSize: "1.85rem", fontWeight: 800, margin: "0.25rem 0 0.35rem" }}>Agent Dashboard</h1>
          <p style={{ margin: 0, fontSize: "0.85rem", color: "#dbeafe" }}>
            Field kit: {overview.scanner_name} • {overview.hub}
          </p>
        </div>
        <Link
          href="/agent/biometrics"
          style={{
            padding: "0.65rem 1.25rem",
            background: "#ffffff",
            color: "#1d4ed8",
            borderRadius: "0.5rem",
            fontWeight: 700,
            fontSize: "0.875rem",
            display: "inline-flex",
            alignItems: "center",
            gap: "0.4rem",
            textDecoration: "none",
            boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
          }}
        >
          <ScanFace size={16} />
          <span>Launch Biometric Workstation</span>
        </Link>
      </div>

      {/* 4 Stat Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "1rem", marginBottom: "1.75rem" }}>
        <div className="card" style={{ padding: "1.25rem", borderRadius: "0.75rem" }}>
          <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>Today&apos;s Visits</span>
          <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "var(--text)", margin: "0.25rem 0" }}>
            {overview.todays_visits}
          </div>
          <span style={{ fontSize: "0.75rem", color: "#2563eb", fontWeight: 600 }}>Doorstep appointments</span>
        </div>

        <div className="card" style={{ padding: "1.25rem", borderRadius: "0.75rem" }}>
          <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>Pending Requests</span>
          <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "var(--text)", margin: "0.25rem 0" }}>
            {overview.pending_requests}
          </div>
          <span style={{ fontSize: "0.75rem", color: "#f59e0b", fontWeight: 600 }}>Needs confirmation</span>
        </div>

        <div className="card" style={{ padding: "1.25rem", borderRadius: "0.75rem" }}>
          <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>Active Assignments</span>
          <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "var(--text)", margin: "0.25rem 0" }}>
            {overview.active_assignments}
          </div>
          <span style={{ fontSize: "0.75rem", color: "#7c3aed", fontWeight: 600 }}>In transit / at location</span>
        </div>

        <div className="card" style={{ padding: "1.25rem", borderRadius: "0.75rem" }}>
          <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>Completed Registrations</span>
          <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "var(--text)", margin: "0.25rem 0" }}>
            {overview.completed_registrations}
          </div>
          <span style={{ fontSize: "0.75rem", color: "#059669", fontWeight: 600 }}>Biometric IDs issued</span>
        </div>
      </div>

      {/* Doorstep Home Visits Queue Table */}
      <div className="card" style={{ padding: "1.5rem", borderRadius: "1rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
          <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>Doorstep Home Visits Queue</h2>
          <span style={{ fontSize: "0.78rem", color: "var(--muted)" }}>{assignments.length} requests registered</span>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--line)", textAlign: "left", color: "var(--muted)", fontSize: "0.75rem", textTransform: "uppercase" }}>
                <th style={{ padding: "0.75rem" }}>Customer</th>
                <th style={{ padding: "0.75rem" }}>Address</th>
                <th style={{ padding: "0.75rem" }}>Date</th>
                <th style={{ padding: "0.75rem" }}>Time</th>
                <th style={{ padding: "0.75rem" }}>Status</th>
                <th style={{ padding: "0.75rem", textAlign: "right" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {assignments.map((item: any) => (
                <tr key={item.id} style={{ borderBottom: "1px solid var(--line)" }}>
                  <td style={{ padding: "0.85rem 0.75rem" }}>
                    <div style={{ fontWeight: 600 }}>{item.customer_name}</div>
                    <div style={{ fontSize: "0.75rem", color: "var(--muted)", display: "flex", alignItems: "center", gap: "0.25rem" }}>
                      <Phone size={12} />
                      <span>{item.customer_phone}</span>
                    </div>
                  </td>
                  <td style={{ padding: "0.85rem 0.75rem", maxWidth: "260px" }}>
                    <div style={{ display: "flex", alignItems: "flex-start", gap: "0.3rem" }}>
                      <MapPin size={14} style={{ color: "var(--muted)", flexShrink: 0, marginTop: "2px" }} />
                      <span style={{ color: "var(--text)" }}>{item.complete_address}</span>
                    </div>
                  </td>
                  <td style={{ padding: "0.85rem 0.75rem", whiteSpace: "nowrap" }}>{item.preferred_date}</td>
                  <td style={{ padding: "0.85rem 0.75rem", whiteSpace: "nowrap" }}>{item.preferred_time}</td>
                  <td style={{ padding: "0.85rem 0.75rem" }}>
                    <Badge value={item.status} />
                  </td>
                  <td style={{ padding: "0.85rem 0.75rem", textAlign: "right" }}>
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
                      {item.status === "ASSIGNED" && (
                        <button
                          type="button"
                          onClick={() => updateMutation.mutate({ id: item.id, status: "IN_PROGRESS" })}
                          style={{
                            padding: "0.35rem 0.75rem",
                            fontSize: "0.75rem",
                            fontWeight: 600,
                            borderRadius: "0.35rem",
                            border: "1px solid #2563eb",
                            background: "rgba(37, 99, 235, 0.1)",
                            color: "#2563eb",
                            cursor: "pointer",
                          }}
                        >
                          Start Visit
                        </button>
                      )}
                      <Link
                        href="/agent/biometrics"
                        style={{
                          padding: "0.35rem 0.75rem",
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          borderRadius: "0.35rem",
                          background: "#2563eb",
                          color: "#fff",
                          textDecoration: "none",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.25rem",
                        }}
                      >
                        <ScanFace size={13} />
                        <span>Biometrics</span>
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
