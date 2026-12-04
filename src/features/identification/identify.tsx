"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ScanFace } from "lucide-react";
import { CaptureStation } from "@/components/camera/capture-station";
import { Review } from "@/components/camera/palm-camera";
import { api } from "@/lib/api/client";
import type { Capture } from "@/types";
import {
  PageTitle,
  Failure,
  Loading,
  Badge,
  Empty,
} from "@/components/ui/common";
import { Button } from "@/components/ui/button";
export function Identify({ mock }: { mock: boolean }) {
  const [selected, setSelected] = useState("");
  const [sample, setSample] = useState<Capture | null>(null);
  const [scenario, setScenario] = useState("Matched");
  const cache = useQueryClient();
  const devices = useQuery({
    queryKey: ["store-active-devices"],
    queryFn: async () => {
      const params = new URLSearchParams({ status: "Active", size: "100" });
      const all = await api.records("devices", params);
      const combined = [...(all.items || [])];
      for (let i = 2; i <= all.pages; i++) {
        params.set("page", String(i));
        const next = await api.records("devices", params);
        combined.push(...(next.items || []));
      }
      return Array.from(
        new Map(combined.filter((d) => Boolean(d?.id)).map((d) => [d.id, d])).values()
      );
    },
  });
  const deviceList = Array.from(
    new Map((devices.data || []).filter((d) => Boolean(d?.id)).map((d) => [d.id, d])).values()
  );
  const device = selected || deviceList[0]?.id || "";
  const identify = useMutation({
    mutationFn: async () => {
      if (mock) await new Promise((r) => setTimeout(r, 450));
      return api.identify(device, sample!, mock ? scenario : undefined);
    },
    onSuccess: () => setSample(null),
    onSettled: () => {
      void cache.invalidateQueries({ queryKey: ["records"] });
      void cache.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
  function reset() {
    setSample(null);
    identify.reset();
  }
  return (
    <>
      <PageTitle
        tag="Store Management"
        title="Identify Customer"
        subtitle="Use your Browser Camera to capture a live face and verify an enrolled customer."
      />
      <div className="workflow-grid">
        <section className="card form-card stack">
          {devices.isPending ? (
            <Loading label="Loading POS terminals…" />
          ) : devices.error ? (
            <Failure error={devices.error} retry={() => devices.refetch()} />
          ) : !deviceList.length ? (
            <Empty>No active POS terminals are assigned to your stores.</Empty>
          ) : identify.isPending ? (
            <Loading label="Awaiting identification result…" />
          ) : identify.data ? (
            <>
              <ScanFace className="large-icon" />
              <Badge value={identify.data.status} />
              <h2>
                {identify.data.status === "Matched"
                  ? identify.data.name
                  : identify.data.status === "Unknown"
                    ? "Unknown user"
                    : "Capture rejected"}
              </h2>
              <p>
                {identify.data.status === "Unknown"
                  ? "The service found no matching identity."
                  : identify.data.status === "Rejected"
                    ? "Capture a new sample and try again."
                    : "User ID · " + identify.data.userId}
              </p>
              {mock && (
                <p className="hint">
                  Simulated result supplied by the mock service.
                </p>
              )}
              <p className="mono">{identify.data.id}</p>
              <div className="actions">
                <Button onClick={reset}>Start another scan</Button>
                <Link className="btn outline" href="/store/identifications">
                  View logs
                </Link>
              </div>
            </>
          ) : (
            <>
              {sample ? (
                <>
                  <h2>Review identification capture</h2>
                  <Review sample={sample} />
                  {identify.error && <Failure error={identify.error} />}
                  <div className="actions">
                    <Button onClick={() => identify.mutate()}>
                      {identify.error
                        ? "Retry submission"
                        : "Submit for identification"}
                    </Button>
                    <Button variant="outline" onClick={reset}>
                      Retake
                    </Button>
                  </div>
                </>
              ) : (
                <CaptureStation
                  key={device}
                  deviceId={device}
                  mock={mock}
                  browserOnly
                  purpose="payment"
                  onCapture={setSample}
                />
              )}
              <label className="field">
                POS Terminal
                <select
                  value={device}
                  onChange={(e) => {
                    setSelected(e.target.value);
                    reset();
                  }}
                >
                  {deviceList.map((d, idx) => (
                    <option key={`dev-${d.id}-${idx}`} value={d.id}>
                      {d.name} · {d.detail}
                    </option>
                  ))}
                </select>
              </label>
              {mock && (
                <label className="field">
                  Simulated response
                  <select
                    value={scenario}
                    onChange={(e) => {
                      setScenario(e.target.value);
                      reset();
                    }}
                  >
                    {["Matched", "Unknown", "Rejected", "Timeout"].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
        </section>
        <aside className="card form-card workflow-aside">
          <ScanFace />
          <h2>Browser Camera</h2>
          <p>
            {device
              ? "Active POS Terminal selected. Start the Browser Camera to capture a live customer face."
              : "Select an active POS Terminal before starting a scan."}
          </p>
          <hr />
          <p>
            Each completed attempt records its store, POS terminal, time, and
            match result.
          </p>
        </aside>
      </div>
    </>
  );
}
