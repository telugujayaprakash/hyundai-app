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
  fieldErrors?: Partial<Record<"email" | "password" | "confirmPassword" | "code", string>>;
  email?: string;
  /** Set when the next step is entering the emailed code for this address. */
  verifyEmail?: string;
};

/** Sign-up verifies the email with an emailed code unless AUTH_EMAIL_OTP=false. */
const emailOtpEnabled = () => process.env.AUTH_EMAIL_OTP !== "false";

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
  if (m.includes("email address not authorized") || m.includes("email_address_not_authorized"))
    return "We couldn't send a verification code to this address. Email sending isn't fully set up yet — please use the demo account for now.";
  if (m.includes("error sending") || m.includes("unexpected_failure"))
    return "We couldn't send the verification email right now. Please try again in a few minutes, or use the demo account.";
  if (m.includes("email_address_invalid"))
    return "This email address can't receive mail. Please use a real address you can check.";
  if (m.includes("over_email_send_rate_limit") || m.includes("email rate limit"))
    return "Too many verification emails were sent recently. Please try again in a few minutes.";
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
    const unverified = error.code === "email_not_confirmed" || /email not confirmed/i.test(error.message);
    if (unverified && emailOtpEnabled()) {
      // Send a fresh code (may be rate-limited if one was sent in the last minute — the
      // earlier code still works then) and move straight to the code step.
      const { error: resendError } = await supabase.auth.resend({ type: "signup", email: parsed.data.email });
      return {
        verifyEmail: parsed.data.email,
        message: resendError
          ? `Your email isn't verified yet. Enter the code we sent to ${parsed.data.email}, or request a new one in a minute.`
          : `Your email isn't verified yet. We've sent a new verification code to ${parsed.data.email}.`,
      };
    }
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

  if (!emailOtpEnabled()) return createConfirmedAccount(email, password);

  // Supabase creates the account unconfirmed and emails a verification code ("Confirm signup"
  // template must include {{ .Token }}). The account becomes usable after verifyEmailCode.
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin}/auth/callback?next=/chat` },
  });
  if (error) {
    console.error("[signUp] failed:", error.code, error.message);
    return { error: friendlyAuthError(error.message, error.code), email };
  }

  // "Confirm email" is turned off in Supabase: already signed in.
  if (data.session) redirect("/chat");

  // Supabase hides whether an address is registered: a confirmed existing account comes
  // back with no identities and no email is sent.
  if (data.user && data.user.identities?.length === 0) {
    return { error: "An account with this email already exists. Sign in instead.", email };
  }

  return { verifyEmail: email, message: `We've sent a verification code to ${email}. Enter it below to create your account.` };
}

/** Instant sign-up (AUTH_EMAIL_OTP=false): the account is created already confirmed. */
async function createConfirmedAccount(email: string, password: string): Promise<AuthFormState> {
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

const codeSchema = z.object({
  email: emailSchema,
  code: z.string().trim().regex(/^\d{6,10}$/, { error: "Enter the full code from the email (6–10 digits)" }),
});

/** Step 2 of sign-up: check the emailed code, which confirms the account and signs in. */
export async function verifyEmailCode(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = codeSchema.safeParse({ email: formData.get("email"), code: formData.get("code") });
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) {
    return { verifyEmail: email, fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const supabase = await createClient();
  // Sign-up confirmation codes verify as "email" on current Supabase; "signup" is the legacy type.
  let { error } = await supabase.auth.verifyOtp({ email: parsed.data.email, token: parsed.data.code, type: "email" });
  if (error) {
    ({ error } = await supabase.auth.verifyOtp({ email: parsed.data.email, token: parsed.data.code, type: "signup" }));
  }
  if (error) {
    const m = `${error.code ?? ""} ${error.message}`.toLowerCase();
    const wrongCode = m.includes("otp") || m.includes("token") || m.includes("expired") || m.includes("invalid");
    return {
      verifyEmail: email,
      error: wrongCode
        ? "That code is incorrect or has expired. Check the latest email, or send a new code."
        : friendlyAuthError(error.message, error.code),
    };
  }

  redirect(safeNextPath(formData.get("next")));
}

/** Sends a new sign-up code. Supabase allows one per address per minute. */
export async function resendEmailCode(email: string): Promise<{ ok: boolean; error?: string }> {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return { ok: false, error: "Invalid email address." };
  const supabase = await createClient();
  const { error } = await supabase.auth.resend({ type: "signup", email: parsed.data });
  if (error) {
    const m = `${error.code ?? ""} ${error.message}`.toLowerCase();
    if (m.includes("rate") || m.includes("seconds")) {
      return { ok: false, error: "Please wait a minute before requesting another code." };
    }
    return { ok: false, error: friendlyAuthError(error.message, error.code) };
  }
  return { ok: true };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
