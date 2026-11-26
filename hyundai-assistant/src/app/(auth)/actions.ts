"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeNextPath } from "@/lib/auth/redirect";

export type AuthFormState = {
  error?: string;
  message?: string;
  fieldErrors?: Partial<Record<"email" | "password" | "confirmPassword", string>>;
  email?: string;
};

const emailSchema = z.email({ error: "Enter a valid email address" }).trim().toLowerCase();

const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, { error: "Enter your password" }),
});

const signUpSchema = z
  .object({
    email: emailSchema,
    password: z
      .string()
      .min(8, { error: "Use at least 8 characters" })
      .max(72, { error: "Use at most 72 characters" })
      .regex(/[A-Za-z]/, { error: "Include at least one letter" })
      .regex(/[0-9]/, { error: "Include at least one number" }),
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    error: "Passwords don't match",
  });

function fieldErrorsFrom(error: z.ZodError): AuthFormState["fieldErrors"] {
  const out: AuthFormState["fieldErrors"] = {};
  for (const issue of error.issues) {
    const key = issue.path[0] as keyof NonNullable<AuthFormState["fieldErrors"]>;
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

/** Turn Supabase Auth errors into messages a customer understands. */
function friendlyAuthError(message: string, code?: string): string {
  const m = `${code ?? ""} ${message}`.toLowerCase();
  if (m.includes("invalid_credentials") || m.includes("invalid login credentials"))
    return "Incorrect email or password.";
  if (m.includes("email_not_confirmed") || m.includes("email not confirmed"))
    return "Please confirm your email first — check your inbox for the link.";
  if (m.includes("user_already_exists") || m.includes("already registered"))
    return "An account with this email already exists. Sign in instead.";
  if (m.includes("weak_password")) return "That password is too weak. Try a longer one.";
  if (m.includes("rate") || m.includes("too many"))
    return "Too many attempts. Please wait a minute and try again.";
  if (m.includes("signup") && m.includes("disabled")) return "New sign-ups are currently disabled.";
  return "Something went wrong. Please try again.";
}

export async function signIn(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const raw = { email: formData.get("email"), password: formData.get("password") };
  const parsed = signInSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFrom(parsed.error), email: String(raw.email ?? "") };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    return { error: friendlyAuthError(error.message, error.code), email: parsed.data.email };
  }

  redirect(safeNextPath(formData.get("next")));
}

export async function signUp(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const raw = {
    email: formData.get("email"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  };
  const parsed = signUpSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFrom(parsed.error), email: String(raw.email ?? "") };
  }

  const { email, password } = parsed.data;

  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (!allowSignUp(ip)) {
    return { error: "Too many accounts created from this network. Please try again later.", email };
  }

  // No email verification: the account is created already confirmed (server-side, with the
  // secret key), so the person can sign in immediately. This works whatever the Supabase
  // dashboard's "Confirm email" setting is.
  const { error: createError } = await createAdminClient().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createError) {
    const code = createError.code ?? "";
    if (code === "email_exists" || code === "user_already_exists" || /already been registered|already exists/i.test(createError.message)) {
      return { error: "An account with this email already exists. Sign in instead.", email };
    }
    if (code === "weak_password") return { error: "That password is too weak. Try a longer one.", email };
    console.error("[signUp] createUser failed:", createError.code, createError.message);
    return { error: "Couldn't create the account. Please try again.", email };
  }

  // Sign in right away so the session cookie is set for this browser.
  const supabase = await createClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
  if (signInError) {
    return { error: "Your account was created. Please sign in.", email };
  }
  redirect("/chat");
}

// ── Basic sign-up throttle ───────────────────────────────────────────────────
// Creating confirmed users skips Supabase's email step, so cap sign-ups per IP.
// In-memory per server instance: a speed bump against scripts, not a hard limit.
const SIGNUP_WINDOW_MS = 10 * 60_000;
const SIGNUPS_PER_WINDOW = 5;
const signUpLog = new Map<string, number[]>();

function allowSignUp(ip: string): boolean {
  const now = Date.now();
  const recent = (signUpLog.get(ip) ?? []).filter((t) => now - t < SIGNUP_WINDOW_MS);
  if (recent.length >= SIGNUPS_PER_WINDOW) {
    signUpLog.set(ip, recent);
    return false;
  }
  recent.push(now);
  signUpLog.set(ip, recent);
  return true;
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
