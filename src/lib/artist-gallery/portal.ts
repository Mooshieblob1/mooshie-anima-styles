/**
 * Svelte action that moves an element to `document.body`, so overlays and
 * floating menus never get clipped by overflow or transform ancestors.
 * Put `use:portal` on the sole top-level node of a component or `{#if}` branch.
 */
export function portal(node: HTMLElement) {
  const active = document.activeElement;
  document.body.appendChild(node);
  if (active instanceof HTMLElement && active !== document.activeElement && node.contains(active)) {
    active.focus({ preventScroll: true });
  }
  return {
    destroy() {
      node.remove();
    },
  };
}
