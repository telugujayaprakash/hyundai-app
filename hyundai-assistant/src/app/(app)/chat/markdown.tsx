"use client";

import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ChatSource } from "@/lib/chat";

/** Turn "[S3]" markers into links the renderer can recognise as citations. */
const linkCitations = (text: string) => text.replace(/\[S(\d+)\]/g, "[S$1](#source-$1)");

const sourceUrl = (s: ChatSource) => `/api/documents/${s.documentId}/file?page=${s.page}`;
const sourceLabel = (s: ChatSource) =>
  `${s.vehicleModel ? `${s.vehicleModel} brochure` : s.title} · page ${s.page}${s.section ? ` · ${s.section}` : ""}`;

function makeComponents(sources: ChatSource[]): Components {
  const byN = new Map(sources.map((s) => [s.n, s]));
  return {
    a({ href, children }) {
      const m = href?.match(/^#source-(\d+)$/);
      if (m) {
        const source = byN.get(Number(m[1]));
        const label = source ? sourceLabel(source) : `Source ${m[1]}`;
        return source ? (
          <a
            href={sourceUrl(source)}
            target="_blank"
            rel="noopener"
            title={label}
            aria-label={`Source ${m[1]}: ${label}`}
            className="mx-0.5 inline-flex h-4 min-w-4 -translate-y-px items-center justify-center rounded bg-accent px-1 align-middle text-[10px] font-semibold text-accent-foreground no-underline hover:bg-primary hover:text-primary-foreground"
          >
            {m[1]}
          </a>
        ) : (
          <sup className="text-[10px] text-muted-foreground">[{m[1]}]</sup>
        );
      }
      return (
        <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">
          {children}
        </a>
      );
    },
    h1: ({ children }) => <h3 className="mt-5 mb-2 text-base font-semibold first:mt-0">{children}</h3>,
    h2: ({ children }) => <h3 className="mt-5 mb-2 text-base font-semibold first:mt-0">{children}</h3>,
    h3: ({ children }) => <h3 className="mt-5 mb-2 text-[15px] font-semibold first:mt-0">{children}</h3>,
    h4: ({ children }) => <h4 className="mt-4 mb-1.5 text-sm font-semibold first:mt-0">{children}</h4>,
    p: ({ children }) => <p className="my-2 leading-relaxed first:mt-0 last:mb-0">{children}</p>,
    ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5 marker:text-muted-foreground">{children}</ul>,
    ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5 marker:text-muted-foreground">{children}</ol>,
    li: ({ children }) => <li className="leading-relaxed">{children}</li>,
    strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
    hr: () => <hr className="my-4" />,
    blockquote: ({ children }) => (
      <blockquote className="my-3 border-l-2 border-primary/40 pl-3 text-muted-foreground">{children}</blockquote>
    ),
    code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{children}</code>,
    table: ({ children }) => (
      <div className="my-3 overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-[13px]">{children}</table>
      </div>
    ),
    thead: ({ children }) => <thead className="bg-muted/60">{children}</thead>,
    th: ({ children }) => (
      <th className="border-b px-3 py-2 text-left align-bottom font-semibold whitespace-nowrap">{children}</th>
    ),
    td: ({ children }) => <td className="border-b px-3 py-2 align-top">{children}</td>,
    tr: ({ children }) => <tr className="even:bg-muted/20 [&:last-child>td]:border-b-0">{children}</tr>,
  };
}

export const Markdown = memo(function Markdown({ text, sources }: { text: string; sources: ChatSource[] }) {
  return (
    <div className="text-sm text-foreground">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={makeComponents(sources)}>
        {linkCitations(text)}
      </ReactMarkdown>
    </div>
  );
});

export { sourceUrl, sourceLabel };
