<script lang="ts">
  import { portal } from "../portal.js";
  import { STYLE_FACET_MAP, entryFacetIds } from "../styles.js";
  import type { CopyFormatOptions } from "../tags.js";
  import type { ArtistSearchHit, StyleIndex } from "../types.js";
  import OverflowMenu, { type OverflowMenuItem } from "./OverflowMenu.svelte";

  interface Props {
    hits: ArtistSearchHit[];
    styleIndex: StyleIndex | null;
    copyFormat: CopyFormatOptions;
    thumbUrlFor: (hit: ArtistSearchHit, variantOverride?: 1 | 2) => string;
    favourites: Set<string>;
    mixerSlugs: Set<string>;
    onclose: () => void;
    onremove: (slug: string) => void;
    onclear: () => void;
    ontoggleFavourite: (slug: string, e: MouseEvent) => void;
    ontoggleMixer: (hit: ArtistSearchHit) => void;
    oncopyTag: (tag: string, slug: string) => void;
    onaddAllToMixer: () => void;
    onsendAllToMooshieUi?: () => void;
    onopenLightbox: (slug: string) => void;
  }

  let {
    hits,
    styleIndex,
    thumbUrlFor,
    favourites,
    mixerSlugs,
    onclose,
    onremove,
    onclear,
    ontoggleFavourite,
    ontoggleMixer,
    oncopyTag,
    onaddAllToMixer,
    onsendAllToMooshieUi,
    onopenLightbox,
  }: Props = $props();

  let syncVariant = $state<1 | 2>(1);
  let perColVariant = $state<Record<string, 1 | 2>>({});
  let syncZoom = $state(false);
  let copiedColSlug = $state<string | null>(null);
  let copyTimer: number | null = null;

  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onclose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function effectiveColVariant(hit: ArtistSearchHit): 1 | 2 {
    if ((hit.variantCount ?? 1) < 2) return 1;
    return perColVariant[hit.slug] ?? syncVariant;
  }

  function setSyncedVariant(v: 1 | 2) {
    syncVariant = v;
    perColVariant = {};
  }

  function toggleColVariant(hit: ArtistSearchHit) {
    const next: 1 | 2 = effectiveColVariant(hit) === 1 ? 2 : 1;
    if (next === syncVariant) {
      const copy = { ...perColVariant };
      delete copy[hit.slug];
      perColVariant = copy;
    } else {
      perColVariant = { ...perColVariant, [hit.slug]: next };
    }
  }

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
          { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        );
      },
    };
  }

  function triggerColCopy(hit: ArtistSearchHit) {
    oncopyTag(hit.tag, hit.slug);
    copiedColSlug = hit.slug;
    if (copyTimer !== null) window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      copiedColSlug = null;
    }, 1500);
  }

  function displayTag(tag: string): string {
    return tag.replace(/^@+/, "").replace(/_/g, " ");
  }

  function formatCount(n: number, belowThreshold = false): string {
    if (belowThreshold) return "≤50";
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
    return String(n);
  }

  function cardOverflowItems(hit: ArtistSearchHit, variant: 1 | 2): OverflowMenuItem[] {
    const list: OverflowMenuItem[] = [
      {
        id: "open",
        label: "Open in lightbox",
        onclick: () => {
          onclose();
          onopenLightbox(hit.slug);
        },
      },
      {
        id: "danbooru",
        label: "Open on Danbooru",
        onclick: () => {
          window.open(
            `https://danbooru.donmai.us/artists/show_or_new?name=${encodeURIComponent(hit.tag.replace(/^@/, ""))}`,
            "_blank",
            "noopener,noreferrer",
          );
        },
      },
    ];
    if ((hit.variantCount ?? 1) >= 2) {
      list.push({
        id: "flip",
        label: `Flip to Image ${variant === 1 ? 2 : 1}`,
        onclick: () => toggleColVariant(hit),
      });
    }
    list.push({
      id: "remove",
      label: "Remove",
      danger: true,
      dividerBefore: true,
      onclick: () => onremove(hit.slug),
    });
    return list;
  }

  const headerOverflowItems = $derived.by((): OverflowMenuItem[] => {
    const list: OverflowMenuItem[] = [];
    if (onsendAllToMooshieUi && hits.length > 0) {
      list.push({
        id: "mooshieui",
        label: "Send to MooshieUI",
        onclick: () => onsendAllToMooshieUi(),
      });
    }
    list.push({
      id: "clear",
      label: "Clear all",
      danger: true,
      dividerBefore: Boolean(onsendAllToMooshieUi && hits.length > 0),
      disabled: hits.length === 0,
      onclick: () => {
        onclear();
        onclose();
      },
    });
    return list;
  });

  const gridClass = $derived(
    hits.length <= 2
      ? "grid-cols-1 sm:grid-cols-2"
      : hits.length === 3
        ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
        : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
  );
