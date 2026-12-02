/** Types for the artist gallery portable module. Mirrors shapes written by scripts/r2_build_indices.py. */

/** One preview image variant (e.g. p1, p2) for an artist. */
export interface ArtistImageVariant {
  /** Variant identifier ("p1", "p2", …). */
  variantId: string;
  imageId: string;
  imageUrl: string;
  objectKey: string;
  hasImage: boolean;
}

export interface ArtistEntry {
  /** Raw artist tag as it appears in anima-tags.json (e.g. "@dairi"). */
  tag: string;
  /** Filesystem-safe slug; matches the leading portion of imageId. */
  slug: string;
  /** Stable image identifier (slug + short sha1). */
  imageId: string;
  /** Fully-qualified HTTPS URL to the preview image. Empty string if host not configured. */
  imageUrl: string;
  /** R2 object key. Useful for direct-to-bucket fetches if a CDN isn't in front. */
  objectKey: string;
  /** Indexed post count (popularity; ranking signal). */
  postCount: number;
  /** Count is capped because fallback index reports <=50 posts or no reliable count. */
  belowThreshold?: boolean;
  /** Known aliases for the artist tag. */
  aliases: string[];
  /** Whether the webp was present on disk when the index was built. */
  hasImage: boolean;
  /** Per-variant preview images (p1, p2, …) when the release provides multiple. */
  images?: ArtistImageVariant[];
}

export interface ArtistShard {
  bucket: string;
  /** Map of slug → ArtistEntry. */
  entries: Record<string, ArtistEntry>;
}

export interface ArtistManifestShardMeta {
  bucket: string;
  count: number;
  path: string;
}

export type StyleFacetId =
  | "muted"
  | "pastel"
  | "vibrant"
  | "dark"
  | "warm"
  | "cool"
  | "high-contrast"
  | "soft"
  | "cel"
  | "painterly";

export interface StyleFacetMeta {
  id: StyleFacetId;
  label: string;
  description: string;
}

export interface StyleIndexEntry {
  /** Indices into StyleIndex.facets. */
  f: number[];
  /** Top visually similar artist slugs ordered by cosine similarity. */
  n: string[];
}

export interface StyleIndex {
  version: number;
  releasePrefix: string;
  minPosts?: number;
  indexedCount: number;
  facets: StyleFacetId[];
  items: Record<string, StyleIndexEntry>;
}

export interface MixerItem {
  slug: string;
  tag: string;
  weight: number;
  locked?: boolean;
}

export type HistoryAction = "copy" | "view" | "mix";

export interface HistoryEntry {
  slug: string;
  action: HistoryAction;
  at: number;
}

export interface ArtistManifest {
  version: number;
  releasePrefix: string;
  imageBaseUrl: string;
  shardScheme: string;
  artistCount: number;
  artistsWithImage: number;
  shards: ArtistManifestShardMeta[];
  searchIndex: { path: string; entries: number };
  styleIndex?: { path: string; entries?: number };
  generatedAt: string;
}

/** Row in the flat search.json index. */
export interface ArtistSearchHit {
  slug: string;
  tag: string;
  /** Matches ArtistEntry.imageId; combine with manifest.imageBaseUrl to render thumbnails without a shard fetch. */
  imageId: string;
  postCount: number;
  belowThreshold?: boolean;
  shard: string;
  hasImage: boolean;
  /** Number of preview image variants available (e.g. 2 → p1 + p2). */
  variantCount?: number;
  /** Known tag aliases merged client-side from aliases-index or shard data. */
  aliases?: string[];
}

export interface SearchOptions {
  limit?: number;
  /** Only return entries where `hasImage === true`. Default: true. */
  requireImage?: boolean;
}

export interface ArtistGalleryClient {
  manifestUrl: string;
  loadManifest(): Promise<ArtistManifest>;
  loadShard(bucket: string): Promise<ArtistShard>;
  /** Resolve an artist entry by slug or raw tag ("@dairi"). Returns null if unknown. */
  getArtist(slugOrTag: string): Promise<ArtistEntry | null>;
  loadSearchIndex(): Promise<ArtistSearchHit[]>;
  loadStyleIndex(): Promise<StyleIndex | null>;
  /** Prefix + contains + alias ranking mirrors src/lib/stores/autocomplete.svelte.ts. */
  search(query: string, opts?: SearchOptions): Promise<ArtistSearchHit[]>;
  /** Clear all in-memory caches (next call will re-fetch). */
  invalidate(): void;
}
