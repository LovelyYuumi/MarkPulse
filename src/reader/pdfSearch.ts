import { matches } from "../commands/find";

// Indexed by U+2E80…U+2EFF. Some PDF producers encode Chinese text with radical glyphs.
// Derived from https://www.unicode.org/Public/17.0.0/ucd/EquivalentUnifiedIdeograph.txt
// Copyright © Unicode, Inc. See licenses/Unicode.txt.
const radicals = Array.from(
  "⺀厂乛乚乙亻冂𠘨刀刂卜㔾小小兀尣尢𡯂巳幺彑𫜹忄心扌攵⺚旡日月歺母民氵氺灬爫爫丬牛犭王𤴔目示礻𥫗糹纟罓罒㓁冗𦉫羊𦍌𦍋耂肀聿肉𦥑艹艹艹虎衤覀西见角𧢲讠贝𧾷车辶辶辶邑钅長镸长门𨸏阝雨青韦页风飞食𩙿飠饣𩠐马骨鬼鱼鸟卤麦黄黾斉齐歯齿竜龙龜亀龟⻴⻵⻶⻷⻸⻹⻺⻻⻼⻽⻾⻿",
);

function normalize(text: string) {
  const folded = text.replace(/[\u2e80-\u2eff]/g, (char) => radicals[char.charCodeAt(0) - 0x2e80]);
  return folded.normalize("NFKC");
}

export function pdfMatches(text: string, query: string, sensitive = false) {
  const folded = normalize(text);
  const hits = matches(folded, normalize(query), sensitive);
  if (!hits.length || folded === text) return hits;

  // Convert positions in expanded ligatures or combined characters back to the text layer.
  const start: number[] = [],
    end: number[] = [];
  for (const part of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) {
    const n = normalize(part.segment).length;
    for (let i = 0; i < n; i++) {
      start.push(part.index);
      end.push(part.index + part.segment.length);
    }
  }
  return hits.map((hit) => ({ from: start[hit.from], to: end[hit.to - 1] }));
}
