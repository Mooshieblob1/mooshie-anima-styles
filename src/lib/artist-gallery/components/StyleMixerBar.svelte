<script lang="ts">
  import { formatStyleMix, type CopyFormatOptions } from "../tags.js";
  import type { MixerItem } from "../types.js";
  import InfoTip from "./InfoTip.svelte";
  import OverflowMenu, { type OverflowMenuItem } from "./OverflowMenu.svelte";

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

  const collapsedMenuItems = $derived.by((): OverflowMenuItem[] => {
    const list: OverflowMenuItem[] = [
      { id: "roll", label: "Roll", onclick: () => onrandomize() },
      {
        id: "share",
        label: shared ? "Link copied" : "Share link",
        active: shared,
        disabled: items.length === 0,
        onclick: () => onshare(),
      },
    ];
    if (oncompare) {
      list.push({
        id: "compare",
        label: "Compare (2-4)",
        disabled: items.length < 2 || items.length > 4,
        onclick: () => oncompare(),
      });
    }
    if (oninsertTag) {
      list.push({
        id: "insert",
        label: "Insert",
        disabled: items.length === 0,
        onclick: () => oninsertTag(formattedMix),
      });
    } else if (onsendToMooshieUi) {
      list.push({
        id: "mooshieui",
        label: "MooshieUI",
        disabled: items.length === 0,
        onclick: () => onsendToMooshieUi(),
      });
    }
    list.push({
      id: "clear",
      label: "Clear mix",
      danger: true,
      dividerBefore: true,
      disabled: items.length === 0,
      onclick: () => onclear(),
    });
    return list;
  });

  const expandedMenuItems = $derived.by((): OverflowMenuItem[] => {
    const list: OverflowMenuItem[] = [];
    if (oncompare) {
      list.push({
        id: "compare",
        label: "Compare (2-4)",
        disabled: items.length < 2 || items.length > 4,
        onclick: () => oncompare(),
      });
    }
    list.push({
      id: "share",
      label: shared ? "Link copied" : "Share link",
      active: shared,
      disabled: items.length === 0,
      onclick: () => onshare(),
    });
    list.push({
      id: "clear",
      label: "Clear mix",
      danger: true,
      dividerBefore: true,
      disabled: items.length === 0,
      onclick: () => onclear(),
    });
    return list;
  });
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
        class="flex shrink-0 items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-800 px-2.5 py-1 text-xs font-semibold text-neutral-100 transition-colors hover:border-accent-500"
        title="Expand Style Mixer"
      >
        <span>Style Mixer</span>
        {#if items.length > 0}
          <span class="font-normal text-neutral-400 tabular-nums">· {items.length}</span>
        {/if}
      </button>
      <div class="min-w-0 flex-1 truncate rounded border border-neutral-800 bg-neutral-950 px-2.5 py-1 font-mono text-xs text-neutral-300">
        {formattedMix || "No styles selected"}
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
      <OverflowMenu items={collapsedMenuItems} label="Style Mixer actions" />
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
      <div class="flex shrink-0 items-center gap-1">
        <span class="text-xs font-semibold text-neutral-100">Style Mixer</span>
        {#if items.length > 0}
          <span class="text-xs text-neutral-400 tabular-nums">· {items.length}</span>
        {/if}
        <InfoTip text="Add artists with + on any card or press Roll for 3 random artists. Lock slots to keep them on the next roll." />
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
          title="Randomize unlocked slots"
          class="rounded-md border border-neutral-700 bg-neutral-800 px-2.5 py-1 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:border-accent-500 hover:bg-neutral-700"
        >
          Roll
        </button>
        <button
          type="button"
          onclick={oncopy}
          disabled={items.length === 0}
          class="rounded-md px-3 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 {copied
            ? 'bg-emerald-600 text-white'
            : 'bg-accent-500 text-[var(--accent-foreground)] hover:bg-accent-400'}"
        >
          {copied ? "Copied" : "Copy mix"}
        </button>
        {#if oninsertTag}
          <button
            type="button"
            onclick={() => oninsertTag(formattedMix)}
            disabled={items.length === 0}
            class="rounded-md border border-accent-500/70 bg-[var(--rail-active-bg)] px-2.5 py-1 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-accent-500 hover:text-[var(--accent-foreground)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Insert
          </button>
        {:else if onsendToMooshieUi}
          <button
            type="button"
            onclick={onsendToMooshieUi}
            disabled={items.length === 0}
            title="Send weighted mix into MooshieUI"
            class="rounded-md border border-accent-500/70 bg-[var(--rail-active-bg)] px-2.5 py-1 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-accent-500 hover:text-[var(--accent-foreground)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            MooshieUI
          </button>
        {/if}
        <OverflowMenu items={expandedMenuItems} label="Style Mixer actions" />
        <button
          type="button"
          onclick={() => (items.length > 0 ? ontoggleCollapse() : onclose())}
          aria-label={items.length > 0 ? "Collapse Style Mixer" : "Close Style Mixer"}
          title={items.length > 0 ? "Collapse Style Mixer" : "Close Style Mixer"}
          class="flex h-7 w-7 items-center justify-center rounded-md border border-neutral-700 bg-neutral-800 text-xs text-neutral-300 transition-colors hover:border-accent-500 hover:text-neutral-50"
        >
          {items.length > 0 ? "▼" : "✕"}
        </button>
      </div>
    </div>

    {#if items.length > 0}
      <div class="mt-2 flex max-h-36 flex-wrap gap-2 overflow-y-auto pr-1">
        {#each items as item (item.slug)}
          {@const url = thumbUrlFor(item.slug)}
          {@const weighted = Math.abs(item.weight - 1) >= 0.05}
          <div
            role="button"
            tabindex="0"
            onclick={() => onopenArtist(item.slug)}
            onkeydown={(e) => {
              if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                onopenArtist(item.slug);
              }
            }}
            title="Open {displayTag(item.tag)}"
            class="flex cursor-pointer items-center gap-2 rounded-lg border bg-neutral-950 p-1.5 pr-2 transition-colors hover:border-accent-500/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 {item.locked
              ? 'border-accent-500/80'
              : 'border-neutral-700'}"
          >
            <div class="flex h-[42px] w-[32px] shrink-0 items-center justify-center overflow-hidden rounded border border-neutral-800 bg-neutral-800 text-[10px] font-semibold uppercase text-neutral-400">
              {#if url}
                <img
                  src={url}
                  alt={item.tag}
                  width="32"
                  height="42"
                  class="h-full w-full object-cover"
                  loading="lazy"
                />
              {:else}
                {displayTag(item.tag).slice(0, 2)}
              {/if}
            </div>

            <div class="min-w-0">
              <div class="max-w-[9rem] truncate text-left text-xs font-medium text-neutral-100">
                {displayTag(item.tag)}
              </div>
              <div class="mt-0.5 flex items-center gap-0.5">
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation();
                    stepWeight(item.slug, item.weight, -0.1);
                  }}
                  disabled={item.weight <= 0.25}
                  aria-label="Decrease weight for {item.tag}"
                  class="flex h-5 w-5 items-center justify-center rounded border border-neutral-800 bg-neutral-900 text-xs text-neutral-300 transition-colors hover:border-accent-500 disabled:opacity-35"
                >−</button>
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation();
                    onupdateWeight(item.slug, 1);
                  }}
                  title="Reset weight to 1.0"
                  class="min-w-[2.1rem] rounded px-1 py-0.5 text-center font-mono text-[11px] tabular-nums transition-colors hover:bg-neutral-800 {weighted
                    ? 'font-semibold text-[var(--accent-ink)]'
                    : 'text-neutral-400'}"
                >
                  {item.weight.toFixed(1)}
                </button>
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation();
                    stepWeight(item.slug, item.weight, 0.1);
                  }}
                  disabled={item.weight >= 2.45}
                  aria-label="Increase weight for {item.tag}"
                  class="flex h-5 w-5 items-center justify-center rounded border border-neutral-800 bg-neutral-900 text-xs text-neutral-300 transition-colors hover:border-accent-500 disabled:opacity-35"
                >+</button>
              </div>
            </div>

            <div class="ml-0.5 flex flex-col gap-1">
              <button
                type="button"
                onclick={(e) => {
                  e.stopPropagation();
                  ontoggleLock(item.slug);
                }}
                aria-label="{item.locked ? 'Unlock' : 'Lock'} {item.tag}"
                title={item.locked ? "Locked" : "Lock slot"}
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
                onclick={(e) => {
                  e.stopPropagation();
                  onremove(item.slug);
                }}
                aria-label="Remove {item.tag} from mixer"
                title="Remove"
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
