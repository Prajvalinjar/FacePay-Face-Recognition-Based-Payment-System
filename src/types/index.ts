export const roles = ["user", "store", "admin", "agent"] as const;
export type Role = (typeof roles)[number];
export const resources = [
  "users",
  "stores",
  "owners",
  "devices",
  "enrollments",
  "templates",
  "identifications",
  "audit",
] as const;
export type Resource = (typeof resources)[number];
export interface Person {
  id: string;
  name: string;
  email: string;
  role: Role;
  phone: string;
  workspace?: string;
}
export interface Item {
  id: string;
  name: string;
  detail: string;
  status: string;
  created: string;
  storeId?: string;
  deviceId?: string;
  userId?: string;
  score?: number;
  version?: number;
  execution_mode?: string;
}
export interface Page {
  items: Item[];
  total: number;
  page: number;
  pages: number;
}
export interface Point {
  label: string;
  matched: number;
  unknown: number;
}
export interface Dashboard {
  date: string;
  checks: number;
  matched: number;
  users: number;
  active: number;
  devices: number;
  enrolled: number;
  series: Point[];
  previousChecks: number;
  recent: Item[];
  fleet: Item[];
}
export interface Job {
  id: string;
  status: "capturing" | "processing" | "completed" | "failed";
  required: number;
  count: number;
  message?: string;
}
export type Outcome = "Matched" | "Unknown" | "Rejected";
export interface Capture {
  source: "fixture" | "browser-rgb" | "nir-device" | "face-scanner";
  image?: string;
  sampleId: string;
  captureId?: string;
}
export interface Settings {
  workspace: string;
  pageSize: number;
}
export interface Scanner {
  id: string;
  name: string;
  ready: boolean;
  message: string;
}

export interface Wallet {
  id: string;
  user_id: string;
  balance_paise: number;
  balance_rupees: number;
  currency: string;
  wallet_type: string;
  status: string;
  daily_spent_paise: number;
  daily_limit_paise: number;
}

export interface LedgerEntry {
  id: string;
  entry_type: "debit" | "credit";
  amount_paise: number;
  amount_rupees: number;
  balance_after_rupees: number;
  created_at: string;
}

export interface Transaction {
  id: string;
  transaction_type: string;
  amount_paise: number;
  amount_rupees: number;
  description: string;
  status: string;
  created_at: string;
  entries?: LedgerEntry[];
}

export interface WalletHistory {
  balance_paise: number;
  balance_rupees: number;
  transactions: Transaction[];
}

export interface Receipt {
  id: string;
  receipt_number: string;
  merchant_name: string;
  customer_name: string;
  amount_paise: number;
  amount_rupees: number;
  timestamp: string;
}

export interface PaymentSession {
  id: string;
  store_id: string;
  device_id: string;
  merchant_user_id: string;
  customer_user_id?: string | null;
  customer_name?: string | null;
  amount_paise: number;
  amount_rupees: number;
  status:
    | "CREATED"
    | "AWAITING_SCAN"
    | "IDENTIFIED"
    | "AWAITING_AUTHORIZATION"
    | "SUCCEEDED"
    | "FAILED"
    | "CANCELLED"
    | "EXPIRED"
    | "REFUNDED";
  failure_reason?: string | null;
  receipt?: Receipt | null;
  challenge_nonce?: string | null;
  liveness_status?: string | null;
  liveness_score?: number | null;
  attack_type?: string | null;
  capture_auth_token?: string | null;
  execution_mode?: string;
  expires_at: string;
  created_at: string;
}
