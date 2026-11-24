import Link from "next/link";
export default function NotFound() {
  return (
    <main className="standalone" id="main">
      <h1>Page unavailable</h1>
      <p>This FacePay route could not be found.</p>
      <Link href="/" className="btn primary">
        Open workspace
      </Link>
    </main>
  );
}
