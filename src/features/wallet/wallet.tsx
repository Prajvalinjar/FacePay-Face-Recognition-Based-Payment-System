"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  X,
  Info,
  AlertTriangle,
} from "lucide-react";
import { api } from "@/lib/api/client";
import type {
  CashfreeOrderStatusItem,
  DemoPaymentAttempt,
  DemoPaymentMethodId,
  DemoSubMethodId,
  GatewayReceipt,
  Person,
  Transaction,
} from "@/types";
import { Brand, Loading, Failure } from "@/components/ui/common";
import { Button } from "@/components/ui/button";
import {
  PaymentSummary,
  PaymentMethodSelector,
  DemoUPIFlow,
  DemoAuthorization,
  ProcessingState,
  PaymentResult,
  DemoReceipt,
} from "./checkout";
import {
  computeTransactionActivityStats,
  computeWalletAccountStats,
  enrichWalletTransactions,
  resolveTransactionDirection,
} from "./wallet-analytics";
import { WalletLedgerView, type LedgerDirectionFilter } from "./wallet-ledger-view";
import { TransactionsExplorerView } from "./transactions-explorer-view";

const QUICK_AMOUNTS = [100, 250, 500, 1000, 2000, 5000];
const CF_PENDING_KEY = "facepay_pending_cashfree_order";

interface PendingCashfreeStorage {
  orderId: string;
  amountRupees: number;
  startedAt: number;
}

function readPendingCashfree(): PendingCashfreeStorage | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(CF_PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingCashfreeStorage>;
    if (
      typeof parsed.orderId === "string" &&
      typeof parsed.amountRupees === "number" &&
      typeof parsed.startedAt === "number" &&
      Date.now() - parsed.startedAt < 30 * 60 * 1000
    ) {
      return parsed as PendingCashfreeStorage;
    }
  } catch {
    // ignore storage failures
  }
  return null;
}

function savePendingCashfree(entry: PendingCashfreeStorage) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(CF_PENDING_KEY, JSON.stringify(entry));
  } catch {
    // ignore storage failures
  }
}

function clearPendingCashfree() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(CF_PENDING_KEY);
  } catch {
    // ignore storage failures
  }
}

type ModalStage =
  | "configure"
  | "cf_verifying"
  | "summary_method"
  | "demo_auth"
  | "demo_processing"
  | "demo_result"
  | "demo_receipt";

const CHECKOUT_STEPS = ["Method", "Authorize", "Processing", "Complete"];

function stageToStepIndex(stage: ModalStage, resultKind: string): number {
  if (stage === "summary_method") return 0;
  if (stage === "demo_auth") return 1;
  if (stage === "demo_processing" || stage === "cf_verifying") return 2;
  if (stage === "demo_result" || stage === "demo_receipt") {
    return resultKind === "timeout" ? 2 : 3;
  }
  return 0;
}

