"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { AlertCircle, ArrowLeft, Loader2, MailCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { resendEmailCode, verifyEmailCode, type AuthFormState } from "./actions";

const RESEND_SECONDS = 60;
// Supabase's "Email OTP length" setting (6–10; new projects default to 8). The box accepts
// any length in that range and submits automatically once this many digits are entered.
const CODE_LENGTH = Number(process.env.NEXT_PUBLIC_EMAIL_OTP_LENGTH) || 8;
const MIN_CODE = 6;
const MAX_CODE = 10;

/** Step 2 of sign-up: enter the verification code emailed by Supabase. */
export function VerifyCode({
  email,
  next,
  message,
  onChangeEmail,
}: {
  email: string;
  next?: string;
  message?: string;
  onChangeEmail: () => void;
}) {
  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(verifyEmailCode, {
    verifyEmail: email,
  });
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(RESEND_SECONDS);
  const [resending, startResend] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Countdown before another code can be requested (Supabase allows one per minute).
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // After a wrong code, clear the box (during render, when the result changes)…
  const [seenResult, setSeenResult] = useState(state);
  if (state !== seenResult) {
    setSeenResult(state);
    if (state.error) setCode("");
  }
  // …and put the cursor back.
  useEffect(() => {
    if (state.error) inputRef.current?.focus();
  }, [state]);

  const onChange = (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, MAX_CODE);
    setCode(digits);
    // Submit automatically once the full code is in (typed, pasted or autofilled).
    if (digits.length === CODE_LENGTH && !pending) {
      queueMicrotask(() => formRef.current?.requestSubmit());
    }
  };

  const resend = () =>
    startResend(async () => {
      const result = await resendEmailCode(email);
      if (result.ok) {
        toast.success(`New code sent to ${email}`);
        setCooldown(RESEND_SECONDS);
        setCode("");
        inputRef.current?.focus();
      } else {
        toast.error(result.error ?? "Couldn't send a new code.");
        setCooldown(RESEND_SECONDS);
      }
    });

  const codeError = state.fieldErrors?.code;

  return (
    <div>
      <span className="grid size-11 place-items-center rounded-full bg-accent text-accent-foreground">
        <MailCheck className="size-5" aria-hidden />
      </span>
      <h2 className="mt-4 text-2xl font-semibold tracking-tight">Verify your email</h2>
      <p className="mt-1.5 text-sm text-muted-foreground">
        {message ?? (
          <>
            We&apos;ve sent a verification code to <span className="font-medium text-foreground">{email}</span>.
          </>
        )}
      </p>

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
        <input type="hidden" name="email" value={email} />
        {next && <input type="hidden" name="next" value={next} />}

        <div className="space-y-1.5">
          <Label htmlFor="code">Verification code</Label>
          <input
            ref={inputRef}
            id="code"
            name="code"
            value={code}
            onChange={(e) => onChange(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6,10}"
            maxLength={MAX_CODE}
            autoFocus
            placeholder={"•".repeat(CODE_LENGTH)}
            aria-invalid={!!codeError || !!state.error || undefined}
            aria-describedby={codeError ? "code-error" : "code-hint"}
            className="h-14 w-full rounded-lg border border-input bg-transparent text-center font-mono text-2xl tracking-[0.6em] outline-none placeholder:text-muted-foreground/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive"
          />
          {codeError ? (
            <p id="code-error" className="text-xs text-destructive">
              {codeError}
            </p>
          ) : (
            <p id="code-hint" className="text-xs text-muted-foreground">
              Can&apos;t find it? Check your spam folder. The code expires after an hour.
            </p>
          )}
        </div>

        <Button type="submit" className="h-10 w-full" disabled={pending || code.length < MIN_CODE}>
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {pending ? "Verifying…" : "Verify and create account"}
        </Button>
      </form>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-sm">
        <button
          type="button"
          onClick={onChangeEmail}
          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden /> Use a different email
        </button>
        <button
          type="button"
          onClick={resend}
          disabled={cooldown > 0 || resending}
          className="font-medium text-primary underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
        >
          {resending ? "Sending…" : cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
        </button>
      </div>
    </div>
  );
}
