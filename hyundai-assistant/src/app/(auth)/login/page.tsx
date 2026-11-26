import type { Metadata } from "next";
import { AuthForm } from "../auth-form";
import { safeNextPath } from "@/lib/auth/redirect";

export const metadata: Metadata = { title: "Sign in · Hyundai Assistant" };

const linkErrors: Record<string, string> = {
  link_invalid: "That sign-in link is invalid or has expired. Please sign in again.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? safeNextPath(params.next) : undefined;
  const error = typeof params.error === "string" ? linkErrors[params.error] : undefined;

  // Optional demo account for reviewers, configured via env vars.
  const demo =
    process.env.NEXT_PUBLIC_DEMO_EMAIL && process.env.NEXT_PUBLIC_DEMO_PASSWORD
      ? { email: process.env.NEXT_PUBLIC_DEMO_EMAIL, password: process.env.NEXT_PUBLIC_DEMO_PASSWORD }
      : null;

  return <AuthForm mode="signin" next={next} initialError={error} demo={demo} />;
}