</script>

<div
  use:portal
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
  role="dialog"
  aria-modal="true"
  aria-label="Compare artist styles"
>
  <button
    type="button"
    class="absolute inset-0 h-full w-full cursor-default"
    aria-label="Close"
    onclick={onclose}
  ></button>

  <div
    class="relative z-10 mx-2 flex w-full max-w-[96vw] flex-col overflow-hidden rounded-xl border border-neutral-700 bg-neutral-900 shadow-2xl"
    style="max-height: 94vh;"
  >
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 px-4 py-3">
      <div class="flex items-center gap-1.5">
        <h2 class="text-sm font-semibold text-neutral-100">Compare Styles</h2>
        <span class="text-xs text-neutral-400 tabular-nums">· {hits.length} / 4</span>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <div class="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-950 px-1.5 py-1">
          <span class="px-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Sync</span>
          <button
            type="button"
            onclick={() => setSyncedVariant(1)}
            class="rounded px-2 py-0.5 text-xs font-medium transition-colors {syncVariant === 1
              ? 'bg-accent-500 text-[var(--accent-foreground)]'
              : 'text-neutral-400 hover:text-neutral-200'}"
          >1</button>
          <button
            type="button"
            onclick={() => setSyncedVariant(2)}
            class="rounded px-2 py-0.5 text-xs font-medium transition-colors {syncVariant === 2
              ? 'bg-accent-500 text-[var(--accent-foreground)]'
              : 'text-neutral-400 hover:text-neutral-200'}"
          >2</button>
        </div>

        <button
          type="button"
          onclick={() => (syncZoom = !syncZoom)}
          class="rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors {syncZoom
            ? 'border-accent-500 bg-[var(--rail-active-bg)] text-[var(--accent-ink)]'
            : 'border-neutral-700 bg-neutral-800 text-neutral-300 hover:border-accent-500'}"
        >
          {syncZoom ? "Zoom: 1.6×" : "Zoom: Fit"}
        </button>

        <button
          type="button"
          onclick={onaddAllToMixer}
          disabled={hits.length === 0}
          class="rounded-md bg-accent-500 px-2.5 py-1 text-xs font-semibold text-[var(--accent-foreground)] transition-colors hover:bg-accent-400 disabled:opacity-40"
        >
          + Mix all
        </button>

        <OverflowMenu items={headerOverflowItems} label="Compare actions" />

        <button
          type="button"
          onclick={onclose}
          aria-label="Close"
          class="flex h-7 w-7 items-center justify-center rounded-md border border-neutral-700 bg-neutral-800 text-xs text-neutral-300 transition-colors hover:border-neutral-500 hover:text-neutral-100"
        >
          ✕
        </button>
      </div>
    </div>

    <div class="flex-1 overflow-y-auto p-4">
      {#if hits.length === 0}
        <div class="py-16 text-center text-sm text-neutral-500">
          No artists pinned.
        </div>
      {:else}
        <div class="grid gap-3 {gridClass}">
          {#each hits as hit (hit.slug)}
            {@const variant = effectiveColVariant(hit)}
            {@const url = thumbUrlFor(hit, variant)}
            {@const facets = entryFacetIds(styleIndex, hit.slug)
              .map((id) => STYLE_FACET_MAP[id])
              .filter(Boolean)}
            {@const inMix = mixerSlugs.has(hit.slug)}
            {@const isFav = favourites.has(hit.slug)}
            <div class="flex flex-col overflow-hidden rounded-xl border border-neutral-700 bg-neutral-950">
              <div class="relative aspect-3/4 w-full overflow-auto bg-neutral-900 perspective-[600px]">
                {#if url}
                  <button
                    type="button"
                    onclick={() => (syncZoom = !syncZoom)}
                    style="zoom: {syncZoom ? 1.6 : 1}; transition: zoom 0.25s ease;"
                    class="block h-full w-full {syncZoom ? 'cursor-zoom-out' : 'cursor-zoom-in'} focus:outline-none"
                    title={syncZoom ? "Zoom out" : "Zoom in"}
                  >
                    <img
                      src={url}
                      alt={hit.tag}
                      width="720"
                      height="926"
                      use:flipOnVariantChange={variant}
                      class="h-full w-full object-cover backface-hidden"
                    />
                  </button>
                {:else}
                  <div class="flex h-full w-full items-center justify-center text-xs text-neutral-500">
                    No preview
                  </div>
                {/if}
              </div>

              <div class="flex flex-1 flex-col justify-between gap-2.5 p-3">
                <div
                  role="button"
                  tabindex="0"
                  onclick={() => {
                    onclose();
                    onopenLightbox(hit.slug);
                  }}
                  onkeydown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onclose();
                      onopenLightbox(hit.slug);
                    }
                  }}
                  title="Open {displayTag(hit.tag)} in lightbox"
                  class="group/info -mx-1 -mt-1 cursor-pointer rounded-md p-1 transition-colors hover:bg-neutral-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                >
                  <div class="flex items-start justify-between gap-2">
                    <span class="truncate text-sm font-semibold text-[var(--accent-ink)] group-hover/info:underline">
                      {displayTag(hit.tag)}
                    </span>
                    <span class="shrink-0 text-xs text-neutral-500 tabular-nums">
                      {formatCount(hit.postCount, hit.belowThreshold)}
                    </span>
                  </div>

                  {#if facets.length > 0}
                    <div class="mt-1 truncate text-xs text-neutral-400">
                      {facets.map((f) => f.label).join(" · ")}
                    </div>
                  {/if}
                </div>

                <div class="flex items-center gap-1.5 border-t border-neutral-800 pt-2">
                  <button
                    type="button"
                    onclick={() => triggerColCopy(hit)}
                    class="rounded border px-2 py-1 text-xs transition-colors {copiedColSlug === hit.slug
                      ? 'border-emerald-500 bg-emerald-600/20 text-emerald-300'
                      : 'border-neutral-700 bg-neutral-800 text-neutral-200 hover:border-accent-500'}"
                  >
                    {copiedColSlug === hit.slug ? "Copied" : "Copy"}
                  </button>
                  <button
                    type="button"
                    onclick={() => ontoggleMixer(hit)}
                    class="rounded border px-2 py-1 text-xs font-medium transition-colors {inMix
                      ? 'border-accent-500 bg-[var(--rail-active-bg)] text-[var(--accent-ink)]'
                      : 'border-neutral-700 bg-neutral-800 text-neutral-200 hover:border-accent-500'}"
                  >
                    {inMix ? "In Mix" : "+ Mix"}
                  </button>
                  <button
                    type="button"
                    onclick={(e) => ontoggleFavourite(hit.slug, e)}
                    aria-label={isFav ? "Unfavourite" : "Favourite"}
                    class="rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-xs transition-colors hover:border-accent-500 {isFav
                      ? 'text-accent-500'
                      : 'text-neutral-300'}"
                  >
                    {isFav ? "♥" : "♡"}
                  </button>
                  <div class="ml-auto">
                    <OverflowMenu
                      items={cardOverflowItems(hit, variant)}
                      label="Actions for {displayTag(hit.tag)}"
                    />
                  </div>
                </div>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </div>
</div>
