"use client";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ShieldCheck,
  Store,
  UserRound,
  ScanFace,
  Eye,
  EyeOff,
  LoaderCircle,
} from "lucide-react";
import { Field } from "@/components/ui/field";
import { Brand, Failure, Simulated } from "@/components/ui/common";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { registerSchema, loginSchema, email, password } from "@/lib/validation";
import type { Person, Role } from "@/types";
export const flows = [
  "login",
  "register",
  "forgot-password",
  "reset-password",
] as const;
export type Flow = (typeof flows)[number];
const copy = {
  login: ["Sign in", "Access your FacePay workspace."],
  register: [
    "Create an account",
    "Register to enroll your face or manage a store.",
  ],
  "forgot-password": [
    "Reset your password",
    "Enter the email associated with your account.",
  ],
  "reset-password": [
    "Choose a new password",
    "Use at least 10 characters for your new password.",
  ],
};
export function formatAuthError(error: unknown): {
  message: string;
  retryable: boolean;
} {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.code === "NETWORK_ERROR") {
      return {
        message: "Network connection failed. Check your internet connection and retry.",
        retryable: true,
      };
    }
    if (
      [502, 503, 504].includes(error.status) ||
      error.code === "BACKEND_UNREACHABLE"
    ) {
      return {
        message:
          process.env.NODE_ENV !== "production" && error.message
            ? error.message
            : "Authentication service is temporarily unavailable. Please retry.",
        retryable: true,
      };
    }
    if (error.code === "ACCOUNT_PENDING") {
      return {
        message: "Your account is pending administrator approval.",
        retryable: false,
      };
    }
    if (error.code === "ACCOUNT_DISABLED") {
      return {
        message: error.message || "Your account is disabled or suspended.",
        retryable: false,
      };
    }
    if (error.status === 429) {
      return {
        message: "Too many sign-in attempts. Wait a moment and try again.",
        retryable: false,
      };
    }
    if (error.status === 401 || error.code === "INVALID_CREDENTIALS") {
      return {
        message: "Invalid email or password.",
        retryable: false,
      };
    }
    if (error.status === 409) {
      return {
        message: "An account with this email already exists. Please sign in instead.",
        retryable: false,
      };
    }
    return { message: error.message, retryable: error.status >= 500 };
  }
  if (error instanceof Error) {
    return { message: error.message, retryable: false };
  }
  return { message: String(error), retryable: false };
}

