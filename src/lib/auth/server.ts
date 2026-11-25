import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { callService, cookieName } from "@/lib/api/server";
import { ApiError } from "@/lib/api/errors";
import { roles, type Role } from "@/types";

const person = z.object({
  id: z.string(),
  name: z.string(),
  email: z.email(),
  role: z.enum(roles),
  phone: z.string(),
  workspace: z.string().optional(),
  email_verified: z.boolean().optional(),
  phone_verified: z.boolean().optional(),
  identity_verified: z.boolean().optional(),
  identity_verification_level: z.string().optional(),
  privacy_notice_accepted: z.boolean().optional(),
  payment_eligible: z.boolean().optional(),
  has_active_biometric: z.boolean().optional(),
  biometric_status: z.string().nullish(),
  biometric_canonical_status: z.string().nullish(),
  biometric_label: z.string().nullish(),
});

export async function session() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  try {
    const result = await callService({
      method: "GET",
      path: "auth/session",
      params: new URLSearchParams(),
      body: undefined,
      token,
    });
    return person.parse(result.data);
  } catch (e) {
    if (e instanceof ApiError && [401, 403].includes(e.status)) return null;
    throw e;
  }
}

export async function authorize(role: Role, next: string) {
  const me = await session();
  if (!me) redirect("/login?next=" + encodeURIComponent(next));
  if (me.role !== role) redirect("/unauthorized");
  return me;
}
