import "server-only";
import { PDFDocument } from "pdf-lib";
import { extractText, getDocumentProxy } from "unpdf";
import { z } from "zod";
import { FinishReason } from "@google/genai";
import { generateWithFallback, GeminiConfigError } from "@/lib/ai/gemini";

export type SectionKind = "text" | "table" | "spec";

export type ExtractedSection = { heading: string; kind: SectionKind; content: string };
export type ExtractedPage = { pageNumber: number; sections: ExtractedSection[]; source: "vision" | "text" };

const PageSchema = z.object({
  vehicle_model: z
    .string()
    .nullable()
    .describe("The Hyundai model this brochure is about, e.g. 'Alcazar'. null if not visible on these pages."),
  pages: z.array(
    z.object({
      page_number: z.number().int().describe("1-based page number in the ORIGINAL brochure"),
      sections: z.array(
        z.object({
          heading: z.string().describe("Short topic, e.g. 'Safety', 'Engine & Transmission', 'Variant-wise features'"),
          kind: z.enum(["text", "table", "spec"]),
          content: z.string().describe("Faithful markdown transcription of this section"),
        }),
      ),
    }),
  ),
});

const SYSTEM = `You convert pages of Hyundai car brochures into faithful, search-ready markdown.
These transcriptions are the ONLY source an assistant may use to answer customer questions, so accuracy matters more than brevity.

Rules:
- Transcribe what is printed. Never add, infer, round or "fix" a specification. Keep every number with its unit exactly as printed (e.g. "1482 cc", "116 PS @ 6300 rpm", "Ground clearance 200 mm").
- Split each page into sections by topic. Give each a short heading that names the topic (and the variant or engine if the section is specific to one).
- kind = "table" for specification and variant/feature matrices, "spec" for short labelled spec lists, "text" for prose and feature callouts.
- Render tables as markdown tables, one row per item, one column per variant/engine/transmission, using the brochure's own variant names (e.g. Executive, Prestige, Platinum, Signature).
- Convert availability symbols to words using the brochure's legend (typically ● = Standard → "Yes", ○ = Optional → "Optional", – or blank = "No"). If there is no legend, keep the symbol.
- Keep footnotes, asterisks and disclaimers that qualify a spec (e.g. "*ARAI certified", "Available on AT only").
- Ignore decorative imagery, page numbers, and pure marketing slogans with no factual content. A page with no informative content gets sections: [].
- Write every section so it still makes sense when read on its own: mention the model and, where relevant, the variant/engine in the heading or first line.`;

/** Per-page plain text via pdf.js — used as a fallback if vision extraction fails. */
export async function extractPlainText(bytes: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(bytes.slice());
  const { text } = await extractText(pdf, { mergePages: false });
  return text as string[];
}

export async function countPages(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  return doc.getPageCount();
}

const MAX_SUBPDF_BYTES = 12 * 1024 * 1024; // stays under Gemini's inline request limit after base64

/** Builds a small PDF containing just the given 1-based pages. */
async function slicePdf(source: PDFDocument, pageNumbers: number[]): Promise<Uint8Array> {
  const sub = await PDFDocument.create();
  const copied = await sub.copyPages(source, pageNumbers.map((p) => p - 1));
  copied.forEach((p) => sub.addPage(p));
  return sub.save({ useObjectStreams: true });
}

/**
 * Reads a run of pages with Gemini (it sees the rendered page, so tables and spec
 * sheets come out intact). Falls back to pdf.js text for any page Gemini couldn't do.
 * Configuration errors (bad key, missing model) are re-thrown so the brochure fails
 * with a clear message instead of being silently indexed from plain text.
 */
export async function extractPages(
  source: PDFDocument,
  pageNumbers: number[],
  plainText: string[],
  context: { title: string; vehicleModel: string | null },
): Promise<{ pages: ExtractedPage[]; vehicleModel: string | null }> {
  try {
    const bytes = await slicePdf(source, pageNumbers);
    if (bytes.byteLength > MAX_SUBPDF_BYTES && pageNumbers.length > 1) {
      // Image-heavy pages: retry one page at a time.
      const results = [];
      for (const p of pageNumbers) results.push(await extractPages(source, [p], plainText, context));
      return {
        pages: results.flatMap((r) => r.pages),
        vehicleModel: results.find((r) => r.vehicleModel)?.vehicleModel ?? null,
      };
    }
    if (bytes.byteLength > MAX_SUBPDF_BYTES) throw new Error("Page too large for vision extraction");
    return await extractWithGemini(bytes, pageNumbers, context);
  } catch (error) {
    if (error instanceof GeminiConfigError) throw error;
    console.warn(`[extract] vision failed for pages ${pageNumbers.join(",")}:`, (error as Error).message);
    return {
      vehicleModel: null,
      pages: pageNumbers.map((p) => {
        const text = (plainText[p - 1] ?? "").replace(/\s+\n/g, "\n").trim();
        return {
          pageNumber: p,
          source: "text" as const,
          sections: text.length > 40 ? [{ heading: `Page ${p}`, kind: "text" as const, content: text }] : [],
        };
      }),
    };
  }
}

// Gemini accepts a subset of JSON Schema; drop the meta "$schema" key zod adds.
const PAGE_JSON_SCHEMA: Record<string, unknown> = { ...z.toJSONSchema(PageSchema, { target: "draft-7" }) };
delete PAGE_JSON_SCHEMA.$schema;

async function extractWithGemini(
  bytes: Uint8Array,
  pageNumbers: number[],
  context: { title: string; vehicleModel: string | null },
): Promise<{ pages: ExtractedPage[]; vehicleModel: string | null }> {
  const first = pageNumbers[0];
  const last = pageNumbers[pageNumbers.length - 1];
  const mapping = pageNumbers.map((p, i) => `attached page ${i + 1} = original page ${p}`).join("; ");

  const response = await generateWithFallback(
    {
        contents: [
          {
            role: "user",
            parts: [
              { inlineData: { mimeType: "application/pdf", data: Buffer.from(bytes).toString("base64") } },
              {
                text:
                  `Brochure: "${context.title}"${context.vehicleModel ? ` (model: ${context.vehicleModel})` : ""}.\n` +
                  `The attached PDF contains pages ${first}–${last} of the original brochure (${mapping}).\n` +
                  `Transcribe every attached page. Use the ORIGINAL page numbers in page_number.`,
              },
            ],
          },
        ],
        config: {
          systemInstruction: SYSTEM,
          responseMimeType: "application/json",
          responseJsonSchema: PAGE_JSON_SCHEMA,
          maxOutputTokens: 32_000,
          temperature: 0,
        },
    },
    `pages ${first}-${last}`,
  );

  const finish = response.candidates?.[0]?.finishReason;
  if (finish === FinishReason.MAX_TOKENS) throw new Error("Transcription too long for one call");
  if (finish && finish !== FinishReason.STOP) throw new Error(`Gemini stopped early (${finish})`);
  if (!response.text) throw new Error("Empty response");

  const parsed = PageSchema.parse(JSON.parse(response.text));

  const byPage = new Map(parsed.pages.map((p) => [p.page_number, p]));
  return {
    vehicleModel: parsed.vehicle_model,
    pages: pageNumbers.map((p, i) => {
      // Tolerate the model numbering attached pages 1..n instead of original numbers.
      const page = byPage.get(p) ?? parsed.pages[i];
      return {
        pageNumber: p,
        source: "vision" as const,
        sections: (page?.sections ?? [])
          .map((s) => ({ heading: s.heading.trim(), kind: s.kind, content: s.content.trim() }))
          .filter((s) => s.content.length > 0),
      };
    }),
  };
}
