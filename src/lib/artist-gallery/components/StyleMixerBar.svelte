<script lang="ts">
  import { formatStyleMix, type CopyFormatOptions } from "../tags.js";
  import type { MixerItem } from "../types.js";

  interface Props {
    items: MixerItem[];
    copyFormat: CopyFormatOptions;
    collapsed: boolean;
    thumbUrlFor: (slug: string) => string;
    onupdateWeight: (slug: string, weight: number) => void;
    ontoggleLock: (slug: string) => void;
    onremove: (slug: string) => void;
    onrandomize: () => void;
    onclear: () => void;
    oncopy: () => void;
    onshare: () => void;
    onopenArtist: (slug: string) => void;
    ontoggleCollapse: () => void;
    onclose: () => void;
    oninsertTag?: (text: string) => void;
    oncompare?: () => void;
    onsendToMooshieUi?: () => void;
    copied: boolean;
    shared: boolean;
  }

  let {
    items,
    copyFormat,
    collapsed,
    thumbUrlFor,
    onupdateWeight,
    ontoggleLock,
    onremove,
    onrandomize,
    onclear,
    oncopy,
    onshare,
    onopenArtist,
    ontoggleCollapse,
    onclose,
    oninsertTag,
    oncompare,
    onsendToMooshieUi,
    copied,
    shared,
  }: Props = $props();

  const formattedMix = $derived(formatStyleMix(items, copyFormat));

  function displayTag(tag: string): string {
    return tag.replace(/^@+/, "").replace(/_/g, " ");
  }

  function stepWeight(slug: string, current: number, delta: number) {
    const next = Math.max(0.2, Math.min(2.5, Math.round((current + delta) * 10) / 10));
    onupdateWeight(slug, next);
  }
</script>

<section
  aria-label="Style Mixer"
  class="flex-none border-t border-neutral-700 bg-neutral-900 px-3 py-2 text-neutral-100"
