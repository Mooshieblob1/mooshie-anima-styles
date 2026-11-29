<script lang="ts">
  interface Props {
    onclose: () => void;
  }

  let { onclose }: Props = $props();

  let tab = $state<"shortcuts" | "changelog">("shortcuts");

  const SHORTCUTS: Array<[string, string]> = [
    ["Type anywhere", "Auto-focus search input"],
    ["4 – 0", "Snap card grid size (4 = largest, 0 = smallest)"],
    ["Right-click card", "Copy artist tag in active format"],
    ["← / → in lightbox", "Previous / next artist"],
    ["Click lightbox image", "Toggle 1.8× detail zoom"],
    ["Esc", "Close active modal or popover"],
    ["Drag & drop image", "Extract artist tags from PNG / WebP / JPEG"],
  ];

  const WHATS_NEW: Array<{ title: string; detail: string }> = [
    {
      title: "Send to MooshieUI",
      detail: "Send an artist, weighted Style Mix, or comparison straight into MooshieUI via mooshieui:// (with automatic clipboard fallback).",
    },
    {
      title: "Drop Image / Prompt Inspector",
      detail: "Drop any generated image or paste a messy prompt to detect every artist style, preserve weights, and load into Mixer or Compare.",
    },
    {
      title: "Side-by-Side Compare",
      detail: "Pin 2–4 artists side-by-side with synced Image 1 / Image 2 flipping and synced detail zoom.",
    },
    {
      title: "Style Mixer & Copy Formats",
      detail: "Blend multiple artists with per-slot weights, lock keepers, roll random slots, and switch syntax presets (Anima, artist:, NovelAI, Danbooru).",
    },
    {
      title: "Visual Style Discovery & Aliases",
      detail: "Filter 2,255 top artists by 10 visual facets, jump to Similar Styles in the lightbox, and search aliases, comma lists, or -exclude terms.",
    },
    {
      title: "Shareable Links & Recent History",
      detail: "Share artists (?artist=), mixes (?mix=), and favourite packs (?pack=) by URL, and recall your last 60 viewed or copied artists.",
    },
  ];
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape") onclose();
  }}
/>

<div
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
        <table class="mb-4 w-full border-collapse">
          <tbody>
            {#each SHORTCUTS as [key, desc]}
              <tr class="border-b border-neutral-800 last:border-b-0">
                <td class="py-2 pr-3 font-mono font-medium text-[var(--accent-ink)] whitespace-nowrap">
                  {key}
                </td>
                <td class="py-2 text-neutral-300">{desc}</td>
              </tr>
            {/each}
          </tbody>
        </table>

        <h3 class="mb-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          Search Tips
        </h3>
        <ul class="mb-4 space-y-1.5 text-neutral-300">
          <li>
            <span class="font-mono text-[var(--accent-ink)]">dairi, ciloranko</span> — comma-separated OR lookup to view multiple artists at once.
          </li>
          <li>
            <span class="font-mono text-[var(--accent-ink)]">(@dairi:1.3)</span> — paste weighted tags straight into search; weight wrappers strip automatically.
          </li>
          <li>
            <span class="font-mono text-[var(--accent-ink)]">-chibi</span> — exclude matching tags, aliases, or personal notes.
          </li>
        </ul>

        <div class="rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-neutral-400">
          <span class="font-semibold text-neutral-200">Send to MooshieUI:</span> uses
          <span class="font-mono text-[var(--accent-ink)]">mooshieui://</span> deep links to hand off artists into the desktop app and automatically copies the formatted tags as a clipboard fallback.
        </div>
      {:else}
        <div class="space-y-3">
          {#each WHATS_NEW as item}
            <div class="rounded-lg border border-neutral-800 bg-neutral-950 p-3">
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
