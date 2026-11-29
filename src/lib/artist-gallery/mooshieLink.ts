import { COPY_PRESETS, formatWeightedTag } from "./tags.js";

export const MOOSHIEUI_DOWNLOAD_URL = "https://mooshieui.com";

const MAX_ITEMS = 24;
const MAX_ENCODED_TAGS_LEN = 1024;

function clampWeight(weight: number | undefined): number {
  if (weight === undefined || !Number.isFinite(weight)) return 1;
  return Math.max(0.2, Math.min(2.5, Math.round(weight * 10) / 10));
}

/**
 * Build a `mooshieui://artist?tags=...&source=anima-gallery` deep link using
 * canonical Anima syntax (`@artist` or `(@artist:1.3)`), capped at 24 items
 * and <=1024 encoded characters.
 */
export function buildMooshieUiUrl(
  items: ReadonlyArray<{ tag: string; weight?: number }>,
): string {
  if (items.length === 0) return "";
  const tokens: string[] = [];

  for (const item of items.slice(0, MAX_ITEMS)) {
    const formatted = formatWeightedTag(
      item.tag,
      clampWeight(item.weight),
      COPY_PRESETS.anima.options,
    ).trim();
    if (!formatted) continue;
    const candidate = [...tokens, formatted].join(", ");
    if (encodeURIComponent(candidate).length > MAX_ENCODED_TAGS_LEN) break;
    tokens.push(formatted);
  }

  if (tokens.length === 0) return "";
  const joined = tokens.join(", ");
  return `mooshieui://artist?tags=${encodeURIComponent(joined)}&source=anima-gallery`;
}

export function openMooshieUiDeepLink(url: string): void {
  if (!url || typeof document === "undefined") return;
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
