import { describe, expect, it } from "vitest";
import { render } from "../src/reader/render";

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
