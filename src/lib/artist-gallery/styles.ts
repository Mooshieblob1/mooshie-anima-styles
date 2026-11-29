import type { StyleFacetId, StyleFacetMeta, StyleIndex } from "./types.js";

export const STYLE_FACETS: StyleFacetMeta[] = [
  { id: "muted", label: "Muted", description: "Desaturated, earthy, washed-out, or ink-like palettes" },
  { id: "pastel", label: "Pastel", description: "Bright, airy palette with gentle contrast" },
  { id: "vibrant", label: "Vibrant", description: "Rich, saturated colors across the canvas" },
  { id: "dark", label: "Dark", description: "Low-key lighting with deep shadows" },
  { id: "warm", label: "Warm", description: "Reds, oranges, and golden color bias" },
  { id: "cool", label: "Cool", description: "Blues, cyans, and cool-toned shadows" },
  { id: "high-contrast", label: "High Contrast", description: "Punchy value range with crisp dark/light edges" },
  { id: "soft", label: "Soft", description: "Muted tonal transitions and gentle edges" },
  { id: "cel", label: "Cel", description: "Flat color fills with low color complexity" },
  { id: "painterly", label: "Painterly", description: "Rich mid-frequency brushwork and varied hues" },
];

export const STYLE_FACET_IDS: readonly StyleFacetId[] = STYLE_FACETS.map((f) => f.id);

export const VALID_STYLE_FACETS: ReadonlySet<StyleFacetId> = new Set(STYLE_FACET_IDS);

export const STYLE_FACET_MAP: Record<StyleFacetId, StyleFacetMeta> = Object.fromEntries(
  STYLE_FACETS.map((meta) => [meta.id, meta]),
) as Record<StyleFacetId, StyleFacetMeta>;

export function entryFacetIds(index: StyleIndex | null, slug: string): StyleFacetId[] {
  if (!index) return [];
  const entry = index.items[slug];
  if (!entry) return [];
  const out: StyleFacetId[] = [];
  for (const idx of entry.f) {
    const id = index.facets[idx];
    if (id && VALID_STYLE_FACETS.has(id)) out.push(id);
  }
  return out;
}

export function entrySimilarSlugs(index: StyleIndex | null, slug: string): string[] {
  if (!index) return [];
  return index.items[slug]?.n ?? [];
}
