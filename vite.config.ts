import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";

const cdnProxy = {
  "/__cdn": {
    target: "https://cdn.mooshieblob.com",
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/__cdn/, ""),
  },
};

export default defineConfig({
  plugins: [svelte(), tailwindcss()],
  server: { proxy: cdnProxy },
  preview: { proxy: cdnProxy },
});
