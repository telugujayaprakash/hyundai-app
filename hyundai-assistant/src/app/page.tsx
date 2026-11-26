import type { Metadata } from "next";
import Link from "next/link";
import { Archivo } from "next/font/google";
import { FileSearch, MessageSquareText, Upload } from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { HeroVisual } from "@/components/landing/hero-visual";
import { SiteNav } from "@/components/landing/site-nav";
import { getCurrentUser } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

// Wide grotesk for headlines — the spec-sheet voice of a car brochure.
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo" });

export const metadata: Metadata = {
  title: "Hyundai Assistant — answers from the official brochures",
  description:
    "Ask about Hyundai specifications, compare models and variants, and get a recommendation. Every answer cites the brochure page it came from.",
};

const questions = [
  {
    ask: "List the key features of the Alcazar.",
    get: "Features grouped into engine, safety, comfort and technology, each with its page.",
  },
  {
    ask: "Alcazar or Creta for a family of five?",
    get: "A side-by-side table of engine, safety, comfort, technology and size, then the key differences.",
  },
  {
    ask: "What does each Alcazar variant add?",
    get: "A variant table using the brochure's own variant names, and what each step up adds.",
  },
  {
    ask: "Mostly city driving, automatic, four of us. i20 or Aura?",
    get: "A recommendation tied to your needs, the trade-offs, and what to check at the dealership.",
  },
];

const steps = [
  {
    icon: Upload,
    title: "Upload the brochures",
    body: "Add official Hyundai PDF brochures. Every page is read, spec tables included, and filed under its model.",
  },
  {
    icon: MessageSquareText,
    title: "Ask in plain language",
    body: "About one car, two cars or a single variant. Follow-up questions keep the context of the conversation.",
  },
  {
    icon: FileSearch,
    title: "Check the source",
    body: "Each fact links to its brochure page, so you can open the PDF and see it for yourself.",
  },
];

const display = "font-[family-name:var(--font-archivo)] font-semibold tracking-[-0.02em] text-slate-950 [font-stretch:122%]";

