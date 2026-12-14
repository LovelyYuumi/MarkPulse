import { pdfMatches } from "../src/reader/pdfSearch";
import { describe, it, expect } from "vitest";
import { pageScale, pixelRatio, validPage } from "../src/reader/pdf";
import { documentFormat } from "../src/documents/format";

describe("read-only PDF preview", () => {
  it("distinguishes actual PDF extensions from text file names", () => {
    expect(documentFormat("C:\\docs\\My Book.PdF").kind).toBe("pdf");
    expect(documentFormat("notes.pdf.md").kind).toBe("markdown");
    expect(documentFormat("notes.pdf.backup").kind).toBe("text");
  });
  it("fits page width and height and preserves explicit zoom", () => {
    const page = { width: 800, height: 1200 };
    expect(pageScale(0, 832, 632, page)).toBe(1);
    expect(pageScale(-1, 832, 632, page)).toBe(0.5);
    expect(pageScale(1.5, 832, 632, page)).toBe(1.5);
    expect(pageScale(-1, 632, 832, { width: 1200, height: 800 })).toBe(0.5);
  });
  it("limits memory per canvas while keeping Retina thumbnails sharp", () => {
    expect(pixelRatio(110, 150, 2, true)).toBe(2);
    expect(pixelRatio(110, 150, 4, true)).toBeLessThanOrEqual(2.5);
    const ratio = pixelRatio(6000, 9000, 3, false);
    expect(Math.floor(6000 * ratio) * Math.floor(9000 * ratio)).toBeLessThanOrEqual(8000000);
    expect(pixelRatio(16000, 10, 2, false) * 16000).toBeLessThanOrEqual(8192);
  });
  it("normalizes jump targets", () => {
    expect(validPage(NaN, 5)).toBe(1);
    expect(validPage(-1, 5)).toBe(1);
    expect(validPage(3, 5)).toBe(3);
    expect(validPage(9, 5)).toBe(5);
  });
});

it("matches printed Chinese radicals, fullwidth punctuation and ligatures at the source offsets", () => {
  expect(pdfMatches("湖边的⻛", "湖边的风")).toEqual([{ from: 0, to: 4 }]);
  expect(pdfMatches("沿着⽊栈道往前⾛，第⼀缕阳光", "木栈道往前走,第一")).toEqual([
    { from: 2, to: 11 },
  ]);
  expect(pdfMatches("☀️ ﬂower test", "FLOWER")).toEqual([{ from: 3, to: 8 }]);
  expect(pdfMatches("ﬂ船⻛", "风")).toEqual([{ from: 2, to: 3 }]);
});
