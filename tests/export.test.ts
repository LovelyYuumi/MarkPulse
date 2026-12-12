// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { standalone } from "../src/export/standalone";
import { themes } from "../src/themes/catalog";
const mock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock }));
const snapshot = {
  key: 9,
  name: "</title><script>attack()</script>",
  path: "/private/a.md",
  theme: themes[2],
  font: 19,
};
it("creates a complete offline document without executable input, local paths or controls", async () => {
  const text =
    "# Hello world\n\n[go](#hello-world) [file](private.txt) ![bad](missing.png)\n\n```js\nlet x = 'hello';\n```\n\n<script>alert(1)</script>";
  mock.mockRejectedValueOnce(Error("missing"));
  const { html, warnings } = await standalone({ ...snapshot, text });
  const doc = new DOMParser().parseFromString(html, "text/html");
  expect(doc.title).toBe(snapshot.name);
  expect(warnings).toBe(1);
  expect(doc.querySelector("script,button,img")).toBeNull();
  expect(doc.querySelector(".hljs-keyword")?.textContent).toBe("let");
  expect(doc.querySelector("a")?.hash).toBe("#section-0");
  expect(html).not.toContain("private.txt");
  expect(html).toContain(snapshot.theme.paper);
  expect(html).toContain("@media print");
  expect(document.querySelector(".paper")).toBeNull();
});
it("includes math fonts and image bytes without keeping relative paths", async () => {
  mock.mockResolvedValueOnce(new Uint8Array([137, 80, 78, 71]).buffer);
  HTMLImageElement.prototype.decode = async () => {};
  const { html, warnings } = await standalone({
    ...snapshot,
    text: "$a^2$\n\n![图](assets/demo%20x.png)",
  });
  expect(warnings).toBe(0);
  expect(mock).toHaveBeenCalledWith("image_bytes", { key: 9, relative: "assets/demo x.png" });
  expect(html).toContain("data:image/png;base64,");
  expect(html).not.toContain("assets/demo");
  expect(html).toContain("katex-html");
  expect(html).not.toContain("url(fonts/");
  expect(html).toContain("src:url(data:");
});
it("escapes tabular and literal content and retains the final line", async () => {
  const table = await standalone({ ...snapshot, path: "a.tsv", text: "name\tvalue\n<img>\t42" });
  expect(table.html).toContain("<td>&lt;img&gt;</td><td>42</td>");
  const literal = await standalone({
    ...snapshot,
    path: "log.txt",
    text: "<script>\n" + "行\n".repeat(9998) + "last",
  });
  expect(literal.html).toContain("&lt;script&gt;");
  expect(literal.html).toContain("last</code>");
});
it("expands frontmatter for paper and keeps it collapsible in HTML", async () => {
  const text = "---\nauthor: Reader\n---\n# Title";
  for (const format of ["pdf", "html"] as const) {
    const { html } = await standalone({ ...snapshot, format, text });
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector("details")?.open).toBe(format === "pdf");
  }
});
