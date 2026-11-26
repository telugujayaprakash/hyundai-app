"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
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

  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: { emailRedirectTo: `${origin}/auth/callback?next=/chat` },
  });
  if (error) {
    return { error: friendlyAuthError(error.message, error.code), email: parsed.data.email };
  }

  // With "Confirm email" off, Supabase signs the user in immediately.
  if (data.session) redirect("/chat");

  // With it on, there's no session yet. Supabase also returns no session (and no error)
  // for an email that is already registered, so the message covers both cases.
  return {
    message: `If ${parsed.data.email} isn't already registered, we've sent a confirmation link to it. Open the link to finish creating your account.`,
    email: parsed.data.email,
  };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
