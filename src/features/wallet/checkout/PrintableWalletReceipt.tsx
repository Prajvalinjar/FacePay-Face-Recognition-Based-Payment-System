"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { GatewayReceipt } from "@/types";
import { formatDateTimeIST } from "@/features/merchant/store-helpers";
import { formatInr } from "./PaymentSummary";

export function cleanWalletMethodLabel(
  method?: string | null,
  instrument?: string | null,
  providerMode?: string | null,
): string {
  if (providerMode === "cashfree_sandbox" || (instrument && instrument.toLowerCase().includes("cashfree"))) {
    const cleanMethod = method && !method.startsWith("demo_") ? method.toUpperCase() : "";
    return cleanMethod ? `Cashfree Sandbox · ${cleanMethod}` : "Cashfree Sandbox";
  }
  const base =
    method === "demo_card" || method === "Demo Debit / Credit Card"
      ? "Debit / Credit Card"
      : method === "demo_netbanking" || method === "Demo Net Banking"
        ? "Net Banking"
        : method === "demo_wallet" || method === "Demo External Wallet"
          ? "Wallet"
          : "UPI";
  if (instrument && !instrument.toLowerCase().startsWith("demo ")) {
    return `${base} · ${instrument}`;
  }
  return base;
}

/**
 * Printing is permitted only when an authentic gateway receipt with
 * confirmed receipt ID, transaction ID, order ID, and positive amount exists.
 */
export function canPrintWalletReceipt(
  receipt: GatewayReceipt | null | undefined,
): receipt is GatewayReceipt {
  return Boolean(
    receipt &&
      typeof receipt.receipt_number === "string" &&
      receipt.receipt_number.trim().length > 0 &&
      typeof receipt.transaction_reference === "string" &&
      receipt.transaction_reference.trim().length > 0 &&
      typeof receipt.order_id === "string" &&
      receipt.order_id.trim().length > 0 &&
      typeof receipt.amount_rupees === "number" &&
      Number.isFinite(receipt.amount_rupees) &&
      receipt.amount_rupees > 0,
  );
}

export function PrintableWalletReceiptCard({ receipt }: { receipt: GatewayReceipt }) {
  const formattedAmount = formatInr(receipt.amount_rupees);
  const hasBalance =
    typeof receipt.wallet_balance_rupees === "number" &&
    Number.isFinite(receipt.wallet_balance_rupees);
  const resolvedCustomer = receipt.customer_name?.trim() || "—";
  const resolvedMethod = cleanWalletMethodLabel(
    receipt.payment_method,
    receipt.dummy_instrument,
    receipt.provider_mode,
  );
  const resolvedPaidAt = receipt.paid_at ? formatDateTimeIST(receipt.paid_at) : "—";

  return (
    <article className="facepay-print-receipt-card" aria-label="FacePay Wallet Top-Up Receipt">
      <header className="facepay-print-receipt-header">
        <div className="facepay-print-receipt-brand">FACEPAY</div>
        <h1 className="facepay-print-receipt-title">Wallet Top-Up Receipt</h1>
        <p className="facepay-print-receipt-status">Payment Successful</p>
      </header>

      <div className="facepay-print-receipt-amount-block">
        <span className="facepay-print-receipt-amount-label">Top-Up Amount</span>
        <strong className="facepay-print-receipt-amount-value">+{formattedAmount}</strong>
      </div>

      <dl className="facepay-print-receipt-rows">
        <div className="facepay-print-receipt-row">
          <dt>Receipt ID</dt>
          <dd className="facepay-print-receipt-mono">{receipt.receipt_number.trim()}</dd>
        </div>
        <div className="facepay-print-receipt-row">
          <dt>Transaction ID</dt>
          <dd className="facepay-print-receipt-mono">{receipt.transaction_reference.trim()}</dd>
        </div>
        <div className="facepay-print-receipt-row">
          <dt>Order ID</dt>
          <dd className="facepay-print-receipt-mono">{receipt.order_id.trim()}</dd>
        </div>
        <div className="facepay-print-receipt-row">
          <dt>Payment Method</dt>
          <dd>{resolvedMethod}</dd>
        </div>
        <div className="facepay-print-receipt-row">
          <dt>Customer</dt>
          <dd>{resolvedCustomer}</dd>
        </div>
        <div className="facepay-print-receipt-row">
          <dt>Date &amp; Time</dt>
          <dd>{resolvedPaidAt}</dd>
        </div>
        {hasBalance && (
          <div className="facepay-print-receipt-row">
            <dt>Updated Wallet Balance</dt>
            <dd>{formatInr(receipt.wallet_balance_rupees)}</dd>
          </div>
        )}
      </dl>

      <footer className="facepay-print-receipt-footer">
        <p className="facepay-print-receipt-demo-notice">DEMO PAYMENT — NO REAL MONEY</p>
        <p>Official FacePay Wallet Top-Up Confirmation</p>
      </footer>
    </article>
  );
}

/**
 * Mounts an isolated print-only wallet receipt portal directly under `document.body`
 * so `@media print` hides the Wallet page, navigation, buttons, and dark modal backdrop.
 */
export function PrintableWalletReceipt({
  receipt,
}: {
  receipt: GatewayReceipt | null | undefined;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (typeof document !== "undefined") {
        document.body.classList.remove("facepay-printing-receipt");
      }
    };
  }, []);

  if (!mounted || typeof document === "undefined" || !canPrintWalletReceipt(receipt)) {
    return null;
  }

  return createPortal(
    <div className="facepay-print-receipt-root" data-testid="printable-wallet-receipt">
      <PrintableWalletReceiptCard receipt={receipt} />
    </div>,
    document.body,
  );
}
