<script lang="ts">
  import {
    extractArtistsFromPrompt,
    extractPromptFromImageBytes,
    type ExtractedImagePrompt,
  } from "../promptInspector.js";
  import type { ArtistSearchHit } from "../types.js";

  interface Props {
    allEntries: ArtistSearchHit[];
    initialFile?: File | null;
    initialPrompt?: string;
    thumbUrlFor: (hit: ArtistSearchHit) => string;
    onclose: () => void;
    onopenArtist: (slug: string) => void;
    onloadToMixer: (items: Array<{ slug: string; tag: string; weight: number }>) => void;
    oncompare: (slugs: string[]) => void;
    onshowInGallery: (slugs: string[]) => void;
    onsendToMooshieUi?: (items: Array<{ tag: string; weight: number }>) => void;
  }

  let {
    allEntries,
    initialFile = null,
    initialPrompt = "",
    thumbUrlFor,
    onclose,
    onopenArtist,
    onloadToMixer,
    oncompare,
    onshowInGallery,
    onsendToMooshieUi,
  }: Props = $props();

  let promptText = $state("");
  let extractedMeta = $state<ExtractedImagePrompt | null>(null);
  let parseStatus = $state<"idle" | "reading" | "found" | "empty">("idle");
  let loadedFileName = $state("");
  let dropActive = $state(false);
  let fileInput = $state<HTMLInputElement | null>(null);

  $effect(() => {
    if (initialPrompt && !promptText) {
      promptText = initialPrompt;
    }
  });

  $effect(() => {
    const file = initialFile;
    if (file) {
      void handleFile(file);
    }
  });

  const inspectResult = $derived(extractArtistsFromPrompt(promptText, allEntries));

  async function handleFile(file: File) {
    parseStatus = "reading";
    loadedFileName = file.name;
    extractedMeta = null;
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const parsed = await extractPromptFromImageBytes(buf, file.type || file.name);
      if (parsed && parsed.rawPrompt.trim()) {
        extractedMeta = parsed;
        promptText = parsed.rawPrompt;
        parseStatus = "found";
      } else {
        parseStatus = "empty";
      }
    } catch {
      parseStatus = "empty";
    }
  }

  function onFileInputChange(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (file) void handleFile(file);
    (e.currentTarget as HTMLInputElement).value = "";
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dropActive = false;
    const file = e.dataTransfer?.files?.[0];
    if (file) void handleFile(file);
  }

  function displayTag(tag: string): string {
    return tag.replace(/^@+/, "").replace(/_/g, " ");
  }

  function toMixerItems() {
    return inspectResult.matches.map((m) => ({
      slug: m.hit.slug,
      tag: m.hit.tag,
      weight: m.weight,
    }));
  }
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
  aria-label="Inspect prompt or image"
