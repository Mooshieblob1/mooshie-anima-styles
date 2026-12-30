<script module lang="ts">
  export interface OverflowMenuItem {
    id: string;
    label: string;
    onclick: (e: MouseEvent) => void;
    active?: boolean;
    danger?: boolean;
    disabled?: boolean;
    dividerBefore?: boolean;
    hint?: string;
  }
</script>

<script lang="ts">
  import { portal } from "../portal.js";

  interface Props {
    items: OverflowMenuItem[];
    label?: string;
    buttonClass?: string;
    align?: "left" | "right";
    stopPropagation?: boolean;
    onopen?: () => void;
  }

  let {
    items,
    label = "More actions",
    buttonClass = "flex h-7 w-7 items-center justify-center rounded-md border border-neutral-700 bg-neutral-800 text-neutral-300 transition-colors hover:border-accent-500 hover:text-neutral-100",
    align = "right",
    stopPropagation = true,
    onopen,
  }: Props = $props();

  let open = $state(false);
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let menuEl = $state<HTMLDivElement | null>(null);
  let menuW = $state(180);
  let menuH = $state(160);
  let triggerRect = $state<{ left: number; right: number; top: number; bottom: number }>({
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  });

  const coords = $derived.by(() => {
    const margin = 8;
    const vw = typeof window === "undefined" ? 1280 : window.innerWidth;
    const vh = typeof window === "undefined" ? 800 : window.innerHeight;
    const desiredLeft = align === "right" ? triggerRect.right - menuW : triggerRect.left;
    const left = Math.max(margin, Math.min(desiredLeft, vw - menuW - margin));

    const belowTop = triggerRect.bottom + 4;
    const aboveTop = triggerRect.top - menuH - 4;
    let top: number;
    if (belowTop + menuH <= vh - margin) {
      top = belowTop;
    } else if (aboveTop >= margin) {
      top = aboveTop;
    } else {
      top = Math.max(margin, vh - menuH - margin);
    }
    return { left, top };
  });

  function measureTrigger() {
    if (!triggerEl) return;
    const r = triggerEl.getBoundingClientRect();
    triggerRect = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }

  function toggle(e: MouseEvent) {
    if (stopPropagation) e.stopPropagation();
    if (open) {
      open = false;
      return;
    }
    window.dispatchEvent(new CustomEvent("anima-close-menus"));
    onopen?.();
    measureTrigger();
    open = true;
  }

  function handleItemClick(item: OverflowMenuItem, e: MouseEvent) {
    if (stopPropagation) e.stopPropagation();
    if (item.disabled) return;
    open = false;
    item.onclick(e);
  }

  $effect(() => {
    if (!open) return;
    const onCloseSignal = () => {
      open = false;
    };
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && (triggerEl?.contains(target) || menuEl?.contains(target))) return;
      open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        open = false;
      }
    };
    const onScrollOrResize = () => {
      open = false;
    };
    window.addEventListener("anima-close-menus", onCloseSignal);
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("click", onOutside);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("anima-close-menus", onCloseSignal);
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("click", onOutside);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  });
</script>

<button
  bind:this={triggerEl}
  type="button"
  onclick={toggle}
  aria-label={label}
  title={label}
  aria-haspopup="menu"
  aria-expanded={open}
  class={buttonClass}
>
  <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">
    <circle cx="3.5" cy="8" r="1.25" />
    <circle cx="8" cy="8" r="1.25" />
    <circle cx="12.5" cy="8" r="1.25" />
  </svg>
</button>

{#if open}
  <div
    use:portal
    bind:this={menuEl}
    bind:offsetWidth={menuW}
    bind:offsetHeight={menuH}
    role="menu"
    tabindex="-1"
    aria-label={label}
    class="fixed z-[80] min-w-44 max-w-[calc(100vw-16px)] rounded-lg border border-neutral-700 bg-neutral-900 py-1 shadow-xl"
    style="top: {coords.top}px; left: {coords.left}px;"
    onclick={(e) => {
      if (stopPropagation) e.stopPropagation();
    }}
    onkeydown={(e) => {
      if (e.key === "Escape") open = false;
    }}
  >
    {#each items as item (item.id)}
      {#if item.dividerBefore}
        <div class="my-1 h-px bg-neutral-800" role="separator"></div>
      {/if}
      <button
        type="button"
        role="menuitem"
        disabled={item.disabled}
        onclick={(e) => handleItemClick(item, e)}
        class="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 {item.danger
          ? 'text-red-400 hover:bg-neutral-800'
          : item.active
            ? 'bg-[var(--rail-active-bg)] text-[var(--accent-ink)]'
            : 'text-neutral-200 hover:bg-neutral-800'}"
      >
        <span class="truncate">{item.label}</span>
        {#if item.hint}
          <span class="shrink-0 font-mono text-[10px] text-neutral-500">{item.hint}</span>
        {/if}
      </button>
    {/each}
  </div>
{/if}
