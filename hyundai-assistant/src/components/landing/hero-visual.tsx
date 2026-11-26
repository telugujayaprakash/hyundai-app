import { CarFront, FileText } from "lucide-react";

const rows: { label: string; value: string; cited?: boolean }[] = [
  { label: "Engines", value: "1.5 l Turbo GDi petrol, 1.5 l CRDi diesel" },
  { label: "Seating", value: "6 and 7 seats" },
  { label: "Airbags", value: "6, standard on all variants", cited: true },
  { label: "Driver assistance", value: "Level 2 ADAS" },
];

/**
 * The page's one memorable moment: a brochure spec sheet with the cited row marked by a
 * highlighter sweep, and the chat answer that cites it. Decorative, so hidden from screen readers.
 */
export function HeroVisual() {
  return (
    <figure className="relative mx-auto w-full max-w-[520px] lg:mx-0">
      <div aria-hidden className="relative">
        {/* Brochure page */}
        <div className="relative rounded-md border border-slate-200 bg-white p-6 shadow-[0_30px_60px_-30px_rgba(15,42,74,0.35)] sm:p-7">
          <div className="flex items-baseline justify-between border-b-2 border-slate-900 pb-3">
            <p className="font-[family-name:var(--font-archivo)] text-lg font-semibold tracking-tight text-slate-950 [font-stretch:118%]">
              Alcazar specifications
            </p>
            <p className="text-xs text-slate-500">Page 14</p>
          </div>
          <dl className="mt-2 text-[13px]">
            {rows.map((r) => (
              <div key={r.label} className="grid grid-cols-[8.5rem_1fr] gap-3 border-b border-slate-100 py-2.5 last:border-b-0">
                <dt className="text-slate-500">{r.label}</dt>
                <dd className="text-slate-900">
                  {r.cited ? (
                    <span className="marker rounded-[3px] px-1 -mx-1 box-decoration-clone">
                      {r.value}
                      <sup className="ml-1 inline-grid size-4 place-items-center rounded-full bg-[oklch(0.36_0.1_253)] text-[9px] font-semibold text-white">
                        3
                      </sup>
                    </span>
                  ) : (
                    r.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Chat answer that cites the highlighted row */}
        <div className="rise-in relative -mt-5 ml-8 rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_24px_50px_-20px_rgba(15,42,74,0.45)] sm:ml-auto sm:mr-[-1.5rem] sm:w-[22rem]">
          <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-[oklch(0.36_0.1_253)] px-3.5 py-2 text-[13px] text-white">
            Is the Alcazar safe enough for a family of six?
          </p>
          <div className="mt-3 flex gap-2.5">
            <span className="grid size-6 shrink-0 place-items-center rounded-md bg-[oklch(0.96_0.015_253)] text-[oklch(0.3_0.09_253)]">
              <CarFront className="size-3.5" />
            </span>
            <div className="text-[13px] leading-relaxed text-slate-800">
              Every variant has 6 airbags as standard
              <span className="mx-1 inline-grid size-4 translate-y-[-1px] place-items-center rounded bg-[oklch(0.36_0.1_253)] text-[9px] font-semibold text-white align-middle">
                3
              </span>
              and you can pick a 6 or 7 seat layout.
              <span className="mt-2 flex w-fit items-center gap-1.5 rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600">
                <FileText className="size-3" /> Alcazar brochure, page 14
              </span>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-4 text-xs text-slate-500">
        An illustration of a typical answer. Real answers come from the brochures you upload.
      </figcaption>
    </figure>
  );
}
