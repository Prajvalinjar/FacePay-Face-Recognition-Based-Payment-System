export const titles = {
  users: "Users",
  stores: "Stores",
  owners: "Store owners",
  devices: "Devices",
  enrollments: "Enrollments",
  templates: "Biometric templates",
  identifications: "Identification logs",
  audit: "Audit logs",
};
export const roleTitles = {
  admin: "Super Admin",
  user: "Customer Portal",
  store: "Merchant Portal",
  agent: "Field Agent",
};
export const lifecycle = ["Active", "Inactive"] as const;
export const statuses = {
  users: lifecycle,
  stores: lifecycle,
  devices: lifecycle,
  owners: ["Pending", ...lifecycle],
  templates: lifecycle,
  enrollments: ["Capturing", "Processing", "Completed", "Failed"],
  identifications: ["Matched", "Unknown", "Rejected", "Timeout"],
  audit: ["Recorded"],
} as const;
