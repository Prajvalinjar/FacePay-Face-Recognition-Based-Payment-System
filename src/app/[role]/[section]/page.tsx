import { notFound } from "next/navigation";
import nextDynamic from "next/dynamic";
import { roles, resources, type Resource, type Role } from "@/types";
import { authorize } from "@/lib/auth/server";
import { mockMode } from "@/lib/api/server";
import { Shell } from "@/components/layout/shell";
import { AdminLayout, CustomerLayout, StoreOwnerLayout } from "@/components/layout/portals";
import { nav } from "@/components/layout/navigation";

const Overview = nextDynamic(() => import("@/components/dashboard/overview").then((m) => m.Overview));
const Enrollment = nextDynamic(() => import("@/features/enrollment/enrollment").then((m) => m.Enrollment));
const Identify = nextDynamic(() => import("@/features/identification/identify").then((m) => m.Identify));
const Profile = nextDynamic(() => import("@/features/auth/profile").then((m) => m.Profile));
const Directory = nextDynamic(() => import("@/features/admin/directory").then((m) => m.Directory));
const Settings = nextDynamic(() => import("@/features/admin/settings").then((m) => m.Settings));
const WalletFeature = nextDynamic(() => import("@/features/wallet/wallet").then((m) => m.WalletFeature));
const PaymentTerminalFeature = nextDynamic(() => import("@/features/payment/payment-terminal").then((m) => m.PaymentTerminalFeature));
const SendMoneyFeature = nextDynamic(() => import("@/features/customer/send-money").then((m) => m.SendMoneyFeature));
const BiometricIdFeature = nextDynamic(() => import("@/features/customer/biometric-id").then((m) => m.BiometricIdFeature));
const CustomerOverview = nextDynamic(() => import("@/features/customer/customer-overview").then((m) => m.CustomerOverview));
const AgentDashboardFeature = nextDynamic(() => import("@/features/agent/agent-dashboard").then((m) => m.AgentDashboardFeature));
const MerchantOverviewFeature = nextDynamic(() => import("@/features/merchant/merchant-overview").then((m) => m.MerchantOverviewFeature));
const MerchantReportsFeature = nextDynamic(() => import("@/features/merchant/merchant-reports").then((m) => m.MerchantReportsFeature));
const MerchantTerminalsFeature = nextDynamic(() => import("@/features/merchant/merchant-terminals").then((m) => m.MerchantTerminalsFeature));
const MerchantTransactionsFeature = nextDynamic(() => import("@/features/merchant/merchant-transactions").then((m) => m.MerchantTransactionsFeature));
const MerchantSettlementsFeature = nextDynamic(() => import("@/features/merchant/merchant-settlements").then((m) => m.MerchantSettlementsFeature));
const AdminOverviewFeature = nextDynamic(() => import("@/features/admin/admin-overview").then((m) => m.AdminOverviewFeature));
const BiometricTrainingFeature = nextDynamic(() => import("@/features/admin/biometric-training").then((m) => m.BiometricTrainingFeature));
const EnrollmentReviewFeature = nextDynamic(() => import("@/features/admin/enrollment-reviews").then((m) => m.EnrollmentReviewFeature));
const AdminTransactionsFeature = nextDynamic(() => import("@/features/admin/admin-transactions").then((m) => m.AdminTransactionsFeature));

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
    if (section === "dashboard") content = <MerchantOverviewFeature />;
    else if (section === "reports") content = <MerchantReportsFeature />;
    else if (section === "devices") content = <MerchantTerminalsFeature />;
    else if (section === "payments") content = <PaymentTerminalFeature mock={mock} />;
    else if (section === "transactions") content = <MerchantTransactionsFeature />;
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
    if (section === "dashboard") content = <AdminOverviewFeature />;
    else if (section === "enrollment-reviews") content = <EnrollmentReviewFeature />;
    else if (section === "biometric-training") content = <BiometricTrainingFeature />;
    else if (section === "transactions") content = <AdminTransactionsFeature />;
    else if (section === "settings") content = <Settings me={me} />;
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