>
  <button
    type="button"
    class="absolute inset-0 h-full w-full cursor-default"
    aria-label="Close"
    onclick={onclose}
  ></button>

  <div
    class="relative z-10 mx-4 flex w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-neutral-700 bg-neutral-900 shadow-2xl"
    style="max-height: 88vh;"
  >
    <div class="flex shrink-0 items-center justify-between border-b border-neutral-800 px-5 py-3.5">
      <div>
        <h2 class="text-sm font-semibold text-neutral-100">Inspect Image or Prompt</h2>
        <p class="text-xs text-neutral-400">
          Drop a generated PNG/WebP/JPEG or paste any prompt to extract artist styles.
        </p>
      </div>
      <button
        type="button"
        onclick={onclose}
        aria-label="Close"
        class="text-lg leading-none text-neutral-500 transition-colors hover:text-neutral-200"
      >✕</button>
    </div>

    <div class="flex-1 space-y-3 overflow-y-auto p-5">
      <!-- Image Dropzone -->
      <div
        role="button"
        tabindex="0"
        ondragover={(e) => { e.preventDefault(); dropActive = true; }}
        ondragleave={() => { dropActive = false; }}
        ondrop={onDrop}
        onclick={() => fileInput?.click()}
        onkeydown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fileInput?.click();
          }
        }}
        class="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-4 text-center transition-colors {dropActive
          ? 'border-accent-500 bg-[var(--rail-active-bg)]'
          : 'border-neutral-700 bg-neutral-950/70 hover:border-accent-500'}"
      >
        <span class="text-xs font-medium text-neutral-200">
          {#if parseStatus === "reading"}
            Reading metadata from {loadedFileName}…
          {:else}
            Drop an image here or <span class="text-[var(--accent-ink)] underline">choose a file</span>
          {/if}
        </span>
        <span class="text-[11px] text-neutral-500">
          Supports ComfyUI / MooshieUI, A1111 / Forge, and NovelAI PNG/WebP/JPEG metadata (runs locally)
        </span>
        {#if parseStatus === "found" && extractedMeta}
          <span class="mt-1 rounded-full border border-emerald-500/50 bg-emerald-600/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
            Extracted from {extractedMeta.sourceFormat} ({loadedFileName})
          </span>
        {:else if parseStatus === "empty"}
          <span class="mt-1 rounded-full border border-amber-500/50 bg-amber-500/10 px-2.5 py-0.5 text-[11px] text-amber-400">
            No embedded prompt metadata found in {loadedFileName} — paste the prompt below
          </span>
        {/if}
      </div>

      <input
        bind:this={fileInput}
        type="file"
        accept="image/png,image/webp,image/jpeg,.png,.webp,.jpg,.jpeg"
        class="hidden"
        onchange={onFileInputChange}
      />

      <!-- Prompt Textarea -->
      <div>
        <div class="mb-1 flex items-center justify-between">
          <label for="inspector-prompt-input" class="text-xs font-medium text-neutral-300">
            Prompt text
          </label>
          {#if promptText}
            <button
              type="button"
              onclick={() => {
                promptText = "";
                extractedMeta = null;
                parseStatus = "idle";
              }}
              class="text-[11px] text-neutral-400 transition-colors hover:text-neutral-200"
            >Clear</button>
          {/if}
        </div>
        <textarea
          id="inspector-prompt-input"
          rows="4"
          bind:value={promptText}
          placeholder="Paste any prompt (tags, weights, prose) to detect artists…"
          class="w-full rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 font-mono text-xs text-neutral-100 placeholder-neutral-500 focus:border-accent-500 focus:outline-none"
        ></textarea>
        {#if extractedMeta?.negativePrompt}
          <p class="mt-1 truncate text-[11px] text-neutral-500" title={extractedMeta.negativePrompt}>
            Negative: {extractedMeta.negativePrompt}
          </p>
        {/if}
      </div>

      <!-- Detected Artists -->
      <div class="border-t border-neutral-800 pt-3">
        <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-semibold text-neutral-200">
            {inspectResult.matches.length} {inspectResult.matches.length === 1 ? "artist" : "artists"} detected
          </span>
          {#if inspectResult.matches.length > 0}
            <div class="flex flex-wrap gap-1.5">
              <button
                type="button"
                onclick={() => {
                  onloadToMixer(toMixerItems());
                  onclose();
                }}
                class="rounded-md bg-accent-500 px-2.5 py-1 text-xs font-semibold text-[var(--accent-foreground)] transition-colors hover:bg-accent-400"
              >
                Load into Mixer
              </button>
              <button
                type="button"
                disabled={inspectResult.matches.length < 2}
                onclick={() => {
                  oncompare(inspectResult.matches.slice(0, 4).map((m) => m.hit.slug));
                  onclose();
                }}
                class="rounded-md border border-neutral-700 bg-neutral-800 px-2.5 py-1 text-xs text-neutral-200 transition-colors hover:border-accent-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Compare
              </button>
              <button
                type="button"
                onclick={() => {
                  onshowInGallery(inspectResult.matches.map((m) => m.hit.slug));
                  onclose();
                }}
                class="rounded-md border border-neutral-700 bg-neutral-800 px-2.5 py-1 text-xs text-neutral-200 transition-colors hover:border-accent-500"
              >
                Show in Gallery
              </button>
              {#if onsendToMooshieUi}
                <button
                  type="button"
                  onclick={() =>
                    onsendToMooshieUi?.(
                      inspectResult.matches.map((m) => ({ tag: m.hit.tag, weight: m.weight })),
                    )}
                  class="rounded-md border border-accent-500/70 bg-[var(--rail-active-bg)] px-2.5 py-1 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-accent-500 hover:text-[var(--accent-foreground)]"
                >
                  Send to MooshieUI
                </button>
              {/if}
            </div>
          {/if}
        </div>

        {#if inspectResult.matches.length === 0}
          <p class="rounded-lg border border-neutral-800 bg-neutral-950/50 py-6 text-center text-xs text-neutral-500">
            {promptText.trim()
              ? "No matching Anima artist tags found in that prompt."
              : "Detected artist style previews will appear here."}
          </p>
        {:else}
          <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
            {#each inspectResult.matches as m (m.hit.slug)}
              {@const url = thumbUrlFor(m.hit)}
              {@const hasWeight = Math.abs(m.weight - 1) >= 0.05}
              <button
                type="button"
                onclick={() => onopenArtist(m.hit.slug)}
                class="group overflow-hidden rounded-lg border border-neutral-700 bg-neutral-950 text-left transition-colors hover:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500"
              >
                <div class="relative aspect-3/4 w-full bg-neutral-800">
                  {#if url}
                    <img
                      src={url}
                      alt={m.hit.tag}
                      loading="lazy"
                      class="h-full w-full object-cover"
                    />
                  {:else}
                    <div class="flex h-full w-full items-center justify-center text-xs text-neutral-500">
                      no preview
                    </div>
                  {/if}
                  {#if hasWeight}
                    <span class="absolute left-1 top-1 rounded bg-accent-500 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-[var(--accent-foreground)]">
                      {m.weight.toFixed(1)}×
                    </span>
                  {/if}
                  <div
                    class="pointer-events-none absolute inset-x-0 bottom-0 px-2 pb-1.5 pt-6"
                    style="background: linear-gradient(to top, rgba(10,10,10,0.92) 8%, rgba(10,10,10,0.5) 60%, transparent 100%);"
                  >
                    <div class="truncate text-xs font-medium text-[var(--neutral-100)] group-hover:text-accent-400">
                      {displayTag(m.hit.tag)}
                    </div>
                    {#if m.matchedViaAlias}
                      <div class="truncate text-[10px] text-accent-400">aka {m.matchedViaAlias}</div>
                    {/if}
                  </div>
                </div>
              </button>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  </div>
</div>
