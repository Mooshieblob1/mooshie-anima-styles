# AGENTS.md

## Project Overview

A static single-page gallery for browsing artist style tags from the [Anima](https://civitai.com/models/118825/anima-pencil-xl) AI image generation model. Users search, browse, sort, favourite, and copy artist tags. All artist data (manifest, shards, search index, images) is served from a remote CDN, and the app has **zero backend/API of its own**.

## Commands

```bash
pnpm install      # install deps
pnpm dev          # vite dev server
pnpm build        # production build -> dist/
pnpm preview      # preview production build
```

There are no test, lint, or format commands configured. No CI workflows exist.

### Utility Scripts

- `node scripts/gen-icons.mjs` - regenerates the favicons and the 600x600 square `og-image.png` social thumbnail in `public/` from `src/icons/icon.png` using sharp. Run manually after changing the source icon.
- `node scripts/build-aliases.mjs` - fetches live artist shards (with local CSV fallback) and generates `src/lib/artist-gallery/aliases-index.ts` so alias search works offline/in-grid.
- `node scripts/build-style-index.mjs` - analyzes `p1` AVIF previews via sharp to generate `public/style-index.json` (visual style facets and top-10 nearest-neighbor slugs per artist; default `--min-posts=500`, caches raw feature vectors under `.tmp/style-index-cache/`).

## Tech Stack

- **Svelte 5** with runes (`$state`, `$derived`, `$effect`, `$props`, `$bindable`), not Svelte 4 syntax
- **TypeScript** (strict mode, `noEmit`)
- **Tailwind CSS v4** via `@tailwindcss/vite` plugin, imported as `@import "tailwindcss"` in `app.css` with no `tailwind.config` file
- **Vite 6** bundler
- **pnpm** package manager (workspace config disables native builds for esbuild/sharp/workerd)
- **Lenis** - smooth scroll library (only runtime dependency)

## Architecture

### Data Flow

```
CDN (cdn.mooshieblob.com)
  └─ manifest.json          -> describes shards, image base URL, search index path
       ├─ search.json       -> flat array of ArtistSearchHit (slug, tag, postCount, shard, imageId)
       └─ shards/{a..z,_}.json -> full ArtistEntry records keyed by slug
```

1. `App.svelte` passes a hardcoded manifest URL to `ArtistGalleryPage`
2. `ArtistGalleryStore` (Svelte 5 class with `$state` fields) initialises by fetching the manifest, then eagerly loads the search index
3. The gallery page renders cards from the search index; full shard data is fetched on-demand when opening the lightbox (for aliases)
4. Images are served as `.avif` files at `{imageBaseUrl}/{releasePrefix}/images/{imageId}.avif`

### Module Structure

All gallery logic lives in `src/lib/artist-gallery/` as a self-contained, portable module:

| File | Role |
|---|---|
| `types.ts` | All TypeScript interfaces (mirrors Python build scripts' output shapes) |
| `client.ts` | `createArtistGalleryClient()` - fetch-based data layer with in-memory caching |
| `store.svelte.ts` | `ArtistGalleryStore` class - reactive state using Svelte 5 runes; singleton per manifest URL |
| `portal.ts` | `portal` Svelte action moving overlays to `document.body` so modals and menus never clip |
| `tags.ts` | Copy tag formatting presets, weighted tag syntax, and `copyFormat` persistence |
| `search.ts` | Search query parser supporting aliases, comma-separated lookups, prompt weight stripping, and `-exclude` terms |
| `styles.ts` | Visual style facet metadata and lookup helpers over `public/style-index.json` |
| `urlState.ts` | URL query parser and serializer for deep-linked queries, artists, mixes, packs, facets, and similarity views |
| `mooshieLink.ts` | Builds and triggers `mooshieui://artist?tags=...` handoff links with canonical Anima tags |
| `promptInspector.ts` | Client-side PNG/WebP/JPEG metadata extractor and artist-tag detector for prompt/image inspection |
| `aliases-index.ts` | Auto-generated slug-to-aliases map built by `scripts/build-aliases.mjs` |
| `index.ts` | Barrel re-exports for the module |
| `components/ArtistGalleryPage.svelte` | Main page component - search, sort, pagination, favourites, categories, mixer, compare, inspector, style facets, recent history, URL sync |
| `components/ArtistLightbox.svelte` | Full-screen image preview with zoom, keyboard nav, copy/share/mix/compare/MooshieUI actions, style facets, and similar styles |
| `components/CopyFormatPopover.svelte` | Copy syntax preset and toggle popover (`@artist,`, `artist:`, NovelAI, Danbooru, bare) |
| `components/StyleMixerBar.svelte` | Sticky bottom multi-artist blender with per-slot weights, locks, randomize roll, compare/MooshieUI actions, and share links |
| `components/PromptInspectorModal.svelte` | Drop-image / paste-prompt artist detector with Load into Mixer, Compare, Gallery, and MooshieUI actions |
| `components/CompareModal.svelte` | Side-by-side 2-4 artist comparison dialog with synced Image 1/2 flip and synced detail zoom |
| `components/HelpChangelogModal.svelte` | Keyboard shortcuts, search/MooshieUI tips, What's New summary, and issue report link |
| `components/ArtistCard.svelte` | Standalone card component (used for external integrations; the gallery page inlines its own card rendering) |
| `components/ArtistHoverPreview.svelte` | Tooltip-style preview for embedding in other apps |
| `components/ColorPicker.svelte` | Custom HSV colour picker supporting standalone popovers and `inline` mode inside modals |
| `components/InfoTip.svelte` | Portaled instant hover/focus/click `?` help tooltip |
| `components/OverflowMenu.svelte` | Portaled `...` overflow action menu with viewport clamping and single-open coordination |
| `components/Skeleton.svelte` | Shared reduced-motion-safe skeleton placeholder |
| `components/Spinner.svelte` | Shared reduced-motion-safe SVG spinner primitive |

## UI & Design Language Rules

Follow all 10 UI rules across every component, modal, and copy change:

1. **No colored left borders on containers**: never use `border-l-*` accent stripes on cards, alerts, or headers. Use full rounded borders or hairline horizontal dividers (`border-b`).
2. **Show, don't tell**: omit explanatory `<p>` captions, helper lines under controls, and obvious modal subtitles. Put genuine nuance into a portaled `<InfoTip text="..." />`.
3. **Never nest or stack modals**: close or hide prior overlays before opening another modal, use inline controls (such as `<ColorPicker inline={true} />`) instead of modal-over-modal pickers, and attach `use:portal` to the sole top-level node of every fixed overlay.
4. **Plain, direct copy**: write short labels and status lines without marketing fluff, exclamation hype, or em dashes.
5. **Minimal chrome**: avoid nested bordered cards inside panels, duplicate links, and 5+ inline row action buttons. Separate sections with hairline borders and move secondary actions into `<OverflowMenu />`.
6. **Reserve badges for exceptions only**: keep badges/pills for rare status signals or active working-set counts. Render routine counts and facets as muted inline text separated by `·`.
7. **Zero layout shift (CLS = 0)**: set explicit `width`/`height` or fixed `aspect-ratio` on images and media frames, add `tabular-nums` to numeric readouts, keep steady control slots, and do not gate initial above-the-fold cards behind entrance animations.
8. **Full row and card clickability**: make cards and mixer slots act as primary click targets with keyboard `Enter`/`Space` handling (`e.target === e.currentTarget`) and `stopPropagation()` on nested buttons; never nest `<button>` inside `<button>`.
9. **Standard app patterns**: use `<OverflowMenu />`, `<InfoTip />`, portaled dialogs, and segmented controls.
10. **One loading system**: use `<Spinner />` and layout-matched `<Skeleton />` exclusively; never write ad-hoc `animate-spin` / `animate-pulse` elements, `⟳` glyphs, or bare `"Loading..."` placeholders.

## Gotchas

- **`ArtistGalleryPage` is the real card renderer**, not `ArtistCard`. The page inlines card markup directly for performance (favourites, categories, copy-on-right-click, animations). `ArtistCard` exists as a simpler standalone component for external consumers.
- **Light theme is implemented by inverting Tailwind's neutral scale** via CSS custom properties in `app.css` (`.light` class on `<html>`). The codebase authors all styles for dark mode, and light mode flips the palette. Don't add separate light-mode utility classes.
- **No router** - it's a single page. The entire app mounts into `#app`.
- **`a11y_label_has_associated_control` warning is suppressed** in `svelte.config.js`.
- **Favourites and state persist in `localStorage`** (`favourites`, `favCategories`, `favNotes`, `theme`, `cardSliderVal`, `cardStyle`, `infiniteScroll`, `globalVariant`, `variantOverrides`, `copyFormat`, `styleMixer`, `artistHistory` keys). Import/export uses a `{ version: 1, favourites, categories, notes }` JSON shape.
- **Static auxiliary indices**: `public/style-index.json` (served next to the app and optional on failure) powers visual style facets and similar-artist lookups without modifying remote CDN manifests; `aliases-index.ts` supplies alias metadata for grid search.
- **Local CDN proxy**: `vite.config.ts` proxies `/__cdn` to `https://cdn.mooshieblob.com` during local `dev`/`preview` (`App.svelte` uses `/__cdn/...` on `localhost`/`127.0.0.1` so index JSON fetches avoid production-origin CORS blocks while keeping production builds untouched).
- **Image preloading**: a sliding window of ±4 pages (or lookahead batch in infinite scroll mode) preloads images into a `Map<string, HTMLImageElement>` cache.
- **Uniqueness sort** uses a log-normal distribution (mu=5.5, sigma=1.8) with random jitter to surface "hidden gem" artists. The jitter regenerates each time the user clicks "Rotate".
- **Keyboard hotkeys**: keys `4` to `0` snap card size to preset densities; any printable character auto-focuses the search bar. Both are suppressed inside inputs/textareas.
- **Security headers** are in `public/_headers` (Cloudflare Pages format); CSP restricts `img-src` and `connect-src` to `self` + `cdn.mooshieblob.com`.

## Deployment

Static site deployed to **Cloudflare Pages**. The `public/_headers` file provides security headers (CSP, X-Frame-Options, CORS restricted to `anima.mooshieblob.com`). The `.wrangler/` directory is present for local Cloudflare tooling.

## Style Conventions

- Tailwind utility classes for all styling; minimal custom CSS (only `app.css` overrides and a card slide-in animation in a `<style>` block)
- Svelte 5 runes exclusively (no `$:` reactive statements, no `export let`, no stores from `svelte/store`)
- Component props defined via `interface Props` + `$props()` destructuring
- Event handlers use `on{event}` prop pattern (e.g., `onclose`, `oninsertTag`), not Svelte 4 `on:event` directives
- Functions prefixed with `display` for UI formatting (e.g., `displayTag`), `format` for number formatting (e.g., `formatCount`)
