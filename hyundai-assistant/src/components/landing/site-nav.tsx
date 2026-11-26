import Link from "next/link";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";

/** Public navbar for the landing page. Shows Log in / Create account, or Open assistant when signed in. */
export function SiteNav({ signedIn }: { signedIn: boolean }) {
  return (
    <header className="sticky top-0 z-40 border-b border-transparent bg-white/80 backdrop-blur-md supports-[backdrop-filter]:bg-white/70">
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5 sm:px-8">
        <Link href="/" aria-label="Hyundai Assistant home" className="rounded-lg focus-visible:outline-2 focus-visible:outline-ring">
          <Brand />
        </Link>

        <ul className="ml-4 hidden items-center gap-1 text-sm md:flex">
          <li>
            <a href="#ask" className="rounded-md px-3 py-2 text-slate-600 transition-colors hover:text-slate-950">
              What you can ask
            </a>
          </li>
          <li>
            <a href="#how" className="rounded-md px-3 py-2 text-slate-600 transition-colors hover:text-slate-950">
              How it works
            </a>
          </li>
        </ul>

        <div className="ml-auto flex items-center gap-2">
          {signedIn ? (
            <Button className="h-9 px-4" nativeButton={false} render={<Link href="/chat" />}>
              Open assistant
            </Button>
          ) : (
            <>
              <Button variant="ghost" className="h-9 px-3.5" nativeButton={false} render={<Link href="/login" />}>
                Log in
              </Button>
              <Button className="h-9 px-4" nativeButton={false} render={<Link href="/signup" />}>
                <span className="sm:hidden">Sign up</span>
                <span className="hidden sm:inline">Create account</span>
              </Button>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
