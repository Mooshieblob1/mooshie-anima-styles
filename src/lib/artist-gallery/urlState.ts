import { VALID_STYLE_FACETS } from "./styles.js";
import type { StyleFacetId } from "./types.js";

export type SortField = "postCount" | "name" | "uniqueness";
export type SortDir = "asc" | "desc";
export type PostCountFilter = "over50" | "all";

export interface GalleryUrlState {
  q?: string;
  sort?: SortField;
  dir?: SortDir;
  posts?: PostCountFilter;
  artist?: string;
  mix?: Array<{ slug: string; weight: number }>;
  pack?: string[];
  styles?: StyleFacetId[];
  similar?: string;
}

const MAX_MIX_ITEMS = 24;
const MAX_PACK_SLUGS = 150;

function clampWeight(weight: number): number {
  const clamped = Math.max(0.2, Math.min(2.5, weight));
  return Math.round(clamped * 10) / 10;
}

export function parseUrlState(search: string): GalleryUrlState {
  const query = search.startsWith("?") ? search.slice(1) : search;
  const sp = new URLSearchParams(query);
  const state: GalleryUrlState = {};

  const q = sp.get("q");
  if (q && q.trim()) state.q = q;

  const sortRaw = sp.get("sort");
  if (sortRaw === "trending" || sortRaw === "uniqueness") state.sort = "uniqueness";
  else if (sortRaw === "name" || sortRaw === "postCount") state.sort = sortRaw;

  const dirRaw = sp.get("dir");
  if (dirRaw === "asc" || dirRaw === "desc") state.dir = dirRaw;

  const postsRaw = sp.get("posts");
  if (postsRaw === "over50" || postsRaw === "all") state.posts = postsRaw;

  const artist = sp.get("artist")?.trim();
  if (artist) state.artist = artist;

  const similar = sp.get("similar")?.trim();
  if (similar) state.similar = similar;

  const mixRaw = sp.get("mix");
  if (mixRaw) {
    const seen = new Set<string>();
    const items: Array<{ slug: string; weight: number }> = [];
    for (const part of mixRaw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const colonIdx = trimmed.lastIndexOf(":");
      let slug = trimmed;
      let weight = 1;
      if (colonIdx > 0) {
        const maybeWeight = Number(trimmed.slice(colonIdx + 1));
        if (Number.isFinite(maybeWeight)) {
          slug = trimmed.slice(0, colonIdx).trim();
          weight = clampWeight(maybeWeight);
        }
      }
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      items.push({ slug, weight });
      if (items.length >= MAX_MIX_ITEMS) break;
    }
    if (items.length > 0) state.mix = items;
  }

  const packRaw = sp.get("pack");
  if (packRaw) {
    const seen = new Set<string>();
    const slugs: string[] = [];
    for (const part of packRaw.split(",")) {
      const slug = part.trim();
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      slugs.push(slug);
      if (slugs.length >= MAX_PACK_SLUGS) break;
    }
    if (slugs.length > 0) state.pack = slugs;
  }

  const stylesRaw = sp.get("styles");
  if (stylesRaw) {
    const seen = new Set<StyleFacetId>();
    const styles: StyleFacetId[] = [];
    for (const part of stylesRaw.split(",")) {
      const id = part.trim() as StyleFacetId;
      if (!VALID_STYLE_FACETS.has(id) || seen.has(id)) continue;
      seen.add(id);
      styles.push(id);
    }
    if (styles.length > 0) state.styles = styles;
  }

  return state;
}

export function buildUrlSearch(state: GalleryUrlState): string {
  const sp = new URLSearchParams();

  if (state.q && state.q.trim()) {
    sp.set("q", state.q);
  }
  if (state.sort && state.sort !== "postCount") {
    sp.set("sort", state.sort === "uniqueness" ? "trending" : state.sort);
  }
  if (state.dir && state.dir !== "desc") {
    sp.set("dir", state.dir);
  }
  if (state.posts && state.posts !== "over50") {
    sp.set("posts", state.posts);
  }
  if (state.styles && state.styles.length > 0) {
    sp.set("styles", state.styles.join(","));
  }
  if (state.similar && state.similar.trim()) {
    sp.set("similar", state.similar.trim());
  }
  if (state.pack && state.pack.length > 0) {
    sp.set("pack", state.pack.slice(0, MAX_PACK_SLUGS).join(","));
  }
  if (state.mix && state.mix.length > 0) {
    const serialized = state.mix.slice(0, MAX_MIX_ITEMS).map((item) => {
      const rounded = clampWeight(item.weight);
      if (Math.abs(rounded - 1) < 0.05) return item.slug;
      return `${item.slug}:${rounded.toFixed(1).replace(/\.0$/, "")}`;
    });
    sp.set("mix", serialized.join(","));
  }
  if (state.artist && state.artist.trim()) {
    sp.set("artist", state.artist.trim());
  }

  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export function buildShareUrl(params: Partial<GalleryUrlState>): string {
  const search = buildUrlSearch(params);
  if (typeof window === "undefined") {
    return `/${search}`;
  }
  return `${window.location.origin}${window.location.pathname}${search}`;
}
