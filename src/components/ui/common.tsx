import {
  Activity,
  AlertCircle,
  Inbox,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import { Button } from "./button";
export function Brand() {
  return (
    <span className="brand">
      <span className="brand-mark">
        <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
          <g stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            {/* Corner brackets */}
            <path d="M6 14V9a3 3 0 0 1 3-3h5M26 6h5a3 3 0 0 1 3 3v5M34 26v5a3 3 0 0 1-3 3h-5M14 34H9a3 3 0 0 1-3-3v-5" />
            {/* Face oval */}
            <ellipse cx="20" cy="19" rx="7.5" ry="9" strokeWidth="2" />
            {/* Eyes & smile */}
            <circle cx="17.5" cy="17" r="1" fill="currentColor" />
            <circle cx="22.5" cy="17" r="1" fill="currentColor" />
            <path d="M17.5 22.5a3.5 3.5 0 0 0 5 0" strokeWidth="1.8" />
          </g>
        </svg>
      </span>
      FacePay
    </span>
  );
}
export function Badge({ value }: { value: string }) {
  const norm = value.trim().toUpperCase();
  const tone = [
    "ACTIVE",
    "COMPLETED",
    "MATCHED",
    "READY",
    "RECORDED",
    "SUCCEEDED",
  ].includes(norm)
    ? "good"
    : ["FAILED", "REJECTED", "TIMEOUT", "CANCELLED", "EXPIRED"].includes(norm)
      ? "bad"
      : "neutral";
  return (
    <span className={"badge " + tone}>
      <i />
      {value}
    </span>
  );
}
export function Loading({ label = "Loading workspace…" }: { label?: string }) {
  return (
    <div className="notice" role="status">
      <LoaderCircle className="spin" />
      {label}
    </div>
  );
}
export function Failure({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  return (
    <div className="notice fail" role="alert">
      <AlertCircle size={18} />
      <span>{error instanceof Error ? error.message : String(error)}</span>
      {retry && (
        <Button variant="outline" size="sm" onClick={retry}>
          Retry
        </Button>
      )}
    </div>
  );
}
export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="empty">
      <Inbox />
      <p>{children}</p>
    </div>
  );
}
export function PageTitle({
  tag,
  title,
  subtitle,
  children,
}: {
  tag: string;
  title: string;
  subtitle: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="page-head">
      <div>
        <div className="eyebrow">
          <Activity size={14} />
          {tag}
        </div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {children}
    </header>
  );
}
export function Simulated() {
  return (
    <span className="demo-tag">
      <ShieldCheck size={13} />
      Simulated data
    </span>
  );
}
