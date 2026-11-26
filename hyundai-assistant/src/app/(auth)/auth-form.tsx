"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signIn, signUp, type AuthFormState } from "./actions";
import { VerifyCode } from "./verify-code";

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
    subtitle: "We'll email you a verification code to confirm your address.",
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
  // Controlled fields: React resets uncontrolled fields after every form action, which
  // would wipe the passwords whenever the server returns an error.
  const [email, setEmail] = useState(state.email ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const t = copy[mode];

  // Step 2: the emailed code. "Use a different email" returns to the form for that address.
  const [changedEmailFor, setChangedEmailFor] = useState<string | null>(null);
  if (state.verifyEmail && changedEmailFor !== state.verifyEmail) {
    return (
      <VerifyCode
        key={state.verifyEmail}
        email={state.verifyEmail}
        next={next}
        message={state.message}
        onChangeEmail={() => setChangedEmailFor(state.verifyEmail!)}
      />
    );
  }

  const fillDemo = () => {
    if (!demo) return;
    // Commit the values to the inputs before submitting the form.
    flushSync(() => {
      setEmail(demo.email);
      setPassword(demo.password);
    });
    formRef.current?.requestSubmit();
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

      <form ref={formRef} action={formAction} className="mt-6 space-y-4" noValidate>
        {next && <input type="hidden" name="next" value={next} />}

        <Field id="email" label="Email" error={state.fieldErrors?.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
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
          <PasswordInput
            id="password"
            value={password}
            onChange={setPassword}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            invalid={!!state.fieldErrors?.password}
            describedBy={state.fieldErrors?.password ? "password-error" : mode === "signup" ? "password-hint" : undefined}
            label="password"
          />
        </Field>

        {mode === "signup" && (
          <Field id="confirmPassword" label="Confirm password" error={state.fieldErrors?.confirmPassword}>
            <PasswordInput
              id="confirmPassword"
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              invalid={!!state.fieldErrors?.confirmPassword}
              describedBy={state.fieldErrors?.confirmPassword ? "confirmPassword-error" : undefined}
              label="confirm password"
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

/** Password field with its own show/hide button. */
function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  invalid,
  describedBy,
  label,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  invalid: boolean;
  describedBy?: string;
  label: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        name={id}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="h-10 pr-10"
        required
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        aria-label={visible ? `Hide ${label}` : `Show ${label}`}
        aria-pressed={visible}
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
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
