import type { Transaction, Wallet } from "@/types";

export type NormalizedTxType = "payment" | "topup" | "refund" | "transfer" | "other";
export type NormalizedTxStatus = "success" | "failed" | "pending";

export interface EnrichedWalletTransaction extends Transaction {
  dir: "credit" | "debit";
  isCredit: boolean;
  balanceAfter?: number;
  reference: string;
  displayDesc: string;
  counterparty: string;
  normalizedType: NormalizedTxType;
  normalizedStatus: NormalizedTxStatus;
  merchantLabel: string;
}

export function resolveTransactionDirection(tx: Transaction): "credit" | "debit" {
  if (tx.direction === "credit" || tx.direction === "debit") return tx.direction;
  if (tx.entries?.[0]?.entry_type === "credit") return "credit";
  if (tx.entries?.[0]?.entry_type === "debit") return "debit";
  const typeLower = (tx.transaction_type || "").toLowerCase();
  return typeLower === "topup" || typeLower === "refund" ? "credit" : "debit";
}

export function normalizeTransactionType(tx: Transaction): NormalizedTxType {
  const typeLower = (tx.transaction_type || "").trim().toLowerCase();
  if (typeLower === "refund" || typeLower.includes("refund")) return "refund";
  if (typeLower === "topup" || typeLower === "top_up" || typeLower === "recharge") return "topup";
  if (typeLower === "payment" || typeLower === "purchase") return "payment";
  if (typeLower === "transfer" || typeLower === "p2p") return "transfer";
  return "other";
}

export function normalizeTransactionStatus(status?: string | null): NormalizedTxStatus {
  const st = (status || "").trim().toUpperCase();
  if (["SUCCEEDED", "SUCCESS", "COMPLETED", "PAID", "SETTLED"].includes(st)) return "success";
  if (["FAILED", "FAIL", "CANCELLED", "EXPIRED", "DECLINED", "REJECTED"].includes(st)) return "failed";
  return "pending";
}

export function enrichWalletTransactions(history: Transaction[]): EnrichedWalletTransaction[] {
  return history.map((tx) => {
    const dir = resolveTransactionDirection(tx);
    const isCredit = dir === "credit";
    const normalizedType = normalizeTransactionType(tx);
    const normalizedStatus = normalizeTransactionStatus(tx.status);
    const balanceAfter = tx.entries?.[0]?.balance_after_rupees;
    const reference =
      tx.receipt_number ||
      tx.reference ||
      tx.payment_session_id ||
      `TXN-${tx.id.slice(0, 8).toUpperCase()}`;
    const displayDesc = tx.display_description || tx.description;
    const counterparty =
      tx.counterparty?.trim() ||
      (normalizedType === "topup"
        ? "Wallet Top-Up Gateway"
        : normalizedType === "refund"
          ? "Merchant Refund"
          : "FacePay Counterparty");
    const merchantLabel = tx.counterparty?.trim() || displayDesc;

    return {
      ...tx,
      dir,
      isCredit,
      balanceAfter,
      reference,
      displayDesc,
      counterparty,
      normalizedType,
      normalizedStatus,
      merchantLabel,
    };
  });
}

function getISTMonthKey(isoString: string): string | null {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).format(d);
}

function getISTDateInfo(isoString: string): { key: string; label: string } | null {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return null;
  const key = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
  const label = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
  }).format(d);
  return { key, label };
}

export interface DailyFlowPoint {
  dateKey: string;
  label: string;
  credits: number;
  debits: number;
}

export interface WalletAccountStats {
  totalCredits: number;
  totalDebits: number;
  netFlow: number;
  creditCount: number;
  debitCount: number;
  thisMonthSpending: number;
  refundTotal: number;
  refundCount: number;
  lastTopUp: { amountRupees: number; createdAt: string } | null;
  lastUpdatedAt: string | null;
  dailySpentRupees: number;
  dailyLimitRupees: number;
  dailyUsagePercent: number;
  flowSeries: DailyFlowPoint[];
  distribution: Array<{
    key: string;
    label: string;
    amount: number;
    color: string;
  }>;
}

