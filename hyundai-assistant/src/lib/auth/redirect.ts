/**
 * Only allow redirects to paths on this site, so a crafted `?next=https://evil.example`
 * or `?next=//evil.example` link can't bounce a user off-site after sign-in.
 */
export function safeNextPath(next: unknown, fallback = "/chat"): string {
  if (typeof next !== "string") return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (next.startsWith("/login") || next.startsWith("/signup") || next.startsWith("/auth")) return fallback;
  return next;
}
