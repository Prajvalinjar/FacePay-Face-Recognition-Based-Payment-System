import type { Metadata } from "next";
import { authorize } from "@/lib/auth/server";
import { DemoMartPOS } from "@/features/demo-pos/demo-mart-pos";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "DemoMart POS | FacePay Educational Payments",
  description: "Fictional retail checkout demonstration powered by FacePay. No real money.",
};

export default async function DemoPOSPage() {
  // Reuse the existing signed-in merchant session. Cashiers don't sign in per bill.
  // A new production POS integration should use scoped terminal credentials instead.
  const merchant = await authorize("store", "/demo-pos");
  return <DemoMartPOS merchantName={merchant.name} />;
}
