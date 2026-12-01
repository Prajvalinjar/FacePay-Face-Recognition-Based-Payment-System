import {
  LayoutDashboard,
  Users,
  Store,
  ScanLine,
  ScanFace,
  ScrollText,
  History,
  Settings,
  Scan,
  Wallet,
  CreditCard,
  Send,
  Calendar,
  Building2,
  Home,
  RotateCcw,
  BarChart3,
  ShieldAlert,
  Cpu,
  FileCheck,
  ShieldCheck,
} from "lucide-react";
import type { Role } from "@/types";

export interface NavItem {
  slug: string;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: string;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

const overview: NavItem = {
  slug: "dashboard",
  label: "Overview",
  icon: LayoutDashboard,
};

export const nav: Record<Role, NavGroup[]> = {
  admin: [
    {
      title: "Platform Governance",
      items: [
        overview,
        { slug: "merchant-approvals", label: "Merchant Approvals", icon: Store, badge: "APPROVE" },
        { slug: "enrollment-reviews", label: "Enrollment Review", icon: ShieldCheck, badge: "REVIEW" },
        { slug: "biometric-training", label: "Biometric Models & Audit", icon: Cpu },
        { slug: "users", label: "User Management", icon: Users },
        { slug: "stores", label: "Merchant Network", icon: Store },
        { slug: "transactions", label: "Transactions Monitor", icon: History },
        { slug: "devices", label: "Device Fleet & Optical", icon: ScanLine },
        { slug: "fraud-radar", label: "Fraud & Risk Radar", icon: ShieldAlert, badge: "RADAR" },
      ],
    },
    {
      title: "System & Audit",
      items: [
        { slug: "audit", label: "Cryptographic Audit", icon: ScrollText },
        { slug: "settings", label: "System Settings", icon: Settings },
      ],
    },
  ],
  store: [
    {
      title: "Store Management",
      items: [
        { slug: "dashboard", label: "Overview", icon: LayoutDashboard },
        { slug: "payments", label: "Payment Requests", icon: CreditCard, badge: "POS" },
        { slug: "transactions", label: "Transactions", icon: History },
        { slug: "devices", label: "Terminals & Hardware", icon: ScanLine },
        { slug: "settlements", label: "Settlements", icon: FileCheck },
        { slug: "refunds", label: "Refunds", icon: RotateCcw },
        { slug: "reports", label: "Reports & Analytics", icon: BarChart3 },
        { slug: "identify", label: "Identify Customer", icon: Scan },
        { slug: "settings", label: "Settings", icon: Settings },
      ],
    },
  ],
  user: [
    {
      title: "Customer Services",
      items: [
        overview,
        { slug: "wallet", label: "Wallet & Ledger", icon: Wallet },
        { slug: "transactions", label: "Transactions", icon: History },
        { slug: "send-money", label: "Send Money", icon: Send },
        { slug: "biometric-id", label: "Digital Biometric ID", icon: ShieldCheck },
        { slug: "enroll", label: "Enroll Face", icon: ScanFace },
        { slug: "settings", label: "Settings", icon: Settings },
      ],
    },
  ],
  agent: [
    {
      title: "Field Operations",
      items: [
        { slug: "dashboard", label: "Today's Schedule", icon: Calendar },
        { slug: "center-appointments", label: "Center Appointments", icon: Building2 },
        { slug: "home-visits", label: "Home Field Visits", icon: Home },
        { slug: "biometrics", label: "Biometric Station", icon: ScanFace, badge: "SCAN" },
      ],
    },
  ],
};
