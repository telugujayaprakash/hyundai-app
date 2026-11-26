import { FileSearch, Scale, Sparkles } from "lucide-react";
import { Brand } from "@/components/brand";

const highlights = [
  {
    icon: FileSearch,
    title: "Grounded in official brochures",
    body: "Every answer cites the brochure and page it came from.",
  },
  {
    icon: Scale,
    title: "Side-by-side comparisons",
    body: "Engine, safety, comfort and technology across models and variants.",
  },
  {
    icon: Sparkles,
    title: "Recommendations that fit",
    body: "Tell it your budget, family size and driving — get a reasoned pick.",
  },
];

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-dvh flex-1 lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel — hidden on small screens */}
      <aside className="relative hidden overflow-hidden bg-[oklch(0.24_0.07_255)] p-10 text-white lg:flex lg:flex-col">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:44px_44px]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-40 -bottom-40 size-[520px] rounded-full bg-[oklch(0.55_0.14_240)] opacity-30 blur-3xl"
        />

        <Brand inverted className="relative" />

        <div className="relative mt-auto max-w-md">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-balance">
            Your automotive consultant for the Hyundai range.
          </h1>
          <p className="mt-3 text-white/70">
            Ask about specifications, compare variants, and get recommendations — answered only from the
            brochures you upload.
          </p>

          <ul className="mt-10 space-y-5">
            {highlights.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-3.5">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-white/10">
                  <Icon className="size-4" aria-hidden />
                </span>
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-sm text-white/60">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative mt-12 text-xs text-white/45">
          Independent project. Not affiliated with or endorsed by Hyundai Motor Company.
        </p>
      </aside>

      {/* Form panel */}
      <main className="flex flex-col px-6 py-10 sm:px-10">
        <Brand className="lg:hidden" />
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">{children}</div>
        <p className="text-center text-xs text-muted-foreground lg:hidden">
          Independent project. Not affiliated with Hyundai Motor Company.
        </p>
      </main>
    </div>
  );
}
