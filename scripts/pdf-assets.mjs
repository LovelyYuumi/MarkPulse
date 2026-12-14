// Keep PDF.js resources local and independent of the opening Markdown bundle.
import { cpSync, copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

export function pdfAssets() {
  const src = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  const root = ".vite/public";
  const out = join(root, "pdf");
  mkdirSync(out, { recursive: true });
  for (const folder of ["cmaps", "standard_fonts", "iccs", "wasm"]) {
    cpSync(join(src, folder), join(out, folder), {
      recursive: true,
      filter: (path) => !path.includes("quickjs"),
    });
  }
  copyFileSync("licenses/Unicode.txt", join(out, "LICENSE_UNICODE"));
  copyFileSync(join(src, "LICENSE"), join(out, "LICENSE"));
  copyFileSync(join(src, "legacy/build/pdf.worker.min.mjs"), join(out, "worker.js"));
  return root;
}
