/**
 * Hyundai India passenger-car line-up used to label brochures and filter retrieval.
 * Order matters for matching: longer, more specific names first ("Creta N Line" before "Creta").
 */
export const VEHICLE_MODELS = [
  "Grand i10 Nios",
  "Creta N Line",
  "Creta Electric",
  "Venue N Line",
  "i20 N Line",
  "Ioniq 5",
  "Alcazar",
  "Creta",
  "Venue",
  "Verna",
  "Exter",
  "Aura",
  "Tucson",
  "i20",
] as const;

export type VehicleModel = (typeof VEHICLE_MODELS)[number];

/** Alphabetical list for pickers. */
export const VEHICLE_MODELS_SORTED = [...VEHICLE_MODELS].sort((a, b) => a.localeCompare(b));

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Map free text ("HYUNDAI ALCAZAR brochure", "creta-nline.pdf") to a canonical model name. */
export function normalizeVehicleModel(input: string | null | undefined): VehicleModel | null {
  if (!input) return null;
  const s = squash(input);
  for (const model of VEHICLE_MODELS) {
    if (s.includes(squash(model))) return model;
  }
  // Common spellings that the squash above misses.
  if (s.includes("grandi10") || s.includes("i10nios")) return "Grand i10 Nios";
  if (s.includes("ioniq")) return "Ioniq 5";
  return null;
}

/** Find every model mentioned in a question, e.g. "Alcazar vs Creta" → ["Alcazar", "Creta"]. */
export function findVehicleModels(text: string): VehicleModel[] {
  let s = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const found: VehicleModel[] = [];
  for (const model of VEHICLE_MODELS) {
    const needle = ` ${model.toLowerCase()} `;
    if (s.includes(needle)) {
      found.push(model);
      s = s.replaceAll(needle, " ");
    }
  }
  return found;
}
