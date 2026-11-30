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
  email_verified?: boolean;
  phone_verified?: boolean;
  identity_verified?: boolean;
  identity_verification_level?: string;
  privacy_notice_accepted?: boolean;
  payment_eligible?: boolean;
  express_checkout_enabled?: boolean;
  express_max_amount_paise?: number;
  has_active_biometric?: boolean;
  biometric_status?: string | null;
  biometric_canonical_status?: string | null;
  biometric_label?: string | null;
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
  status: "capturing" | "processing" | "completed" | "failed" | "cancelled" | "expired";
  required: number;
  count: number;
  message?: string;
  challenge_nonce?: string | null;
  expires_at?: string | null;
  template_status?: string | null;
  payment_eligible?: boolean | null;
  liveness_status?: string | null;
  accepted_in_batch?: number | null;
  rejected_in_batch?: number | null;
  last_rejection?: string | null;
}
export type Outcome = "Matched" | "Unknown" | "Rejected";
export interface Capture {
  source: "fixture" | "browser-rgb" | "nir-device" | "face-scanner";
  image?: string;
  sampleId: string;
  captureId?: string;
  client_channel?: string;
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
  balance_after_paise?: number;
  balance_after_rupees: number;
  created_at: string;
}

export interface Transaction {
  id: string;
  transaction_type: string;
  direction?: "debit" | "credit";
  amount_paise: number;
  amount_rupees: number;
  signed_amount_paise?: number;
  signed_amount_rupees?: number;
  description: string;
  display_description?: string;
  reference?: string;
  counterparty?: string;
  payment_session_id?: string | null;
  receipt_number?: string | null;
  biometric_verified?: boolean;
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
  store_name?: string | null;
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
  liveness_challenge_type?: string | null;
  liveness_challenge_prompt?: string | null;
  liveness_challenge_nonce?: string | null;
  liveness_challenge_expires_at?: string | null;
  capture_auth_token?: string | null;
  pos_invoice_id?: string | null;
  authorized_at?: string | null;
  express_eligible?: boolean;
  express_consent_required?: boolean;
  express_ineligible_reason?: string | null;
  express_challenge_type?: string | null;
  express_challenge_prompt?: string | null;
  express_challenge_nonce?: string | null;
  express_challenge_expires_at?: string | null;
  express_max_amount_paise?: number | null;
  updated_customer_balance_paise?: number | null;
  updated_customer_balance_rupees?: number | null;
  updated_merchant_balance_paise?: number | null;
  updated_merchant_balance_rupees?: number | null;
  execution_mode?: string;
  expires_at: string;
  created_at: string;
}

export interface PendingPaymentApproval {
  session_id: string;
  store_id: string;
  store_name: string;
  merchant_user_id: string;
  device_id: string;
  amount_paise: number;
  amount_rupees: number;
  status: string;
  pos_invoice_id?: string | null;
  capture_auth_token: string;
  liveness_status?: string | null;
  liveness_score?: number | null;
  token_expires_at?: string | null;
  expires_at: string;
  created_at: string;
}

export interface POSCatalogItem {
  sku: string;
  name: string;
  subtitle: string;
  category: "Groceries" | "Household" | "Personal Care" | "Fresh" | string;
  price_paise: number;
  symbol: string;
}

export interface POSInvoiceLine {
  sku: string;
  name: string;
  subtitle?: string | null;
  unit_price_paise: number;
  quantity: number;
  line_total_paise: number;
}

export interface POSInvoice {
  id: string;
  invoice_reference: string;
  store_id: string;
  store_name?: string | null;
  device_id: string;
  merchant_user_id: string;
  payment_session_id?: string | null;
  status: string;
  currency: string;
  subtotal_paise: number;
  total_paise: number;
  total_rupees: number;
  line_items: POSInvoiceLine[];
  receipt_number?: string | null;
  paid_at?: string | null;
  created_at: string;
}

export interface POSCheckoutResponse {
  invoice: POSInvoice;
  payment_session: PaymentSession;
}

export interface CashfreeConfig {
  enabled: boolean;
  configured: boolean;
  mode: "sandbox";
  label: string;
}

export interface CashfreeOrder {
  id: string;
  order_id: string;
  cf_order_id?: string | null;
  payment_session_id: string;
  amount_paise: number;
  amount_rupees: number;
  currency: string;
  order_status: string;
  mode: "sandbox";
  label: string;
  created_at: string;
}

