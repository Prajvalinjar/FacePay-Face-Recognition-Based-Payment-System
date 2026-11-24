import { z } from "zod";
export const name = z
  .string()
  .trim()
  .min(2, "Enter at least two characters.")
  .max(80);
export const email = z
  .email("Enter a valid email address.")
  .trim()
  .toLowerCase();
export const password = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(128);
export const phone = z
  .string()
  .trim()
  .regex(/^(?:[+\d][\d ()-]{6,18})?$/, "Enter a valid phone number.");
export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password.").max(128),
});
export const registerSchema = z.object({
  name,
  email,
  password,
  phone,
  role: z.enum(["user", "store"]),
});
export const profileSchema = z.object({ name, phone });
export const resetSchema = z.object({ token: z.string().min(1), password });
export const settingsSchema = z.object({
  workspace: name,
  pageSize: z.number().int().min(5).max(50),
});
export const captureSchema = z
  .object({
    sampleId: z.uuid(),
    source: z.enum(["browser-rgb", "fixture"]),
    image: z
      .string()
      .max(1400000)
      .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/)
      .optional(),
  })
  .refine(
    (v) => (v.source === "fixture" ? !v.image : !!v.image),
    "Invalid capture.",
  );
