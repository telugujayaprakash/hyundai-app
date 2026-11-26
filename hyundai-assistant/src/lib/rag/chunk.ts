import type { ExtractedPage, SectionKind } from "./extract";

export type Chunk = {
  pageNumber: number;
  chunkIndex: number;
  section: string;
  contentType: SectionKind;
  content: string;
  tokenCount: number;
};

const MAX_CHARS = 2000;

/** Rough token estimate (≈4 chars/token) — only used for bookkeeping. */
const estimateTokens = (s: string) => Math.ceil(s.length / 4);

/**
 * One chunk per section, split further when long. Every chunk starts with a context line
 * (model · section · page) so it is self-describing for both the embedding and the LLM.
 * Long tables are split by rows with the header row repeated on every piece.
 */
export function chunkPages(pages: ExtractedPage[], ctx: { vehicleModel: string | null; title: string }): Chunk[] {
  const chunks: Chunk[] = [];
  const modelLabel = ctx.vehicleModel ? `Hyundai ${ctx.vehicleModel}` : ctx.title;

  for (const page of pages) {
    let index = 0;
    for (const section of page.sections) {
      const prefix = `${modelLabel} — ${section.heading} (brochure page ${page.pageNumber})`;
      const pieces = section.kind === "table" ? splitTable(section.content) : splitText(section.content);
      pieces.forEach((body, i) => {
        const label = pieces.length > 1 ? `${prefix} [part ${i + 1}/${pieces.length}]` : prefix;
        const content = `${label}\n\n${body}`;
        chunks.push({
          pageNumber: page.pageNumber,
          chunkIndex: index++,
          section: section.heading.slice(0, 200),
          contentType: section.kind,
          content,
          tokenCount: estimateTokens(content),
        });
      });
    }
  }
  return chunks;
}

function splitText(text: string): string[] {
  if (text.length <= MAX_CHARS) return [text];
  const paragraphs = text.split(/\n{2,}/);
  const out: string[] = [];
  let current = "";
  for (const para of paragraphs) {
    if (para.length > MAX_CHARS) {
      if (current) {
        out.push(current);
        current = "";
      }
      // Hard-wrap an oversized paragraph on sentence boundaries.
      const sentences = para.match(/[^.!?\n]+[.!?]?\s*/g) ?? [para];
      for (const s of sentences) {
        if ((current + s).length > MAX_CHARS && current) {
          out.push(current.trim());
          current = "";
        }
        current += s;
      }
      continue;
    }
    if ((current + "\n\n" + para).length > MAX_CHARS && current) {
      out.push(current.trim());
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

function splitTable(markdown: string): string[] {
  if (markdown.length <= MAX_CHARS) return [markdown];
  const lines = markdown.split("\n");
  const firstRow = lines.findIndex((l) => l.trim().startsWith("|"));
  if (firstRow < 0) return splitText(markdown);

  const preamble = lines.slice(0, firstRow).join("\n").trim();
  const isSeparator = (l: string) => /^\|?\s*:?-{2,}/.test(l.trim());
  const header = isSeparator(lines[firstRow + 1] ?? "")
    ? lines.slice(firstRow, firstRow + 2)
    : lines.slice(firstRow, firstRow + 1);
  const rows = lines.slice(firstRow + header.length);

  const head = [preamble, ...header].filter(Boolean).join("\n");
  const out: string[] = [];
  let current: string[] = [];
  for (const row of rows) {
    const candidate = [head, ...current, row].join("\n");
    if (candidate.length > MAX_CHARS && current.length) {
      out.push([head, ...current].join("\n"));
      current = [];
    }
    current.push(row);
  }
  if (current.length) out.push([head, ...current].join("\n"));
  return out;
}
