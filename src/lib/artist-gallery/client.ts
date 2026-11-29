import { ALIASES_BY_SLUG } from "./aliases-index.js";
import type {
  ArtistEntry,
  ArtistGalleryClient,
  ArtistManifest,
  ArtistSearchHit,
  ArtistShard,
  SearchOptions,
  StyleIndex,
} from "./types.js";

const MANIFEST_CACHE_MS = 60_000;

interface ClientOptions {
  manifestUrl: string;
  /** Optional fetch override; useful for tests or when running in Node. */
  fetchImpl?: typeof fetch;
}

export function createArtistGalleryClient(opts: ClientOptions): ArtistGalleryClient {
  const manifestUrl = opts.manifestUrl;
  const fetchFn = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);

  let manifestPromise: Promise<ArtistManifest> | null = null;
  let manifestAt = 0;
  const shardPromises = new Map<string, Promise<ArtistShard>>();
  let searchPromise: Promise<ArtistSearchHit[]> | null = null;
  let styleIndexPromise: Promise<StyleIndex | null> | null = null;
  /** slug → shard bucket (populated from search index once loaded). */
  const slugToBucket = new Map<string, string>();
  /** raw tag / alias (lowercased) → slug. */
  const tagToSlug = new Map<string, string>();

  function baseDir(): string {
    const slash = manifestUrl.lastIndexOf("/");
    return slash === -1 ? "" : manifestUrl.slice(0, slash + 1);
  }

  async function fetchJson<T>(url: string): Promise<T> {
    const res = await fetchFn(url, { credentials: "omit" });
    if (!res.ok) {
      throw new Error(`artist-gallery: ${url} returned ${res.status}`);
    }
    return (await res.json()) as T;
  }

  async function loadManifest(): Promise<ArtistManifest> {
    const now = Date.now();
    if (manifestPromise && now - manifestAt < MANIFEST_CACHE_MS) {
      return manifestPromise;
    }
    manifestAt = now;
    manifestPromise = fetchJson<ArtistManifest>(manifestUrl).catch((err) => {
      manifestPromise = null;
      manifestAt = 0;
      throw err;
    });
    return manifestPromise;
  }

  async function loadShard(bucket: string): Promise<ArtistShard> {
    const existing = shardPromises.get(bucket);
    if (existing) return existing;
    const manifest = await loadManifest();
    const meta = manifest.shards.find((s) => s.bucket === bucket);
    if (!meta) {
      throw new Error(`artist-gallery: no shard "${bucket}" in manifest`);
    }
    const p = fetchJson<ArtistShard>(baseDir() + meta.path).catch((err) => {
      shardPromises.delete(bucket);
      throw err;
    });
    shardPromises.set(bucket, p);
    return p;
  }

  function bucketForSlug(slug: string): string {
    if (!slug) return "_";
    const ch = slug[0].toLowerCase();
    return /[a-z0-9]/.test(ch) ? ch : "_";
  }

  function normalizeTag(tag: string): string {
    return tag.replace(/^@+/, "").toLowerCase();
  }

  async function loadSearchIndex(): Promise<ArtistSearchHit[]> {
    if (searchPromise) return searchPromise;
    const manifest = await loadManifest();
    searchPromise = fetchJson<ArtistSearchHit[]>(
      baseDir() + manifest.searchIndex.path,
    ).then((hits) => {
      for (const h of hits) {
        if (!h.aliases?.length && ALIASES_BY_SLUG[h.slug]) {
          h.aliases = ALIASES_BY_SLUG[h.slug];
        }
        slugToBucket.set(h.slug, h.shard);
        tagToSlug.set(h.tag.toLowerCase(), h.slug);
        tagToSlug.set(normalizeTag(h.tag), h.slug);
        if (h.aliases?.length) {
          for (const alias of h.aliases) {
            tagToSlug.set(alias.toLowerCase(), h.slug);
            tagToSlug.set(normalizeTag(alias), h.slug);
          }
        }
      }
      return hits;
    }).catch((err) => {
      searchPromise = null;
      throw err;
    });
    return searchPromise;
  }

  async function loadStyleIndex(): Promise<StyleIndex | null> {
    if (styleIndexPromise) return styleIndexPromise;
    styleIndexPromise = (async () => {
      try {
        const manifest = await loadManifest();
        let url = "";
        if (manifest.styleIndex?.path) {
          url = baseDir() + manifest.styleIndex.path;
        } else if (typeof window !== "undefined") {
          url = new URL("./style-index.json", window.location.href).href;
        }
        if (!url) return null;
        const res = await fetchFn(url, { credentials: "omit" });
        if (!res.ok) return null;
        return (await res.json()) as StyleIndex;
      } catch {
        return null;
      }
    })();
    return styleIndexPromise;
  }

  async function getArtist(slugOrTag: string): Promise<ArtistEntry | null> {
    if (!slugOrTag) return null;
    const trimmed = slugOrTag.trim();
    let slug = trimmed;
    let bucket = bucketForSlug(slug);

    const shard = await loadShard(bucket).catch(() => null);
    if (shard?.entries[slug]) return shard.entries[slug];

    await loadSearchIndex();
    const key = normalizeTag(trimmed);
    const resolvedSlug = tagToSlug.get(key) ?? tagToSlug.get(trimmed.toLowerCase());
    if (!resolvedSlug) return null;
    slug = resolvedSlug;
    bucket = slugToBucket.get(slug) ?? bucketForSlug(slug);
    const shard2 = await loadShard(bucket);
    return shard2.entries[slug] ?? null;
  }

  function normalizeQuery(text: string): string {
    return text.toLowerCase().trim().replace(/\s+/g, "_").replace(/\\/g, "").replace(/^@+/, "");
  }

  async function search(query: string, opts: SearchOptions = {}): Promise<ArtistSearchHit[]> {
    const q = normalizeQuery(query);
    if (!q) return [];
    const hits = await loadSearchIndex();
    const limit = Math.max(1, Math.min(100, opts.limit ?? 25));
    const requireImage = opts.requireImage ?? true;

    const prefix: ArtistSearchHit[] = [];
    const contains: ArtistSearchHit[] = [];
    for (const h of hits) {
      if (requireImage && !h.hasImage) continue;
      const slugLower = h.slug.toLowerCase();
      const aliasNorms = (h.aliases ?? []).map(normalizeTag);
      if (slugLower.startsWith(q) || aliasNorms.some((a) => a.startsWith(q))) {
        prefix.push(h);
        if (prefix.length >= limit && contains.length === 0) break;
      } else if (
        slugLower.includes(q) ||
        h.tag.toLowerCase().includes(q) ||
        aliasNorms.some((a) => a.includes(q))
      ) {
        if (contains.length < limit) contains.push(h);
      }
    }
    const combined = [...prefix, ...contains];
    return combined.slice(0, limit);
  }

  function invalidate(): void {
    manifestPromise = null;
    manifestAt = 0;
    shardPromises.clear();
    searchPromise = null;
    styleIndexPromise = null;
    slugToBucket.clear();
    tagToSlug.clear();
  }

  return {
    manifestUrl,
    loadManifest,
    loadShard,
    getArtist,
    loadSearchIndex,
    loadStyleIndex,
    search,
    invalidate,
  };
}
