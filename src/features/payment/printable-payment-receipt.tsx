"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { PaymentSession } from "@/types";
import { formatCustomerDisplayName, formatDateTimeIST } from "@/features/merchant/store-helpers";

/**
 * Print is strictly restricted to backend-confirmed SUCCEEDED sessions that
 * carry an authentic server-issued receipt record.
 */
export function canPrintPaymentReceipt(
  session: PaymentSession | null | undefined
): session is PaymentSession & { receipt: NonNullable<PaymentSession["receipt"]> } {
  return Boolean(
    session &&
      session.status === "SUCCEEDED" &&
      session.receipt &&
      typeof session.receipt.receipt_number === "string" &&
      session.receipt.receipt_number.trim().length > 0
  );
}

interface PrintableReceiptCardProps {
  session: PaymentSession;
  orderRef?: string | null;
  terminalId?: string | null;
  storeName?: string | null;
}

export function PrintableReceiptCard({
  session,
  orderRef,
  terminalId,
  storeName,
}: PrintableReceiptCardProps) {
  const rc = session.receipt;
  const numericAmount =
    typeof rc?.amount_rupees === "number"
      ? rc.amount_rupees
      : typeof session.amount_rupees === "number"
        ? session.amount_rupees
        : 0;
  const formattedAmount = numericAmount.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const resolvedStoreName = rc?.merchant_name?.trim() || storeName?.trim() || "Store unavailable";
  const resolvedCustomerName = formatCustomerDisplayName(rc?.customer_name ?? session.customer_name);
  const resolvedReceiptNumber = rc?.receipt_number?.trim() || "—";
  const resolvedTransactionId = session.id?.trim() || "—";
  const resolvedOrderRef = orderRef?.trim() || "—";
  const resolvedTerminal = terminalId?.trim() || session.device_id?.trim() || "—";
  const resolvedTimestamp = formatDateTimeIST(rc?.timestamp || session.created_at) || "—";

  return (
    <article className="facepay-print-receipt-card" aria-label="FacePay Payment Receipt">
      <header className="facepay-print-receipt-header">
        <div className="facepay-print-receipt-brand">FACEPAY</div>
        <h1 className="facepay-print-receipt-title">Payment Receipt</h1>
        <p className="facepay-print-receipt-status">Payment Successful</p>
      </header>

      <div className="facepay-print-receipt-amount-block">
        <span className="facepay-print-receipt-amount-label">Amount Paid</span>
        <strong className="facepay-print-receipt-amount-value">₹{formattedAmount}</strong>
      </div>

      <dl className="facepay-print-receipt-rows">
        <div className="facepay-print-receipt-row">
          <dt>Store</dt>
          <dd>{resolvedStoreName}</dd>
        </div>
        <div className="facepay-print-receipt-row">
          <dt>Customer</dt>
          <dd>{resolvedCustomerName}</dd>
        </div>
        <div className="facepay-print-receipt-row">
          <dt>Receipt No.</dt>
          <dd className="facepay-print-receipt-mono">{resolvedReceiptNumber}</dd>
        </div>
        <div className="facepay-print-receipt-row">
          <dt>Transaction ID</dt>
          <dd className="facepay-print-receipt-mono">{resolvedTransactionId}</dd>
        </div>
        <div className="facepay-print-receipt-row">
          <dt>Order Reference</dt>
          <dd className="facepay-print-receipt-mono">{resolvedOrderRef}</dd>
        </div>
        <div className="facepay-print-receipt-row">
          <dt>POS Terminal</dt>
          <dd className="facepay-print-receipt-mono">{resolvedTerminal}</dd>
        </div>
        <div className="facepay-print-receipt-row">
          <dt>Date &amp; Time</dt>
          <dd>{resolvedTimestamp}</dd>
        </div>
      </dl>

      <footer className="facepay-print-receipt-footer">
        <p>Verified via FacePay Biometric Authorization</p>
        <p>Thank you for your payment</p>
      </footer>
    </article>
  );
}

interface PrintablePaymentReceiptProps {
  session: PaymentSession | null | undefined;
  orderRef?: string | null;
  terminalId?: string | null;
  storeName?: string | null;
}

/**
 * Mounts an isolated print-only receipt container directly under `document.body`
 * so `@media print` can hide all Store dashboard chrome and print only the receipt.
 */
export function PrintablePaymentReceipt({
  session,
  orderRef,
  terminalId,
  storeName,
}: PrintablePaymentReceiptProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (typeof document !== "undefined") {
        document.body.classList.remove("facepay-printing-receipt");
      }
    };
  }, []);

  if (!mounted || typeof document === "undefined" || !canPrintPaymentReceipt(session)) {
    return null;
  }

  return createPortal(
    <div className="facepay-print-receipt-root" data-testid="printable-payment-receipt">
      <PrintableReceiptCard
        session={session}
        orderRef={orderRef}
        terminalId={terminalId}
        storeName={storeName}
      />
    </div>,
    document.body
  );
}
