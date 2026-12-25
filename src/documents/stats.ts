export interface DocumentStats {
  words: number;
  chars: number;
  lines: number;
  minutes: number;
}

const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const LATIN_WORD_RE = /[A-Za-z0-9]+(?:['’_-][A-Za-z0-9]+)*/g;

export function documentStats(text: string): DocumentStats {
  if (!text) return { words: 0, chars: 0, lines: 0, minutes: 0 };
  const cjk = text.match(CJK_RE)?.length ?? 0;
  const nonCjk = text.replace(CJK_RE, " ");
  const latin = nonCjk.match(LATIN_WORD_RE)?.length ?? 0;
  const words = cjk + latin;
  const chars = text.length;
  let lines = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) lines++;
  }
  const minutes = words ? Math.max(1, Math.ceil(cjk / 400 + latin / 200)) : 0;
  return { words, chars, lines, minutes };
}
