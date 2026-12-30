/**
 * Portable Artist Gallery module
 * ===============================
 * Zero Tauri / backend dependencies. Consumes only `fetch` + a manifest URL.
 */
export type {
  ArtistEntry,
  ArtistShard,
  ArtistManifest,
  ArtistSearchHit,
  ArtistGalleryClient,
  StyleFacetId,
  StyleFacetMeta,
  StyleIndexEntry,
  StyleIndex,
  MixerItem,
  HistoryAction,
  HistoryEntry,
} from "./types.js";
export { createArtistGalleryClient } from "./client.js";
export { ArtistGalleryStore, createArtistGalleryStore } from "./store.svelte.js";
export {
  COPY_PRESETS,
  DEFAULT_COPY_FORMAT,
  formatBaseTag,
  formatCopiedTag,
  formatWeightedTag,
  formatStyleMix,
  loadCopyFormat,
  saveCopyFormat,
  type CopyPreset,
  type CopyFormatOptions,
} from "./tags.js";
export {
  normalizeSearchTerm,
  parseSearchQuery,
  matchesSearchQuery,
  type ParsedSearchQuery,
  type SearchMatchResult,
} from "./search.js";
export {
  STYLE_FACETS,
  STYLE_FACET_IDS,
  VALID_STYLE_FACETS,
  STYLE_FACET_MAP,
  entryFacetIds,
  entrySimilarSlugs,
} from "./styles.js";
export {
  parseUrlState,
  buildUrlSearch,
  buildShareUrl,
  type SortField,
  type SortDir,
  type PostCountFilter,
  type GalleryUrlState,
} from "./urlState.js";
export {
  MOOSHIEUI_DOWNLOAD_URL,
  buildMooshieUiUrl,
  openMooshieUiDeepLink,
} from "./mooshieLink.js";
export {
  extractPromptFromImageBytes,
  extractArtistsFromPrompt,
  type ExtractedImagePrompt,
  type InspectedArtistMatch,
  type PromptInspectResult,
} from "./promptInspector.js";
export { portal } from "./portal.js";
export { default as ArtistGalleryPage } from "./components/ArtistGalleryPage.svelte";
export { default as ArtistCard } from "./components/ArtistCard.svelte";
export { default as ArtistLightbox } from "./components/ArtistLightbox.svelte";
export { default as ArtistHoverPreview } from "./components/ArtistHoverPreview.svelte";
export { default as Spinner } from "./components/Spinner.svelte";
export { default as Skeleton } from "./components/Skeleton.svelte";
export { default as InfoTip } from "./components/InfoTip.svelte";
export { default as OverflowMenu, type OverflowMenuItem } from "./components/OverflowMenu.svelte";
