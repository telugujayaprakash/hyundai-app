"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { AlertCircle, Eye, EyeOff, Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signIn, signUp, type AuthFormState } from "./actions";

type Mode = "signin" | "signup";

const copy = {
  signin: {
    title: "Welcome back",
    subtitle: "Sign in to continue to your assistant.",
    submit: "Sign in",
    pending: "Signing in…",
    switchText: "New here?",
    switchLink: "Create an account",
    switchHref: "/signup",
  },
  signup: {
    title: "Create your account",
    subtitle: "Start asking about Hyundai models in under a minute.",
    submit: "Create account",
    pending: "Creating account…",
    switchText: "Already have an account?",
    switchLink: "Sign in",
    switchHref: "/login",
  },
} as const;

export function AuthForm({
  mode,
  next,
  initialError,
  demo,
}: {
  mode: Mode;
  next?: string;
  initialError?: string;
  demo?: { email: string; password: string } | null;
}) {
  const action = mode === "signin" ? signIn : signUp;
  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(action, {
    error: initialError,
  });
  const [showPassword, setShowPassword] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const t = copy[mode];

  if (state.message) {
    return (
      <div className="space-y-4 text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
          <MailCheck className="size-6" aria-hidden />
        </span>
        <h2 className="text-xl font-semibold tracking-tight">Check your email</h2>
        <p className="text-sm text-muted-foreground">{state.message}</p>
        <Button variant="outline" className="w-full" nativeButton={false} render={<Link href="/login" />}>
          Back to sign in
        </Button>
      </div>
    );
  }

  const fillDemo = () => {
    if (!demo || !emailRef.current || !passwordRef.current) return;
    emailRef.current.value = demo.email;
    passwordRef.current.value = demo.password;
    emailRef.current.form?.requestSubmit();
  };

  return (
    <div>
      <h2 className="text-2xl font-semibold tracking-tight">{t.title}</h2>
      <p className="mt-1.5 text-sm text-muted-foreground">{t.subtitle}</p>

      {state.error && (
        <div
          role="alert"
          className="mt-6 flex gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{state.error}</span>
        </div>
      )}

      <form action={formAction} className="mt-6 space-y-4" noValidate>
        {next && <input type="hidden" name="next" value={next} />}

        <Field id="email" label="Email" error={state.fieldErrors?.email}>
          <Input
            ref={emailRef}
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@example.com"
            defaultValue={state.email}
            aria-invalid={!!state.fieldErrors?.email || undefined}
            aria-describedby={state.fieldErrors?.email ? "email-error" : undefined}
            className="h-10"
            required
          />
        </Field>

        <Field
          id="password"
          label="Password"
          error={state.fieldErrors?.password}
          hint={mode === "signup" ? "At least 8 characters, with a letter and a number." : undefined}
        >
          <div className="relative">
            <Input
              ref={passwordRef}
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              aria-invalid={!!state.fieldErrors?.password || undefined}
              aria-describedby={
                state.fieldErrors?.password ? "password-error" : mode === "signup" ? "password-hint" : undefined
              }
              className="h-10 pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>

        {mode === "signup" && (
          <Field id="confirmPassword" label="Confirm password" error={state.fieldErrors?.confirmPassword}>
            <Input
              id="confirmPassword"
              name="confirmPassword"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              aria-invalid={!!state.fieldErrors?.confirmPassword || undefined}
              aria-describedby={state.fieldErrors?.confirmPassword ? "confirmPassword-error" : undefined}
              className="h-10"
              required
            />
          </Field>
        )}

        <Button type="submit" className="h-10 w-full" disabled={pending}>
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {pending ? t.pending : t.submit}
        </Button>

        {mode === "signin" && demo && (
          <Button type="button" variant="outline" className="h-10 w-full" disabled={pending} onClick={fillDemo}>
            Use demo account
          </Button>
        )}
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        {t.switchText}{" "}
        <Link
          href={next && mode === "signin" ? `${t.switchHref}?next=${encodeURIComponent(next)}` : t.switchHref}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {t.switchLink}
        </Link>
      </p>
    </div>
  );
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