>
  {#if collapsed}
    <div class="flex items-center gap-2">
      <button
        type="button"
        onclick={ontoggleCollapse}
        class="flex shrink-0 items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-800 px-2 py-1 text-xs font-semibold text-neutral-100 transition-colors hover:border-accent-500"
        title="Expand Style Mixer"
      >
        <span>Style Mixer</span>
        <span class="rounded bg-accent-500 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-[var(--accent-foreground)]">
          {items.length}
        </span>
      </button>
      <div class="min-w-0 flex-1 truncate rounded border border-neutral-800 bg-neutral-950 px-2.5 py-1 font-mono text-xs text-neutral-300">
        {formattedMix || "Empty — add styles or Roll"}
      </div>
      <button
        type="button"
        onclick={oncopy}
        disabled={items.length === 0}
        class="shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 {copied
          ? 'bg-emerald-600 text-white'
          : 'bg-accent-500 text-[var(--accent-foreground)] hover:bg-accent-400'}"
      >
        {copied ? "Copied" : "Copy"}
      </button>
      <button
        type="button"
        onclick={onshare}
        disabled={items.length === 0}
        class="shrink-0 rounded-md border px-2.5 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 {shared
          ? 'border-emerald-500 bg-emerald-600/20 text-emerald-300'
          : 'border-neutral-700 bg-neutral-800 text-neutral-200 hover:border-accent-500'}"
      >
        {shared ? "Link copied" : "Share"}
      </button>
      <button
        type="button"
        onclick={ontoggleCollapse}
        aria-label="Expand Style Mixer"
        title="Expand Style Mixer"
        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-neutral-700 bg-neutral-800 text-xs text-neutral-300 transition-colors hover:border-accent-500 hover:text-neutral-50"
      >
        ▲
      </button>
    </div>
  {:else}
    <div class="flex flex-wrap items-center gap-2">
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-xs font-semibold text-neutral-100">Style Mixer</span>
        <span class="rounded bg-accent-500 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-[var(--accent-foreground)]">
          {items.length}
        </span>
      </div>

      <div
        class="min-w-[8rem] flex-1 overflow-x-auto whitespace-nowrap rounded-md border border-neutral-700 bg-neutral-950 px-2.5 py-1 font-mono text-xs text-neutral-200"
        title={formattedMix || "No styles selected"}
      >
        {#if formattedMix}
          {formattedMix}
        {:else}
          <span class="text-neutral-500">No styles selected</span>
        {/if}
      </div>

      <div class="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
        <button
          type="button"
          onclick={onrandomize}
          title="Randomize unlocked slots (or deal 3 random artists)"
          class="rounded-md border border-neutral-700 bg-neutral-800 px-2.5 py-1 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:border-accent-500 hover:bg-neutral-700"
        >
          ⚄ Roll
        </button>
        <button
          type="button"
          onclick={onclear}
          disabled={items.length === 0}
          class="rounded-md border border-neutral-700 bg-neutral-800 px-2.5 py-1 text-xs text-neutral-300 transition-colors hover:border-red-500 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Clear
        </button>
        <button
          type="button"
          onclick={onshare}
          disabled={items.length === 0}
          title="Copy shareable link with this mix and weights"
          class="rounded-md border px-2.5 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 {shared
            ? 'border-emerald-500 bg-emerald-600/20 text-emerald-300'
            : 'border-neutral-700 bg-neutral-800 text-neutral-200 hover:border-accent-500 hover:bg-neutral-700'}"
        >
          {shared ? "Link copied!" : "Share"}
        </button>
        <button
          type="button"
          onclick={oncopy}
          disabled={items.length === 0}
          class="rounded-md px-3 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 {copied
            ? 'bg-emerald-600 text-white'
            : 'bg-accent-500 text-[var(--accent-foreground)] hover:bg-accent-400'}"
        >
          {copied ? "Copied!" : "Copy mix"}
        </button>
        {#if oncompare && items.length >= 2 && items.length <= 4}
          <button
            type="button"
            onclick={oncompare}
            title="Compare styles side-by-side"
            class="rounded-md border border-neutral-700 bg-neutral-800 px-2.5 py-1 text-xs text-neutral-200 transition-colors hover:border-accent-500 hover:bg-neutral-700"
          >
            Compare
          </button>
        {/if}
        {#if oninsertTag && items.length > 0}
          <button
            type="button"
            onclick={() => oninsertTag?.(formattedMix)}
            class="rounded-md border border-accent-500/70 bg-[var(--rail-active-bg)] px-2.5 py-1 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-accent-500 hover:text-[var(--accent-foreground)]"
          >
            Insert
          </button>
        {:else if onsendToMooshieUi && items.length > 0}
          <button
            type="button"
            onclick={onsendToMooshieUi}
            title="Send weighted mix straight into MooshieUI"
            class="rounded-md border border-accent-500/70 bg-[var(--rail-active-bg)] px-2.5 py-1 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-accent-500 hover:text-[var(--accent-foreground)]"
          >
            MooshieUI
          </button>
        {/if}
        <button
          type="button"
          onclick={ontoggleCollapse}
          aria-label="Collapse Style Mixer"
          title="Collapse Style Mixer"
          class="flex h-7 w-7 items-center justify-center rounded-md border border-neutral-700 bg-neutral-800 text-xs text-neutral-300 transition-colors hover:border-accent-500 hover:text-neutral-50"
        >
          ▼
        </button>
        <button
          type="button"
          onclick={onclose}
          aria-label={items.length > 0 ? "Minimize Style Mixer" : "Close Style Mixer"}
          title={items.length > 0 ? "Minimize mixer" : "Close mixer"}
          class="flex h-7 w-7 items-center justify-center rounded-md border border-neutral-700 bg-neutral-800 text-xs text-neutral-400 transition-colors hover:border-neutral-500 hover:text-neutral-100"
        >
          ✕
        </button>
      </div>
    </div>

    {#if items.length === 0}
      <p class="mt-2 text-xs text-neutral-400">
        Click <span class="font-mono font-semibold text-[var(--accent-ink)]">+</span> on any card to blend styles, or hit <span class="font-semibold text-[var(--accent-ink)]">Roll</span> for 3 random artists.
      </p>
    {:else}
      <div class="mt-2 flex max-h-36 flex-wrap gap-2 overflow-y-auto pr-1">
        {#each items as item (item.slug)}
          {@const url = thumbUrlFor(item.slug)}
          {@const weighted = Math.abs(item.weight - 1) >= 0.05}
          <div
            class="flex items-center gap-2 rounded-lg border bg-neutral-950 p-1.5 pr-2 transition-colors {item.locked
              ? 'border-accent-500/80'
              : 'border-neutral-700'}"
          >
            <button
              type="button"
              onclick={() => onopenArtist(item.slug)}
              title="Open {displayTag(item.tag)}"
              class="flex h-[42px] w-[32px] shrink-0 items-center justify-center overflow-hidden rounded border border-neutral-800 bg-neutral-800 text-[10px] font-semibold uppercase text-neutral-400 focus:outline-none focus:ring-1 focus:ring-accent-500"
            >
              {#if url}
                <img src={url} alt={item.tag} class="h-full w-full object-cover" loading="lazy" />
              {:else}
                {displayTag(item.tag).slice(0, 2)}
              {/if}
            </button>

            <div class="min-w-0">
              <button
                type="button"
                onclick={() => onopenArtist(item.slug)}
                class="block max-w-[9rem] truncate text-left text-xs font-medium text-neutral-100 transition-colors hover:text-[var(--accent-ink)]"
                title={displayTag(item.tag)}
              >
                {displayTag(item.tag)}
              </button>
              <div class="mt-0.5 flex items-center gap-0.5">
                <button
                  type="button"
                  onclick={() => stepWeight(item.slug, item.weight, -0.1)}
                  disabled={item.weight <= 0.25}
                  aria-label="Decrease weight for {item.tag}"
                  class="flex h-5 w-5 items-center justify-center rounded border border-neutral-800 bg-neutral-900 text-xs text-neutral-300 transition-colors hover:border-accent-500 disabled:opacity-35"
                >−</button>
                <button
                  type="button"
                  onclick={() => onupdateWeight(item.slug, 1)}
                  title="Reset weight to 1.0"
                  class="min-w-[2.1rem] rounded px-1 py-0.5 text-center font-mono text-[11px] transition-colors hover:bg-neutral-800 {weighted
                    ? 'font-semibold text-[var(--accent-ink)]'
                    : 'text-neutral-400'}"
                >
                  {item.weight.toFixed(1)}
                </button>
                <button
                  type="button"
                  onclick={() => stepWeight(item.slug, item.weight, 0.1)}
                  disabled={item.weight >= 2.45}
                  aria-label="Increase weight for {item.tag}"
                  class="flex h-5 w-5 items-center justify-center rounded border border-neutral-800 bg-neutral-900 text-xs text-neutral-300 transition-colors hover:border-accent-500 disabled:opacity-35"
                >+</button>
              </div>
            </div>

            <div class="ml-0.5 flex flex-col gap-1">
              <button
                type="button"
                onclick={() => ontoggleLock(item.slug)}
                aria-label="{item.locked ? 'Unlock' : 'Lock'} {item.tag}"
                title={item.locked ? "Locked (kept when rolling)" : "Lock slot before rolling"}
                class="flex h-5 w-5 items-center justify-center rounded text-[11px] transition-colors {item.locked
                  ? 'bg-[var(--rail-active-bg)] text-[var(--accent-ink)]'
                  : 'text-neutral-500 hover:bg-neutral-800 hover:text-neutral-200'}"
              >
                {#if item.locked}
                  <svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M4 4a4 4 0 0 1 8 0v2h.25c.966 0 1.75.784 1.75 1.75v5.5A1.75 1.75 0 0 1 12.25 15h-8.5A1.75 1.75 0 0 1 2 13.25v-5.5C2 6.784 2.784 6 3.75 6H4Zm8.25 3.5h-8.5a.25.25 0 0 0-.25.25v5.5c0 .138.112.25.25.25h8.5a.25.25 0 0 0 .25-.25v-5.5a.25.25 0 0 0-.25-.25ZM10.5 6V4a2.5 2.5 0 1 0-5 0v2Z"/></svg>
                {:else}
                  <svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M5.5 4a2.5 2.5 0 0 1 4.607-1.346.75.75 0 1 0 1.264-.808A4 4 0 0 0 4 4v2h-.25A1.75 1.75 0 0 0 2 7.75v5.5c0 .966.784 1.75 1.75 1.75h8.5A1.75 1.75 0 0 0 14 13.25v-5.5A1.75 1.75 0 0 0 12.25 6H5.5Zm-1.75 3.5h8.5a.25.25 0 0 1 .25.25v5.5a.25.25 0 0 1-.25.25h-8.5a.25.25 0 0 1-.25-.25v-5.5a.25.25 0 0 1 .25-.25Z"/></svg>
                {/if}
              </button>
              <button
                type="button"
                onclick={() => onremove(item.slug)}
                aria-label="Remove {item.tag} from mixer"
                title="Remove from mixer"
                class="flex h-5 w-5 items-center justify-center rounded text-xs text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-red-400"
              >
                ✕
              </button>
            </div>
          </div>
        {/each}
      </div>
    {/if}
  {/if}
</section>
