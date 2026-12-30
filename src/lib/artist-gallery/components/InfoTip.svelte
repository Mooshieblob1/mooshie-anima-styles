<script lang="ts">
  import { portal } from "../portal.js";

  interface Props {
    text: string;
    class?: string;
  }

  let { text, class: className = "" }: Props = $props();

  let triggerEl = $state<HTMLButtonElement | null>(null);
  let open = $state(false);
  let coords = $state<{ left: number; top: number; below: boolean }>({
    left: 0,
    top: 0,
    below: false,
  });

  function updateCoords() {
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const maxW = Math.min(256, window.innerWidth - 16);
    const left = Math.max(
      8,
      Math.min(rect.left + rect.width / 2 - maxW / 2, window.innerWidth - maxW - 8),
    );
    const below = rect.top < 110;
    coords = {
      left,
      top: below ? rect.bottom + 6 : rect.top - 6,
      below,
    };
  }

  function show() {
    updateCoords();
    open = true;
  }

  function hide() {
    open = false;
  }

  function toggle(e: MouseEvent) {
    e.stopPropagation();
    if (open) {
      open = false;
    } else {
      show();
    }
  }

  $effect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (triggerEl && !triggerEl.contains(e.target as Node)) {
        open = false;
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        open = false;
      }
    };
    const onScroll = () => {
      open = false;
    };
    document.addEventListener("click", onOutside);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("click", onOutside);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  });
</script>

<span class="inline-flex items-center {className}">
  <button
    bind:this={triggerEl}
    type="button"
    class="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full text-[10px] font-medium leading-none text-neutral-500 transition-colors hover:text-neutral-200 focus-visible:text-neutral-200 focus:outline-none"
    aria-label={text}
    aria-expanded={open}
    tabindex={0}
    onmouseenter={show}
    onmouseleave={hide}
    onfocus={show}
    onblur={hide}
    onclick={toggle}
  >?</button>
</span>

{#if open}
  <div
    use:portal
    role="tooltip"
    class="pointer-events-none fixed z-[95] w-64 max-w-[calc(100vw-16px)] rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-2 text-xs leading-snug text-neutral-200 shadow-xl"
    style="left: {coords.left}px; top: {coords.top}px; {coords.below ? '' : 'transform: translateY(-100%);'}"
  >
    {text}
  </div>
{/if}
