import React from "react";

export function SkeletonBlock({
  width = "100%",
  height = "16px",
  radius = "8px",
  style,
}: {
  width?: string;
  height?: string;
  radius?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      aria-hidden="true"
      className="fp-skeleton"
      style={{
        width,
        height,
        borderRadius: radius,
        ...style,
      }}
    />
  );
}

export function ChartSkeleton({ height = 240 }: { height?: number }) {
  return (
    <div
      aria-hidden="true"
      style={{
        width: "100%",
        height: `${height}px`,
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        gap: "0.75rem",
        padding: "0.75rem",
        borderRadius: "0.75rem",
        border: "1px solid var(--line)",
        background: "var(--panel)",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-end", gap: "0.55rem", height: "100%" }}>
        {[38, 62, 48, 76, 54, 88, 68, 52].map((pct, idx) => (
          <SkeletonBlock
            key={idx}
            width="100%"
            height={`${pct}%`}
            radius="6px 6px 2px 2px"
          />
        ))}
      </div>
    </div>
  );
}

export function DirectoryTableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div style={{ display: "grid", gap: "0.75rem", padding: "0.5rem 0" }} aria-hidden="true">
      <div style={{ display: "grid", gridTemplateColumns: "2fr 2fr 1fr 1fr", gap: "0.75rem", paddingBottom: "0.5rem", borderBottom: "1px solid var(--line)" }}>
        <SkeletonBlock width="70%" height="12px" />
        <SkeletonBlock width="60%" height="12px" />
        <SkeletonBlock width="55%" height="12px" />
        <SkeletonBlock width="45%" height="12px" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          style={{
            display: "grid",
            gridTemplateColumns: "2fr 2fr 1fr 1fr",
            gap: "0.75rem",
            alignItems: "center",
            padding: "0.45rem 0",
          }}
        >
          <SkeletonBlock width="82%" height="15px" />
          <SkeletonBlock width="74%" height="14px" />
          <SkeletonBlock width="64%" height="22px" radius="999px" />
          <SkeletonBlock width="56%" height="14px" />
        </div>
      ))}
    </div>
  );
}

export function OverviewSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }} aria-hidden="true">
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(auto-fit, minmax(200px, 1fr))`,
          gap: "1rem",
        }}
      >
        {Array.from({ length: cards }).map((_, i) => (
          <div key={i} className="card" style={{ padding: "1.15rem", display: "grid", gap: "0.65rem" }}>
            <SkeletonBlock width="55%" height="12px" />
            <SkeletonBlock width="45%" height="28px" />
            <SkeletonBlock width="70%" height="12px" />
          </div>
        ))}
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
          gap: "1.25rem",
        }}
      >
        <div className="card" style={{ padding: "1.25rem", display: "grid", gap: "0.9rem" }}>
          <SkeletonBlock width="42%" height="18px" />
          <ChartSkeleton height={210} />
        </div>
        <div className="card" style={{ padding: "1.25rem", display: "grid", gap: "0.85rem" }}>
          <SkeletonBlock width="48%" height="18px" />
          <SkeletonBlock width="100%" height="56px" />
          <SkeletonBlock width="100%" height="56px" />
          <SkeletonBlock width="100%" height="56px" />
        </div>
      </div>
    </div>
  );
}

export function WorkspaceLoadingSkeleton() {
  return (
    <div
      data-testid="workspace-loading-skeleton"
      role="status"
      aria-label="Loading section"
      style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}
    >
      <div
        className="card"
        style={{
          padding: "1.25rem 1.5rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "1rem",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "grid", gap: "0.55rem", flex: "1 1 280px" }}>
          <SkeletonBlock width="140px" height="12px" radius="999px" />
          <SkeletonBlock width="260px" height="26px" />
          <SkeletonBlock width="340px" height="14px" />
        </div>
        <SkeletonBlock width="128px" height="38px" radius="10px" />
      </div>
      <OverviewSkeleton cards={4} />
    </div>
  );
}