export function computeWalletAccountStats(
  wallet: Wallet | undefined,
  enriched: EnrichedWalletTransaction[],
): WalletAccountStats {
  const currentMonth = getISTMonthKey(new Date().toISOString());
  let totalCredits = 0;
  let totalDebits = 0;
  let creditCount = 0;
  let debitCount = 0;
  let thisMonthSpending = 0;
  let refundTotal = 0;
  let refundCount = 0;
  let paymentTotal = 0;
  let topupTotal = 0;
  let transferTotal = 0;

  let lastTopUp: { amountRupees: number; createdAt: string } | null = null;
  const byDay = new Map<string, DailyFlowPoint>();

  // Sort newest-first safely for identifying latest items
  const sortedNewest = [...enriched].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );

  for (const tx of sortedNewest) {
    if (tx.normalizedStatus === "failed") continue;
    const amt = Number(tx.amount_rupees) || 0;

    if (tx.isCredit) {
      totalCredits += amt;
      creditCount += 1;
    } else {
      totalDebits += amt;
      debitCount += 1;
      if (currentMonth && getISTMonthKey(tx.created_at) === currentMonth) {
        thisMonthSpending += amt;
      }
    }

    if (tx.normalizedType === "refund") {
      refundTotal += amt;
      refundCount += 1;
    } else if (tx.normalizedType === "topup") {
      topupTotal += amt;
      if (!lastTopUp) {
        lastTopUp = { amountRupees: amt, createdAt: tx.created_at };
      }
    } else if (tx.normalizedType === "payment") {
      paymentTotal += amt;
    } else if (tx.normalizedType === "transfer") {
      transferTotal += amt;
    }

    const dayInfo = getISTDateInfo(tx.created_at);
    if (dayInfo) {
      const existing = byDay.get(dayInfo.key) ?? {
        dateKey: dayInfo.key,
        label: dayInfo.label,
        credits: 0,
        debits: 0,
      };
      if (tx.isCredit) existing.credits += amt;
      else existing.debits += amt;
      byDay.set(dayInfo.key, existing);
    }
  }

  const flowSeries = Array.from(byDay.values())
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
    .slice(-6);

  const dailySpentRupees = wallet ? wallet.daily_spent_paise / 100 : 0;
  const dailyLimitRupees = wallet ? wallet.daily_limit_paise / 100 : 0;
  const dailyUsagePercent =
    dailyLimitRupees > 0 ? Math.min(100, Math.round((dailySpentRupees / dailyLimitRupees) * 100)) : 0;

  return {
    totalCredits,
    totalDebits,
    netFlow: totalCredits - totalDebits,
    creditCount,
    debitCount,
    thisMonthSpending,
    refundTotal,
    refundCount,
    lastTopUp,
    lastUpdatedAt: sortedNewest[0]?.created_at ?? null,
    dailySpentRupees,
    dailyLimitRupees,
    dailyUsagePercent,
    flowSeries,
    distribution: [
      { key: "topup", label: "Top-Ups Inflow", amount: topupTotal, color: "#16a34a" },
      { key: "payment", label: "Merchant Payments", amount: paymentTotal, color: "#7c3aed" },
      { key: "transfer", label: "Transfers Sent", amount: transferTotal, color: "#2563eb" },
      { key: "refund", label: "Refunds Received", amount: refundTotal, color: "#0d9488" },
    ],
  };
}

export interface TransactionActivityStats {
  totalCount: number;
  successfulPaymentsCount: number;
  successfulPaymentsVolume: number;
  refundCount: number;
  refundVolume: number;
  topUpCount: number;
  topUpVolume: number;
  largestTransaction: EnrichedWalletTransaction | null;
  mostRecentMerchant: { name: string; amountRupees: number; createdAt: string } | null;
}

export function computeTransactionActivityStats(
  enriched: EnrichedWalletTransaction[],
): TransactionActivityStats {
  let successfulPaymentsCount = 0;
  let successfulPaymentsVolume = 0;
  let refundCount = 0;
  let refundVolume = 0;
  let topUpCount = 0;
  let topUpVolume = 0;
  let largestTransaction: EnrichedWalletTransaction | null = null;
  let mostRecentMerchant: { name: string; amountRupees: number; createdAt: string } | null = null;

  const sortedNewest = [...enriched].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );

  for (const tx of sortedNewest) {
    const amt = Number(tx.amount_rupees) || 0;
    if (!largestTransaction || amt > (Number(largestTransaction.amount_rupees) || 0)) {
      largestTransaction = tx;
    }

    if (tx.normalizedType === "payment" && tx.normalizedStatus === "success") {
      successfulPaymentsCount += 1;
      successfulPaymentsVolume += amt;
      if (!mostRecentMerchant) {
        mostRecentMerchant = {
          name: tx.counterparty,
          amountRupees: amt,
          createdAt: tx.created_at,
        };
      }
    } else if (tx.normalizedType === "refund") {
      refundCount += 1;
      refundVolume += amt;
    } else if (tx.normalizedType === "topup") {
      topUpCount += 1;
      topUpVolume += amt;
    }
  }

  return {
    totalCount: enriched.length,
    successfulPaymentsCount,
    successfulPaymentsVolume,
    refundCount,
    refundVolume,
    topUpCount,
    topUpVolume,
    largestTransaction,
    mostRecentMerchant,
  };
}
