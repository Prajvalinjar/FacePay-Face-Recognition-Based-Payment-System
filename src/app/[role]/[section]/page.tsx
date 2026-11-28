import { notFound } from "next/navigation";
import { roles, resources, type Resource, type Role } from "@/types";
import { authorize } from "@/lib/auth/server";
import { mockMode } from "@/lib/api/server";
import { Shell } from "@/components/layout/shell";
import { AdminLayout, CustomerLayout, StoreOwnerLayout } from "@/components/layout/portals";
import { nav } from "@/components/layout/navigation";
import { Overview } from "@/components/dashboard/overview";
import { Enrollment } from "@/features/enrollment/enrollment";
import { Identify } from "@/features/identification/identify";
import { Profile } from "@/features/auth/profile";
import { Directory } from "@/features/admin/directory";
import { Settings } from "@/features/admin/settings";
import { WalletFeature } from "@/features/wallet/wallet";
import { PaymentTerminalFeature } from "@/features/payment/payment-terminal";
import { SendMoneyFeature } from "@/features/customer/send-money";
import { BiometricIdFeature } from "@/features/customer/biometric-id";
import { CustomerOverview } from "@/features/customer/customer-overview";
import { AgentDashboardFeature } from "@/features/agent/agent-dashboard";
import { MerchantOverviewFeature } from "@/features/merchant/merchant-overview";
import { MerchantTransactionsFeature } from "@/features/merchant/merchant-transactions";
import { MerchantSettlementsFeature } from "@/features/merchant/merchant-settlements";
import { AdminOverviewFeature } from "@/features/admin/admin-overview";
import { BiometricTrainingFeature } from "@/features/admin/biometric-training";
import { EnrollmentReviewFeature } from "@/features/admin/enrollment-reviews";
import { AdminTransactionsFeature } from "@/features/admin/admin-transactions";
import { MerchantApprovalsFeature } from "@/features/admin/merchant-approvals";

export const dynamic = "force-dynamic";

export default async function Workspace({
  params,
  searchParams,
}: {
  params: Promise<{ role: string; section: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const path = await params;
  const query = searchParams ? await searchParams : {};
  const role = path.role as Role;
  const section = path.section;

  if (
    !roles.includes(role) ||
    !nav[role].some((g) => g.items.some((i) => i.slug === section))
  ) {
    notFound();
  }

  const me = await authorize(role, "/" + role + "/" + section);
  const mock = mockMode();
  const topupParam = query?.topup === "1";
  const rawCfOrder = query?.cashfree_order_id;
  const cashfreeOrderId = Array.isArray(rawCfOrder) ? rawCfOrder[0] : rawCfOrder;

  let content: React.ReactNode = null;

  if (role === "user") {
    if (section === "dashboard") content = <CustomerOverview me={me} />;
    else if (section === "wallet")
      content = (
        <WalletFeature
          defaultOpenTopUp={topupParam}
          cashfreeOrderId={cashfreeOrderId}
          mode="wallet"
          me={me}
        />
      );
    else if (section === "transactions")
      content = <WalletFeature mode="transactions" me={me} />;
    else if (section === "send-money") content = <SendMoneyFeature me={me} />;
    else if (section === "biometric-id") content = <BiometricIdFeature me={me} />;
    else if (section === "enroll") content = <Enrollment mock={mock} me={me} />;
    else if (section === "settings") content = <Profile me={me} />;
  } else if (role === "store") {
    if (section === "dashboard" || section === "reports") content = <MerchantOverviewFeature />;
    else if (section === "payments") content = <PaymentTerminalFeature mock={mock} />;
    else if (section === "transactions") content = <MerchantTransactionsFeature />;
    else if (section === "settlements") content = <MerchantSettlementsFeature />;
    else if (section === "refunds") content = <MerchantSettlementsFeature refundMode={true} />;
    else if (section === "identify") content = <Identify mock={mock} />;
    else if (section === "settings" || section === "profile") content = <Profile me={me} />;
    else if (resources.includes(section as Resource)) content = <Directory key={section} role={role} resource={section as Resource} />;
  } else if (role === "agent") {
    if (section === "dashboard" || section === "home-visits" || section === "center-appointments") {
      content = <AgentDashboardFeature />;
    } else if (section === "biometrics") {
      content = <Enrollment mock={mock} me={me} />;
    }
  } else if (role === "admin") {
    if (section === "dashboard" || section === "fraud-radar") content = <AdminOverviewFeature />;
    else if (section === "merchant-approvals") content = <MerchantApprovalsFeature />;
    else if (section === "enrollment-reviews") content = <EnrollmentReviewFeature />;
    else if (section === "biometric-training") content = <BiometricTrainingFeature />;
    else if (section === "transactions") content = <AdminTransactionsFeature />;
    else if (section === "settings") content = <Settings />;
    else if (resources.includes(section as Resource)) content = <Directory key={section} role={role} resource={section as Resource} />;
  }

  if (!content) {
    if (section === "dashboard") {
      content = <Overview role={role} me={me} />;
    } else if (section === "enroll") {
      content = <Enrollment mock={mock} me={me} />;
    } else if (section === "identify") {
      content = <Identify mock={mock} />;
    } else if (section === "profile") {
      content = <Profile me={me} />;
    } else if (section === "settings") {
      content = <Settings />;
    } else if (resources.includes(section as Resource)) {
      content = <Directory key={section} role={role} resource={section as Resource} />;
    } else {
      notFound();
    }
  }

  if (role === "admin") {
    return (
      <AdminLayout section={section} me={me} mock={mock}>
        {content}
      </AdminLayout>
    );
  }

  if (role === "user") {
    return (
      <CustomerLayout section={section} me={me} mock={mock}>
        {content}
      </CustomerLayout>
    );
  }

  if (role === "store") {
    return (
      <StoreOwnerLayout section={section} me={me} mock={mock}>
        {content}
      </StoreOwnerLayout>
    );
  }

  return (
    <Shell role={role} section={section} me={me} mock={mock}>
      {content}
    </Shell>
  );
}
