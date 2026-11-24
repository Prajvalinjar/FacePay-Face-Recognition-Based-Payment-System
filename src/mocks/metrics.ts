import type { Dashboard, Item, Resource, Person } from "@/types";
export function scoped(
  records: Record<Resource, Item[]>,
  key: Resource,
  person: Person,
) {
  if (person.role === "admin") return records[key];
  if (person.role === "user")
    return records[key].filter(
      (row) => row.userId === person.id || row.id === person.id,
    );
  const ids = records.stores
    .filter((store) => store.userId === person.id)
    .map((s) => s.id);
  return records[key].filter((row) =>
    key === "stores" ? ids.includes(row.id) : ids.includes(row.storeId || ""),
  );
}
export function overview(
  records: Record<Resource, Item[]>,
  days: number,
  person?: Person,
  now = new Date(),
): Dashboard {
  const rows = (key: Resource) =>
    person ? scoped(records, key, person) : records[key];
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - days + 1);
  const history = rows("identifications");
  const current = history.filter((r) => Date.parse(r.created) >= +start);
  const fleet = rows("devices");
  const series = Array.from({ length: days }, (_, i) => {
    const d = new Date(+start + i * 86400000);
    const items = current.filter(
      (x) => x.created.slice(0, 10) === d.toISOString().slice(0, 10),
    );
    return {
      label: d.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        timeZone: "UTC",
      }),
      matched: items.filter((x) => x.status === "Matched").length,
      unknown: items.filter((x) => x.status !== "Matched").length,
    };
  });
  return {
    date: now.toISOString(),
    checks: current.length,
    matched: current.filter((x) => x.status === "Matched").length,
    users: rows("users").length,
    active: fleet.filter((x) => x.status === "Active").length,
    devices: fleet.length,
    enrolled: rows("templates").filter((x) => x.status === "Active").length,
    previousChecks: history.filter(
      (x) =>
        Date.parse(x.created) < +start &&
        Date.parse(x.created) >= +start - days * 86400000,
    ).length,
    series,
    recent: current
      .slice()
      .sort((a, b) => b.created.localeCompare(a.created))
      .slice(0, 5),
    fleet,
  };
}
