"use client";
import { Failure } from "@/components/ui/common";
export default function ErrorPage({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <main id="main" className="standalone">
      <h1>Workspace unavailable</h1>
      <Failure
        error="We couldn’t load this page. Check the service connection and try again."
        retry={reset}
      />
    </main>
  );
}
