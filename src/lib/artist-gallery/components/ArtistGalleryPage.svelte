<script lang="ts">
  import { onMount } from "svelte";
  import { createArtistGalleryStore } from "../store.svelte.js";
  import { parseSearchQuery, matchesSearchQuery } from "../search.js";
  import { STYLE_FACETS, STYLE_FACET_MAP, entryFacetIds, entrySimilarSlugs } from "../styles.js";
  import {
    formatCopiedTag,
    formatStyleMix,
    loadCopyFormat,
    saveCopyFormat,
    type CopyFormatOptions,
  } from "../tags.js";
  import {
    buildShareUrl,
    buildUrlSearch,
    parseUrlState,
    type PostCountFilter,
    type SortDir,
    type SortField,
  } from "../urlState.js";
  import type {
    ArtistEntry,
    ArtistSearchHit,
    HistoryAction,
    HistoryEntry,
    MixerItem,
    StyleFacetId,
    StyleIndex,
  } from "../types.js";
  import { portal } from "../portal.js";
  import ArtistLightbox from "./ArtistLightbox.svelte";
  import ColorPicker from "./ColorPicker.svelte";
  import CompareModal from "./CompareModal.svelte";
  import CopyFormatPopover from "./CopyFormatPopover.svelte";
  import HelpChangelogModal from "./HelpChangelogModal.svelte";
  import InfoTip from "./InfoTip.svelte";
  import OverflowMenu, { type OverflowMenuItem } from "./OverflowMenu.svelte";
  import PromptInspectorModal from "./PromptInspectorModal.svelte";
  import Skeleton from "./Skeleton.svelte";
  import Spinner from "./Spinner.svelte";
  import StyleMixerBar from "./StyleMixerBar.svelte";
  import {
    MOOSHIEUI_DOWNLOAD_URL,
    buildMooshieUiUrl,
    openMooshieUiDeepLink,
  } from "../mooshieLink.js";

  interface Props {
    manifestUrl: string;
    /** Optional integrator hook for "Insert tag into prompt" in the lightbox. */
    oninsertTag?: (tag: string) => void;
  }

  let { manifestUrl, oninsertTag }: Props = $props();

  const store = $derived(createArtistGalleryStore(manifestUrl));

  type PageSize = 25 | 50 | 100;
  type CardStyle = "gallery" | "index";

  function readStoredJson<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  // ---------------------------------------------------------------------------
  // Uniqueness scoring
  // ---------------------------------------------------------------------------
  // Log-normal distribution centred at exp(5.5) ≈ 245 posts, sigma=1.8 in log
  // space. Artists with 50-2 000 posts score highest; mega-popular (10k+) and
  // tiny (<10) score low (the "hidden gem" sweet spot).
  function logNormalScore(x: number, mu: number, sigma: number): number {
    if (x <= 0) return 0;
    const lx = Math.log(x);
    return Math.exp(-0.5 * ((lx - mu) / sigma) ** 2);
  }

  function baseUniqueness(entry: ArtistSearchHit): number {
    if (entry.belowThreshold) return 0;
    return logNormalScore(entry.postCount, 5.5, 1.8);
  }

  function sortablePostCount(entry: ArtistSearchHit): number {
    return entry.belowThreshold ? 0 : entry.postCount;
  }

  function passesPostCountFilter(entry: ArtistSearchHit): boolean {
    return postCountFilter === "all" || sortablePostCount(entry) > 50;
  }

  let uniquenessJitter = $state<Float32Array>(new Float32Array(0));

  function generateJitter(count: number): Float32Array {
    const arr = new Float32Array(count);
    for (let i = 0; i < count; i++) arr[i] = 0.7 + 0.6 * Math.random();
    return arr;
  }

  function rotateUniqueness() {
    uniquenessJitter = generateJitter(allEntries.length);
    sortField = "uniqueness";
    cardAnimKey++;
    currentPage = 1;
    requestAnimationFrame(() => {
      scrollToTop();
    });
  }

  let allEntries = $state<ArtistSearchHit[]>([]);
  let allLoading = $state(false);
  let allError = $state<string | null>(null);

  const hitBySlug = $derived.by(() => {
    const map = new Map<string, ArtistSearchHit>();
    for (const hit of allEntries) map.set(hit.slug, hit);
    return map;
  });

  // True number of distinct artists, de-duplicated by slug. Derived from the
  // loaded index so it self-corrects (the raw manifest count includes a handful
  // of duplicate slugs); falls back to the manifest count before data loads.
  const uniqueArtistCount = $derived(
    allEntries.length
      ? new Set(allEntries.map((e) => e.slug)).size
      : store.manifest?.artistCount ?? 0
  );

  let sortField = $state<SortField>("postCount");
  let sortDir = $state<SortDir>("desc");
  let postCountFilter = $state<PostCountFilter>("over50");
  const PAGE_SIZES: PageSize[] = [25, 50, 100];
  let pageSize = $state<PageSize>(50);
  let currentPage = $state(1);

  let active = $state<ArtistEntry | null>(null);
  let activeIndex = $state(-1);
  let lightboxZoom = $state(1);
  let queryInput = $state("");
  let pageJumpInput = $state("");
  let infiniteScroll = $state(localStorage.getItem("infiniteScroll") === "true");
  let infiniteCount = $state(50);
  let sentinelEl = $state<HTMLDivElement | null>(null);

  type Theme = "light" | "dark" | "auto";
  let theme = $state<Theme>((localStorage.getItem("theme") as Theme) ?? "auto");
  // Logarithmic card sizing: slider is 0–100, maps to 100–400px via power curve.
  // Default 60 ≈ 230px (previous preferred size). Index cards pack tighter (82%).
  const CARD_PX_MIN = 100, CARD_PX_MAX = 400;
  let cardSliderVal = $state(Number(localStorage.getItem("cardSliderVal") || "60"));
  let cardStyle = $state<CardStyle>(
    localStorage.getItem("cardStyle") === "index" ? "index" : "gallery"
  );
  const cardMinWidth = $derived(
    Math.round(
      CARD_PX_MIN *
        (CARD_PX_MAX / CARD_PX_MIN) ** (cardSliderVal / 100) *
        (cardStyle === "index" ? 0.82 : 1)
    )
  );
  let systemDark = $state(window.matchMedia("(prefers-color-scheme: dark)").matches);

  // ---------------------------------------------------------------------------
  // Favourites
  // ---------------------------------------------------------------------------
  let favouritesList = $state<string[]>(readStoredJson<string[]>("favourites", []));
  const favourites = $derived(new Set(favouritesList));
  let showFavouritesOnly = $state(false);
  let cardAnimKey = $state(0);

  $effect(() => {
    localStorage.setItem("favourites", JSON.stringify(favouritesList));
  });

  // ---------------------------------------------------------------------------
  // Copy format, Style Mixer, Recent History, Visual Style Index & URL State
  // ---------------------------------------------------------------------------
  let copyFormat = $state<CopyFormatOptions>(loadCopyFormat());
  let showCopyFormat = $state(false);
  let copyFormatAnchor = $state<{
    top: number;
    bottom: number;
    left: number;
    right: number;
    placement: "below" | "right";
  }>({ top: 64, bottom: 96, left: 16, right: 16, placement: "below" });

  $effect(() => {
    saveCopyFormat(copyFormat);
  });

  function shortCopyFormatLabel(opts: CopyFormatOptions): string {
    if (opts.preset === "novelai") return "NovelAI";
    const body = opts.underscores ? "tag_name" : "tag";
    return `${opts.prefix}${body}${opts.trailingComma ? "," : ""}`;
  }

  function openCopyFormatMenu(e: MouseEvent, placement: "below" | "right" = "below") {
    e.stopPropagation();
    const wasOpen = showCopyFormat;
    closePopovers();
    if (wasOpen) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    copyFormatAnchor = {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      placement,
    };
    showCopyFormat = true;
  }

  const storedMixerRaw = readStoredJson<unknown>("styleMixer", []);
  let mixerItems = $state<MixerItem[]>(
    Array.isArray(storedMixerRaw)
      ? storedMixerRaw
          .filter(
            (m): m is MixerItem =>
              typeof m === "object" &&
              m !== null &&
              typeof (m as MixerItem).slug === "string" &&
              typeof (m as MixerItem).tag === "string",
          )
          .slice(0, 24)
          .map((m) => ({
            slug: m.slug,
            tag: m.tag,
            weight: Number.isFinite(Number(m.weight))
              ? Math.max(0.2, Math.min(2.5, Math.round(Number(m.weight) * 10) / 10))
              : 1,
            locked: Boolean(m.locked),
          }))
      : [],
  );
  const mixerSlugs = $derived(new Set(mixerItems.map((m) => m.slug)));
  let mixerOpen = $state(false);
  let mixerCollapsed = $state(false);
  let mixerCopied = $state(false);
  let mixerShared = $state(false);
  let mixerCopyTimer: number | null = null;
  let mixerShareTimer: number | null = null;

  $effect(() => {
    localStorage.setItem("styleMixer", JSON.stringify(mixerItems));
  });

  const storedHistoryRaw = readStoredJson<unknown>("artistHistory", []);
  let historyList = $state<HistoryEntry[]>(
    Array.isArray(storedHistoryRaw)
      ? storedHistoryRaw
          .filter(
            (h): h is HistoryEntry =>
              typeof h === "object" &&
              h !== null &&
              typeof (h as HistoryEntry).slug === "string" &&
              typeof (h as HistoryEntry).at === "number",
          )
          .slice(0, 60)
      : [],
  );
  let showRecentOnly = $state(false);

  $effect(() => {
    localStorage.setItem("artistHistory", JSON.stringify(historyList));
  });

  function recordHistory(slug: string, action: HistoryAction) {
    if (!slug) return;
    historyList = [{ slug, action, at: Date.now() }, ...historyList.filter((h) => h.slug !== slug)].slice(0, 60);
  }

  let styleIndex = $state<StyleIndex | null>(null);
  let selectedFacets = $state<StyleFacetId[]>([]);
  let showStyleBar = $state(false);
  let similarSourceSlug = $state<string | null>(null);
  let sharedPackSlugs = $state<string[] | null>(null);
  let packShareCopied = $state(false);
  let packShareTimer: number | null = null;
  let urlInitialized = $state(false);

  // ---------------------------------------------------------------------------
  // Medium-gap tools: Send to MooshieUI, Prompt/Image Inspector, Compare & Help
  // ---------------------------------------------------------------------------
  let compareSlugs = $state<string[]>([]);
  const compareSlugSet = $derived(new Set(compareSlugs));
  const compareHits = $derived(
    compareSlugs
      .map((s) => hitBySlug.get(s))
      .filter((h): h is ArtistSearchHit => Boolean(h)),
  );
  let showCompare = $state(false);

  let showInspector = $state(false);
  let inspectorDropFile = $state<File | null>(null);
  let dragDepth = 0;
  let dragOverActive = $state(false);

  let showHelp = $state(false);
  let statusToast = $state<{ message: string; actionHref?: string; actionLabel?: string } | null>(
    null,
  );
  let toastTimer: number | null = null;

  function showToast(
    message: string,
    opts?: { actionHref?: string; actionLabel?: string; durationMs?: number },
  ) {
    statusToast = {
      message,
      actionHref: opts?.actionHref,
      actionLabel: opts?.actionLabel,
    };
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      statusToast = null;
    }, opts?.durationMs ?? 5500);
  }

  async function sendToMooshieUi(items: ReadonlyArray<{ tag: string; weight?: number; slug?: string }>) {
    if (items.length === 0) return;
    const url = buildMooshieUiUrl(items);
    if (!url) return;
    const fallbackText =
      items.length === 1
        ? formatCopiedTag(items[0].tag, copyFormat)
        : formatStyleMix(
            items.map((i) => ({ tag: i.tag, weight: i.weight ?? 1 })),
            copyFormat,
          );
    try {
      await navigator.clipboard.writeText(fallbackText);
    } catch {
      // Clipboard may be unavailable
    }
    for (const item of [...items].reverse()) {
      const slug = item.slug ?? allEntries.find((e) => e.tag === item.tag)?.slug;
      if (slug) recordHistory(slug, items.length > 1 ? "mix" : "copy");
    }
    openMooshieUiDeepLink(url);
    showToast("Opening MooshieUI (tags copied)", {
      actionHref: MOOSHIEUI_DOWNLOAD_URL,
      actionLabel: "Download MooshieUI ↗",
      durationMs: 6000,
    });
  }

  function toggleCompareSlug(slug: string, e?: MouseEvent) {
    e?.stopPropagation();
    e?.preventDefault();
    if (compareSlugSet.has(slug)) {
      compareSlugs = compareSlugs.filter((s) => s !== slug);
    } else {
      compareSlugs = [...compareSlugs.slice(-3), slug];
    }
  }

  function openCompareModal() {
    if (compareSlugs.length < 2) {
      showToast("Pin 2 to 4 artists to compare.", {
        durationMs: 4000,
      });
      return;
    }
    closeAllOverlays();
    showCompare = true;
  }

  function loadMixerFromCompare() {
    const next = [...mixerItems];
    const seen = new Set(next.map((m) => m.slug));
    for (const hit of compareHits) {
      if (next.length >= 24) break;
      if (seen.has(hit.slug)) continue;
      seen.add(hit.slug);
      next.push({ slug: hit.slug, tag: hit.tag, weight: 1, locked: false });
      recordHistory(hit.slug, "mix");
    }
    mixerItems = next;
    mixerOpen = true;
    mixerCollapsed = false;
  }

  function loadInspectorToMixer(items: Array<{ slug: string; tag: string; weight: number }>) {
    const deduped: MixerItem[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      if (deduped.length >= 24 || seen.has(item.slug)) continue;
      seen.add(item.slug);
      deduped.push({ slug: item.slug, tag: item.tag, weight: item.weight, locked: false });
      recordHistory(item.slug, "mix");
    }
    mixerItems = deduped;
    mixerOpen = true;
    mixerCollapsed = false;
  }

  function isImageDrag(e: DragEvent): boolean {
    return Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes("Files"));
  }

  function handleGlobalDragEnter(e: DragEvent) {
    if (showInspector || !isImageDrag(e)) return;
    e.preventDefault();
    dragDepth += 1;
    dragOverActive = true;
  }

  function handleGlobalDragOver(e: DragEvent) {
    if (showInspector || !isImageDrag(e)) return;
    e.preventDefault();
  }

  function handleGlobalDragLeave(e: DragEvent) {
    if (showInspector || !dragOverActive) return;
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dragOverActive = false;
  }

  function handleGlobalDrop(e: DragEvent) {
    if (showInspector) return;
    dragDepth = 0;
    dragOverActive = false;
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    if (file.type.startsWith("image/") || /\.(png|webp|jpe?g)$/i.test(file.name)) {
      e.preventDefault();
      closeAllOverlays();
      inspectorDropFile = file;
      showInspector = true;
    }
  }

  // ---------------------------------------------------------------------------
  // Preview image variant: global default + per-card override.
  // Only meaningful for artists with variantCount >= 2 (p1 + p2). The effective
  // variant for a card is its override (if any), otherwise the global default;
  // per-card overrides persist when the global default is flipped.
  // ---------------------------------------------------------------------------
  let globalVariant = $state<1 | 2>(localStorage.getItem("globalVariant") === "2" ? 2 : 1);
  let variantOverrides = $state<Record<string, 1 | 2>>(
    readStoredJson<Record<string, 1 | 2>>("variantOverrides", {})
  );

  $effect(() => {
    localStorage.setItem("globalVariant", String(globalVariant));
  });
  $effect(() => {
    localStorage.setItem("variantOverrides", JSON.stringify(variantOverrides));
  });

  function hasVariants(hit: ArtistSearchHit): boolean {
    return (hit.variantCount ?? 1) >= 2;
  }

  function effectiveVariant(hit: ArtistSearchHit): 1 | 2 {
    if (!hasVariants(hit)) return 1;
    return variantOverrides[hit.slug] ?? globalVariant;
  }

  /** Swap the trailing -pN suffix of an imageId to the requested variant. */
  function withVariant(imageId: string, variant: 1 | 2): string {
    return imageId.replace(/-p\d+$/, `-p${variant}`);
  }

  /**
   * Set a single artist's variant. An override is only stored while it differs
   * from the global value; once it matches the global it's dropped, so the card
   * rejoins the global default (and moves with future global toggles).
   */
  function setVariant(slug: string, value: 1 | 2) {
    if (value === globalVariant) {
      if (variantOverrides[slug] === undefined) return;
      const next = { ...variantOverrides };
      delete next[slug];
      variantOverrides = next;
    } else {
      variantOverrides = { ...variantOverrides, [slug]: value };
    }
  }

  /**
   * Switch the global default. Any per-card override that now matches the new
   * global value is cleared, so cards the global has "caught up to" rejoin it
   * and flip together on the next toggle. Overrides that still differ persist.
   */
  function setGlobalVariant(value: 1 | 2) {
    globalVariant = value;
    let changed = false;
    const next: Record<string, 1 | 2> = {};
    for (const [slug, v] of Object.entries(variantOverrides)) {
      if (v === value) changed = true;
      else next[slug] = v;
    }
    if (changed) variantOverrides = next;
  }

  function toggleCardVariant(hit: ArtistSearchHit, e: MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    setVariant(hit.slug, effectiveVariant(hit) === 1 ? 2 : 1);
  }

  /** Pick the requested variant's image fields from a loaded shard entry. */
  function resolveEntryVariant(entry: ArtistEntry, variant: 1 | 2): ArtistEntry {
    const imgs = entry.images;
    if (imgs && imgs.length) {
      const want = imgs.find((im) => im.variantId === `p${variant}`) ?? imgs[0];
      return {
        ...entry,
        imageId: want.imageId,
        imageUrl: want.imageUrl,
        objectKey: want.objectKey,
        hasImage: want.hasImage,
      };
    }
    return entry;
  }

  /**
   * Svelte action: play a 3D card-rotate animation whenever the bound variant
   * value changes (but not on initial mount). Used for both the global switch
   * and the per-card switch.
   */
  function flipOnVariantChange(node: HTMLElement, variant: number) {
    let prev = variant;
    return {
      update(next: number) {
        if (next === prev) return;
        prev = next;
        node.animate(
          [
            { transform: "rotateY(90deg)", opacity: 0.15, offset: 0 },
            { transform: "rotateY(0deg)", opacity: 1, offset: 1 },
          ],
          { duration: 450, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
      },
    };
  }

  function toggleFavourite(slug: string, e: MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (favourites.has(slug)) {
      favouritesList = favouritesList.filter(s => s !== slug);
      // also remove from all categories and drop any note
      categories = categories.map(c => ({ ...c, slugs: c.slugs.filter(s => s !== slug) }));
      if (notes[slug] !== undefined) {
        const next = { ...notes };
        delete next[slug];
        notes = next;
      }
    } else {
      favouritesList = [...favouritesList, slug];
    }
  }

  // ---------------------------------------------------------------------------
  // Style Mixer actions
  // ---------------------------------------------------------------------------
  function toggleMixerDrawer() {
    if (mixerItems.length === 0) {
      mixerOpen = !mixerOpen;
      if (mixerOpen) mixerCollapsed = false;
      return;
    }
    if (!mixerOpen) {
      mixerOpen = true;
      mixerCollapsed = false;
    } else {
      mixerCollapsed = !mixerCollapsed;
    }
  }

  function toggleMixerHit(hit: Pick<ArtistSearchHit, "slug" | "tag">, e?: MouseEvent) {
    e?.stopPropagation();
    e?.preventDefault();
    if (mixerSlugs.has(hit.slug)) {
      mixerItems = mixerItems.filter((m) => m.slug !== hit.slug);
      return;
    }
    if (mixerItems.length >= 24) return;
    mixerItems = [...mixerItems, { slug: hit.slug, tag: hit.tag, weight: 1, locked: false }];
    mixerOpen = true;
    mixerCollapsed = false;
    recordHistory(hit.slug, "mix");
  }

  function updateMixerWeight(slug: string, weight: number) {
    const clamped = Math.max(0.2, Math.min(2.5, Math.round(weight * 10) / 10));
    mixerItems = mixerItems.map((m) => (m.slug === slug ? { ...m, weight: clamped } : m));
  }

  function toggleMixerLock(slug: string) {
    mixerItems = mixerItems.map((m) => (m.slug === slug ? { ...m, locked: !m.locked } : m));
  }

  function removeFromMixer(slug: string) {
    mixerItems = mixerItems.filter((m) => m.slug !== slug);
  }

  function clearMixer() {
    mixerItems = [];
  }

  function pickRandomUnused(pool: ArtistSearchHit[], used: Set<string>): ArtistSearchHit | null {
    const eligible = pool.filter((h) => !used.has(h.slug) && h.hasImage);
    if (eligible.length === 0) return null;
    return eligible[Math.floor(Math.random() * eligible.length)];
  }

  function randomizeMixer() {
    const primaryPool = sortedEntries.length > 0 ? sortedEntries : allEntries;
    const fallbackPool = allEntries;
    if (primaryPool.length === 0 && fallbackPool.length === 0) return;

    if (mixerItems.length === 0) {
      const used = new Set<string>();
      const picked: MixerItem[] = [];
      for (let i = 0; i < 3; i += 1) {
        const hit = pickRandomUnused(primaryPool, used) ?? pickRandomUnused(fallbackPool, used);
        if (!hit) break;
        used.add(hit.slug);
        picked.push({ slug: hit.slug, tag: hit.tag, weight: 1, locked: false });
      }
      mixerItems = picked;
      mixerOpen = true;
      mixerCollapsed = false;
      return;
    }

    const used = new Set(mixerItems.filter((m) => m.locked).map((m) => m.slug));
    mixerItems = mixerItems.map((item) => {
      if (item.locked) return item;
      const replacement =
        pickRandomUnused(primaryPool, used) ?? pickRandomUnused(fallbackPool, used);
      if (!replacement) return item;
      used.add(replacement.slug);
      return { slug: replacement.slug, tag: replacement.tag, weight: 1, locked: false };
    });
  }

  async function copyMixer() {
    const text = formatStyleMix(mixerItems, copyFormat);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      for (const item of [...mixerItems].reverse()) {
        recordHistory(item.slug, "mix");
      }
      mixerCopied = true;
      if (mixerCopyTimer !== null) window.clearTimeout(mixerCopyTimer);
      mixerCopyTimer = window.setTimeout(() => { mixerCopied = false; }, 1500);
    } catch {
      // Clipboard may be unavailable
    }
  }

  async function shareMixer() {
    if (mixerItems.length === 0) return;
    const url = buildShareUrl({
      mix: mixerItems.map((m) => ({ slug: m.slug, weight: m.weight })),
    });
    try {
      await navigator.clipboard.writeText(url);
      mixerShared = true;
      if (mixerShareTimer !== null) window.clearTimeout(mixerShareTimer);
      mixerShareTimer = window.setTimeout(() => { mixerShared = false; }, 1500);
    } catch {
      // Clipboard may be unavailable
    }
  }

  function addResultsToMixer() {
    const next = [...mixerItems];
    const seen = new Set(next.map((m) => m.slug));
    for (const hit of sortedEntries.slice(0, 8)) {
      if (next.length >= 24) break;
      if (seen.has(hit.slug)) continue;
      seen.add(hit.slug);
      next.push({ slug: hit.slug, tag: hit.tag, weight: 1, locked: false });
      recordHistory(hit.slug, "mix");
    }
    mixerItems = next;
    mixerOpen = true;
    mixerCollapsed = false;
  }

  async function shareArtistUrl(slug: string) {
    try {
      await navigator.clipboard.writeText(buildShareUrl({ artist: slug }));
    } catch {
      // Clipboard may be unavailable
    }
  }

  async function sharePackUrl() {
    const slugs = activeCategoryId
      ? categories.find((c) => c.id === activeCategoryId)?.slugs ?? []
      : favouritesList;
    if (slugs.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildShareUrl({ pack: slugs }));
      packShareCopied = true;
      showToast("Share link copied", { durationMs: 2500 });
      if (packShareTimer !== null) window.clearTimeout(packShareTimer);
      packShareTimer = window.setTimeout(() => { packShareCopied = false; }, 1500);
    } catch {
      // Clipboard may be unavailable
    }
  }

  function saveSharedPackToFavourites() {
    if (!sharedPackSlugs?.length) return;
    const merged = new Set(favouritesList);
    for (const slug of sharedPackSlugs) {
      if (hitBySlug.has(slug)) merged.add(slug);
    }
    favouritesList = [...merged];
  }

  function addSharedPackToMixer() {
    if (!sharedPackSlugs?.length) return;
    const next = [...mixerItems];
    const seen = new Set(next.map((m) => m.slug));
    for (const slug of sharedPackSlugs) {
      if (next.length >= 24) break;
      if (seen.has(slug)) continue;
      const hit = hitBySlug.get(slug);
      if (!hit) continue;
      seen.add(slug);
      next.push({ slug: hit.slug, tag: hit.tag, weight: 1, locked: false });
      recordHistory(hit.slug, "mix");
    }
    mixerItems = next;
    mixerOpen = true;
    mixerCollapsed = false;
  }

  // ---------------------------------------------------------------------------
  // Scope switching helpers
  // ---------------------------------------------------------------------------
  function selectAllScope() {
    showFavouritesOnly = false;
    activeCategoryId = null;
    showRecentOnly = false;
    similarSourceSlug = null;
    sharedPackSlugs = null;
    cardAnimKey++;
    currentPage = 1;
  }

  function toggleFavouritesScope() {
    const next = !showFavouritesOnly;
    showFavouritesOnly = next;
    activeCategoryId = null;
    showRecentOnly = false;
    similarSourceSlug = null;
    sharedPackSlugs = null;
    cardAnimKey++;
    currentPage = 1;
  }

  function toggleRecentScope() {
    const next = !showRecentOnly;
    showRecentOnly = next;
    showFavouritesOnly = false;
    activeCategoryId = null;
    similarSourceSlug = null;
    sharedPackSlugs = null;
    cardAnimKey++;
    currentPage = 1;
  }

  function selectCategoryScope(catId: string) {
    activeCategoryId = activeCategoryId === catId ? null : catId;
    showFavouritesOnly = false;
    showRecentOnly = false;
    similarSourceSlug = null;
    sharedPackSlugs = null;
    cardAnimKey++;
    currentPage = 1;
  }

  function toggleFacet(facetId: StyleFacetId) {
    if (selectedFacets.includes(facetId)) {
      selectedFacets = selectedFacets.filter((f) => f !== facetId);
    } else {
      selectedFacets = [...selectedFacets, facetId];
    }
    cardAnimKey++;
    currentPage = 1;
  }

  // ---------------------------------------------------------------------------
  // Favourite notes (personal annotations keyed by slug)
  // ---------------------------------------------------------------------------
  let notes = $state<Record<string, string>>(readStoredJson<Record<string, string>>("favNotes", {}));
  let noteEditSlug = $state<string | null>(null);
  let noteEditPos = $state({ top: 0, left: 0 });
  let noteDraft = $state("");

  $effect(() => { localStorage.setItem("favNotes", JSON.stringify(notes)); });

  function openNoteEditor(slug: string, e: MouseEvent) {
    e.stopPropagation();
    const wasSame = noteEditSlug === slug;
    closePopovers();
    if (wasSame) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - 268 - margin);
    const maxTop = Math.max(margin, window.innerHeight - 60 - margin);
    noteEditPos = {
      top: Math.max(margin, Math.min(rect.bottom + 4, maxTop)),
      left: Math.max(margin, Math.min(rect.left, maxLeft)),
    };
    noteDraft = notes[slug] ?? "";
    noteEditSlug = slug;
  }

  function saveNote() {
    if (noteEditSlug === null) return;
    const text = noteDraft.trim();
    const next = { ...notes };
    if (text) next[noteEditSlug] = text;
    else delete next[noteEditSlug];
    notes = next;
    noteEditSlug = null;
  }

  function focusInput(node: HTMLInputElement) {
    node.focus();
    node.select();
  }

  // ---------------------------------------------------------------------------
  // Favourite categories
  // ---------------------------------------------------------------------------
  type FavCategory = { id: string; name: string; color: string; slugs: string[] };

  const PRESET_COLORS = ["#818cf8","#f472b6","#34d399","#fbbf24","#60a5fa","#f87171","#a78bfa","#2dd4bf"];
  let categories = $state<FavCategory[]>(readStoredJson<FavCategory[]>("favCategories", []));
  let activeCategoryId = $state<string | null>(null);
  let showCategoryManager = $state(false);
  let editingColorId = $state<string | "new" | null>(null);
  let catMenuSlug = $state<string | null>(null);
  let catMenuPos = $state({ top: 0, left: 0 });
  let newCatName = $state("");
  let newCatColor = $state(PRESET_COLORS[0]);
  let importInput = $state<HTMLInputElement | null>(null);

  $effect(() => { localStorage.setItem("favCategories", JSON.stringify(categories)); });

  function closePopovers() {
    showCopyFormat = false;
    catMenuSlug = null;
    saveNote();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("anima-close-menus"));
    }
  }

  function closeOtherModals(except?: "lightbox") {
    if (except !== "lightbox") {
      active = null;
      activeIndex = -1;
      store.closeArtist();
    }
    showCategoryManager = false;
    editingColorId = null;
    showCompare = false;
    showInspector = false;
    inspectorDropFile = null;
    showHelp = false;
    showGenInfo = false;
  }

  function closeAllOverlays() {
    closePopovers();
    closeOtherModals();
  }

  const activeScopeCount = $derived(
    activeCategoryId
      ? (categories.find((c) => c.id === activeCategoryId)?.slugs.length ?? 0)
      : favouritesList.length,
  );

  const categoryFooterMenuItems = $derived.by((): OverflowMenuItem[] => [
    {
      id: "export-txt",
      label: "Export .txt",
      disabled: activeScopeCount === 0,
      onclick: () => exportFavouritesTxt(),
    },
    {
      id: "share-link",
      label: packShareCopied ? "Link copied" : "Share link",
      active: packShareCopied,
      disabled: activeScopeCount === 0,
      onclick: () => void sharePackUrl(),
    },
  ]);

  function cardMenuItems(hit: ArtistSearchHit): OverflowMenuItem[] {
    const inCmp = compareSlugSet.has(hit.slug);
    const list: OverflowMenuItem[] = [
      {
        id: "copy",
        label: copiedSlug === hit.slug ? "Copied" : "Copy tag",
        active: copiedSlug === hit.slug,
        onclick: () => void copyTag(hit.tag, hit.slug),
      },
      {
        id: "compare",
        label: inCmp ? "Remove from Compare" : "Pin to Compare",
        active: inCmp,
        onclick: () => toggleCompareSlug(hit.slug),
      },
    ];
    if (favourites.has(hit.slug)) {
      list.push(
        {
          id: "categories",
          label: "Categories...",
          dividerBefore: true,
          onclick: (e) => openCatMenu(hit.slug, e),
        },
        {
          id: "note",
          label: notes[hit.slug] ? "Edit note" : "Add note",
          onclick: (e) => openNoteEditor(hit.slug, e),
        },
      );
    }
    return list;
  }

  function createCategory(name: string, color: string) {
    if (!name.trim()) return;
    categories = [...categories, { id: crypto.randomUUID(), name: name.trim(), color, slugs: [] }];
    newCatName = "";
  }

  function deleteCategory(id: string) {
    categories = categories.filter(c => c.id !== id);
    if (activeCategoryId === id) activeCategoryId = null;
  }

  function renameCategory(id: string, name: string) {
    if (name.trim()) categories = categories.map(c => c.id === id ? { ...c, name: name.trim() } : c);
  }

  function recolorCategory(id: string, color: string) {
    categories = categories.map(c => c.id === id ? { ...c, color } : c);
  }

  function toggleSlugInCategory(categoryId: string, slug: string) {
    categories = categories.map(c => {
      if (c.id !== categoryId) return c;
      return c.slugs.includes(slug)
        ? { ...c, slugs: c.slugs.filter(s => s !== slug) }
        : { ...c, slugs: [...c.slugs, slug] };
    });
  }

  function slugCategories(slug: string): FavCategory[] {
    return categories.filter(c => c.slugs.includes(slug));
  }

  function cardBorderInfo(slug: string): { cls: string; style: string } {
    if (copiedSlug === slug) return { cls: "border-emerald-500", style: "" };
    const cats = slugCategories(slug);
    if (cats.length > 0) return { cls: "", style: `border-color: ${cats[0].color};` };
    if (favourites.has(slug)) return { cls: "border-[var(--fav-border)] hover:border-accent-500", style: "" };
    return { cls: "border-neutral-700 hover:border-accent-500", style: "" };
  }

  function openCatMenu(slug: string, e: MouseEvent) {
    e.stopPropagation();
    const wasSame = catMenuSlug === slug;
    closePopovers();
    if (wasSame) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - 208 - margin);
    const maxTop = Math.max(margin, window.innerHeight - 240 - margin);
    catMenuPos = {
      top: Math.max(margin, Math.min(rect.bottom + 4, maxTop)),
      left: Math.max(margin, Math.min(rect.left, maxLeft)),
    };
    catMenuSlug = slug;
  }

  function closeCatMenu() { catMenuSlug = null; }

  function exportFavourites() {
    const data = JSON.stringify({ version: 1, favourites: favouritesList, categories, notes }, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "anima-favourites.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportFavouritesTxt() {
    // Export the currently-scoped list (active category → that category's
    // slugs in order; otherwise all favourites). Artist tags are written one
    // per line with '@' prefix stripped and underscores preserved for prompt
    // pasting.
    const scope = activeCategoryId
      ? categories.find(c => c.id === activeCategoryId)?.slugs ?? []
      : favouritesList;
    const lines = scope.map(s => (hitBySlug.get(s)?.tag ?? s).replace(/^@/, ""));
    if (lines.length === 0) return;
    const filenameScope = activeCategoryId
      ? (categories.find(c => c.id === activeCategoryId)?.name ?? "category").replace(/[^a-z0-9_-]+/gi, "_")
      : "favourites";
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `anima-${filenameScope}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function onImportFile(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const raw = JSON.parse(ev.target?.result as string);
        if (Array.isArray(raw.favourites))
          favouritesList = raw.favourites.filter((s: unknown) => typeof s === "string");
        if (Array.isArray(raw.categories))
          categories = (raw.categories as unknown[]).filter((c): c is FavCategory =>
            typeof c === "object" && c !== null &&
            typeof (c as FavCategory).id === "string" &&
            typeof (c as FavCategory).name === "string" &&
            typeof (c as FavCategory).color === "string" &&
            Array.isArray((c as FavCategory).slugs)
          );
        if (typeof raw.notes === "object" && raw.notes !== null && !Array.isArray(raw.notes))
          notes = Object.fromEntries(
            Object.entries(raw.notes as Record<string, unknown>).filter(
              (entry): entry is [string, string] => typeof entry[1] === "string"
            )
          );
      } catch { /* invalid JSON */ }
      (e.target as HTMLInputElement).value = "";
    };
    reader.readAsText(file);
  }

  function applyUrlState(search: string) {
    const parsed = parseUrlState(search);
    if (parsed.q !== undefined) queryInput = parsed.q;
    if (parsed.sort) sortField = parsed.sort;
    if (parsed.dir) sortDir = parsed.dir;
    if (parsed.posts) postCountFilter = parsed.posts;
    if (parsed.styles?.length) {
      selectedFacets = parsed.styles;
      if (styleIndex) showStyleBar = true;
    }
    if (parsed.similar) {
      similarSourceSlug = parsed.similar;
      showFavouritesOnly = false;
      activeCategoryId = null;
      showRecentOnly = false;
      sharedPackSlugs = null;
    } else if (parsed.pack?.length) {
      sharedPackSlugs = parsed.pack;
      showFavouritesOnly = false;
      activeCategoryId = null;
      showRecentOnly = false;
      similarSourceSlug = null;
    }
    if (parsed.mix?.length) {
      const hydrated: MixerItem[] = [];
      for (const item of parsed.mix) {
        const hit = hitBySlug.get(item.slug);
        if (!hit) continue;
        hydrated.push({ slug: hit.slug, tag: hit.tag, weight: item.weight, locked: false });
      }
      if (hydrated.length > 0) {
        mixerItems = hydrated;
        mixerOpen = true;
        mixerCollapsed = false;
      }
    }
    return parsed.artist;
  }

  onMount(() => {
    store.init().then(async () => {
      allLoading = true;
      allError = null;
      try {
        const [entries, sIndex] = await Promise.all([
          store.client.loadSearchIndex(),
          store.client.loadStyleIndex(),
        ]);
        allEntries = entries;
        styleIndex = sIndex;
        uniquenessJitter = generateJitter(allEntries.length);

        const initialArtist = applyUrlState(window.location.search);
        urlInitialized = true;
        if (initialArtist) {
          void openHit(initialArtist);
        }
      } catch (err) {
        allError = err instanceof Error ? err.message : String(err);
      } finally {
        allLoading = false;
      }
    });
  });

  onMount(() => {
    const onPopState = () => {
      if (!urlInitialized) return;
      const parsed = parseUrlState(window.location.search);
      queryInput = parsed.q ?? "";
      sortField = parsed.sort ?? "postCount";
      sortDir = parsed.dir ?? "desc";
      postCountFilter = parsed.posts ?? "over50";
      selectedFacets = parsed.styles ?? [];
      similarSourceSlug = parsed.similar ?? null;
      sharedPackSlugs = parsed.pack ?? null;

      if (parsed.artist) {
        if (active?.slug !== parsed.artist) void openHit(parsed.artist);
      } else if (active) {
        closeLightbox();
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  });

  $effect(() => {
    if (!urlInitialized) return;
    const nextSearch = buildUrlSearch({
      q: queryInput.trim() ? queryInput : undefined,
      sort: sortField,
      dir: sortDir,
      posts: postCountFilter,
      styles: selectedFacets,
      similar: similarSourceSlug ?? undefined,
      pack: sharedPackSlugs ?? undefined,
      artist: active?.slug,
    });
    if (window.location.search !== nextSearch) {
      window.history.replaceState(null, "", `${window.location.pathname}${nextSearch}`);
    }
  });

  onMount(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e: MediaQueryListEvent) => { systemDark = e.matches; };
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  });

  // Keyboard hotkeys: 4-0 snap the card-size slider to 7 evenly-spaced
  // densities (4 = biggest cards / fewest per row, 0 = smallest / most).
  // Ignored while typing in an input/textarea/contenteditable, when a
  // modifier key is held, or while a modal/popover is open.
  const SIZE_HOTKEYS: Record<string, number> = {
    "4": 100, "5": 84, "6": 68, "7": 52, "8": 36, "9": 18, "0": 0,
  };
  onMount(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (active !== null || showCategoryManager || showGenInfo || showCopyFormat || noteEditSlug !== null || showCompare || showInspector || showHelp) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) return;
      }
      const mapped = SIZE_HOTKEYS[e.key];
      if (mapped !== undefined) {
        cardSliderVal = mapped;
        e.preventDefault();
        return;
      }
      // Auto-focus search bar when typing a printable character
      if (e.key.length === 1 && searchInputEl) {
        searchInputEl.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  let searchInputEl = $state<HTMLInputElement | null>(null);

  function onSearchInput(value: string) {
    queryInput = value;
    currentPage = 1;
    cardAnimKey++;
  }

  function goToRandomPage() {
    goToPage(Math.floor(Math.random() * totalPages) + 1);
  }

  function submitPageJump() {
    const n = parseInt(pageJumpInput, 10);
    if (!isNaN(n)) goToPage(Math.max(1, Math.min(n, totalPages)));
    pageJumpInput = "";
  }

  async function openHit(slug: string, index = -1) {
    closePopovers();
    closeOtherModals("lightbox");
    // Open the modal immediately with data already in the search index,
    // so the image and tag are visible without waiting for the shard fetch.
    const hit = hitBySlug.get(slug) ?? allEntries.find(e => e.slug === slug);
    const resolvedIndex = index >= 0 ? index : visibleEntries.findIndex(e => e.slug === slug);
    const variant = hit ? effectiveVariant(hit) : 1;
    if (hit && store.manifest) {
      const imageId = withVariant(hit.imageId, variant);
      const imageUrl = hit.hasImage && hit.imageId
        ? `${store.manifest.imageBaseUrl}/${store.manifest.releasePrefix}/images/${imageId}.avif`
        : "";
      active = {
        tag: hit.tag,
        slug: hit.slug,
        imageId,
        imageUrl,
        objectKey: "",
        postCount: hit.postCount,
        belowThreshold: hit.belowThreshold,
        aliases: hit.aliases ?? [],
        hasImage: hit.hasImage,
      };
      activeIndex = resolvedIndex;
      recordHistory(hit.slug, "view");
    }
    // Fetch full entry (for aliases + the variant's full image) in background.
    store.openArtist(slug).then(() => {
      if (store.activeArtist && active?.slug === slug)
        active = resolveEntryVariant(store.activeArtist, variant);
    });
  }

  async function navigateTo(index: number) {
    const entries = visibleEntries;
    if (entries.length === 0) return;
    const clamped = Math.max(0, Math.min(entries.length - 1, index));
    await openHit(entries[clamped].slug, clamped);
  }

  function closeLightbox() {
    active = null;
    activeIndex = -1;
    store.closeArtist();
  }

  /** Whether the currently-open artist has a second preview to flip to. */
  const activeCanFlip = $derived.by(() => {
    const a = active;
    if (!a) return false;
    const hit = hitBySlug.get(a.slug);
    return !!hit && hasVariants(hit);
  });

  const activeStyleFacets = $derived.by(() => {
    if (!active || !styleIndex) return [];
    return entryFacetIds(styleIndex, active.slug)
      .map((id) => STYLE_FACET_MAP[id])
      .filter(Boolean);
  });

  const activeSimilarHits = $derived.by(() => {
    if (!active || !styleIndex) return [];
    const slugs = entrySimilarSlugs(styleIndex, active.slug);
    const out: Array<{ slug: string; tag: string; thumbUrl: string; postCount: number }> = [];
    for (const slug of slugs) {
      const hit = hitBySlug.get(slug);
      if (!hit) continue;
      out.push({
        slug: hit.slug,
        tag: hit.tag,
        thumbUrl: thumbUrl(hit),
        postCount: hit.postCount,
      });
    }
    return out;
  });

  /**
   * Flip the open artist's preview in the modal. Updates the per-card override
   * (so the grid card stays in sync) and swaps the displayed image using the
   * loaded shard entry's images[] when available, else the search hit.
   */
  function flipActiveVariant() {
    const a = active;
    if (!a) return;
    const hit = hitBySlug.get(a.slug);
    if (!hit || !hasVariants(hit) || !store.manifest) return;
    const nextV: 1 | 2 = effectiveVariant(hit) === 1 ? 2 : 1;
    setVariant(a.slug, nextV);
    if (store.activeArtist?.slug === a.slug && store.activeArtist.images?.length) {
      active = resolveEntryVariant(store.activeArtist, nextV);
    } else {
      const imageId = withVariant(hit.imageId, nextV);
      const imageUrl = hit.hasImage && hit.imageId
        ? `${store.manifest.imageBaseUrl}/${store.manifest.releasePrefix}/images/${imageId}.avif`
        : "";
      active = { ...a, imageId, imageUrl, hasImage: hit.hasImage };
    }
  }

  function thumbUrl(hit: ArtistSearchHit, variantOverride?: 1 | 2): string {
    if (!store.manifest || !hit.hasImage || !hit.imageId) return "";
    const imageId = withVariant(hit.imageId, variantOverride ?? effectiveVariant(hit));
    return `${store.manifest.imageBaseUrl}/${store.manifest.releasePrefix}/images/${imageId}.avif`;
  }

  function thumbUrlBySlug(slug: string): string {
    const hit = hitBySlug.get(slug);
    return hit ? thumbUrl(hit) : "";
  }

  function formatCount(n: number, belowThreshold = false): string {
    if (belowThreshold) return "≤50";
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
    return String(n);
  }

  function displayTag(tag: string): string {
    return tag.replace(/^@/, "").replace(/_/g, " ");
  }

  let copiedSlug = $state<string | null>(null);
  let copiedSlugTimer: number | null = null;

  async function copyTag(tag: string, slug: string) {
    try {
      await navigator.clipboard.writeText(formatCopiedTag(tag, copyFormat));
      recordHistory(slug, "copy");
      copiedSlug = slug;
      if (copiedSlugTimer !== null) window.clearTimeout(copiedSlugTimer);
      copiedSlugTimer = window.setTimeout(() => { copiedSlug = null; }, 1500);
    } catch {
      // Clipboard may be unavailable
    }
  }

  let scrollContainer = $state<HTMLDivElement | null>(null);
  let scrolled = $state(false);

  function scrollToTop() {
    scrollContainer?.scrollTo({ top: 0, behavior: "instant" });
    scrollContainer?.dispatchEvent(new Event("scroll"));
  }

  // Track scroll position to show/hide the mobile scroll-to-top button.
  $effect(() => {
    const el = scrollContainer;
    if (!el) return;
    const onScroll = () => { scrolled = el.scrollTop > 400; };
    el.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => el.removeEventListener("scroll", onScroll);
  });

  function goToPage(page: number) {
    currentPage = page;
    requestAnimationFrame(() => {
      scrollToTop();
    });
  }

  function setSort(field: SortField) {
    if (field === "uniqueness" && sortField !== "uniqueness") {
      rotateUniqueness();
      return;
    }
    sortField = field;
    cardAnimKey++;
    currentPage = 1;
    requestAnimationFrame(() => {
      scrollToTop();
    });
  }

  function setDir(dir: SortDir) {
    sortDir = dir;
    cardAnimKey++;
    currentPage = 1;
    requestAnimationFrame(() => {
      scrollToTop();
    });
  }

  function setPostCountFilter(filter: PostCountFilter) {
    postCountFilter = filter;
    cardAnimKey++;
    currentPage = 1;
    requestAnimationFrame(() => {
      scrollToTop();
    });
  }

  function setPageSize(size: PageSize) {
    const firstIndex = (safePage - 1) * pageSize;
    pageSize = size;
    currentPage = Math.max(1, Math.floor(firstIndex / size) + 1);
    requestAnimationFrame(() => {
      scrollContainer?.dispatchEvent(new Event("scroll"));
    });
  }

  const parsedQuery = $derived(parseSearchQuery(queryInput));

  const filteredResult = $derived.by(() => {
    const aliasMap = new Map<string, string>();
    let entries: ArtistSearchHit[];

    const preserveOrder = Boolean(similarSourceSlug && styleIndex) || showRecentOnly;

    if (similarSourceSlug && styleIndex) {
      const orderedSlugs = [similarSourceSlug, ...entrySimilarSlugs(styleIndex, similarSourceSlug)];
      entries = orderedSlugs
        .map((s) => hitBySlug.get(s))
        .filter((h): h is ArtistSearchHit => Boolean(h));
    } else if (sharedPackSlugs) {
      entries = sharedPackSlugs
        .map((s) => hitBySlug.get(s))
        .filter((h): h is ArtistSearchHit => Boolean(h));
    } else if (showRecentOnly) {
      entries = historyList
        .map((h) => hitBySlug.get(h.slug))
        .filter((h): h is ArtistSearchHit => Boolean(h));
    } else if (activeCategoryId) {
      const catSlugs = new Set(categories.find((c) => c.id === activeCategoryId)?.slugs ?? []);
      entries = allEntries.filter((e) => catSlugs.has(e.slug));
    } else if (showFavouritesOnly) {
      entries = allEntries.filter((e) => favourites.has(e.slug));
    } else {
      entries = allEntries;
    }

    if (!preserveOrder) {
      if (sortField === "uniqueness") {
        const jitter = uniquenessJitter;
        const indexMap = new Map<string, number>();
        allEntries.forEach((e, i) => indexMap.set(e.slug, i));
        entries = [...entries]
          .map((e) => {
            const idx = indexMap.get(e.slug) ?? 0;
            return { e, score: baseUniqueness(e) * (jitter[idx] ?? 1) };
          })
          .sort((a, b) => b.score - a.score)
          .map((x) => x.e);
      } else {
        const dir = sortDir === "asc" ? 1 : -1;
        entries = [...entries].sort((a, b) =>
          sortField === "name"
            ? a.slug.localeCompare(b.slug) * dir
            : (sortablePostCount(a) - sortablePostCount(b)) * dir ||
              Number(a.belowThreshold) - Number(b.belowThreshold),
        );
      }
    }

    if (!similarSourceSlug && !sharedPackSlugs && !showRecentOnly) {
      entries = entries.filter(passesPostCountFilter);
    }

    if (selectedFacets.length > 0 && styleIndex) {
      const idx = styleIndex;
      entries = entries.filter((e) => {
        const itemFacets = entryFacetIds(idx, e.slug);
        return selectedFacets.every((f) => itemFacets.includes(f));
      });
    }

    if (parsedQuery.includeClauses.length > 0 || parsedQuery.excludes.length > 0) {
      const matchedEntries: Array<{ hit: ArtistSearchHit; exactRank: number }> = [];
      for (const e of entries) {
        const res = matchesSearchQuery(e, parsedQuery, notes[e.slug]);
        if (!res.matched) continue;
        if (res.matchedAlias) aliasMap.set(e.slug, res.matchedAlias);
        matchedEntries.push({ hit: e, exactRank: res.exactRank });
      }
      if (parsedQuery.isMultiClause) {
        matchedEntries.sort((a, b) => b.exactRank - a.exactRank);
      }
      entries = matchedEntries.map((m) => m.hit);
    }

    return { entries, matchedAliasBySlug: aliasMap };
  });

  const sortedEntries = $derived(filteredResult.entries);
  const matchedAliasBySlug = $derived(filteredResult.matchedAliasBySlug);

  const totalPages = $derived(Math.max(1, Math.ceil(sortedEntries.length / pageSize)));
  const safePage = $derived(Math.min(currentPage, totalPages));
  const pageEntries = $derived(
    sortedEntries.slice((safePage - 1) * pageSize, safePage * pageSize),
  );
  const visibleEntries = $derived(
    infiniteScroll ? sortedEntries.slice(0, infiniteCount) : pageEntries
  );

  // ---------------------------------------------------------------------------
  // Image preload cache: keep a sliding window of ±4 pages in memory
  // ---------------------------------------------------------------------------
  const _preloadCache = new Map<string, HTMLImageElement>();

  const _currentYear = new Date().getFullYear();
  const copyrightYear = _currentYear > 2026 ? `2026\u2013${_currentYear}` : '2026';

  const _preloadUrls = $derived.by(() => {
    if (!store.manifest) return [] as string[];
    const { imageBaseUrl, releasePrefix } = store.manifest;
    const urls: string[] = [];
    if (infiniteScroll) {
      // Preload visible entries + one batch ahead so images are in cache before they scroll in
      const lookahead = Math.min(infiniteCount + pageSize, sortedEntries.length);
      for (let i = 0; i < lookahead; i++) {
        const hit = sortedEntries[i];
        if (hit?.hasImage && hit.imageId)
          urls.push(`${imageBaseUrl}/${releasePrefix}/images/${withVariant(hit.imageId, effectiveVariant(hit))}.avif`);
      }
    } else {
      const start = Math.max(1, safePage - 4);
      const end = Math.min(totalPages, safePage + 1);
      for (let p = start; p <= end; p++) {
        for (const hit of sortedEntries.slice((p - 1) * pageSize, p * pageSize)) {
          if (hit.hasImage && hit.imageId)
            urls.push(`${imageBaseUrl}/${releasePrefix}/images/${withVariant(hit.imageId, effectiveVariant(hit))}.avif`);
        }
      }
    }
    return urls;
  });

  $effect(() => {
    const urlSet = new Set(_preloadUrls);
    for (const url of urlSet) {
      if (!_preloadCache.has(url)) {
        const img = new Image();
        img.src = url;
        _preloadCache.set(url, img);
      }
    }
    for (const url of _preloadCache.keys()) {
      if (!urlSet.has(url)) _preloadCache.delete(url);
    }
  });

  let showGenInfo = $state(false);

  $effect(() => {
    if (!showCategoryManager && !showGenInfo && !catMenuSlug && !noteEditSlug) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (noteEditSlug) {
        noteEditSlug = null;
        return;
      }
      if (catMenuSlug) {
        catMenuSlug = null;
        return;
      }
      if (showCategoryManager) {
        showCategoryManager = false;
        editingColorId = null;
        return;
      }
      if (showGenInfo) {
        showGenInfo = false;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Reset infinite scroll position when the entry list changes (sort/filter/search)
  $effect(() => {
    sortedEntries;
    infiniteCount = pageSize;
  });

  // IntersectionObserver: loads next page worth of cards as user nears the bottom
  $effect(() => {
    const el = sentinelEl;
    if (!el) return;
    const obs = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && infiniteCount < sortedEntries.length) {
        infiniteCount = Math.min(infiniteCount + pageSize, sortedEntries.length);
      }
    }, { rootMargin: "400px" });
    obs.observe(el);
    return () => obs.disconnect();
  });

  $effect(() => {
    localStorage.setItem("theme", theme);
    localStorage.setItem("cardSliderVal", String(cardSliderVal));
    localStorage.setItem("cardStyle", cardStyle);
    localStorage.setItem("infiniteScroll", String(infiniteScroll));
    const isLight = theme === "light" || (theme === "auto" && !systemDark);
    document.documentElement.classList.toggle("light", isLight);
  });

  /** Cycle the theme preference: auto → light → dark → auto. */
  function cycleTheme() {
    theme = theme === "auto" ? "light" : theme === "light" ? "dark" : "auto";
  }
</script>

<svelte:window
  ondragenter={handleGlobalDragEnter}
  ondragover={handleGlobalDragOver}
  ondragleave={handleGlobalDragLeave}
  ondrop={handleGlobalDrop}
/>
<svelte:document onclick={closePopovers} />

<!-- ===== Reusable icon + control snippets (MooshieUI rail / toolbar) ===== -->
{#snippet icGrid()}
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
{/snippet}
{#snippet icHeart()}
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
{/snippet}
{#snippet icClock()}
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
{/snippet}
{#snippet icLayers()}
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>
{/snippet}
{#snippet icMix()}
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><circle cx="9" cy="6" r="2" fill="currentColor"/><line x1="4" y1="12" x2="20" y2="12"/><circle cx="15" cy="12" r="2" fill="currentColor"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="10" cy="18" r="2" fill="currentColor"/></svg>
{/snippet}
{#snippet icFormat()}
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>
{/snippet}
{#snippet icScan()}
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2"/><circle cx="11" cy="11" r="3"/><path d="m13.5 13.5 3 3"/></svg>
{/snippet}
{#snippet icCompare()}
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="7" height="16" rx="1.5"/><rect x="14" y="4" width="7" height="16" rx="1.5"/></svg>
{/snippet}
{#snippet icHelp()}
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/></svg>
{/snippet}
{#snippet icInfo()}
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
{/snippet}
{#snippet icGithub()}
  <svg viewBox="0 0 16 16" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
{/snippet}
{#snippet themeIcon()}
  {#if theme === 'light'}
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
  {:else if theme === 'dark'}
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
  {:else}
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>
  {/if}
{/snippet}

{#snippet railButton(icon: import('svelte').Snippet, label: string, isActive: boolean, onClick: (e: MouseEvent) => void, badge: number | undefined)}
  <div class="relative">
    <button
      type="button"
      onclick={onClick}
      aria-label={label}
      title={label}
      class="flex h-8 w-8 md:h-9 md:w-9 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200"
      style={isActive ? "background: var(--rail-active-bg); color: var(--rail-active-fg);" : ""}
    >{@render icon()}</button>
    {#if badge}
      <span class="pointer-events-none absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent-500 px-1 font-mono text-[9px] font-bold text-[var(--accent-foreground)] tabular-nums">{badge}</span>
    {/if}
  </div>
{/snippet}
{#snippet segBtn(label: string, isActive: boolean, onClick: () => void, titleText?: string)}
  <button
    type="button"
    title={titleText}
    onclick={onClick}
    class="rounded px-2 py-0.5 text-xs font-medium transition-colors {isActive ? 'bg-accent-500 text-[var(--accent-foreground)]' : 'text-neutral-400 hover:text-neutral-200'}"
  >{label}</button>
{/snippet}

<div class="relative flex h-full w-full overflow-hidden bg-neutral-950 text-neutral-100">
  <!-- Left icon rail (desktop; collapses to the header top bar on mobile) -->
  <nav class="hidden flex-none flex-col items-center gap-1 overflow-y-auto border-r border-neutral-700 bg-neutral-900 py-3 md:flex" style="width: var(--rail-width)" aria-label="Primary">
    <img src="/logo.svg" alt="MooshieUI" width="28" height="28" class="mb-1 h-7 w-7 rounded-md" />
    <div class="mb-1 h-px w-6 bg-neutral-700"></div>
    {@render railButton(icGrid, "All styles", !showFavouritesOnly && !activeCategoryId && !showRecentOnly && !similarSourceSlug && !sharedPackSlugs, selectAllScope, undefined)}
    {@render railButton(icHeart, "Favourites", showFavouritesOnly, toggleFavouritesScope, undefined)}
    {@render railButton(icClock, "Recent history", showRecentOnly, toggleRecentScope, undefined)}
    {@render railButton(icLayers, "Categories", showCategoryManager, () => { closeAllOverlays(); showCategoryManager = true; }, undefined)}
    {@render railButton(icMix, "Style Mixer", mixerOpen || mixerItems.length > 0, toggleMixerDrawer, mixerItems.length || undefined)}
    {@render railButton(icScan, "Inspect prompt or image", showInspector, () => { closeAllOverlays(); inspectorDropFile = null; showInspector = true; }, undefined)}
    {@render railButton(icCompare, "Compare styles", showCompare || compareSlugs.length > 0, openCompareModal, compareSlugs.length || undefined)}
    <div class="flex-1"></div>
    {@render railButton(icFormat, "Copy format", showCopyFormat, (e) => openCopyFormatMenu(e, "right"), undefined)}
    {@render railButton(themeIcon, `Theme: ${theme}`, false, cycleTheme, undefined)}
    {@render railButton(icHelp, "Shortcuts & What's New", showHelp, () => { closeAllOverlays(); showHelp = true; }, undefined)}
    {@render railButton(icInfo, "Generation parameters", showGenInfo, () => { closeAllOverlays(); showGenInfo = true; }, undefined)}
    <a href="https://github.com/Mooshieblob1" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub" class="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200">{@render icGithub()}</a>
  </nav>

  <!-- Main column -->
  <div class="relative flex min-w-0 flex-1 flex-col overflow-hidden">
    <header class="relative flex-none border-b border-neutral-700 bg-neutral-900 px-4 py-3">
      <!-- Mobile top bar (rail collapses here) -->
      <div class="mb-2.5 flex flex-wrap items-center gap-0.5 md:hidden">
        <img src="/logo.svg" alt="MooshieUI" width="28" height="28" class="h-7 w-7 shrink-0 rounded-md" />
        {@render railButton(icGrid, "All styles", !showFavouritesOnly && !activeCategoryId && !showRecentOnly && !similarSourceSlug && !sharedPackSlugs, selectAllScope, undefined)}
        {@render railButton(icHeart, "Favourites", showFavouritesOnly, toggleFavouritesScope, undefined)}
        {@render railButton(icClock, "Recent history", showRecentOnly, toggleRecentScope, undefined)}
        {@render railButton(icLayers, "Categories", showCategoryManager, () => { closeAllOverlays(); showCategoryManager = true; }, undefined)}
        {@render railButton(icMix, "Style Mixer", mixerOpen || mixerItems.length > 0, toggleMixerDrawer, mixerItems.length || undefined)}
        {@render railButton(icScan, "Inspect prompt or image", showInspector, () => { closeAllOverlays(); inspectorDropFile = null; showInspector = true; }, undefined)}
        {@render railButton(icCompare, "Compare styles", showCompare || compareSlugs.length > 0, openCompareModal, compareSlugs.length || undefined)}
        <div class="flex-1"></div>
        {@render railButton(icFormat, "Copy format", showCopyFormat, (e) => openCopyFormatMenu(e, "below"), undefined)}
        {@render railButton(themeIcon, `Theme: ${theme}`, false, cycleTheme, undefined)}
        {@render railButton(icHelp, "Shortcuts & What's New", showHelp, () => { closeAllOverlays(); showHelp = true; }, undefined)}
        {@render railButton(icInfo, "Generation parameters", showGenInfo, () => { closeAllOverlays(); showGenInfo = true; }, undefined)}
        <a href="https://github.com/Mooshieblob1" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub" class="flex h-8 w-8 md:h-9 md:w-9 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200">{@render icGithub()}</a>
      </div>

      <!-- Row 1: identity, search, copy format, MooshieUI -->
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div class="min-w-0 max-w-full md:shrink-0">
          <h1 class="text-lg font-semibold tracking-tight text-neutral-50">Anima Style Gallery</h1>
          <p class="mt-0.5 flex min-h-[1.25rem] flex-wrap items-center gap-x-1.5 text-xs text-neutral-400">
            {#if store.manifest}
              <span class="tabular-nums">{uniqueArtistCount.toLocaleString()} artists</span>
              <span class="text-neutral-600">·</span>
              <span>Anima 1.0</span>
              <span class="text-neutral-600">·</span>
              <span>{store.manifest.releasePrefix}</span>
            {:else if store.manifestError}
              <span class="text-danger-text">Failed to load: {store.manifestError}</span>
            {:else}
              <Skeleton class="inline-block h-3.5 w-48 align-middle" />
            {/if}
          </p>
        </div>

        <!-- Search -->
        <div class="w-full md:w-auto md:max-w-md md:min-w-[14rem] md:flex-1">
          <div class="relative">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500"><path d="M11.74 10.68a6 6 0 1 0-1.06 1.06l3.04 3.04a.75.75 0 1 0 1.06-1.06l-3.04-3.04ZM7 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Z"/></svg>
            <input
              bind:this={searchInputEl}
              type="text"
              placeholder="Search artist, alias, or comma list (-exclude)"
              value={queryInput}
              oninput={(e) => onSearchInput(e.currentTarget.value)}
              class="w-full rounded-lg border border-neutral-700 bg-neutral-800 py-2 pl-9 {queryInput ? 'pr-8' : 'pr-3'} text-sm text-neutral-100 placeholder-neutral-500 transition-colors focus:border-accent-500 focus:outline-none"
            />
            {#if queryInput}
              <button
                type="button"
                onclick={() => onSearchInput("")}
                aria-label="Clear search"
                title="Clear search"
                class="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1 text-xs text-neutral-400 transition-colors hover:text-neutral-100"
              >✕</button>
            {/if}
            {#if queryInput.trim() && sortedEntries.length === 0 && !allLoading}
              <span class="pointer-events-none absolute right-8 top-1/2 -translate-y-1/2 text-xs text-neutral-500">No results</span>
            {/if}
          </div>
        </div>

        <!-- Copy format trigger -->
        <button
          type="button"
          onclick={(e) => openCopyFormatMenu(e, "below")}
          title="Copy tag format"
          class="flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors {showCopyFormat
            ? 'border-accent-500 bg-[var(--rail-active-bg)] text-neutral-50'
            : 'border-neutral-700 bg-neutral-800 text-neutral-300 hover:border-accent-500 hover:text-neutral-50'}"
        >
          <span class="text-neutral-400">Copy:</span>
          <span class="font-mono font-medium text-[var(--accent-ink)]">{shortCopyFormatLabel(copyFormat)}</span>
        </button>

        <!-- MooshieUI link -->
        <a
          href="https://mooshieui.com"
          target="_blank"
          rel="noopener noreferrer"
          class="flex shrink-0 items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-800 px-2.5 py-1.5 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:border-accent-500 hover:text-neutral-50"
        >
          MooshieUI ↗
        </a>
      </div>

    <!-- Row 2: scope tabs / Row 3: toolbar -->
    {#if store.manifest}
      <div class="mt-3 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onclick={selectAllScope}
          class="flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors {!showFavouritesOnly && !activeCategoryId && !showRecentOnly && !similarSourceSlug && !sharedPackSlugs ? 'border-accent-500 bg-[var(--rail-active-bg)] text-neutral-50' : 'border-neutral-700 text-neutral-400 hover:text-neutral-200'}"
        >All</button>
        <button
          type="button"
          onclick={toggleFavouritesScope}
          class="flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors {showFavouritesOnly ? 'border-accent-500 bg-[var(--rail-active-bg)] text-neutral-50' : 'border-neutral-700 text-neutral-400 hover:text-neutral-200'}"
        >
          <span>Favourites</span>
          {#if favourites.size > 0}<span class="text-neutral-400 tabular-nums">{favourites.size}</span>{/if}
        </button>
        <button
          type="button"
          onclick={toggleRecentScope}
          class="flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors {showRecentOnly ? 'border-accent-500 bg-[var(--rail-active-bg)] text-neutral-50' : 'border-neutral-700 text-neutral-400 hover:text-neutral-200'}"
        >
          <span>Recent</span>
          {#if historyList.length > 0}<span class="text-neutral-400 tabular-nums">{historyList.length}</span>{/if}
        </button>
        {#if showRecentOnly && historyList.length > 0}
          <button
            type="button"
            onclick={() => { historyList = []; }}
            class="rounded-md border border-neutral-700 px-2 py-1 text-xs text-neutral-400 transition-colors hover:border-red-500 hover:text-red-400"
          >Clear recent</button>
        {/if}
        {#each categories as cat (cat.id)}
          <button
            type="button"
            onclick={() => selectCategoryScope(cat.id)}
            style="{activeCategoryId === cat.id ? `border-color: ${cat.color}; background-color: ${cat.color}22;` : ''}"
            class="flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors {activeCategoryId === cat.id ? 'text-neutral-50' : 'border-neutral-700 text-neutral-400 hover:text-neutral-200'}"
          >
            <span class="inline-block h-2 w-2 shrink-0 rounded-full" style="background-color: {cat.color};"></span>
            <span>{cat.name}</span>
            {#if cat.slugs.length > 0}<span class="text-neutral-400 tabular-nums">{cat.slugs.length}</span>{/if}
          </button>
        {/each}
        <button
          type="button"
          onclick={() => { closeAllOverlays(); showCategoryManager = true; }}
          class="flex items-center gap-1 rounded-md border border-dashed border-neutral-600 px-2.5 py-1 text-xs text-neutral-500 transition-colors hover:border-neutral-500 hover:text-neutral-300"
          title="Manage categories"
        >+ Manage</button>

        {#if similarSourceSlug}
          <span class="flex items-center gap-1.5 rounded-md border border-accent-500 bg-[var(--rail-active-bg)] px-2.5 py-1 text-xs text-neutral-50">
            <span>Similar to {displayTag(hitBySlug.get(similarSourceSlug)?.tag ?? similarSourceSlug)}</span>
            <button
              type="button"
              onclick={() => { similarSourceSlug = null; currentPage = 1; }}
              aria-label="Exit similar styles view"
              class="text-neutral-300 transition-colors hover:text-white"
            >✕</button>
          </span>
        {/if}

        {#if sharedPackSlugs}
          <span class="flex flex-wrap items-center gap-1.5 rounded-md border border-accent-500 bg-[var(--rail-active-bg)] px-2.5 py-1 text-xs text-neutral-50">
            <span class="tabular-nums">Shared pack ({sharedPackSlugs.length})</span>
            <button
              type="button"
              onclick={saveSharedPackToFavourites}
              class="rounded bg-neutral-900/70 px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-ink)] transition-colors hover:bg-neutral-900"
            >Save all</button>
            <button
              type="button"
              onclick={addSharedPackToMixer}
              class="rounded bg-neutral-900/70 px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-ink)] transition-colors hover:bg-neutral-900"
            >+ Mix all</button>
            <button
              type="button"
              onclick={() => { sharedPackSlugs = null; currentPage = 1; }}
              aria-label="Dismiss shared pack"
              class="text-neutral-300 transition-colors hover:text-white"
            >✕</button>
          </span>
        {/if}

        {#if compareSlugs.length > 0}
          <span class="flex items-center gap-1.5 rounded-md border border-accent-500 bg-[var(--rail-active-bg)] px-2.5 py-1 text-xs text-neutral-50">
            <button
              type="button"
              onclick={openCompareModal}
              class="font-medium text-[var(--accent-ink)] tabular-nums transition-colors hover:underline"
            >
              Compare ({compareSlugs.length}/4)
            </button>
            <button
              type="button"
              onclick={() => { compareSlugs = []; showCompare = false; }}
              aria-label="Clear compare pins"
              class="text-neutral-300 transition-colors hover:text-white"
            >✕</button>
          </span>
        {/if}

        {#if parsedQuery.isMultiClause || parsedQuery.excludes.length > 0}
          <div class="ml-auto flex flex-wrap items-center gap-2 text-xs text-neutral-400">
            <span class="tabular-nums">
              {#if parsedQuery.includeClauses.length > 0}
                {parsedQuery.includeClauses.length} {parsedQuery.includeClauses.length === 1 ? "term" : "terms"}
              {/if}
              {#if parsedQuery.includeClauses.length > 0 && parsedQuery.excludes.length > 0}
                ·
              {/if}
              {#if parsedQuery.excludes.length > 0}
                {parsedQuery.excludes.length} excluded
              {/if}
            </span>
            {#if sortedEntries.length > 0 && sortedEntries.length <= 8}
              <button
                type="button"
                onclick={addResultsToMixer}
                class="rounded-md border border-accent-500/60 bg-[var(--rail-active-bg)] px-2 py-0.5 text-xs font-medium text-[var(--accent-ink)] tabular-nums transition-colors hover:bg-accent-500 hover:text-[var(--accent-foreground)]"
              >
                + Add {sortedEntries.length} to Mix
              </button>
            {/if}
          </div>
        {/if}
      </div>

      <div class="mt-2.5 flex flex-wrap items-center gap-2">
        <!-- Sort -->
        <div class="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-900 px-1.5 py-1">
          <span class="px-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Sort</span>
          {@render segBtn('Posts', sortField === 'postCount', () => setSort('postCount'))}
          {@render segBtn('Name', sortField === 'name', () => setSort('name'))}
          {@render segBtn('Trending', sortField === 'uniqueness', () => setSort('uniqueness'))}
          <InfoTip text="Trending uses a log-normal popularity curve with random jitter to surface mid-size styles." />
          <div class="mx-0.5 h-3.5 w-px bg-neutral-700"></div>
          <div class="flex min-w-[5.25rem] items-center justify-center gap-0.5">
            {#if sortField === 'uniqueness'}
              <button type="button" onclick={rotateUniqueness} title="Shuffle trending order" class="rounded px-2 py-0.5 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:text-accent-400">Rotate</button>
            {:else if sortField === 'postCount'}
              {@render segBtn('Max', sortDir === 'desc', () => setDir('desc'), 'Maximum post count first')}
              {@render segBtn('Min', sortDir === 'asc', () => setDir('asc'), 'Minimum post count first')}
            {:else}
              {@render segBtn('Z-A', sortDir === 'desc', () => setDir('desc'), 'Z to A')}
              {@render segBtn('A-Z', sortDir === 'asc', () => setDir('asc'), 'A to Z')}
            {/if}
          </div>
        </div>

        <!-- Posts filter -->
        <div class="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-900 px-1.5 py-1">
          <span class="px-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Posts</span>
          {@render segBtn('>50', postCountFilter === 'over50', () => setPostCountFilter('over50'), 'Show artists with more than 50 posts')}
          {@render segBtn('All', postCountFilter === 'all', () => setPostCountFilter('all'), 'Include capped ≤50 artists')}
        </div>

        <!-- View (card style + size) -->
        <div class="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-900 px-1.5 py-1">
          <span class="px-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">View</span>
          {@render segBtn('Gallery', cardStyle === 'gallery', () => { cardStyle = 'gallery'; cardAnimKey++; })}
          {@render segBtn('Index', cardStyle === 'index', () => { cardStyle = 'index'; cardAnimKey++; })}
          <input type="range" min="0" max="100" step="1" bind:value={cardSliderVal} class="ml-1 w-24 accent-[var(--accent-500)]" aria-label="Card size" />
          <InfoTip text="Use keys 4 to 0 to snap card size." />
        </div>

        <!-- Per page -->
        {#if !infiniteScroll}
          <div class="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-900 px-1.5 py-1">
            <span class="px-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Per page</span>
            {#each PAGE_SIZES as size}
              {@render segBtn(String(size), pageSize === size, () => setPageSize(size))}
            {/each}
          </div>
        {/if}

        <!-- Infinite scroll -->
        <label class="flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors {infiniteScroll ? 'border-accent-500 text-[var(--accent-ink)]' : 'border-neutral-700 bg-neutral-900 text-neutral-400 hover:text-neutral-200'}">
          <input type="checkbox" bind:checked={infiniteScroll} onclick={() => { currentPage = 1; infiniteCount = pageSize; }} class="accent-[var(--accent-500)]" />
          Infinite scroll
        </label>

        <!-- Default preview image -->
        <div class="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-900 px-1.5 py-1" title="Default preview image">
          <span class="px-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Image</span>
          {@render segBtn('1', globalVariant === 1, () => setGlobalVariant(1))}
          {@render segBtn('2', globalVariant === 2, () => setGlobalVariant(2))}
        </div>

        <!-- Style Facets toggle -->
        {#if styleIndex}
          <button
            type="button"
            onclick={() => (showStyleBar = !showStyleBar)}
            class="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors {showStyleBar || selectedFacets.length > 0
              ? 'border-accent-500 bg-[var(--rail-active-bg)] text-[var(--accent-ink)]'
              : 'border-neutral-700 bg-neutral-900 text-neutral-400 hover:text-neutral-200'}"
          >
            <span>Style</span>
            {#if selectedFacets.length > 0}
              <span class="text-xs text-[var(--accent-ink)] tabular-nums">· {selectedFacets.length}</span>
            {/if}
          </button>
        {/if}
      </div>

      <!-- Collapsible Style Facet Bar -->
      {#if styleIndex && showStyleBar}
        <div class="mt-2 flex flex-wrap items-center gap-1.5 border-t border-neutral-800 pt-2">
          {#each STYLE_FACETS as facet (facet.id)}
            {@const activeFacet = selectedFacets.includes(facet.id)}
            <button
              type="button"
              onclick={() => toggleFacet(facet.id)}
              title={facet.description}
              class="rounded-md border px-2.5 py-0.5 text-xs transition-colors {activeFacet
                ? 'border-accent-500 bg-accent-500 font-medium text-[var(--accent-foreground)]'
                : 'border-neutral-700 bg-neutral-800 text-neutral-300 hover:border-accent-500 hover:text-[var(--accent-ink)]'}"
            >
              {facet.label}
            </button>
          {/each}
          {#if selectedFacets.length > 0}
            <button
              type="button"
              onclick={() => { selectedFacets = []; currentPage = 1; }}
              class="rounded-md border border-neutral-700 px-2 py-0.5 text-xs text-neutral-400 transition-colors hover:border-red-500 hover:text-red-400"
            >Clear</button>
          {/if}
          <span class="ml-auto flex items-center gap-1 text-[11px] text-neutral-500 tabular-nums">
            <span>{styleIndex.indexedCount.toLocaleString()} indexed</span>
            <InfoTip text="Visual style facets cover the top indexed artists. Combine facets to narrow results." />
          </span>
        </div>
      {/if}
    {/if}
  </header>

  <div class="flex-1 overflow-y-auto overflow-x-hidden" bind:this={scrollContainer}>
    {#if allError}
      <div class="p-8 text-center text-sm text-red-400">
        Failed to load artists: {allError}
      </div>
    {:else if allLoading}
      <div class="grid gap-3 p-4" style="grid-template-columns: repeat(auto-fill, minmax({cardMinWidth}px, 1fr))">
        {#each Array.from({ length: 24 }) as _, idx (idx)}
          <div class="overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900">
            <Skeleton class="aspect-3/4 w-full rounded-none" />
            {#if cardStyle === "index"}
              <div class="flex items-center justify-between gap-2 px-2 py-2">
                <Skeleton class="h-3.5 w-24" />
                <Skeleton class="h-3 w-8" />
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {:else}
      {#if totalPages > 1 && !infiniteScroll}
        <div class="flex flex-wrap items-center justify-center gap-2 border-b border-neutral-800/60 px-4 py-2">
          <button
            type="button"
            class="rounded-md border border-neutral-700 bg-neutral-800 px-3 py-1 text-sm text-neutral-300 transition-colors hover:border-accent-500 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={safePage <= 1}
            onclick={() => goToPage(safePage - 1)}
          >
            ← Prev
          </button>
          <span class="text-sm text-neutral-400 tabular-nums">
            Page {safePage} of {totalPages}
            <span class="text-neutral-600">·</span>
            {sortedEntries.length.toLocaleString()} artists
          </span>
          <button
            type="button"
            class="rounded-md border border-neutral-700 bg-neutral-800 px-3 py-1 text-sm text-neutral-300 transition-colors hover:border-accent-500 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={safePage >= totalPages}
            onclick={() => goToPage(safePage + 1)}
          >
            Next →
          </button>
          <button
            type="button"
            class="rounded-md border border-neutral-700 bg-neutral-800 px-3 py-1 text-sm text-neutral-300 transition-colors hover:border-accent-500"
            onclick={goToRandomPage}
            title="Go to a random page"
          >
            Random
          </button>
          <form onsubmit={(e) => { e.preventDefault(); submitPageJump(); }} class="flex items-center gap-1">
            <input
              type="number"
              min="1"
              max={totalPages}
              placeholder="page #"
              bind:value={pageJumpInput}
              class="w-16 rounded-md border border-neutral-700 bg-neutral-800 px-2 py-1 text-center text-sm text-neutral-100 placeholder-neutral-600 tabular-nums focus:border-accent-500 focus:outline-none"
            />
            <button type="submit" class="rounded-md border border-neutral-700 bg-neutral-800 px-2 py-1 text-sm text-neutral-300 transition-colors hover:border-accent-500">Go</button>
          </form>
        </div>
      {/if}
      {#if sortedEntries.length === 0}
        <div class="px-4 py-16 text-center text-sm text-neutral-500">
          {#if showRecentOnly && historyList.length === 0}
            No recent artists yet.
          {:else if showFavouritesOnly && favourites.size === 0}
            No favourites yet.
          {:else}
            No matching artists.
          {/if}
        </div>
      {:else}
      {#key cardAnimKey}
      <div class="grid gap-3 p-4" style="grid-template-columns: repeat(auto-fill, minmax({cardMinWidth}px, 1fr))">
        {#each visibleEntries as hit, i (hit.slug)}
          {@const url = thumbUrl(hit)}
          {@const rank = (safePage - 1) * pageSize + i + 1}
          {@const border = cardBorderInfo(hit.slug)}
          {@const catDots = slugCategories(hit.slug)}
          {@const matchedAlias = matchedAliasBySlug.get(hit.slug)}
          {@const inMix = mixerSlugs.has(hit.slug)}
          {@const inCmp = compareSlugSet.has(hit.slug)}
          <div
            role="button"
            tabindex="0"
            style="{border.style}{cardAnimKey > 0 ? `animation-delay: ${Math.min(i * 30, 450)}ms` : ''}"
            class="{cardAnimKey > 0 ? 'card-slide ' : ''}group flex flex-col items-stretch overflow-hidden rounded-lg border bg-neutral-900 text-left transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 {border.cls}"
            onclick={() => openHit(hit.slug, i)}
            onkeydown={(e) => {
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                openHit(hit.slug, i);
              }
            }}
            oncontextmenu={(e) => { e.preventDefault(); void copyTag(hit.tag, hit.slug); }}
            title="{hit.tag} · Right-click to copy"
          >
            <div class="relative aspect-3/4 w-full bg-neutral-800 perspective-[600px]">
              {#if url}
                <img
                  src={url}
                  alt={hit.tag}
                  width="720"
                  height="926"
                  loading="lazy"
                  decoding="async"
                  use:flipOnVariantChange={effectiveVariant(hit)}
                  class="h-full w-full object-cover backface-hidden"
                />
              {:else}
                <div class="flex h-full w-full items-center justify-center text-xs text-neutral-500">
                  No preview
                </div>
              {/if}
              {#if sortField === 'uniqueness' && !similarSourceSlug && !showRecentOnly}
                <div class="absolute left-1 top-1 rounded bg-accent-500 px-1 py-0.5 font-mono text-[10px] font-bold leading-none text-[var(--accent-foreground)] tabular-nums">
                  #{rank}
                </div>
              {/if}

              <!-- Action overlay stack -->
              <div class="absolute right-1 top-1 flex flex-col items-end gap-1">
                <button
                  type="button"
                  onclick={(e) => toggleFavourite(hit.slug, e)}
                  class="flex h-6 w-6 items-center justify-center rounded-full bg-[rgba(10,10,10,0.66)] text-sm leading-none backdrop-blur-[2px] transition-colors hover:bg-[rgba(10,10,10,0.92)] {favourites.has(hit.slug) ? 'text-accent-500' : 'text-[var(--neutral-300)] hover:text-accent-400'}"
                  aria-label="{favourites.has(hit.slug) ? 'Unfavourite' : 'Favourite'} {hit.tag}"
                  title="{favourites.has(hit.slug) ? 'Unfavourite' : 'Favourite'}"
                >{favourites.has(hit.slug) ? '♥' : '♡'}</button>
                <button
                  type="button"
                  onclick={(e) => toggleMixerHit(hit, e)}
                  class="flex h-6 w-6 items-center justify-center rounded-full bg-[rgba(10,10,10,0.66)] text-xs font-bold leading-none backdrop-blur-[2px] transition-all hover:bg-[rgba(10,10,10,0.92)] {inMix ? 'opacity-100 text-accent-400 ring-1 ring-accent-500/60' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-[var(--neutral-300)] hover:text-accent-400'}"
                  aria-label="{inMix ? 'Remove from Style Mixer' : 'Add to Style Mixer'}: {hit.tag}"
                  title="{inMix ? 'Remove from Style Mixer' : 'Add to Style Mixer'}"
                >{inMix ? '✓' : '+'}</button>
                {#if hasVariants(hit)}
                  <button
                    type="button"
                    onclick={(e) => toggleCardVariant(hit, e)}
                    class="flex h-6 items-center gap-0.5 rounded-full bg-[rgba(10,10,10,0.66)] px-1.5 text-[10px] font-semibold leading-none tabular-nums backdrop-blur-[2px] transition-colors hover:bg-[rgba(10,10,10,0.92)] {variantOverrides[hit.slug] ? 'text-accent-400 ring-1 ring-accent-500/60' : 'text-[var(--neutral-300)]'}"
                    aria-label="Switch preview image for {hit.tag}"
                    title="Image {effectiveVariant(hit)} (click to flip)"
                  >
                    <svg viewBox="0 0 16 16" width="9" height="9" fill="currentColor" aria-hidden="true"><path d="M4 4h7V2l3 3-3 3V6H4V4zm8 8H5v2l-3-3 3-3v2h7v2z"/></svg>
                    {effectiveVariant(hit)}
                  </button>
                {/if}
                <OverflowMenu
                  items={cardMenuItems(hit)}
                  label="Actions for {displayTag(hit.tag)}"
                  buttonClass="flex h-6 w-6 items-center justify-center rounded-full bg-[rgba(10,10,10,0.66)] text-[var(--neutral-300)] backdrop-blur-[2px] transition-all hover:bg-[rgba(10,10,10,0.92)] hover:text-accent-400 {inCmp || catDots.length > 0 || notes[hit.slug] ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'}"
                />
              </div>

              {#if cardStyle === 'gallery'}
                <div
                  class="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-0.5 px-2 pb-1.5 pt-7"
                  style="background: linear-gradient(to top, rgba(10,10,10,0.92) 8%, rgba(10,10,10,0.55) 55%, transparent 100%);"
                >
                  <span class="truncate text-sm font-medium text-[var(--neutral-100)]">{displayTag(hit.tag)}</span>
                  {#if matchedAlias}
                    <span class="truncate text-[10px] text-accent-400">aka {matchedAlias}</span>
                  {/if}
                  <div class="flex items-center justify-between gap-1">
                    <span class="text-[11px] text-[var(--neutral-300)] tabular-nums">{formatCount(hit.postCount, hit.belowThreshold)}</span>
                    {#if catDots.length > 0}
                      <span class="flex items-center gap-0.5">
                        {#each catDots.slice(0, 3) as cat}
                          <span class="inline-block h-2 w-2 shrink-0 rounded-full" style="background-color: {cat.color};"></span>
                        {/each}
                        {#if catDots.length > 3}<span class="text-[9px] text-[var(--neutral-300)] tabular-nums">+{catDots.length - 3}</span>{/if}
                      </span>
                    {/if}
                  </div>
                </div>
              {/if}
            </div>

            {#if cardStyle === 'index'}
              <div class="flex items-center justify-between gap-2 px-2 py-1.5">
                <span class="truncate text-sm text-neutral-100">{displayTag(hit.tag)}</span>
                <div class="flex shrink-0 items-center gap-1">
                  {#if catDots.length > 0}
                    <span class="flex items-center gap-0.5">
                      {#each catDots.slice(0, 3) as cat}
                        <span class="inline-block h-1.5 w-1.5 shrink-0 rounded-full" style="background-color: {cat.color};"></span>
                      {/each}
                    </span>
                  {/if}
                  <span class="text-xs text-neutral-500 tabular-nums">{formatCount(hit.postCount, hit.belowThreshold)}</span>
                </div>
              </div>
              {#if matchedAlias}
                <div class="truncate px-2 pb-1 text-[10px] text-[var(--accent-ink)]">aka {matchedAlias}</div>
              {/if}
            {/if}
            {#if notes[hit.slug]}
              <button
                type="button"
                onclick={(e) => openNoteEditor(hit.slug, e)}
                class="w-full truncate px-2 pb-1.5 pt-1 text-left text-xs italic text-[var(--accent-ink)] transition-colors hover:text-accent-400"
                title="{notes[hit.slug]} (click to edit)"
              >{notes[hit.slug]}</button>
            {/if}
          </div>
        {/each}
      </div>
      {/key}
      {/if}

      {#if infiniteScroll}
        <div bind:this={sentinelEl} class="py-6 text-center text-xs text-neutral-500">
          {#if infiniteCount < sortedEntries.length}
            <span class="inline-flex items-center gap-2">
              <Spinner size="h-3.5 w-3.5" />
              <span>Loading more</span>
            </span>
          {:else}
            <span class="tabular-nums">All {sortedEntries.length.toLocaleString()} artists shown</span>
          {/if}
        </div>
      {/if}

      <!-- Pagination -->
      {#if totalPages > 1 && !infiniteScroll}
        <div class="flex flex-wrap items-center justify-center gap-2 px-4 py-4">
          <button
            type="button"
            class="rounded-md border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-sm text-neutral-300 transition-colors hover:border-accent-500 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={safePage <= 1}
            onclick={() => goToPage(safePage - 1)}
          >
            ← Prev
          </button>
          <span class="text-sm text-neutral-400 tabular-nums">
            Page {safePage} of {totalPages}
            <span class="text-neutral-600">·</span>
            {sortedEntries.length.toLocaleString()} artists
          </span>
          <button
            type="button"
            class="rounded-md border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-sm text-neutral-300 transition-colors hover:border-accent-500 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={safePage >= totalPages}
            onclick={() => goToPage(safePage + 1)}
          >
            Next →
          </button>
          <button
            type="button"
            class="rounded-md border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-sm text-neutral-300 transition-colors hover:border-accent-500"
            onclick={goToRandomPage}
            title="Go to a random page"
          >
            Random
          </button>
          <form onsubmit={(e) => { e.preventDefault(); submitPageJump(); }} class="flex items-center gap-1">
            <input
              type="number"
              min="1"
              max={totalPages}
              placeholder="page #"
              bind:value={pageJumpInput}
              class="w-16 rounded-md border border-neutral-700 bg-neutral-800 px-2 py-1 text-center text-sm text-neutral-100 placeholder-neutral-600 tabular-nums focus:border-accent-500 focus:outline-none"
            />
            <button type="submit" class="rounded-md border border-neutral-700 bg-neutral-800 px-2 py-1 text-sm text-neutral-300 transition-colors hover:border-accent-500">Go</button>
          </form>
        </div>
      {/if}
    {/if}
  </div>

  {#if mixerOpen || mixerItems.length > 0}
    <StyleMixerBar
      items={mixerItems}
      {copyFormat}
      collapsed={mixerCollapsed}
      thumbUrlFor={thumbUrlBySlug}
      onupdateWeight={updateMixerWeight}
      ontoggleLock={toggleMixerLock}
      onremove={removeFromMixer}
      onrandomize={randomizeMixer}
      onclear={clearMixer}
      oncopy={copyMixer}
      onshare={shareMixer}
      onopenArtist={(slug) => openHit(slug)}
      ontoggleCollapse={() => (mixerCollapsed = !mixerCollapsed)}
      onclose={() => {
        if (mixerItems.length > 0) mixerCollapsed = true;
        else mixerOpen = false;
      }}
      {oninsertTag}
      oncompare={mixerItems.length >= 2 && mixerItems.length <= 4
        ? () => {
            closeAllOverlays();
            compareSlugs = mixerItems.map((m) => m.slug);
            showCompare = true;
          }
        : undefined}
      onsendToMooshieUi={!oninsertTag ? () => void sendToMooshieUi(mixerItems) : undefined}
      copied={mixerCopied}
      shared={mixerShared}
    />
  {/if}

  <footer class="flex-none border-t border-neutral-800 bg-neutral-900/60 px-4 py-2">
    <div class="flex flex-wrap items-center justify-center gap-2 text-xs text-neutral-500">
      <span>© {copyrightYear} Mooshieblob</span>
      <span>·</span>
      <span>Built with <a
        href="https://gpu.garden"
        target="_blank"
        rel="noopener noreferrer"
        class="text-[var(--accent-ink)] transition-colors hover:text-accent-400"
      >fartcore</a></span>
    </div>
  </footer>

  <!-- Mobile/tablet scroll-to-top floating button -->
  <button
    type="button"
    onclick={scrollToTop}
    aria-label="Scroll to top"
    title="Scroll to top"
    class="lg:hidden fixed bottom-4 right-4 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-neutral-700 bg-neutral-900/90 text-neutral-200 shadow-lg backdrop-blur transition-all hover:border-accent-500 hover:text-neutral-50 {scrolled ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-2 pointer-events-none'}"
  >
    <svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M10 4l-6 6h4v6h4v-6h4z"/>
    </svg>
  </button>
  </div>

  {#if dragOverActive}
    <div use:portal class="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm">
      <div class="flex max-w-md flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed border-accent-500 bg-neutral-900/95 px-8 py-10 text-center shadow-2xl">
        <span class="text-base font-semibold text-[var(--accent-ink)]">Drop image to inspect artist styles</span>
        <span class="text-xs text-neutral-400">PNG, WebP, or JPEG</span>
      </div>
    </div>
  {/if}

  {#if statusToast}
    <div
      use:portal
      role="status"
      class="fixed bottom-14 right-4 z-50 flex max-w-sm items-center gap-3 rounded-xl border border-accent-500/70 bg-neutral-900 px-3.5 py-2.5 text-xs text-neutral-100 shadow-2xl"
    >
      <span class="flex-1">{statusToast.message}</span>
      {#if statusToast.actionHref && statusToast.actionLabel}
        <a
          href={statusToast.actionHref}
          target="_blank"
          rel="noopener noreferrer"
          class="shrink-0 font-semibold text-[var(--accent-ink)] hover:underline"
        >{statusToast.actionLabel}</a>
      {/if}
      <button
        type="button"
        onclick={() => (statusToast = null)}
        aria-label="Dismiss notification"
        class="shrink-0 text-neutral-400 hover:text-neutral-100"
      >✕</button>
    </div>
  {/if}
</div>

{#if showCopyFormat}
  <CopyFormatPopover
    value={copyFormat}
    anchor={copyFormatAnchor}
    onchange={(next) => (copyFormat = next)}
    onclose={() => (showCopyFormat = false)}
  />
{/if}

{#if catMenuSlug}
  <div
    use:portal
    role="menu"
    tabindex="-1"
    class="fixed z-[80] min-w-44 rounded-lg border border-neutral-700 bg-neutral-900 py-1 shadow-xl"
    style="top: {catMenuPos.top}px; left: {catMenuPos.left}px;"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => { if (e.key === 'Escape') catMenuSlug = null; }}
  >
    {#if categories.length === 0}
      <p class="px-3 py-1.5 text-xs text-neutral-500">No categories yet.</p>
    {:else}
      {#each categories as cat (cat.id)}
        {@const inCat = cat.slugs.includes(catMenuSlug)}
        <button
          type="button"
          onclick={() => toggleSlugInCategory(cat.id, catMenuSlug!)}
          class="flex w-full items-center gap-2 px-3 py-1.5 text-xs transition-colors hover:bg-neutral-800 {inCat ? 'text-neutral-200' : 'text-neutral-400'}"
        >
          <span
            class="inline-block h-2.5 w-2.5 shrink-0 rounded-full border-2 transition-colors {inCat ? 'border-transparent' : 'border-neutral-600'}"
            style="{inCat ? `background-color: ${cat.color};` : ''}"
          ></span>
          <span class="flex-1 text-left">{cat.name}</span>
          {#if inCat}<svg viewBox="0 0 16 16" width="10" height="10" fill="currentColor" class="shrink-0 text-emerald-400"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.75.75 0 0 1 1.06-1.06L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0z"/></svg>{/if}
        </button>
      {/each}
      <div class="mx-2 my-1 h-px bg-neutral-800"></div>
    {/if}
    <button
      type="button"
      onclick={() => { closeAllOverlays(); showCategoryManager = true; }}
      class="flex w-full items-center gap-1.5 px-3 py-1.5 text-xs text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-300"
    >
      <svg viewBox="0 0 16 16" width="10" height="10" fill="currentColor"><path d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2z"/></svg>
      Manage categories
    </button>
  </div>
{/if}

{#if noteEditSlug}
  <div
    use:portal
    role="dialog"
    tabindex="-1"
    aria-label="Edit artist note"
    class="fixed z-[80] rounded-lg border border-neutral-700 bg-neutral-900 p-2 shadow-xl"
    style="top: {noteEditPos.top}px; left: {noteEditPos.left}px;"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => { if (e.key === 'Escape') noteEditSlug = null; }}
  >
    <form onsubmit={(e) => { e.preventDefault(); saveNote(); }} class="flex items-center gap-1.5">
      <input
        use:focusInput
        type="text"
        bind:value={noteDraft}
        maxlength="120"
        placeholder="Personal note"
        class="w-48 rounded-md border border-neutral-700 bg-neutral-800 px-2 py-1 text-xs text-neutral-100 placeholder-neutral-500 focus:border-accent-500 focus:outline-none"
      />
      <button
        type="submit"
        class="shrink-0 rounded-md bg-accent-500 px-2 py-1 text-xs font-medium text-[var(--accent-foreground)] transition-colors hover:bg-accent-400"
      >Save</button>
    </form>
  </div>
{/if}

{#if showCategoryManager}
  <div
    use:portal
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    aria-label="Manage favourite categories"
  >
    <button type="button" class="absolute inset-0 h-full w-full cursor-default" aria-label="Close" onclick={() => { showCategoryManager = false; editingColorId = null; }}></button>
    <div class="relative z-10 mx-4 flex w-full max-w-md flex-col rounded-xl border border-neutral-700 bg-neutral-900 shadow-2xl" style="max-height: 85vh;">
      <div class="flex shrink-0 items-center justify-between border-b border-neutral-800 px-4 py-3">
        <h2 class="text-sm font-semibold text-neutral-100">Favourite Categories</h2>
        <button type="button" onclick={() => { showCategoryManager = false; editingColorId = null; }} class="text-lg leading-none text-neutral-500 transition-colors hover:text-neutral-200" aria-label="Close">✕</button>
      </div>
      <div class="flex-1 divide-y divide-neutral-800 overflow-y-auto px-4 py-2">
        {#if categories.length === 0}
          <p class="py-6 text-center text-sm text-neutral-500">No categories yet.</p>
        {/if}
        {#each categories as cat (cat.id)}
          <div class="py-2.5">
            <div class="flex items-center gap-2">
              <button
                type="button"
                onclick={() => (editingColorId = editingColorId === cat.id ? null : cat.id)}
                class="h-6 w-6 shrink-0 cursor-pointer rounded border-2 transition-colors {editingColorId === cat.id
                  ? 'border-accent-500'
                  : 'border-neutral-700 hover:border-neutral-500'}"
                style="background-color: {cat.color};"
                aria-label="Pick colour for {cat.name}"
                title="Pick colour"
              ></button>
              <input
                type="text"
                value={cat.name}
                onchange={(e) => renameCategory(cat.id, e.currentTarget.value)}
                class="min-w-0 flex-1 bg-transparent text-sm text-neutral-200 focus:outline-none"
                placeholder="Category name"
              />
              <span class="shrink-0 text-xs text-neutral-500 tabular-nums">
                {cat.slugs.length} {cat.slugs.length === 1 ? "artist" : "artists"}
              </span>
              <button
                type="button"
                onclick={() => {
                  if (editingColorId === cat.id) editingColorId = null;
                  deleteCategory(cat.id);
                }}
                class="shrink-0 text-sm leading-none text-neutral-500 transition-colors hover:text-red-400"
                title="Delete category"
                aria-label="Delete {cat.name}"
              >✕</button>
            </div>
            {#if editingColorId === cat.id}
              <div class="mt-2">
                <ColorPicker inline={true} value={cat.color} onchange={(c) => recolorCategory(cat.id, c)} />
              </div>
            {/if}
          </div>
        {/each}
      </div>
      <div class="shrink-0 border-t border-neutral-800 p-4">
        <form onsubmit={(e) => { e.preventDefault(); createCategory(newCatName, newCatColor); editingColorId = null; }} class="flex items-center gap-2">
          <button
            type="button"
            onclick={() => (editingColorId = editingColorId === "new" ? null : "new")}
            class="h-7 w-7 shrink-0 cursor-pointer rounded border-2 transition-colors {editingColorId === 'new'
              ? 'border-accent-500'
              : 'border-neutral-700 hover:border-neutral-500'}"
            style="background-color: {newCatColor};"
            aria-label="Pick colour for new category"
            title="Pick colour"
          ></button>
          <input
            type="text"
            bind:value={newCatName}
            placeholder="New category name"
            class="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-sm text-neutral-100 placeholder-neutral-500 focus:border-accent-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newCatName.trim()}
            class="shrink-0 rounded-lg bg-accent-500 px-3 py-1.5 text-xs font-medium text-[var(--accent-foreground)] transition-colors hover:bg-accent-400 disabled:cursor-not-allowed disabled:opacity-40"
          >Add</button>
        </form>
        {#if editingColorId === "new"}
          <div class="mt-2">
            <ColorPicker inline={true} value={newCatColor} onchange={(c) => (newCatColor = c)} />
          </div>
        {/if}
      </div>
      <div class="flex shrink-0 items-center gap-2 border-t border-neutral-800 px-4 py-3">
        <button
          type="button"
          onclick={exportFavourites}
          class="flex-1 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs text-neutral-200 transition-colors hover:border-accent-500 hover:bg-neutral-700"
        >Export JSON</button>
        <button
          type="button"
          onclick={() => importInput?.click()}
          class="flex-1 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs text-neutral-200 transition-colors hover:border-accent-500 hover:bg-neutral-700"
        >Import JSON</button>
        <OverflowMenu
          items={categoryFooterMenuItems}
          label="More category actions"
          buttonClass="flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-700 bg-neutral-800 text-neutral-300 transition-colors hover:border-accent-500 hover:text-neutral-100"
        />
      </div>
    </div>
  </div>
{/if}

<input bind:this={importInput} type="file" accept=".json" class="hidden" aria-hidden="true" onchange={onImportFile} />

{#if active}
  <ArtistLightbox
    entry={active}
    onclose={closeLightbox}
    {oninsertTag}
    bind:zoom={lightboxZoom}
    canFlip={activeCanFlip}
    onflip={flipActiveVariant}
    onprev={activeIndex > 0 ? () => navigateTo(activeIndex - 1) : undefined}
    onnext={activeIndex >= 0 && activeIndex < visibleEntries.length - 1 ? () => navigateTo(activeIndex + 1) : undefined}
    {copyFormat}
    inMixer={mixerSlugs.has(active.slug)}
    ontoggleMixer={() => {
      if (active) toggleMixerHit({ slug: active.slug, tag: active.tag });
    }}
    inCompare={compareSlugSet.has(active.slug)}
    ontoggleCompare={() => {
      if (active) toggleCompareSlug(active.slug);
    }}
    onsendToMooshieUi={!oninsertTag
      ? () => {
          if (active) void sendToMooshieUi([{ tag: active.tag, slug: active.slug }]);
        }
      : undefined}
    onshare={() => {
      if (active) void shareArtistUrl(active.slug);
    }}
    oncopied={() => {
      if (active) recordHistory(active.slug, "copy");
    }}
    styleFacets={activeStyleFacets}
    onselectFacet={(facetId) => {
      selectedFacets = [facetId];
      showStyleBar = true;
      similarSourceSlug = null;
      closeLightbox();
      currentPage = 1;
      requestAnimationFrame(() => scrollToTop());
    }}
    similarHits={activeSimilarHits}
    onselectSimilar={(slug) => openHit(slug)}
    onexploreSimilar={() => {
      if (!active) return;
      similarSourceSlug = active.slug;
      showFavouritesOnly = false;
      activeCategoryId = null;
      showRecentOnly = false;
      sharedPackSlugs = null;
      closeLightbox();
      currentPage = 1;
      requestAnimationFrame(() => scrollToTop());
    }}
  />
{/if}

{#if showInspector}
  <PromptInspectorModal
    {allEntries}
    initialFile={inspectorDropFile}
    thumbUrlFor={(hit) => thumbUrl(hit)}
    onclose={() => {
      showInspector = false;
      inspectorDropFile = null;
    }}
    onopenArtist={(slug) => {
      showInspector = false;
      inspectorDropFile = null;
      void openHit(slug);
    }}
    onloadToMixer={loadInspectorToMixer}
    oncompare={(slugs) => {
      closeAllOverlays();
      compareSlugs = slugs.slice(0, 4);
      showCompare = true;
    }}
    onshowInGallery={(slugs) => {
      sharedPackSlugs = slugs.slice(0, 150);
      showFavouritesOnly = false;
      activeCategoryId = null;
      showRecentOnly = false;
      similarSourceSlug = null;
      currentPage = 1;
      requestAnimationFrame(() => scrollToTop());
    }}
    onsendToMooshieUi={!oninsertTag ? (items) => void sendToMooshieUi(items) : undefined}
  />
{/if}

{#if showCompare}
  <CompareModal
    hits={compareHits}
    {styleIndex}
    {copyFormat}
    thumbUrlFor={thumbUrl}
    {favourites}
    {mixerSlugs}
    onclose={() => (showCompare = false)}
    onremove={(slug) => {
      compareSlugs = compareSlugs.filter((s) => s !== slug);
      if (compareSlugs.length === 0) showCompare = false;
    }}
    onclear={() => (compareSlugs = [])}
    ontoggleFavourite={toggleFavourite}
    ontoggleMixer={(hit) => toggleMixerHit(hit)}
    oncopyTag={(tag, slug) => void copyTag(tag, slug)}
    onaddAllToMixer={loadMixerFromCompare}
    onsendAllToMooshieUi={!oninsertTag ? () => void sendToMooshieUi(compareHits) : undefined}
    onopenLightbox={(slug) => void openHit(slug)}
  />
{/if}

{#if showHelp}
  <HelpChangelogModal onclose={() => (showHelp = false)} />
{/if}

{#if showGenInfo}
  <div
    use:portal
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    aria-label="Generation parameters"
  >
    <button type="button" class="absolute inset-0 h-full w-full cursor-default" aria-label="Close" onclick={() => (showGenInfo = false)}></button>
    <div class="relative z-10 mx-4 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-neutral-700 bg-neutral-900 p-6 shadow-2xl">
      <div class="mb-4 flex items-center justify-between border-b border-neutral-800 pb-3">
        <h2 class="text-base font-semibold text-neutral-100">Generation Parameters</h2>
        <button
          type="button"
          onclick={() => (showGenInfo = false)}
          class="text-lg leading-none text-neutral-500 transition-colors hover:text-neutral-200"
          aria-label="Close"
        >✕</button>
      </div>

      <div class="mb-4 border-b border-neutral-800 pb-4">
        <h3 class="mb-2 text-xs font-semibold uppercase tracking-wider text-neutral-400">Model Stack</h3>
        <table class="w-full text-xs">
          <tbody>
            <tr class="border-b border-neutral-800">
              <td class="py-1.5 pr-3 text-neutral-500">UNet</td>
              <td class="py-1.5 font-mono text-neutral-200">anima-base-v1.0.safetensors</td>
            </tr>
            <tr class="border-b border-neutral-800">
              <td class="py-1.5 pr-3 text-neutral-500">Text encoder</td>
              <td class="py-1.5 font-mono text-neutral-200">qwen_3_06b_base.safetensors <span class="text-neutral-500">(wan)</span></td>
            </tr>
            <tr>
              <td class="py-1.5 pr-3 text-neutral-500">VAE</td>
              <td class="py-1.5 font-mono text-neutral-200">qwen_image_vae.safetensors</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="mb-4 border-b border-neutral-800 pb-4">
        <h3 class="mb-2 text-xs font-semibold uppercase tracking-wider text-neutral-400">Sampler Settings</h3>
        <table class="w-full text-xs">
          <tbody>
            <tr class="border-b border-neutral-800">
              <td class="py-1.5 pr-3 text-neutral-500">Sampler</td>
              <td class="py-1.5 font-mono text-neutral-200">er_sde</td>
            </tr>
            <tr class="border-b border-neutral-800">
              <td class="py-1.5 pr-3 text-neutral-500">Scheduler</td>
              <td class="py-1.5 font-mono text-neutral-200">sgm_uniform</td>
            </tr>
            <tr class="border-b border-neutral-800">
              <td class="py-1.5 pr-3 text-neutral-500">Steps</td>
              <td class="py-1.5 font-mono text-neutral-200 tabular-nums">25</td>
            </tr>
            <tr class="border-b border-neutral-800">
              <td class="py-1.5 pr-3 text-neutral-500">CFG</td>
              <td class="py-1.5 font-mono text-neutral-200 tabular-nums">4.0</td>
            </tr>
            <tr class="border-b border-neutral-800">
              <td class="py-1.5 pr-3 text-neutral-500">Denoise</td>
              <td class="py-1.5 font-mono text-neutral-200 tabular-nums">1.0</td>
            </tr>
            <tr class="border-b border-neutral-800">
              <td class="py-1.5 pr-3 text-neutral-500">Seed</td>
              <td class="py-1.5 font-mono text-neutral-200 tabular-nums">7243057331061028000 <span class="text-neutral-500">(fixed)</span></td>
            </tr>
            <tr>
              <td class="py-1.5 pr-3 text-neutral-500">Resolution</td>
              <td class="py-1.5 font-mono text-neutral-200 tabular-nums">896 × 1152 <span class="text-neutral-500">(latent)</span></td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="mb-4 border-b border-neutral-800 pb-4">
        <h3 class="mb-2 text-xs font-semibold uppercase tracking-wider text-neutral-400">Output</h3>
        <table class="w-full text-xs">
          <tbody>
            <tr class="border-b border-neutral-800">
              <td class="py-1.5 pr-3 text-neutral-500">Format</td>
              <td class="py-1.5 font-mono text-neutral-200">AVIF</td>
            </tr>
            <tr class="border-b border-neutral-800">
              <td class="py-1.5 pr-3 text-neutral-500">Delivered size</td>
              <td class="py-1.5 font-mono text-neutral-200 tabular-nums">720 × 926</td>
            </tr>
            <tr>
              <td class="py-1.5 pr-3 text-neutral-500">Quality</td>
              <td class="py-1.5 font-mono text-neutral-200 tabular-nums">80 <span class="text-neutral-500">(4:2:0)</span></td>
            </tr>
          </tbody>
        </table>
      </div>

      <div>
        <div class="mb-2 flex items-center gap-1">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-neutral-400">Prompts</h3>
          <InfoTip text={"Only {artist_tag} changes between artists. Image 1 and Image 2 use fixed scene templates."} />
        </div>
        <div class="space-y-2.5 text-xs">
          <div>
            <div class="mb-1 text-neutral-500">Positive, Image 1 <span class="text-neutral-600">(-p1)</span></div>
            <div class="rounded border border-neutral-700 bg-neutral-800 px-3 py-2 font-mono leading-relaxed text-neutral-200">{`{artist_tag}`}, year 2025, newest, masterpiece, best quality, score_9, score_8, highres, safe, 1girl, hatsune miku, straight-on, cowboy shot, school, serafuku, fence, long sleeves, outdoors, hamburger, eating, blue sky, plant</div>
          </div>
          <div>
            <div class="mb-1 text-neutral-500">Positive, Image 2 <span class="text-neutral-600">(-p2)</span></div>
            <div class="rounded border border-neutral-700 bg-neutral-800 px-3 py-2 font-mono leading-relaxed text-neutral-200">{`{artist_tag}`}, year 2025, newest, masterpiece, best quality, score_9, score_8, highres, safe, 1girl, solo, umbrella, standing, holding umbrella, mouse girl, mouse ears, mouse tail, raincoat, yellow raincoat, rubber boots, yellow footwear, street, rain, raining, cowboy shot, black hair, long hair, blunt bangs, blunt ends, blue eyes, straight-on</div>
          </div>
          <div>
            <div class="mb-1 text-neutral-500">Negative <span class="text-neutral-600">(shared)</span></div>
            <div class="rounded border border-neutral-700 bg-neutral-800 px-3 py-2 font-mono leading-relaxed text-neutral-300">worst quality, low quality, score_1, score_2, score_3, blurry, jpeg artifacts, sepia, sensitive, nsfw, explicit</div>
          </div>
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  @keyframes card-slide-in {
    from {
      opacity: 0;
      transform: translateX(60px) scale(0.93);
      filter: blur(3px);
    }
    to {
      opacity: 1;
      transform: translateX(0) scale(1);
      filter: blur(0);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    :global(.card-slide) {
      animation: card-slide-in 0.55s cubic-bezier(0.22, 1.4, 0.64, 1) both;
    }
  }
</style>
