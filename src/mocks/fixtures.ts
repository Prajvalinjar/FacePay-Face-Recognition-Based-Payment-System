import {
  resources,
  type Resource,
  type Item,
  type Person,
  type Job,
  type Settings,
} from "@/types";
export interface Account extends Person {
  hash: string;
  status: string;
}
export interface State {
  records: Record<Resource, Item[]>;
  accounts: Account[];
  sessions: Record<string, { id: string; expires: number }>;
  resets: Record<string, { id: string; expires: number }>;
  jobs: Record<
    string,
    Job & { userId: string; samples: string[]; finish: number; fail: boolean }
  >;
  settings: Settings;
}
const people = [
  "Aanya Shah",
  "Rohan Patil",
  "Isha Kulkarni",
  "Arjun Mehta",
  "Diya Desai",
  "Vihaan Rao",
  "Anaya Joshi",
  "Kabir Nair",
  "Mira Kulkarni",
  "Aditya Inamdar",
  "Tara Shah",
  "Dev Sharma",
];
export function createFixtures(now = Date.now()) {
  const records = Object.fromEntries(
    resources.map((k) => [k, []]),
  ) as unknown as Record<Resource, Item[]>;
  const past = (days: number) => new Date(now - days * 86400000).toISOString();
  const make = (
    id: string,
    name: string,
    detail: string,
    status = "Active",
    days = 12,
  ): Item => ({ id, name, detail, status, created: past(days) });
  for (let i = 0; i < 48; i++) {
    const name =
      people[i % people.length] +
      (i >= 12 ? " " + ["K.", "P.", "S."][Math.floor(i / 12) - 1] : "");
    const id = "USR-" + String(1001 + i);
    records.users.push(
      make(
        id,
        name,
        i === 0 ? "user@facepay.test" : "member" + (i + 1) + "@example.test",
        "Active",
        35 + i,
      ),
    );
    if (i % 7 !== 4) {
      records.templates.push({
        ...make("TPL-" + i, name, "Template version 1"),
        userId: id,
        version: 1,
      });
      records.enrollments.push({
        ...make("ENR-" + i, name, "3 samples received", "Completed", 8 + i / 2),
        userId: id,
      });
    }
  }
  const storeNames = [
    "Central Market",
    "Riverside Store",
    "Campus Hub",
    "West End",
  ];
  for (let i = 0; i < 4; i++) {
    records.owners.push(
      make(
        "OWN-" + (101 + i),
        ["Neel Patil", "Siya Shah", "Amit Rao", "Maya Joshi"][i],
        i === 0 ? "store@facepay.test" : "owner" + i + "@example.test",
      ),
    );
    records.stores.push({
      ...make(
        "STR-" + (101 + i),
        storeNames[i],
        ["Rajarampuri", "Tarabai Park", "University Road", "Shahupuri"][i],
      ),
      userId: records.owners[i].id,
    });
  }
  for (let i = 0; i < 8; i++)
    records.devices.push({
      ...make(
        "DEV-" + (101 + i),
        "Scanner " + String(i + 1).padStart(2, "0"),
        storeNames[i % 4],
        i === 6 ? "Inactive" : "Active",
      ),
      storeId: records.stores[i % 4].id,
    });
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  for (let ago = 59; ago >= 0; ago--) {
    const count =
      [24, 31, 27, 42, 35, 47, 38, 29, 37, 30, 48, 39, 53, 46][
        (60 - ago) % 14
      ] + Math.floor((60 - ago) / 9);
    for (let k = 0; k < count; k++) {
      const i = (k + ago * 3) % records.users.length;
      const user = records.users[i];
      const device = records.devices[(k + ago) % 8];
      const unknown = (k + ago) % 19 === 0;
      const time =
        day.getTime() -
        ago * 86400000 +
        Math.floor(
          ((ago === 0 ? now - day.getTime() : 86400000) * (k + 1)) /
            (count + 1),
        );
      records.identifications.unshift({
        ...make(
          "ID-" + (10000 + records.identifications.length),
          unknown ? "Unknown user" : user.name,
          device.detail,
          unknown ? "Unknown" : "Matched",
        ),
        created: new Date(time).toISOString(),
        storeId: device.storeId,
        deviceId: device.id,
        userId: unknown ? undefined : user.id,
        score: unknown ? undefined : 0.93 + (k % 6) / 100,
      });
    }
  }
  records.audit = [
    make(
      "AUD-1001",
      "Workspace initialized",
      "FacePay simulator",
      "Recorded",
      60,
    ),
  ];
  return records;
}
export function blankState(hash: string): State {
  const records = createFixtures();
  return {
    records,
    accounts: [
      {
        id: "ADM-1001",
        name: "Alex Morgan",
        role: "admin",
        email: "admin@facepay.test",
        phone: "",
        status: "Active",
        hash,
      },
      ...(["users", "owners"] as const).map((key) => {
        const row = records[key][0];
        return {
          id: row.id,
          name: row.name,
          email: row.detail,
          role: key === "users" ? ("user" as const) : ("store" as const),
          phone: "",
          status: "Active",
          hash,
        };
      }),
    ],
    sessions: {},
    resets: {},
    jobs: {},
    settings: { workspace: "FacePay workspace", pageSize: 10 },
  };
}