export function AuthForm({
  flow,
  mock,
  token,
  next,
  expired,
  unavailable = false,
  initialEmail = "",
}: {
  flow: Flow;
  mock: boolean;
  token: string;
  next: string;
  expired: boolean;
  unavailable?: boolean;
  initialEmail?: string;
}) {
  const [message, setMessage] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const queryClient = useQueryClient();
  const schema = z
    .object({
      name: z.string(),
      email: z.string(),
      password: z.string(),
      phone: z.string(),
      role: z.enum(["user", "store"]),
    })
    .superRefine((v, ctx) => {
      const selected =
        flow === "register"
          ? registerSchema
          : flow === "login"
            ? loginSchema
            : flow === "forgot-password"
              ? z.object({ email })
              : z.object({ password });
      const parsed = selected.safeParse(v);
      if (!parsed.success)
        for (const issue of parsed.error.issues)
          ctx.addIssue({
            code: "custom",
            message: issue.message,
            path: issue.path,
          });
    });
  type Values = z.infer<typeof schema>;
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: initialEmail || "",
      password: "",
      name: "",
      phone: "",
      role: "user",
    },
  });
  function enter(me: Person) {
    queryClient.clear();
    const valid = next.startsWith("/" + me.role + "/") && !next.includes("\\");
    window.location.assign(valid ? next : "/" + me.role + "/dashboard");
  }
  const action = useMutation({
    mutationFn: async (v: Values) => {
      if (flow === "login") enter(await api.login(v));
      else if (flow === "register") {
        const r = await api.register(v);
        if (r.pending) {
          setMessage(
            "Your store owner account is awaiting administrator approval.",
          );
        } else if (v.role === "user") {
          await api.login({ email: v.email, password: v.password });
          window.location.assign("/user/enroll");
        } else {
          enter(await api.login({ email: v.email, password: v.password }));
        }
      } else if (flow === "forgot-password") {
        const r = await api.forgot(v.email);
        setResetToken(r.demoResetToken || "");
        setMessage(
          "If an account exists, a password reset has been requested.",
        );
      } else {
        await api.reset(token, v.password);
        setMessage("Password updated. Sign in with your new password.");
      }
    },
  });
  const demo = useMutation({
    mutationFn: async (role: Role) => enter(await api.demo(role)),
  });
  const errors = form.formState.errors;
  return (
    <main id="main" className="auth-layout">
      <aside className="auth-brand">
        <Link href="/">
          <Brand />
        </Link>
        <div>
          <ScanFace size={64} strokeWidth={1} />
          <h2>
            Facial recognition
            <br />
            workspace
          </h2>
          <p>Face enrollment, biometric payment, and scanner management.</p>
        </div>
        <span>FacePay · Operations console</span>
      </aside>
      <div className="auth-body">
        <div className="auth-form">
          <Link className="auth-mobile-logo" href="/">
            <Brand />
          </Link>
          {mock && <Simulated />}
          <h1>{copy[flow][0]}</h1>
          <p>{copy[flow][1]}</p>
          {expired && (
            <p className="notice" role="status">
              Your session expired. Sign in to continue.
            </p>
          )}
          {unavailable && !action.error && (
            <p className="notice fail" role="alert">
              Authentication service was temporarily unavailable. Sign in again to continue.
            </p>
          )}
          {message ? (
            <div className="stack">
              <p className="notice success" role="status">
                {message}
              </p>
              {mock && resetToken && (
                <Link
                  href={
                    "/reset-password?token=" + encodeURIComponent(resetToken)
                  }
                >
                  Open simulated reset email
                </Link>
              )}
              <Link className="btn primary" href="/login">
                Go to sign in
              </Link>
            </div>
          ) : (
            <form
              className="stack"
              noValidate
              onSubmit={form.handleSubmit((v) => {
                if (action.isPending) return;
                action.mutate(v);
              })}
            >
              {flow === "register" && (
                <>
                  <Field
                    label="Full name"
                    autoComplete="name"
                    {...form.register("name")}
                    error={errors.name?.message}
                  />
                  <label className="field">
                    Account type
                    <select {...form.register("role")}>
                      <option value="user">User</option>
                      <option value="store">Store owner</option>
                    </select>
                  </label>
                  <Field
                    label="Phone number (optional)"
                    type="tel"
                    autoComplete="tel"
                    {...form.register("phone")}
                    error={errors.phone?.message}
                  />
                </>
              )}
              {flow !== "reset-password" && (
                <Field
                  label="Email address"
                  type="email"
                  autoComplete="email"
                  {...form.register("email")}
                  error={errors.email?.message}
                />
              )}
              {flow !== "forgot-password" && (
                <Field
                  label="Password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={
                    flow === "login" ? "current-password" : "new-password"
                  }
                  rightSlot={
                    <button
                      type="button"
                      className="field-toggle"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  }
                  {...form.register("password")}
                  error={errors.password?.message}
                />
              )}
              {flow === "login" && (
                <Link href="/forgot-password">Forgot password?</Link>
              )}
              {flow === "reset-password" && !token && (
                <Failure error="The reset token is missing. Request a new reset link." />
              )}
              {action.error && (() => {
                const details = formatAuthError(action.error);
                const isConflict =
                  action.error instanceof ApiError && action.error.status === 409;
                return (
                  <div className="stack" style={{ gap: "0.5rem" }}>
                    <Failure
                      error={details.message}
                      retry={
                        details.retryable
                          ? () => {
                              if (!action.isPending) {
                                void form.handleSubmit((v) => action.mutate(v))();
                              }
                            }
                          : undefined
                      }
                    />
                    {isConflict && (
                      <Link
                        href={`/login?email=${encodeURIComponent(form.getValues("email") || "")}`}
                        className="btn primary"
                        style={{
                          textAlign: "center",
                          textDecoration: "none",
                          padding: "0.625rem 1rem",
                          borderRadius: "0.5rem",
                          fontSize: "0.875rem",
                          fontWeight: 600,
                          backgroundColor: "#6366f1",
                          color: "#ffffff",
                        }}
                      >
                        Sign in with this account →
                      </Link>
                    )}
                  </div>
                );
              })()}
              <Button
                disabled={
                  !hydrated ||
                  action.isPending ||
                  demo.isPending ||
                  (flow === "reset-password" && !token)
                }
              >
                {action.isPending && <LoaderCircle className="spin" size={16} />}
                {action.isPending
                  ? flow === "login"
                    ? "Signing in…"
                    : flow === "register"
                      ? "Creating account…"
                      : "Please wait…"
                  : flow === "login"
                    ? "Sign in"
                    : flow === "register"
                      ? "Create account"
                      : flow === "forgot-password"
                        ? "Request reset"
                        : "Save password"}
              </Button>
              <Link href={flow === "login" ? "/register" : "/login"}>
                {flow === "login"
                  ? "Create a FacePay account"
                  : "Back to sign in"}
              </Link>
            </form>
          )}
          {flow === "login" && mock && (
            <div className="demo-login">
              <h3>Try a demo workspace</h3>
              <p>Explore with fictional records and simulated results.</p>
              <div className="demo-buttons">
                {(
                  [
                    ["admin", "Admin", ShieldCheck],
                    ["store", "Store owner", Store],
                    ["user", "User", UserRound],
                  ] as const
                ).map(([role, label, Icon]) => (
                  <Button
                    key={role}
                    variant="outline"
                    size="sm"
                    disabled={demo.isPending || action.isPending}
                    onClick={() => demo.mutate(role)}
                  >
                    <Icon size={15} />
                    {label}
                  </Button>
                ))}
              </div>
              {demo.error && <Failure error={demo.error} />}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
