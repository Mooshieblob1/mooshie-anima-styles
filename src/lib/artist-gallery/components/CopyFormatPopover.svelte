<script lang="ts">
  import { portal } from "../portal.js";
  import {
    COPY_PRESETS,
    formatCopiedTag,
    formatWeightedTag,
    type CopyFormatOptions,
    type CopyPreset,
  } from "../tags.js";

  interface CopyFormatAnchor {
    top: number;
    bottom: number;
    left: number;
    right: number;
    placement?: "below" | "right";
  }

  interface Props {
    value: CopyFormatOptions;
    anchor: CopyFormatAnchor;
    onchange: (next: CopyFormatOptions) => void;
    onclose: () => void;
  }

  let { value, anchor, onchange, onclose }: Props = $props();

  const SAMPLE_TAG = "@ask_(askzy)";
  const presetEntries = Object.entries(COPY_PRESETS) as Array<
    [CopyPreset, (typeof COPY_PRESETS)[CopyPreset]]
  >;

  const MARGIN = 12;
  const GAP = 8;

  let viewportW = $state(typeof window === "undefined" ? 1280 : window.innerWidth);
  let viewportH = $state(typeof window === "undefined" ? 800 : window.innerHeight);
  let popoverW = $state(320);
  let popoverH = $state(480);

  $effect(() => {
    const updateViewport = () => {
      viewportW = window.innerWidth;
      viewportH = window.innerHeight;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onclose();
    };
    updateViewport();
    window.addEventListener("resize", updateViewport);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", updateViewport);
      window.removeEventListener("keydown", onKey);
    };
  });

  const clampedLeft = $derived.by(() => {
    const desired = anchor.placement === "right" ? anchor.right + GAP : anchor.left;
    const maxLeft = Math.max(MARGIN, viewportW - popoverW - MARGIN);
    return Math.max(MARGIN, Math.min(desired, maxLeft));
  });

  const clampedTop = $derived.by(() => {
    const maxTop = Math.max(MARGIN, viewportH - popoverH - MARGIN);
    let desired: number;
    if (anchor.placement === "right") {
      desired = anchor.bottom - popoverH;
    } else {
      const belowTop = anchor.bottom + 6;
      if (belowTop + popoverH <= viewportH - MARGIN) {
        desired = belowTop;
      } else {
        const aboveTop = anchor.top - popoverH - 6;
        desired = aboveTop >= MARGIN ? aboveTop : maxTop;
      }
    }
    return Math.max(MARGIN, Math.min(desired, maxTop));
  });

  function selectPreset(preset: CopyPreset) {
    onchange({ ...COPY_PRESETS[preset].options });
  }

  function updateFlag<K extends "underscores" | "escapeParens" | "trailingComma">(
    key: K,
    checked: boolean,
  ) {
    onchange({ ...value, [key]: checked });
  }
</script>

<div
  use:portal
  role="dialog"
  tabindex="-1"
  aria-label="Copy tag format"
  bind:offsetWidth={popoverW}
  bind:offsetHeight={popoverH}
  class="fixed z-50 w-72 max-w-[calc(100vw-24px)] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-xl border border-neutral-700 bg-neutral-900 p-3 shadow-2xl"
  style="top: {clampedTop}px; left: {clampedLeft}px;"
  onclick={(e) => e.stopPropagation()}
  onkeydown={(e) => {
    if (e.key === "Escape") onclose();
  }}
>
  <div class="mb-2 flex items-center justify-between">
    <h3 class="text-xs font-semibold uppercase tracking-wide text-neutral-400">
      Copy Format
    </h3>
    <button
      type="button"
      onclick={onclose}
      aria-label="Close copy format menu"
      class="text-sm leading-none text-neutral-500 transition-colors hover:text-neutral-200"
    >✕</button>
  </div>

  <div class="space-y-0.5">
    {#each presetEntries as [id, preset] (id)}
      {@const selected = value.preset === id}
      <button
        type="button"
        onclick={() => selectPreset(id)}
        class="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors {selected
          ? 'bg-[var(--rail-active-bg)] text-neutral-50'
          : 'text-neutral-300 hover:bg-neutral-800'}"
      >
        <span class="flex min-w-0 items-center gap-2">
          <span
            class="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border {selected
              ? 'border-accent-500'
              : 'border-neutral-600'}"
          >
            {#if selected}
              <span class="h-1.5 w-1.5 rounded-full bg-accent-500"></span>
            {/if}
          </span>
          <span class="truncate text-xs font-medium">{preset.label}</span>
        </span>
        <span class="shrink-0 font-mono text-[10px] text-neutral-400">{preset.hint}</span>
      </button>
    {/each}
  </div>

  <div class="my-2.5 h-px bg-neutral-800"></div>

  <div class="space-y-1.5 text-xs text-neutral-300">
    <label class="flex cursor-pointer items-center justify-between gap-2 rounded px-1 py-0.5 hover:bg-neutral-800/60">
      <span>Use underscores</span>
      <input
        type="checkbox"
        checked={value.underscores}
        onchange={(e) => updateFlag("underscores", e.currentTarget.checked)}
        class="accent-[var(--accent-500)]"
      />
    </label>
    <label class="flex cursor-pointer items-center justify-between gap-2 rounded px-1 py-0.5 hover:bg-neutral-800/60">
      <span>Escape parentheses</span>
      <input
        type="checkbox"
        checked={value.escapeParens}
        onchange={(e) => updateFlag("escapeParens", e.currentTarget.checked)}
        class="accent-[var(--accent-500)]"
      />
    </label>
    <label class="flex cursor-pointer items-center justify-between gap-2 rounded px-1 py-0.5 hover:bg-neutral-800/60">
      <span>Trailing comma</span>
      <input
        type="checkbox"
        checked={value.trailingComma}
        onchange={(e) => updateFlag("trailingComma", e.currentTarget.checked)}
        class="accent-[var(--accent-500)]"
      />
    </label>
  </div>

  <div class="mt-2.5 border-t border-neutral-800 pt-2.5 text-[11px]">
    <div class="mb-1 text-[10px] font-medium uppercase tracking-wide text-neutral-500">
      Preview
    </div>
    <div class="truncate font-mono text-neutral-200">
      <span class="text-neutral-500">Tag: </span>{formatCopiedTag(SAMPLE_TAG, value)}
    </div>
    <div class="mt-0.5 truncate font-mono text-[var(--accent-ink)]">
      <span class="text-neutral-500 tabular-nums">1.3×: </span>{formatWeightedTag(SAMPLE_TAG, 1.3, value)}
    </div>
  </div>
</div>
