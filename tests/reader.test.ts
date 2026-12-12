import { describe, expect, it } from "vitest";
import { render, compilePreview, headings } from "../src/reader/render";

describe("reader", () => {
  it("preserves source line numbers and GFM blocks", () => {
    const html = render(
      "# 标题\n\n- [x] 完成\n- [ ] 未完成\n\n| A | B |\n|---|---|\n| ~~x~~ | https://example.com |",
    );
    expect(html).toContain('data-source-line="1"');
    expect(html).toContain('data-source-line="3"');
    expect(html).toContain("checked disabled");
    expect(html).toContain("<table>");
    expect(html).toContain("<s>x</s>");
    expect(html).toContain('href="https://example.com"');
  });
  it("keeps footnotes", () =>
    expect(render("文档[^1]\n\n[^1]: text")).toContain('class="footnotes"'));
  it("escapes active HTML and fence labels", () => {
    const html = render(
      '<script>alert(1)</script>\n\n```"><img\n<x>\n```\n\n[evil](javascript:alert(1))',
    );
    expect(html).not.toMatch(/<script|<img|href="javascript/);
    expect(html).toContain("&lt;x&gt;");
  });
  it("does not request external images", () => {
    const html = render("![pic](https://example.org/a.png) ![内](assets/a.png)");
    expect(html).not.toContain("https://");
    expect(html).toContain('data-path="assets/a.png"');
  });
});

it("keeps worker output, outline and line metadata in sync for a 10,000 line document", () => {
  const text = "# 第一章\n" + "Large document 中英文排版\n".repeat(9997) + "\n## 第 10000 行";
  const result = compilePreview(text, true, true);
  expect(result.html).toEqual(render(text));
  expect(result.toc).toEqual(headings(text));
  expect(result.toc?.at(-1)?.line).toBe(10000);
});