export function WalletFeature({
  defaultOpenTopUp = false,
  cashfreeOrderId,
  mode = "wallet",
  me,
}: {
  defaultOpenTopUp?: boolean;
  cashfreeOrderId?: string;
  mode?: "wallet" | "transactions";
  me?: Person | null;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [pendingCf, setPendingCf] = useState<PendingCashfreeStorage | null>(() => readPendingCashfree());
  const [selectedAmount, setSelectedAmount] = useState<number>(() => pendingCf?.amountRupees || 1000);
  const [customAmount, setCustomAmount] = useState<string>("");
  const [useCustom, setUseCustom] = useState(false);

  // Provider abstraction ("demo_simulator" default; "cashfree_sandbox" only when configured)
  const [providerChoice, setProviderChoice] = useState<"demo_simulator" | "cashfree_sandbox" | null>(
    cashfreeOrderId ? "cashfree_sandbox" : null,
  );
  const [selectedMethod, setSelectedMethod] = useState<DemoPaymentMethodId>("demo_upi");
  const [modalStage, setModalStage] = useState<ModalStage>(cashfreeOrderId ? "cf_verifying" : "configure");
  const [activeOrder, setActiveOrder] = useState<CashfreeOrderStatusItem | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<DemoPaymentAttempt | null>(null);
  const [demoReceipt, setDemoReceipt] = useState<GatewayReceipt | null>(null);
  const [resultKind, setResultKind] = useState<"success" | "failed" | "cancelled" | "timeout">("failed");
  const [processingStep, setProcessingStep] = useState<number>(0);
  const [outcomeNote, setOutcomeNote] = useState<string | null>(null);

  const [ledgerFilter, setLedgerFilter] = useState<LedgerDirectionFilter>("all");
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [isTopUpOpen, setIsTopUpOpen] = useState(defaultOpenTopUp || Boolean(cashfreeOrderId));
  const [gatewayBusy, setGatewayBusy] = useState(false);
  const [gatewayError, setGatewayError] = useState<string | null>(null);
  const [cfReturnBanner, setCfReturnBanner] = useState<{ kind: "success" | "fail"; message: string } | null>(null);
  const verifiedReturnRef = useRef<string | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (modalRef.current) modalRef.current.scrollTop = 0;
  }, [modalStage]);

  const walletQuery = useQuery({
    queryKey: ["wallet", me?.id],
    queryFn: () => api.wallet(),
    refetchInterval: 10000,
    staleTime: 0,
  });

  const historyQuery = useQuery({
    queryKey: ["walletHistory", me?.id],
    queryFn: () => api.walletHistory(),
    refetchInterval: 10000,
    staleTime: 0,
  });

  const gwConfigQuery = useQuery({
    queryKey: ["gatewayConfig"],
    queryFn: () => api.gatewayConfig(),
    enabled: mode === "wallet",
    staleTime: 30000,
  });

  const gwOrdersQuery = useQuery({
    queryKey: ["gatewayOrders", me?.id],
    queryFn: () => api.gatewayOrders(),
    enabled: mode === "wallet",
    staleTime: 0,
  });

  function applyCashfreeVerifyResponse(res: import("@/types").CashfreeVerifyResult) {
    setActiveOrder(res.order);
    setSelectedAmount(res.order.amount_rupees);
    setProviderChoice("cashfree_sandbox");
    void queryClient.invalidateQueries({ queryKey: ["wallet"] });
    void queryClient.invalidateQueries({ queryKey: ["walletHistory"] });
    void queryClient.invalidateQueries({ queryKey: ["gatewayOrders"] });
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    router.refresh();

    if (res.credited_now || res.order.credited) {
      clearPendingCashfree();
      setPendingCf(null);
      setCustomAmount("");
      setUseCustom(false);
      setDemoReceipt({
        receipt_number: res.order.receipt_number || res.order.cf_payment_id || res.order.order_id,
        order_id: res.order.order_id,
        transaction_reference: res.order.cf_payment_id || res.order.order_id,
        fictional_upi_reference: res.order.bank_reference,
        ledger_transaction_id: res.order.ledger_transaction_id || res.order.order_id,
        payment_method: res.order.payment_method || "cashfree_sandbox",
        dummy_instrument: res.order.dummy_instrument || "Cashfree Sandbox",
        amount_paise: res.order.amount_paise,
        amount_rupees: res.order.amount_rupees,
        currency: "INR",
        provider_mode: "cashfree_sandbox",
        customer_name: me?.name,
        wallet_balance_rupees: res.balance_rupees,
        paid_at: res.order.paid_at || new Date().toISOString(),
        disclaimer: "CASHFREE SANDBOX — NO REAL MONEY",
      });
      setOutcomeNote(null);
      setResultKind("success");
      setModalStage("demo_result");
      setCfReturnBanner({
        kind: "success",
        message: `Cashfree Sandbox payment confirmed (${res.order.order_id}). ₹${res.order.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })} credited to your simulated wallet.`,
      });
      return;
    }

    const st = (res.order.order_status || "").toUpperCase();
    if (st === "USER_DROPPED" || st === "CANCELLED") {
      clearPendingCashfree();
      setPendingCf(null);
      setOutcomeNote("Cashfree Sandbox checkout was cancelled before completion. Your chosen amount is saved if you want to retry.");
      setResultKind("cancelled");
      setModalStage("demo_result");
      setCfReturnBanner({
        kind: "fail",
        message: `Order ${res.order.order_id} was cancelled (${st}). No funds were credited.`,
      });
    } else if (st === "ACTIVE" || st === "PENDING" || st === "PROCESSING") {
      setOutcomeNote("Cashfree Sandbox payment is still awaiting confirmation. No funds have been credited yet.");
      setResultKind("timeout");
      setModalStage("demo_result");
      setCfReturnBanner({
        kind: "fail",
        message: `Order ${res.order.order_id} is still pending confirmation (${st}). Tap Refresh Status to check again.`,
      });
    } else {
      clearPendingCashfree();
      setPendingCf(null);
      setOutcomeNote(res.order.gateway_message || res.order.failure_reason || `Cashfree Sandbox payment did not complete (${st}).`);
      setResultKind("failed");
      setModalStage("demo_result");
      setCfReturnBanner({
        kind: "fail",
        message: `Order ${res.order.order_id} status is ${st}. No funds were credited.`,
      });
    }
  }

  const verifyOrderMutation = useMutation({
    mutationFn: (orderId: string) => api.verifyCashfreeOrder(orderId),
    onSuccess: (res) => {
      applyCashfreeVerifyResponse(res);
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error && err.message ? err.message : "Unable to verify Cashfree Sandbox payment status.";
      setGatewayError(msg);
      setModalStage("configure");
      setCfReturnBanner({ kind: "fail", message: msg });
    },
  });

  useEffect(() => {
    if (!cashfreeOrderId || verifiedReturnRef.current === cashfreeOrderId) return;
    verifiedReturnRef.current = cashfreeOrderId;
    verifyOrderMutation.mutate(cashfreeOrderId);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("cashfree_order_id");
      window.history.replaceState({}, "", url.pathname + url.search);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cashfreeOrderId]);

  const gwConfig = gwConfigQuery.data;
  const cashfreeConfigured = gwConfig?.cashfree_configured ?? false;
  const demoSimulatorAvailable = gwConfig?.demo_simulator_available ?? true;
  const selectedProvider: "demo_simulator" | "cashfree_sandbox" =
    providerChoice ??
    (gwConfig?.active_provider_mode === "cashfree_sandbox" && cashfreeConfigured
      ? "cashfree_sandbox"
      : "demo_simulator");
  const activeAmount = useCustom ? Number(customAmount) || 0 : selectedAmount;

  function openAddMoneyModal() {
    setGatewayError(null);
    setOutcomeNote(null);
    setDemoReceipt(null);
    setActiveOrder(null);
    setActiveAttempt(null);
    setSelectedMethod("demo_upi");
    setModalStage("configure");
    setProviderChoice(
      gwConfig?.active_provider_mode === "cashfree_sandbox" && cashfreeConfigured
        ? "cashfree_sandbox"
        : "demo_simulator"
    );
    setIsTopUpOpen(true);
  }

  function invalidateWalletQueries() {
    void queryClient.invalidateQueries({ queryKey: ["wallet"] });
    void queryClient.invalidateQueries({ queryKey: ["walletHistory"] });
    void queryClient.invalidateQueries({ queryKey: ["gatewayOrders"] });
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    router.refresh();
  }

  async function resumePendingOrder(order: CashfreeOrderStatusItem) {
    setGatewayError(null);
    setOutcomeNote(null);
    setDemoReceipt(null);
    setActiveOrder(order);
    setSelectedMethod((order.payment_method as DemoPaymentMethodId) || "demo_upi");
    setIsTopUpOpen(true);
    try {
      const live = await api.gatewayOrderStatus(order.order_id);
      setActiveOrder(live.order);
      setActiveAttempt(live.latest_attempt || null);
      if (live.order.order_status === "AWAITING_AUTHORIZATION" && live.latest_attempt) {
        setModalStage("demo_auth");
      } else if (live.order.order_status === "PROCESSING") {
        setResultKind("timeout");
        setOutcomeNote(live.order.gateway_message || "Payment is awaiting final confirmation.");
        setModalStage("demo_result");
      } else {
        setModalStage("summary_method");
      }
    } catch {
      setModalStage("summary_method");
    }
  }

  async function handleContinueToPayment() {
    if (activeAmount < 1 || activeAmount > 10000 || gatewayBusy) return;
    setSelectedAmount(activeAmount);
    setGatewayError(null);
    setOutcomeNote(null);
    setGatewayBusy(true);

    try {
      const paise = Math.round(activeAmount * 100);
      const origin = typeof window !== "undefined" ? window.location.origin : undefined;

      if (selectedProvider === "cashfree_sandbox") {
        if (!cashfreeConfigured) {
          setGatewayError(
            "Cashfree Sandbox Not Configured on backend (CASHFREE_APP_ID / CASHFREE_SECRET_KEY). Select FacePay Checkout explicitly.",
          );
          setGatewayBusy(false);
          return;
        }
        const created = await api.createGatewayOrder({
          amount_paise: paise,
          payment_method: selectedMethod,
          provider_mode: "cashfree_sandbox",
          return_origin: origin,
        });
        setActiveOrder(created.order);
        const pendingRecord = {
          orderId: created.order.order_id,
          amountRupees: activeAmount,
          startedAt: Date.now(),
        };
        savePendingCashfree(pendingRecord);
        setPendingCf(pendingRecord);
        void queryClient.invalidateQueries({ queryKey: ["gatewayOrders"] });

        const { load } = await import("@cashfreepayments/cashfree-js");
        const cashfree = await load({ mode: gwConfig?.cashfree_sdk_mode || "sandbox" });
        const isMobileBrowser =
          typeof window !== "undefined" &&
          (window.innerWidth <= 768 || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent));

        const result = await cashfree.checkout({
          paymentSessionId: created.payment_session_id || "",
          redirectTarget: isMobileBrowser ? "_self" : "_modal",
        });

        setModalStage("cf_verifying");
        const verified = await api.verifyCashfreeOrder(created.order.order_id);
        applyCashfreeVerifyResponse(verified);
        if (!verified.credited_now && !verified.order.credited && result?.error?.message) {
          setOutcomeNote(
            `${result.error.message} (${verified.order.order_status}). No funds were credited.`,
          );
        }
        return;
      }

      if (!demoSimulatorAvailable) {
        setGatewayError(
          `Demo checkout is disabled in current server payment mode (${gwConfig?.payment_mode || "production"}).`,
        );
        return;
      }

      // Default: Create Demo Payment Order in CREATED state, open Summary + UPI selected automatically
      const created = await api.createGatewayOrder({
        amount_paise: paise,
        payment_method: "demo_upi",
        provider_mode: "demo_simulator",
      });
      setActiveOrder(created.order);
      setActiveAttempt(created.latest_attempt || null);
      setSelectedMethod("demo_upi");
      setModalStage("summary_method");
      void queryClient.invalidateQueries({ queryKey: ["gatewayOrders"] });
    } catch (err: unknown) {
      setGatewayError(err instanceof Error && err.message ? err.message : "Unable to start payment order.");
    } finally {
      setGatewayBusy(false);
    }
  }

  async function handleSelectMethodAttempt(payload: {
    payment_method: DemoPaymentMethodId;
    sub_method: DemoSubMethodId;
    instrument_label: string;
    demo_upi_id?: string;
  }) {
    if (!activeOrder || gatewayBusy) return;
    setGatewayError(null);
    setGatewayBusy(true);
    try {
      const updated = await api.selectGatewayMethod(activeOrder.order_id, payload);
      setActiveOrder(updated.order);
      setActiveAttempt(updated.latest_attempt || null);
      setModalStage("demo_auth");
      void queryClient.invalidateQueries({ queryKey: ["gatewayOrders"] });
    } catch (err: unknown) {
      setGatewayError(err instanceof Error && err.message ? err.message : "Unable to prepare demo authorization.");
    } finally {
      setGatewayBusy(false);
    }
  }

  async function handleProcessOutcome(action: "success" | "fail" | "timeout") {
    if (!activeOrder || gatewayBusy) return;
    setGatewayError(null);
    setGatewayBusy(true);
    setProcessingStep(0);
    setModalStage("demo_processing");

    try {
      setProcessingStep(1);
      await api.authorizeGatewayAttempt(activeOrder.order_id, activeAttempt?.id);
      setProcessingStep(2);
      const res = await api.confirmGatewayPayment(activeOrder.order_id, action, activeAttempt?.id);
      setProcessingStep(4);
      setActiveOrder(res.order);
      if (res.attempt) setActiveAttempt(res.attempt);
      invalidateWalletQueries();

      if (action === "success" && (res.order.credited || res.order.order_status === "SUCCESS")) {
        setDemoReceipt(
          res.receipt || {
            receipt_number: res.order.receipt_number || res.order.order_id,
            order_id: res.order.order_id,
            transaction_reference: res.order.cf_payment_id || res.order.order_id,
            fictional_upi_reference: res.order.bank_reference,
            ledger_transaction_id: res.order.ledger_transaction_id || res.order.order_id,
            payment_method: res.order.payment_method || "demo_upi",
            dummy_instrument: res.order.dummy_instrument || "Demo UPI",
            amount_paise: res.order.amount_paise,
            amount_rupees: res.order.amount_rupees,
            currency: "INR",
            provider_mode: "demo_simulator",
            customer_name: me?.name,
            wallet_balance_rupees: res.balance_rupees,
            paid_at: res.order.paid_at || new Date().toISOString(),
            disclaimer: "FACEPAY DEMO CHECKOUT — NO REAL MONEY WILL BE TRANSFERRED",
          }
        );
        setResultKind("success");
        setCustomAmount("");
        setModalStage("demo_result");
      } else if (action === "timeout" || res.order.order_status === "PROCESSING") {
        setOutcomeNote(
          res.order.gateway_message ||
            "Simulated confirmation timed out. Wallet is NOT credited while status is pending."
        );
        setResultKind("timeout");
        setModalStage("demo_result");
      } else {
        setOutcomeNote(
          res.order.failure_reason ||
            `Payment ${res.order.order_status}. No funds were credited.`
        );
        setResultKind("failed");
        setModalStage("demo_result");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error && err.message ? err.message : "";
      setGatewayError(msg || "Payment confirmation encountered a server error.");
      setOutcomeNote(msg || "Simulated payment could not complete.");
      setResultKind("failed");
      setModalStage("demo_result");
    } finally {
      setGatewayBusy(false);
    }
  }

  async function handleCancelOrder() {
    if (!activeOrder || gatewayBusy) return;
    setGatewayError(null);
    setGatewayBusy(true);
    try {
      const res = await api.submitGatewayOutcome(activeOrder.order_id, "cancel", activeAttempt?.id);
      setActiveOrder(res.order);
      if (res.attempt) setActiveAttempt(res.attempt);
      setOutcomeNote(res.order.failure_reason || "Checkout cancelled before completion. Zero funds credited.");
      setResultKind("cancelled");
      setModalStage("demo_result");
      invalidateWalletQueries();
    } catch (err: unknown) {
      setGatewayError(err instanceof Error && err.message ? err.message : "Unable to cancel demo order.");
    } finally {
      setGatewayBusy(false);
    }
  }

  async function handleRetryOrder() {
    if (!activeOrder || gatewayBusy) return;
    setGatewayError(null);
    if (activeOrder.provider_mode === "cashfree_sandbox") {
      setProviderChoice("cashfree_sandbox");
      setSelectedAmount(activeOrder.amount_rupees);
      setUseCustom(false);
      setModalStage("configure");
      return;
    }
    setGatewayBusy(true);
    try {
      const retried = await api.retryGatewayOrder(activeOrder.order_id, {
        payment_method: selectedMethod,
      });
      setActiveOrder(retried.order);
      setActiveAttempt(retried.latest_attempt || null);
      setModalStage("demo_auth");
      void queryClient.invalidateQueries({ queryKey: ["gatewayOrders"] });
    } catch (err: unknown) {
      setGatewayError(err instanceof Error && err.message ? err.message : "Unable to start retry attempt.");
    } finally {
      setGatewayBusy(false);
    }
  }

  async function handleRefreshOrderStatus() {
    if (!activeOrder || gatewayBusy) return;
    setGatewayError(null);
    setGatewayBusy(true);
    try {
      if (activeOrder.provider_mode === "cashfree_sandbox") {
        const verified = await api.verifyCashfreeOrder(activeOrder.order_id);
        applyCashfreeVerifyResponse(verified);
        return;
      }
      const live = await api.gatewayOrderStatus(activeOrder.order_id);
      setActiveOrder(live.order);
      setActiveAttempt(live.latest_attempt || null);
      if (live.order.order_status === "SUCCESS" && live.order.credited) {
        invalidateWalletQueries();
        setResultKind("success");
      } else if (live.order.order_status === "FAILED" || live.order.order_status === "EXPIRED") {
        setOutcomeNote(live.order.failure_reason || `Order status is ${live.order.order_status}.`);
        setResultKind("failed");
      } else if (live.order.order_status === "CANCELLED") {
        setResultKind("cancelled");
      } else {
        setOutcomeNote("Still awaiting simulated bank confirmation. Zero wallet credit posted.");
        setResultKind("timeout");
      }
    } catch (err: unknown) {
      setGatewayError(err instanceof Error && err.message ? err.message : "Unable to refresh order status.");
    } finally {
      setGatewayBusy(false);
    }
  }

  function handleExportLedger() {
    const txs = historyQuery.data?.transactions || [];
    if (!txs.length) return;
    const headers = [
      "Entry ID",
      "Date (ISO)",
      "Direction",
      "Type",
      "Counterparty",
      "Description",
      "Reference",
      "Signed Amount (INR)",
      "Balance After (INR)",
      "Status",
    ];
    const rows = txs.map((tx) => {
      const dir = resolveTransactionDirection(tx);
      const signedAmt = dir === "credit" ? tx.amount_rupees : -tx.amount_rupees;
      const balAfter = tx.entries?.[0]?.balance_after_rupees;
      return [
        tx.id,
        new Date(tx.created_at).toISOString(),
        dir.toUpperCase(),
        tx.transaction_type,
        `"${(tx.counterparty || "FacePay").replace(/"/g, '""')}"`,
        `"${(tx.display_description || tx.description).replace(/"/g, '""')}"`,
        tx.reference || tx.id.slice(0, 12).toUpperCase(),
        signedAmt.toFixed(2),
        balAfter !== undefined ? balAfter.toFixed(2) : "",
        tx.status,
      ];
    });
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `facepay_ledger_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  const wallet = walletQuery.data;
  const history = historyQuery.data?.transactions || [];
  const gatewayOrders = gwOrdersQuery.data || [];

  const enrichedList = useMemo(() => enrichWalletTransactions(history), [history]);
  const walletStats = useMemo(
    () => computeWalletAccountStats(wallet, enrichedList),
    [wallet, enrichedList],
  );
  const activityStats = useMemo(
    () => computeTransactionActivityStats(enrichedList),
    [enrichedList],
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.75rem" }}>
      {pendingCf && !cashfreeOrderId && !isTopUpOpen && mode === "wallet" && (
        <div
          data-testid="pending-cashfree-recovery"
          className="notice"
          style={{
            background: "#f5f3ff",
            border: "1px solid #c4b5fd",
            color: "#4c1d95",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem",
          }}
        >
          <div style={{ display: "grid", gap: "0.15rem", fontSize: "0.84rem" }}>
            <strong>Unfinished Cashfree Sandbox Top-Up (₹{pendingCf.amountRupees.toLocaleString("en-IN")})</strong>
            <span>Order <span className="mono">{pendingCf.orderId}</span> was opened earlier. Verify status or dismiss.</span>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <Button
              size="sm"
              disabled={verifyOrderMutation.isPending}
              onClick={() => {
                setModalStage("cf_verifying");
                setIsTopUpOpen(true);
                verifyOrderMutation.mutate(pendingCf.orderId);
              }}
            >
              Verify Status
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                clearPendingCashfree();
                setPendingCf(null);
              }}
            >
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {cfReturnBanner && (
        <div
          className={cfReturnBanner.kind === "success" ? "notice success" : "notice fail"}
          role={cfReturnBanner.kind === "success" ? "status" : "alert"}
          style={{ justifyContent: "space-between", flexWrap: "wrap" }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            {cfReturnBanner.kind === "success" ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
            <span>{cfReturnBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setCfReturnBanner(null)}
            style={{ background: "none", border: "none", cursor: "pointer", color: "inherit" }}
            aria-label="Dismiss payment status"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {mode === "transactions" ? (
        <TransactionsExplorerView
          wallet={wallet}
          historyLoading={historyQuery.isLoading}
          historyError={historyQuery.error}
          onRetryHistory={() => void historyQuery.refetch()}
          stats={activityStats}
          enrichedList={enrichedList}
          onExportLedger={handleExportLedger}
          onSelectTx={setSelectedTx}
        />
      ) : (
        <WalletLedgerView
          wallet={wallet}
          walletLoading={walletQuery.isLoading}
          walletError={walletQuery.error}
          onRetryWallet={() => void walletQuery.refetch()}
          historyLoading={historyQuery.isLoading}
          historyError={historyQuery.error}
          onRetryHistory={() => void historyQuery.refetch()}
          stats={walletStats}
          enrichedList={enrichedList}
          ledgerFilter={ledgerFilter}
          onChangeLedgerFilter={setLedgerFilter}
          gatewayOrders={gatewayOrders}
          gatewayFetching={gwOrdersQuery.isFetching}
          onRefreshGatewayOrders={() => void gwOrdersQuery.refetch()}
          onResumePendingOrder={resumePendingOrder}
          onVerifyCashfreeOrder={(orderId) => verifyOrderMutation.mutate(orderId)}
          verifyOrderPending={verifyOrderMutation.isPending}
          onOpenAddMoney={openAddMoneyModal}
          onExportLedger={handleExportLedger}
          onSelectTx={setSelectedTx}
        />
      )}

      {/* Modal: Transaction Detail / Receipt Inspector */}
      {selectedTx && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.5)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "1rem",
          }}
          onClick={() => setSelectedTx(null)}
        >
          <div
            className="card"
            style={{
              maxWidth: "480px",
              width: "100%",
              padding: "1.75rem",
              background: "var(--panel, #ffffff)",
              borderRadius: "1rem",
              boxShadow: "0 20px 25px -5px rgba(0,0,0,0.2)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
              <h3 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0, display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <Info size={18} style={{ color: "#7c3aed" }} />
                Transaction Receipt Details
              </h3>
              <button
                type="button"
                aria-label="Close details"
                onClick={() => setSelectedTx(null)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--muted)" }}
              >
                <X size={20} />
              </button>
            </div>
            <div style={{ display: "grid", gap: "0.65rem", fontSize: "0.875rem" }}>
              <div><strong>Transaction ID:</strong> <span className="mono">{selectedTx.id}</span></div>
              <div><strong>Reference:</strong> <span className="mono">{selectedTx.reference || "—"}</span></div>
              <div><strong>Direction:</strong> {(selectedTx.direction || "debit").toUpperCase()}</div>
              <div><strong>Type:</strong> {selectedTx.transaction_type.toUpperCase()}</div>
              <div><strong>Counterparty:</strong> {selectedTx.counterparty || "—"}</div>
              <div><strong>Description:</strong> {selectedTx.display_description || selectedTx.description}</div>
              <div>
                <strong>Amount:</strong>{" "}
                {(selectedTx.direction ?? selectedTx.entries?.[0]?.entry_type) === "credit" ? "+" : "-"}₹
                {selectedTx.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </div>
              <div>
                <strong>Balance After:</strong>{" "}
                {selectedTx.entries?.[0]?.balance_after_rupees !== undefined
                  ? `₹${selectedTx.entries[0].balance_after_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
                  : "—"}
              </div>
              <div><strong>Biometric Verified:</strong> {selectedTx.biometric_verified ? "Yes (FacePay Liveness + Match)" : "No (Non-biometric entry)"}</div>
              <div><strong>Timestamp:</strong> {new Date(selectedTx.created_at).toLocaleString("en-IN")}</div>
            </div>
          </div>
        </div>
      )}

      {/* Modal / Responsive Android Bottom Sheet: Multi-Step Add Money & Cashfree / Demo Checkout */}
      {isTopUpOpen && (
        <div
          data-testid="demo-checkout-backdrop"
          className="add-money-backdrop"
          onClick={() => !gatewayBusy && !verifyOrderMutation.isPending && modalStage === "configure" && setIsTopUpOpen(false)}
        >
          <div
            ref={modalRef}
            className="add-money-sheet"
            data-testid="demo-checkout-modal"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Header Bar */}
            <div className="add-money-sheet-header">
              <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", minWidth: 0 }}>
                <Brand />
              </div>
              <button
                type="button"
                aria-label="Close top-up modal"
                disabled={gatewayBusy || verifyOrderMutation.isPending}
                onClick={() => setIsTopUpOpen(false)}
                style={{
                  minWidth: "44px",
                  minHeight: "44px",
                  display: "grid",
                  placeItems: "center",
                  borderRadius: "0.6rem",
                  color: "#475569",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  cursor: gatewayBusy || verifyOrderMutation.isPending ? "not-allowed" : "pointer",
                }}
              >
                <X size={20} />
              </button>
            </div>

            <div className="add-money-sheet-body">
              {/* Persistent Compact Simulation Notice across ALL Checkout Screens */}
              <div
                data-testid="simulation-gateway-banner"
                style={{
                  padding: "0.42rem 0.75rem",
                  background: "#f8fafc",
                  border: "1px solid #cbd5e1",
                  borderRadius: "9999px",
                  color: "#475569",
                  fontSize: "0.74rem",
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "0.4rem",
                  marginBottom: "0.85rem",
                }}
              >
                <Info size={14} style={{ flexShrink: 0, color: "#64748b" }} />
                <span>
                  {selectedProvider === "cashfree_sandbox" && cashfreeConfigured
                    ? "CASHFREE SANDBOX — NO REAL MONEY"
                    : "Simulation Mode · No real money transferred"}
                </span>
              </div>

              {/* Progress Stepper on Multi-Step Checkout Stages */}
              {modalStage !== "configure" && (
                <div
                  aria-label="Checkout Progress"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                    gap: "0.35rem",
                    marginBottom: "1rem",
                  }}
                >
                  {CHECKOUT_STEPS.map((stepName, idx) => {
                    const cur = stageToStepIndex(modalStage, resultKind);
                    const active = idx === cur;
                    const done = idx < cur;
                    return (
                      <div
                        key={stepName}
                        style={{
                          display: "grid",
                          gap: "0.2rem",
                          textAlign: "center",
                        }}
                      >
                        <div
                          style={{
                            height: "4px",
                            borderRadius: "9999px",
                            background: done ? "#10b981" : active ? "#7c3aed" : "#e2e8f0",
                            transition: "background 0.2s ease",
                          }}
                        />
                        <span
                          style={{
                            fontSize: "0.68rem",
                            fontWeight: active || done ? 700 : 500,
                            color: done ? "#15803d" : active ? "#5b21b6" : "#64748b",
                          }}
                        >
                          {idx + 1}. {stepName}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {gatewayError && (
                <div
                  role="alert"
                  data-testid="gateway-error-banner"
                  style={{
                    padding: "0.75rem 0.95rem",
                    background: "#fef2f2",
                    border: "1px solid #fecaca",
                    borderRadius: "0.65rem",
                    color: "#991b1b",
                    fontSize: "0.82rem",
                    marginBottom: "0.9rem",
                  }}
                >
                  {gatewayError}
                </div>
              )}

              {/* STAGE: VERIFYING CASHFREE SANDBOX RETURN */}
              {modalStage === "cf_verifying" && (
                <div data-testid="cashfree-verifying-stage" style={{ display: "grid", gap: "1rem", textAlign: "center", padding: "1.25rem 0.5rem" }}>
                  <Loading label="Verifying Cashfree Sandbox order status with backend…" />
                  <p style={{ fontSize: "0.84rem", color: "#64748b", margin: 0 }}>
                    Validating payment confirmation for ₹{selectedAmount.toLocaleString("en-IN")}. Your wallet is only credited after backend verification succeeds.
                  </p>
                </div>
              )}

              {/* STAGE 0: STEP 1 — ADD MONEY */}
              {modalStage === "configure" && (
                <>
                  <h3 style={{ fontSize: "1.22rem", fontWeight: 800, color: "#0f172a", margin: "0 0 0.25rem" }}>
                    Add Money
                  </h3>
                  <p style={{ fontSize: "0.85rem", color: "#64748b", margin: "0 0 1rem" }}>
                    Choose an amount to add to your wallet.
                  </p>

                  {/* Unified Desktop & Mobile Payment Provider Selector */}
                  {cashfreeConfigured && (
                    <div style={{ marginBottom: "0.95rem" }}>
                      <label style={{ fontSize: "0.72rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: "0.4rem" }}>
                        Payment Gateway
                      </label>
                      <div className="grid-2" style={{ gap: "0.5rem" }}>
                        {demoSimulatorAvailable && (
                          <button
                            type="button"
                            data-testid="provider-btn-demo"
                            onClick={() => {
                              setProviderChoice("demo_simulator");
                              setGatewayError(null);
                            }}
                            style={{
                              padding: "0.65rem 0.75rem",
                              minHeight: "52px",
                              borderRadius: "0.7rem",
                              border: selectedProvider === "demo_simulator" ? "2px solid #7c3aed" : "1px solid #cbd5e1",
                              background: selectedProvider === "demo_simulator" ? "rgba(124, 58, 237, 0.08)" : "#ffffff",
                              color: selectedProvider === "demo_simulator" ? "#5b21b6" : "#0f172a",
                              fontWeight: 700,
                              fontSize: "0.82rem",
                              textAlign: "left",
                            }}
                          >
                            <div>FacePay Checkout</div>
                            <div style={{ fontSize: "0.7rem", fontWeight: 500, opacity: 0.8 }}>UPI &amp; Instant Simulator</div>
                          </button>
                        )}

                        <button
                          type="button"
                          data-testid="provider-btn-cashfree"
                          onClick={() => {
                            setProviderChoice("cashfree_sandbox");
                            setGatewayError(null);
                          }}
                          style={{
                            padding: "0.65rem 0.75rem",
                            minHeight: "52px",
                            borderRadius: "0.7rem",
                            border: selectedProvider === "cashfree_sandbox" ? "2px solid #7c3aed" : "1px solid #cbd5e1",
                            background: selectedProvider === "cashfree_sandbox" ? "rgba(124, 58, 237, 0.08)" : "#ffffff",
                            color: selectedProvider === "cashfree_sandbox" ? "#5b21b6" : "#0f172a",
                            fontWeight: 700,
                            fontSize: "0.82rem",
                            textAlign: "left",
                          }}
                        >
                          <div>Cashfree Sandbox</div>
                          <div style={{ fontSize: "0.7rem", fontWeight: 600 }}>Official Sandbox SDK</div>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Selectable Amount Presets */}
                  <div style={{ marginBottom: "0.85rem" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "0.55rem" }}>
                      {QUICK_AMOUNTS.map((amt) => {
                        const active = !useCustom && selectedAmount === amt;
                        return (
                          <button
                            key={amt}
                            type="button"
                            data-testid={`amount-chip-${amt}`}
                            onClick={() => {
                              setSelectedAmount(amt);
                              setUseCustom(false);
                              setGatewayError(null);
                            }}
                            style={{
                              minHeight: "48px",
                              padding: "0.65rem 0.45rem",
                              border: active ? "2px solid #7c3aed" : "1px solid #e2e8f0",
                              background: active ? "rgba(124, 58, 237, 0.08)" : "#f8fafc",
                              color: active ? "#4c1d95" : "#0f172a",
                              fontWeight: 700,
                              borderRadius: "0.7rem",
                              fontSize: "0.94rem",
                              boxShadow: active ? "0 4px 12px -4px rgba(124, 58, 237, 0.22)" : "none",
                              transition: "all 0.15s ease",
                            }}
                          >
                            ₹{amt.toLocaleString("en-IN")}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Amount Input (Android numeric keypad + smooth scroll on focus) */}
                  <div style={{ marginBottom: "0.95rem" }}>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      aria-label="Custom top-up amount"
                      placeholder="Or enter custom amount (₹1 – ₹10,000)"
                      value={customAmount}
                      onFocus={(e) => {
                        if (typeof e.currentTarget.scrollIntoView === "function") {
                          e.currentTarget.scrollIntoView({ behavior: "smooth", block: "center" });
                        }
                      }}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/[^0-9]/g, "");
                        setCustomAmount(clean);
                        setUseCustom(true);
                        if (clean) setSelectedAmount(Number(clean));
                        setGatewayError(null);
                      }}
                      style={{
                        width: "100%",
                        minHeight: "48px",
                        padding: "0.7rem 0.9rem",
                        borderRadius: "0.7rem",
                        border: useCustom ? "2px solid #7c3aed" : "1px solid #cbd5e1",
                        background: "#ffffff",
                        color: "#0f172a",
                        fontSize: "1rem",
                      }}
                    />
                    {useCustom && activeAmount > 10000 && (
                      <div style={{ fontSize: "0.76rem", color: "#dc2626", marginTop: "0.3rem", fontWeight: 600 }}>
                        Maximum single top-up allowed is ₹10,000.
                      </div>
                    )}
                  </div>

                  <Button
                    type="button"
                    data-testid="continue-to-checkout-btn"
                    onClick={handleContinueToPayment}
                    disabled={gatewayBusy || activeAmount < 1 || activeAmount > 10000}
                    style={{
                      width: "100%",
                      minHeight: "50px",
                      background: "#7c3aed",
                      color: "#ffffff",
                      fontWeight: 700,
                      fontSize: "1rem",
                      boxShadow: "0 6px 16px -4px rgba(124, 58, 237, 0.35)",
                    }}
                  >
                    {gatewayBusy
                      ? selectedProvider === "cashfree_sandbox"
                        ? "Opening Cashfree Sandbox…"
                        : "Starting Checkout…"
                      : selectedProvider === "cashfree_sandbox" && cashfreeConfigured
                        ? `Pay via Cashfree Sandbox · ₹${activeAmount.toLocaleString("en-IN")}`
                        : `Continue · ₹${activeAmount.toLocaleString("en-IN")}`}
                  </Button>

                  {/* Compact non-intrusive provider status footer when Cashfree is unavailable */}
                  {!cashfreeConfigured && (
                    <div
                      data-testid="cashfree-provider-info"
                      style={{
                        marginTop: "0.85rem",
                        padding: "0.55rem 0.75rem",
                        borderRadius: "0.6rem",
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                        fontSize: "0.72rem",
                        color: "#64748b",
                        textAlign: "center",
                      }}
                    >
                      Active Provider: <strong style={{ color: "#334155" }}>FacePay Checkout</strong> ·{" "}
                      {gwConfigQuery.isLoading
                        ? "Checking gateway..."
                        : gwConfig?.cashfree_status_message || "Cashfree Sandbox Not Configured"}
                    </div>
                  )}
                </>
              )}

            {/* SCREEN 1 & 2: PAYMENT SUMMARY + METHOD SELECTOR (UPI DEFAULT) + DEMO UPI FLOW */}
            {modalStage === "summary_method" && activeOrder && (
              <div style={{ display: "grid", gap: "0.9rem" }}>
                <PaymentSummary
                  order={activeOrder}
                  customerName={me?.name || "Authenticated Customer"}
                  canEditAmount={!gatewayBusy}
                  onEditAmount={() => {
                    setGatewayError(null);
                    setModalStage("configure");
                  }}
                />

                <PaymentMethodSelector
                  methods={gwConfig?.payment_methods}
                  selectedMethod={selectedMethod}
                  onSelect={(m) => {
                    setGatewayError(null);
                    setSelectedMethod(m);
                  }}
                  disabled={gatewayBusy}
                />

                <DemoUPIFlow
                  orderId={activeOrder.order_id}
                  amountRupees={activeOrder.amount_rupees}
                  selectedMethod={selectedMethod}
                  onContinueToAuth={handleSelectMethodAttempt}
                  busy={gatewayBusy}
                />

                <Button
                  type="button"
                  variant="outline"
                  disabled={gatewayBusy}
                  onClick={handleCancelOrder}
                  style={{ width: "100%", minHeight: "42px", color: "#475569" }}
                >
                  Cancel Payment
                </Button>
              </div>
            )}

            {/* SCREEN 3: DEMO AUTHORIZATION */}
            {modalStage === "demo_auth" && activeOrder && (
              <div style={{ display: "grid", gap: "0.9rem" }}>
                <DemoAuthorization
                  order={activeOrder}
                  attempt={activeAttempt}
                  onAuthorize={() => void handleProcessOutcome("success")}
                  onSimulateFailure={() => void handleProcessOutcome("fail")}
                  onSimulateTimeout={() => void handleProcessOutcome("timeout")}
                  onCancel={() => void handleCancelOrder()}
                  onBack={() => {
                    setGatewayError(null);
                    setModalStage("summary_method");
                  }}
                  busy={gatewayBusy}
                />
              </div>
            )}

            {/* SCREEN 4: PAYMENT PROCESSING */}
            {modalStage === "demo_processing" && activeOrder && (
              <ProcessingState
                methodLabel={
                  activeOrder.payment_method === "demo_card"
                    ? "Demo Card"
                    : activeOrder.payment_method === "demo_netbanking"
                      ? "Demo Net Banking"
                      : activeOrder.payment_method === "demo_wallet"
                        ? "Demo External Wallet"
                        : "Demo UPI"
                }
                orderId={activeOrder.order_id}
                amountRupees={activeOrder.amount_rupees}
                activeStep={processingStep}
              />
            )}

            {/* SCREEN 5: SUCCESS / FAILED / CANCELLED / TIMEOUT */}
            {modalStage === "demo_result" && activeOrder && (
              <PaymentResult
                outcome={resultKind}
                order={activeOrder}
                receipt={demoReceipt}
                reason={outcomeNote}
                busy={gatewayBusy}
                onViewReceipt={() => setModalStage("demo_receipt")}
                onGoToWallet={() => setIsTopUpOpen(false)}
                onViewHistory={() => {
                  setIsTopUpOpen(false);
                  if (mode !== "transactions") {
                    router.push("/user/transactions");
                  }
                }}
                onRetry={() => void handleRetryOrder()}
                onRefreshStatus={() => void handleRefreshOrderStatus()}
              />
            )}

            {/* STANDALONE DEMO RECEIPT */}
            {modalStage === "demo_receipt" && demoReceipt && (
              <DemoReceipt
                receipt={demoReceipt}
                onDone={() => setIsTopUpOpen(false)}
                onViewHistory={() => {
                  setIsTopUpOpen(false);
                  if (mode !== "transactions") {
                    router.push("/user/transactions");
                  }
                }}
              />
            )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