export default async function LandingPage() {
  const signedIn = !!(await getCurrentUser());
  const primaryHref = signedIn ? "/chat" : "/signup";
  const primaryLabel = signedIn ? "Open assistant" : "Create account";

  return (
    <div className={cn(archivo.variable, "flex min-h-dvh flex-col bg-white text-slate-700")}>
      <SiteNav signedIn={signedIn} />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[620px] bg-[linear-gradient(180deg,oklch(0.96_0.02_245)_0%,white_100%)]"
          />
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-14 pb-20 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:pt-20 lg:pb-28">
            <div>
              <h1 className={cn(display, "text-[2.6rem] leading-[1.02] text-balance sm:text-6xl")}>
                Choose your Hyundai with answers you can check.
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-600">
                Ask what a variant includes, how the Alcazar compares with the Creta, or which car suits your family.
                The assistant answers only from the official brochures you upload, and shows the page each fact comes
                from.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Button className="h-11 px-6 text-[15px]" nativeButton={false} render={<Link href={primaryHref} />}>
                  {primaryLabel}
                </Button>
                {!signedIn && (
                  <Button variant="outline" className="h-11 px-6 text-[15px]" nativeButton={false} render={<Link href="/login" />}>
                    Log in
                  </Button>
                )}
              </div>
              {!signedIn && process.env.NEXT_PUBLIC_DEMO_EMAIL && (
                <p className="mt-4 text-sm text-slate-500">
                  Just looking? Use the demo account on the{" "}
                  <Link href="/login" className="font-medium text-slate-900 underline underline-offset-4">
                    login page
                  </Link>
                  .
                </p>
              )}
            </div>
            <HeroVisual />
          </div>
        </section>

        {/* What you can ask — a spec-sheet style table, because it is a list of pairs */}
        <section id="ask" className="scroll-mt-20 border-t border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-24">
            <div className="max-w-2xl">
              <h2 className={cn(display, "text-3xl leading-tight sm:text-[2.6rem]")}>Questions it handles well</h2>
              <p className="mt-4 text-lg text-slate-600">
                Specifications, variants, comparisons and recommendations, across every brochure in the library.
              </p>
            </div>

            <table className="mt-12 w-full border-collapse text-left">
              <thead className="sr-only sm:not-sr-only">
                <tr className="border-b-2 border-slate-900 text-sm text-slate-500">
                  <th scope="col" className="w-[42%] pb-3 font-medium">You ask</th>
                  <th scope="col" className="pb-3 font-medium">You get</th>
                </tr>
              </thead>
              <tbody>
                {questions.map((q) => (
                  <tr key={q.ask} className="flex flex-col border-b border-slate-200 py-5 sm:table-row sm:py-0">
                    <td className="pr-8 font-[family-name:var(--font-archivo)] text-lg font-medium text-slate-950 [font-stretch:110%] sm:py-6 sm:align-top">
                      “{q.ask}”
                    </td>
                    <td className="mt-1.5 text-[15px] leading-relaxed text-slate-600 sm:mt-0 sm:py-6 sm:align-top">{q.get}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* How it works — a real sequence, so the steps are numbered */}
        <section id="how" className="scroll-mt-20 bg-[oklch(0.975_0.008_245)]">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-24">
            <h2 className={cn(display, "text-3xl leading-tight sm:text-[2.6rem]")}>How it works</h2>
            <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
              {steps.map(({ icon: Icon, title, body }, i) => (
                <li key={title} className="relative border-t-2 border-slate-900 pt-6">
                  <span className="absolute -top-[2px] left-0 h-[2px] w-12 bg-[oklch(0.55_0.15_245)]" aria-hidden />
                  <div className="flex items-center gap-3">
                    <span className="font-[family-name:var(--font-archivo)] text-sm font-semibold text-slate-400 [font-stretch:120%]">Step {i + 1}</span>
                    <Icon className="size-4 text-[oklch(0.45_0.12_250)]" aria-hidden />
                  </div>
                  <h3 className="mt-3 text-xl font-semibold text-slate-950">{title}</h3>
                  <p className="mt-2 leading-relaxed text-slate-600">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Honesty */}
        <section className="border-t border-slate-200 bg-white">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 sm:px-8 lg:grid-cols-2 lg:py-24">
            <div>
              <h2 className={cn(display, "text-3xl leading-tight sm:text-[2.6rem]")}>
                When the brochure is silent, it says so.
              </h2>
              <p className="mt-5 max-w-lg text-lg leading-relaxed text-slate-600">
                Prices, mileage or anything else the brochures don’t print is never guessed. You see exactly what’s
                missing, so you know what to ask the dealer.
              </p>
            </div>
            <blockquote className="rounded-2xl border border-slate-200 bg-[oklch(0.975_0.008_245)] p-6 sm:p-8">
              <p className="text-sm text-slate-500">What is the ex-showroom price and mileage of the Alcazar diesel automatic?</p>
              <p className="mt-4 font-[family-name:var(--font-archivo)] text-xl leading-snug font-medium text-slate-950 [font-stretch:110%]">
                The uploaded brochures don’t mention the ex-showroom price or ARAI mileage of the Alcazar diesel
                automatic.
              </p>
            </blockquote>
          </div>
        </section>

        {/* Closing call to action */}
        <section className="bg-[oklch(0.24_0.07_255)] text-white">
          <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-16 sm:px-8 md:flex-row md:items-center md:justify-between lg:py-20">
            <h2 className="font-[family-name:var(--font-archivo)] max-w-xl text-3xl leading-tight font-semibold tracking-[-0.02em] [font-stretch:122%] sm:text-4xl">
              Find the right Hyundai in a few questions.
            </h2>
            <div className="flex flex-wrap gap-3">
              <Button
                className="h-11 bg-white px-6 text-[15px] text-slate-950 hover:bg-white/90"
                nativeButton={false}
                render={<Link href={primaryHref} />}
              >
                {primaryLabel}
              </Button>
              {!signedIn && (
                <Button
                  variant="outline"
                  className="h-11 border-white/30 bg-transparent px-6 text-[15px] text-white hover:bg-white/10 hover:text-white"
                  nativeButton={false}
                  render={<Link href="/login" />}
                >
                  Log in
                </Button>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-8 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <Brand />
          <p>Independent project. Not affiliated with or endorsed by Hyundai Motor Company.</p>
        </div>
      </footer>
    </div>
  );
}
