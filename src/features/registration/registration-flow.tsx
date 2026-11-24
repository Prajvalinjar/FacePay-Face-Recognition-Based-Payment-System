"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Home,
  Calendar,
  Clock,
  Phone,
  MapPin,
  CheckCircle2,
  ShieldCheck,
  ArrowRight,
  Sparkles,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Loading, Badge } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

export function RegistrationFeature() {
  const queryClient = useQueryClient();
  const [selectedTab, setSelectedTab] = useState<"center" | "home">("center");
  
  // Home registration form state
  const [address, setAddress] = useState("402, Lotus Towers, Indiranagar, Bengaluru");
  const [date, setDate] = useState("2026-10-14");
  const [timeSlot, setTimeSlot] = useState("Afternoon: 02:00 PM - 04:00 PM");
  const [phone, setPhone] = useState("+91 98765 43210");
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const centersQuery = useQuery({
    queryKey: ["registrationCenters"],
    queryFn: () => api.registrationCenters(),
  });

  const appointmentsQuery = useQuery({
    queryKey: ["myAppointments"],
    queryFn: () => api.myAppointments(),
  });

  const bookMutation = useMutation({
    mutationFn: (data: {
      complete_address: string;
      preferred_date: string;
      preferred_time: string;
      customer_phone: string;
      appointment_type: string;
    }) => api.bookAppointment(data),
    onSuccess: () => {
      setSuccessMsg("Biometric visit scheduled successfully! Field agent Vikram Patel has been assigned.");
      void queryClient.invalidateQueries({ queryKey: ["myAppointments"] });
      setTimeout(() => setSuccessMsg(null), 6000);
    },
  });

  function handleSubmitHomeVisit(e: React.FormEvent) {
    e.preventDefault();
    bookMutation.mutate({
      complete_address: address,
      preferred_date: date,
      preferred_time: timeSlot,
      customer_phone: phone,
      appointment_type: "home_visit",
    });
  }

  const centers = centersQuery.data || [
    { id: "CTR-01", name: "PalmPay Bandra West Lounge", address: "Linking Road, Bandra West", distance_km: 2.4, available_slots: 8 },
    { id: "CTR-02", name: "PalmPay Bellandur Tech Park Kiosk", address: "Ecospace Business Park, Bellandur", distance_km: 3.1, available_slots: 12 },
    { id: "CTR-03", name: "PalmPay Connaught Place Lounge", address: "Barakhamba Road, Connaught Place", distance_km: 4.5, available_slots: 5 },
    { id: "CTR-04", name: "PalmPay Cyber City Center", address: "DLF Cyber City, Phase 2", distance_km: 5.8, available_slots: 14 },
    { id: "CTR-05", name: "PalmPay HITEC City Hub", address: "Madhapur, HITEC City", distance_km: 6.2, available_slots: 9 },
    { id: "CTR-06", name: "PalmPay HSR Layout Center", address: "Sector 1, HSR Layout", distance_km: 1.8, available_slots: 15 },
  ];

  const myAppointments = appointmentsQuery.data || [];

  return (
    <>
      <div style={{ maxWidth: "860px", margin: "0 auto" }}>
        {/* Header */}
        <div style={{ textAlign: "center", marginBottom: "1.75rem" }}>
          <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#7c3aed", letterSpacing: "0.08em", textTransform: "uppercase" }}>
            Onboarding Workflow
          </span>
          <h1 style={{ fontSize: "2rem", fontWeight: 800, margin: "0.35rem 0 0.5rem", color: "var(--text)" }}>
            Complete Your Biometric Registration
          </h1>
          <p style={{ color: "var(--muted)", fontSize: "0.95rem", maxWidth: "600px", margin: "0 auto" }}>
            Connect your biometric identity with your account. Choose how you would like to enroll.
          </p>

          <div style={{ marginTop: "1rem" }}>
            <Link
              href="/user/enroll"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.5rem",
                color: "#7c3aed",
                fontWeight: 600,
                fontSize: "0.875rem",
                textDecoration: "none",
                background: "rgba(124, 58, 237, 0.08)",
                padding: "0.4rem 1rem",
                borderRadius: "9999px",
                border: "1px solid rgba(124, 58, 237, 0.2)",
              }}
            >
              <Sparkles size={15} />
              <span>Demonstration Shortcut: Launch Instant Webcam Scanner Now →</span>
            </Link>
          </div>
        </div>

        {/* Tab Toggle: Option 1 vs Option 2 */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem", marginBottom: "1.75rem" }}>
          <button
            type="button"
            onClick={() => setSelectedTab("center")}
            style={{
              padding: "1.25rem",
              borderRadius: "1rem",
              border: selectedTab === "center" ? "2px solid #7c3aed" : "1px solid var(--line)",
              background: selectedTab === "center" ? "rgba(124, 58, 237, 0.04)" : "var(--panel)",
              cursor: "pointer",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "0.35rem",
              textAlign: "center",
              boxShadow: selectedTab === "center" ? "0 4px 14px rgba(124, 58, 237, 0.12)" : "none",
            }}
          >
            <Building2 size={24} style={{ color: selectedTab === "center" ? "#7c3aed" : "var(--muted)" }} />
            <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>Option 1</span>
            <span style={{ fontSize: "1rem", fontWeight: 700, color: selectedTab === "center" ? "#7c3aed" : "var(--text)" }}>Visit Registration Center</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedTab("home")}
            style={{
              padding: "1.25rem",
              borderRadius: "1rem",
              border: selectedTab === "home" ? "2px solid #7c3aed" : "1px solid var(--line)",
              background: selectedTab === "home" ? "rgba(124, 58, 237, 0.04)" : "var(--panel)",
              cursor: "pointer",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "0.35rem",
              textAlign: "center",
              boxShadow: selectedTab === "home" ? "0 4px 14px rgba(124, 58, 237, 0.12)" : "none",
            }}
          >
            <Home size={24} style={{ color: selectedTab === "home" ? "#7c3aed" : "var(--muted)" }} />
            <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>Option 2</span>
            <span style={{ fontSize: "1rem", fontWeight: 700, color: selectedTab === "home" ? "#7c3aed" : "var(--text)" }}>Home Registration</span>
          </button>
        </div>

        {/* Tab Content: Option 1 (Visit Center) */}
        {selectedTab === "center" && (
          <div className="card" style={{ padding: "1.75rem", borderRadius: "1rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
              <div>
                <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>Find a Registration Center</h2>
                <p style={{ fontSize: "0.85rem", color: "var(--muted)", margin: "0.25rem 0 0" }}>
                  Certified multi-spectral biometric scanning lounges with certified enrollment specialists
                </p>
              </div>
              <span style={{ fontSize: "0.75rem", fontWeight: 600, color: "#7c3aed", background: "rgba(124, 58, 237, 0.1)", padding: "0.3rem 0.75rem", borderRadius: "9999px" }}>
                Bengaluru Metro Hubs
              </span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
              {centers.map((c) => (
                <div
                  key={c.id}
                  style={{
                    padding: "1rem 1.25rem",
                    borderRadius: "0.75rem",
                    border: "1px solid var(--line)",
                    background: "var(--panel)",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                  }}
                >
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.35rem" }}>
                      <strong style={{ fontSize: "0.95rem" }}>{c.name}</strong>
                      <span style={{ fontSize: "0.75rem", color: "#059669", fontWeight: 600 }}>{c.distance_km} km away</span>
                    </div>
                    <div style={{ fontSize: "0.8rem", color: "var(--muted)", display: "flex", alignItems: "center", gap: "0.3rem" }}>
                      <MapPin size={13} />
                      <span>{c.address}</span>
                    </div>
                  </div>
                  <div style={{ marginTop: "1rem", display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid var(--line)", paddingTop: "0.6rem" }}>
                    <span style={{ fontSize: "0.75rem", color: "#7c3aed", fontWeight: 600 }}>{c.available_slots} slots today</span>
                    <button
                      type="button"
                      onClick={() => alert(`Appointment booked at ${c.name} for tomorrow 11:00 AM!`)}
                      style={{
                        padding: "0.35rem 0.85rem",
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        background: "#7c3aed",
                        color: "#fff",
                        border: "none",
                        borderRadius: "0.4rem",
                        cursor: "pointer",
                      }}
                    >
                      Book Slot
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab Content: Option 2 (Home Registration Form) */}
        {selectedTab === "home" && (
          <div className="card" style={{ padding: "1.75rem", borderRadius: "1rem" }}>
            <h2 style={{ fontSize: "1.2rem", fontWeight: 700, margin: "0 0 0.35rem" }}>Register from Home</h2>
            <p style={{ fontSize: "0.875rem", color: "var(--muted)", margin: "0 0 1.5rem" }}>
              An authorized registration agent will visit your location with secure biometric capture hardware.
            </p>

            {successMsg && (
              <div style={{ padding: "0.85rem 1rem", background: "rgba(16, 185, 129, 0.1)", border: "1px solid #10b981", borderRadius: "0.5rem", color: "#059669", fontSize: "0.875rem", display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1.25rem" }}>
                <CheckCircle2 size={18} />
                <span>{successMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmitHomeVisit} style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
              <div>
                <label style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--muted)", display: "block", marginBottom: "0.35rem" }}>
                  Your Complete Address
                </label>
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "0.75rem",
                    borderRadius: "0.5rem",
                    border: "1px solid var(--line)",
                    fontSize: "0.95rem",
                    background: "var(--panel)",
                    color: "var(--text)",
                  }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                <div>
                  <label style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--muted)", display: "block", marginBottom: "0.35rem" }}>
                    Preferred Date
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "0.75rem",
                      borderRadius: "0.5rem",
                      border: "1px solid var(--line)",
                      fontSize: "0.95rem",
                      background: "var(--panel)",
                      color: "var(--text)",
                    }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--muted)", display: "block", marginBottom: "0.35rem" }}>
                    Preferred Time
                  </label>
                  <select
                    value={timeSlot}
                    onChange={(e) => setTimeSlot(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "0.75rem",
                      borderRadius: "0.5rem",
                      border: "1px solid var(--line)",
                      fontSize: "0.95rem",
                      background: "var(--panel)",
                      color: "var(--text)",
                    }}
                  >
                    <option>Morning: 10:00 AM - 12:00 PM</option>
                    <option>Afternoon: 02:00 PM - 04:00 PM</option>
                    <option>Evening: 05:00 PM - 07:00 PM</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--muted)", display: "block", marginBottom: "0.35rem" }}>
                  Contact Number
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "0.75rem",
                    borderRadius: "0.5rem",
                    border: "1px solid var(--line)",
                    fontSize: "0.95rem",
                    background: "var(--panel)",
                    color: "var(--text)",
                  }}
                />
              </div>

              <div
                style={{
                  padding: "0.85rem 1rem",
                  background: "rgba(124, 58, 237, 0.05)",
                  border: "1px solid rgba(124, 58, 237, 0.2)",
                  borderRadius: "0.5rem",
                  color: "#6d28d9",
                  fontSize: "0.85rem",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.6rem",
                }}
              >
                <ShieldCheck size={20} style={{ flexShrink: 0 }} />
                <span>Our agent (Vikram Patel) carries official digital credentials, identity badges, and ISO-certified biometric capture hardware.</span>
              </div>

              <Button
                type="submit"
                disabled={bookMutation.isPending}
                style={{
                  padding: "0.85rem",
                  fontSize: "1rem",
                  fontWeight: 600,
                  background: "#7c3aed",
                  color: "#fff",
                  borderRadius: "0.5rem",
                }}
              >
                {bookMutation.isPending ? "Scheduling Visit..." : "Schedule Home Biometric Visit →"}
              </Button>
            </form>
          </div>
        )}

        {/* Existing Tracked Appointments */}
        {myAppointments.length > 0 && (
          <div className="card" style={{ marginTop: "1.75rem", padding: "1.5rem", borderRadius: "1rem" }}>
            <h3 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: "1rem" }}>My Scheduled Appointments</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              {myAppointments.map((a: any) => (
                <div
                  key={a.id}
                  style={{
                    padding: "0.85rem 1rem",
                    borderRadius: "0.5rem",
                    background: "var(--hover)",
                    border: "1px solid var(--line)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{a.complete_address}</div>
                    <div style={{ fontSize: "0.78rem", color: "var(--muted)", marginTop: "2px" }}>
                      {a.preferred_date} • {a.preferred_time} • Assigned Agent: {a.agent_name}
                    </div>
                  </div>
                  <Badge value={a.status} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
