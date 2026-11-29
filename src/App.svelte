<script lang="ts">
  import ArtistGalleryPage from "./lib/artist-gallery/components/ArtistGalleryPage.svelte";

  const PROD_MANIFEST_URL =
    "https://cdn.mooshieblob.com/20260425_anima_all_artists/indices/manifest.json";
  const isLocalDevHost =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
  const MANIFEST_URL = isLocalDevHost
    ? "/__cdn/20260425_anima_all_artists/indices/manifest.json"
    : PROD_MANIFEST_URL;
</script>

<div class="h-screen w-screen overflow-hidden bg-neutral-950">
  <ArtistGalleryPage manifestUrl={MANIFEST_URL} />
</div>