export interface CashfreeOrderStatusItem {
  id: string;
  order_id: string;
  cf_order_id?: string | null;
  cf_payment_id?: string | null;
  amount_paise: number;
  amount_rupees: number;
  currency: string;
  provider_mode?: string;
  order_status: string;
  attempt_status?: string | null;
  attempt_count?: number;
  payment_method?: string | null;
  upi_sub_method?: string | null;
  dummy_instrument?: string | null;
  bank_reference?: string | null;
  gateway_message?: string | null;
  failure_reason?: string | null;
  receipt_number?: string | null;
  credited: boolean;
  ledger_transaction_id?: string | null;
  verified_via?: string | null;
  expires_at?: string | null;
  paid_at?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface CashfreeVerifyResult {
  order: CashfreeOrderStatusItem;
  balance_paise: number;
  balance_rupees: number;
  credited_now: boolean;
  label: string;
}

export type DemoPaymentMethodId = "demo_upi" | "demo_card" | "demo_netbanking" | "demo_wallet";
export type DemoSubMethodId = "upi_app" | "upi_id" | "demo_qr" | "card" | "netbanking" | "external_wallet";

export interface DemoPaymentAttempt {
  id: string;
  order_id: string;
  attempt_number: number;
  provider: string;
  payment_method: DemoPaymentMethodId | string;
  sub_method: DemoSubMethodId | string;
  instrument_label: string;
  fictional_reference: string;
  attempt_status: string;
  failure_reason?: string | null;
  authorized_at?: string | null;
  completed_at?: string | null;
  created_at: string;
}

export interface GatewayConfig {
  payment_mode?: "development" | "sandbox" | "production";
  default_provider_mode: "demo_simulator" | "cashfree_sandbox";
  active_provider_mode: "demo_simulator" | "cashfree_sandbox";
  demo_mode_enabled?: boolean;
  cashfree_configured: boolean;
  cashfree_env: "sandbox";
  cashfree_sdk_mode?: "sandbox";
  cashfree_status_message: string;
  demo_simulator_available: boolean;
  default_method?: DemoPaymentMethodId;
  label: string;
  payment_methods: Array<{
    id: DemoPaymentMethodId;
    label: string;
    dummy_hint: string;
    badge?: string | null;
  }>;
}

export interface GatewayOrderResponse {
  order: CashfreeOrderStatusItem;
  latest_attempt?: DemoPaymentAttempt | null;
  customer_name?: string | null;
  payment_session_id?: string | null;
  label: string;
}

export interface GatewayReceipt {
  receipt_number: string;
  order_id: string;
  transaction_reference: string;
  fictional_upi_reference?: string | null;
  ledger_transaction_id: string;
  payment_method: string;
  sub_method?: string | null;
  dummy_instrument: string;
  amount_paise: number;
  amount_rupees: number;
  currency: string;
  provider_mode: string;
  customer_name?: string | null;
  wallet_balance_rupees: number;
  paid_at: string;
  disclaimer: string;
}

export interface GatewayOutcomeResponse {
  order: CashfreeOrderStatusItem;
  attempt?: DemoAttemptAlias | DemoPaymentAttempt | null;
  balance_paise: number;
  balance_rupees: number;
  credited_now: boolean;
  duplicate_ignored: boolean;
  receipt?: GatewayReceipt | null;
  label: string;
}

type DemoAttemptAlias = DemoPaymentAttempt;

export interface MerchantTransactionRecord {
  id: string;
  session_id?: string | null;
  order_id?: string | null;
  pos_invoice_id?: string | null;
  store_name?: string | null;
  customer_name?: string | null;
  customer_email?: string | null;
  device_id?: string | null;
  terminal_id?: string | null;
  receipt_number?: string | null;
  amount_paise?: number;
  amount_rupees: number;
  status?: string;
  created_at: string;
}

export interface MerchantAnalytics {
  today_sales_rupees: number;
  total_transactions: number;
  successful_transactions: number;
  failed_transactions: number;
  average_txn_rupees: number;
  store?: {
    id: string;
    name: string;
    status: string;
  } | null;
  approval_notification?: {
    id: string;
    title: string;
    message: string;
    created_at: string;
  } | null;
  terminal_node?: {
    device_id?: string;
    esp32_controller?: string;
    tof_sensor?: string;
    camera_stream?: string;
    firmware?: string;
    health_pct?: number;
  };
}

export interface RefundResult {
  amount_rupees: number;
  status?: string;
  message?: string;
}

export interface RegistrationCenter {
  id: string;
  name: string;
  address: string;
  city: string;
  hub_group?: string;
  distance_km?: number;
  available_slots?: number;
  status?: string;
}

export interface RegistrationAppointment {
  id: string;
  customer_id?: string;
  customer_name?: string;
  customer_phone?: string;
  complete_address: string;
  preferred_date: string;
  preferred_time: string;
  appointment_type?: string;
  agent_id?: string | null;
  agent_name?: string;
  status: string;
  notes?: string | null;
  created_at?: string;
}

export interface BookAppointmentInput {
  complete_address: string;
  preferred_date: string;
  preferred_time: string;
  appointment_type?: string;
  notes?: string;
}

export interface AgentOverview {
  name: string;
  agent_code: string;
  certification: string;
  hub: string;
  scanner_id: string;
  scanner_name: string;
  battery_pct: number;
  status: string;
  todays_visits: number;
  pending_requests: number;
  active_assignments: number;
  completed_registrations: number;
}

export interface AdminHourlyVolumePoint {
  hour: string;
  volume: number;
}

export interface AdminGeoCluster {
  city: string;
  nodes: number;
  volume: string;
  sync: string;
}

export interface AdminOverview {
  total_registered_users?: number;
  total_users?: number;
  active_merchants?: number;
  transactions_today?: number;
  transactions_volume_rupees?: number;
  volume_today_rupees?: number;
  biometric_match_rate_pct?: number;
  active_pos_devices?: number;
  hourly_volume?: AdminHourlyVolumePoint[];
  geographic_density?: AdminGeoCluster[];
}

export interface BiometricStatusResponse {
  user_id?: string;
  has_active_biometric?: boolean;
  has_template?: boolean;
  template_id?: string | null;
  status?: string | null;
  canonical_status?: string | null;
  lifecycle_state?: string | null;
  label?: string | null;
  display_label?: string | null;
  masked_id?: string | null;
  version?: string | number | null;
  review_reason?: string | null;
  reviewed_at?: string | null;
  reviewed_by?: string | null;
  retention_days?: number;
  payment_eligible?: boolean;
  express_checkout_enabled?: boolean;
  express_max_amount_paise?: number;
  express_system_enabled?: boolean;
  express_system_cap_paise?: number;
  email_verified?: boolean;
  phone_verified?: boolean;
  identity_verified?: boolean;
  identity_verification_level?: string | null;
  enrolled_samples?: number;
  liveness_score?: number | null;
  capture_channel?: string | null;
  enrolled_at?: string | null;
  retention_expires_at?: string | null;
  model_version?: string | null;
  sample_count?: number;
}

export interface BiometricDeleteResponse {
  deleted?: boolean;
  message?: string;
}

export type AdminReviewDecisionAction =
  | "approve"
  | "reject"
  | "request_reenrollment"
  | "revoke";

export interface AdminReviewItem {
  template_id: string;
  enrollment_id?: string | null;
  masked_id?: string | null;
  user_id?: string;
  user_name: string;
  user_email: string;
  identity_verification_level: string;
  identity_document_ref?: string | null;
  email_verified?: boolean;
  phone_verified?: boolean;
  capture_channel: string;
  hand_designation?: string | null;
  accepted_samples?: number | null;
  required_samples?: number | null;
  enrollment_validation_status?: string | null;
  liveness_status?: string | null;
  liveness_score?: number | null;
  min_liveness_score?: number | null;
  duplicate_detection_result?: string | null;
  security_flags?: string[];
  review_status?: string;
  raw_status?: string;
  status?: string;
  review_reason?: string | null;
  payment_eligible?: boolean;
  model_version?: string | null;
  version?: number;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at?: string;
}

export interface AdminReviewDecisionResult {
  template_id: string;
  status: string;
  canonical_status?: string;
  review_reason?: string | null;
  payment_eligible?: boolean;
  message?: string;
}

export type MerchantApprovalDecisionAction = "approve" | "reject";

export interface AdminMerchantApprovalItem {
  user_id: string;
  name: string;
  email: string;
  phone?: string;
  workspace?: string;
  status: string;
  email_verified?: boolean;
  store_id?: string | null;
  store_name?: string | null;
  store_status?: string | null;
  device_id?: string | null;
  device_name?: string | null;
  device_status?: string | null;
  device_count?: number;
  wallet_id?: string | null;
  wallet_status?: string | null;
  wallet_balance_paise?: number;
  created_at?: string | null;
}

export interface MerchantApprovalDecisionResult {
  user_id: string;
  name: string;
  email: string;
  status: string;
  store_id?: string | null;
  store_name?: string | null;
  store_status?: string | null;
  device_id?: string | null;
  device_name?: string | null;
  device_status?: string | null;
  wallet_id?: string | null;
  store_provisioned: boolean;
  device_provisioned: boolean;
  idempotent: boolean;
}
