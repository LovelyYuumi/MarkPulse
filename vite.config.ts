import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

import { pdfAssets } from "./scripts/pdf-assets.mjs";

export default defineConfig({
  publicDir: pdfAssets(),
  plugins: [svelte()],
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  build: {
    target: "es2022",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/@codemirror/view/") || id.includes("/@codemirror/state/"))
            return "editor-core";
        },
      },
    },
  },
});
