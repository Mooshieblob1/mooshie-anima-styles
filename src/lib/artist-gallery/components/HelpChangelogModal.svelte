<script lang="ts">
  import { portal } from "../portal.js";

  interface Props {
    onclose: () => void;
  }

  let { onclose }: Props = $props();

  let tab = $state<"shortcuts" | "changelog">("shortcuts");

  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onclose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const SHORTCUTS: Array<[string, string]> = [
    ["Type anywhere", "Focus search input"],
    ["4 to 0", "Snap card grid size (4 largest, 0 smallest)"],
    ["Right-click card", "Copy artist tag in active format"],
    ["Left / Right in lightbox", "Previous / next artist"],
    ["Click lightbox image", "Toggle 1.8× zoom"],
    ["Esc", "Close active modal or menu"],
    ["Drop image", "Extract artist tags from PNG, WebP, or JPEG"],
  ];

  const SEARCH_TIPS: Array<[string, string]> = [
    ["dairi, ciloranko", "Comma-separated OR search for multiple artists."],
    ["(@dairi:1.3)", "Paste weighted tags; weight wrappers strip automatically."],
    ["-chibi", "Exclude matching tags, aliases, or notes."],
  ];

  const WHATS_NEW: Array<{ title: string; detail: string }> = [
    {
      title: "Send to MooshieUI",
      detail: "Send an artist, weighted mix, or comparison into MooshieUI via mooshieui:// with clipboard fallback.",
    },
    {
      title: "Image & Prompt Inspector",
      detail: "Drop a generated image or paste a prompt to detect artist tags, keep weights, and load into Mixer or Compare.",
    },
    {
      title: "Side-by-Side Compare",
      detail: "Pin 2-4 artists with synced Image 1 and Image 2 flipping and synced detail zoom.",
    },
    {
      title: "Style Mixer & Copy Formats",
      detail: "Blend artists with per-slot weights, lock keepers, roll random slots, and switch prompt syntax presets.",
    },
    {
      title: "Visual Facets & Aliases",
      detail: "Filter top artists by 10 visual facets, browse similar styles in the lightbox, and search aliases or -exclude terms.",
    },
    {
      title: "Share Links & Recent History",
      detail: "Share artists (?artist=), mixes (?mix=), and packs (?pack=) by URL, and revisit recent artists.",
    },
  ];
</script>

<div
  use:portal
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
  role="dialog"
  aria-modal="true"
  aria-label="Shortcuts and What's New"
>
  <button
    type="button"
    class="absolute inset-0 h-full w-full cursor-default"
    aria-label="Close"
    onclick={onclose}
  ></button>

  <div
    class="relative z-10 mx-4 flex w-full max-w-lg flex-col overflow-hidden rounded-xl border border-neutral-700 bg-neutral-900 shadow-2xl"
    style="max-height: 88vh;"
  >
    <div class="flex shrink-0 items-center justify-between border-b border-neutral-800 px-5 py-3.5">
      <div class="flex items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-950 p-1">
        <button
          type="button"
          onclick={() => (tab = "shortcuts")}
          class="rounded-md px-3 py-1 text-xs font-medium transition-colors {tab === 'shortcuts'
            ? 'bg-accent-500 text-[var(--accent-foreground)]'
            : 'text-neutral-400 hover:text-neutral-200'}"
        >
          Shortcuts &amp; Tips
        </button>
        <button
          type="button"
          onclick={() => (tab = "changelog")}
          class="rounded-md px-3 py-1 text-xs font-medium transition-colors {tab === 'changelog'
            ? 'bg-accent-500 text-[var(--accent-foreground)]'
            : 'text-neutral-400 hover:text-neutral-200'}"
        >
          What's New
        </button>
      </div>
      <button
        type="button"
        onclick={onclose}
        aria-label="Close"
        class="text-lg leading-none text-neutral-500 transition-colors hover:text-neutral-200"
      >✕</button>
    </div>

    <div class="flex-1 overflow-y-auto p-5 text-xs">
      {#if tab === "shortcuts"}
        <h3 class="mb-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          Keyboard &amp; Mouse Shortcuts
        </h3>
        <table class="mb-5 w-full border-collapse">
          <tbody>
            {#each SHORTCUTS as [key, desc]}
              <tr class="border-b border-neutral-800 last:border-b-0">
                <td class="whitespace-nowrap py-2 pr-3 font-mono font-medium text-[var(--accent-ink)]">
                  {key}
                </td>
                <td class="py-2 text-neutral-300">{desc}</td>
              </tr>
            {/each}
          </tbody>
        </table>

        <h3 class="mb-2 border-t border-neutral-800 pt-4 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          Search Syntax
        </h3>
        <table class="mb-4 w-full border-collapse">
          <tbody>
            {#each SEARCH_TIPS as [syntax, desc]}
              <tr class="border-b border-neutral-800 last:border-b-0">
                <td class="whitespace-nowrap py-2 pr-3 font-mono font-medium text-[var(--accent-ink)]">
                  {syntax}
                </td>
                <td class="py-2 text-neutral-300">{desc}</td>
              </tr>
            {/each}
          </tbody>
        </table>

        <div class="border-t border-neutral-800 pt-3 text-neutral-400">
          <span class="font-semibold text-neutral-200">MooshieUI:</span> Opens
          <span class="font-mono text-[var(--accent-ink)]">mooshieui://</span> links and copies formatted tags to the clipboard.
        </div>
      {:else}
        <div>
          {#each WHATS_NEW as item}
            <div class="border-b border-neutral-800 py-3 first:pt-0 last:border-b-0 last:pb-0">
              <div class="font-semibold text-[var(--accent-ink)]">{item.title}</div>
              <p class="mt-1 leading-relaxed text-neutral-300">{item.detail}</p>
            </div>
          {/each}
        </div>
      {/if}
    </div>

    <div class="flex shrink-0 items-center justify-between border-t border-neutral-800 bg-neutral-950/60 px-5 py-2.5 text-xs text-neutral-400">
      <span>Missing or broken artist?</span>
      <a
        href="https://github.com/Mooshieblob1/mooshie-anima-styles/issues/new"
        target="_blank"
        rel="noopener noreferrer"
        class="font-medium text-[var(--accent-ink)] hover:underline"
      >
        Report on GitHub ↗
      </a>
    </div>
  </div>
</div>
