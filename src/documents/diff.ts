export interface DiffRow {
  kind: "same" | "add" | "del";
  oldLine?: number;
  newLine?: number;
  text: string;
}

const MAX_DP_CELLS = 250000;

export function diffLines(
  localText: string,
  diskText: string,
): { rows: DiffRow[]; truncated: boolean } {
  const a = localText.split("\n");
  const b = diskText.split("\n");

  let prefix = 0;
  const minLen = Math.min(a.length, b.length);
  while (prefix < minLen && a[prefix] === b[prefix]) prefix++;

  let suffix = 0;
  while (suffix < minLen - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) {
    suffix++;
  }

  const aMid = a.slice(prefix, a.length - suffix);
  const bMid = b.slice(prefix, b.length - suffix);

  const rows: DiffRow[] = [];
  const contextStart = Math.max(0, prefix - 3);
  for (let i = contextStart; i < prefix; i++) {
    rows.push({ kind: "same", oldLine: i + 1, newLine: i + 1, text: a[i] });
  }

  let truncated = false;
  if (aMid.length * bMid.length > MAX_DP_CELLS) {
    truncated = true;
    const limit = 200;
    for (let i = 0; i < Math.min(aMid.length, limit); i++) {
      rows.push({ kind: "del", oldLine: prefix + i + 1, text: aMid[i] });
    }
    for (let j = 0; j < Math.min(bMid.length, limit); j++) {
      rows.push({ kind: "add", newLine: prefix + j + 1, text: bMid[j] });
    }
  } else {
    const m = aMid.length;
    const n = bMid.length;
    const dp: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] =
          aMid[i] === bMid[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0,
      j = 0;
    while (i < m && j < n) {
      if (aMid[i] === bMid[j]) {
        rows.push({
          kind: "same",
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
          text: aMid[i],
        });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        rows.push({ kind: "del", oldLine: prefix + i + 1, text: aMid[i] });
        i++;
      } else {
        rows.push({ kind: "add", newLine: prefix + j + 1, text: bMid[j] });
        j++;
      }
    }
    while (i < m) {
      rows.push({ kind: "del", oldLine: prefix + i + 1, text: aMid[i] });
      i++;
    }
    while (j < n) {
      rows.push({ kind: "add", newLine: prefix + j + 1, text: bMid[j] });
      j++;
    }
  }

  const suffixCount = Math.min(3, suffix);
  for (let k = 0; k < suffixCount; k++) {
    const aIdx = a.length - suffix + k;
    const bIdx = b.length - suffix + k;
    rows.push({ kind: "same", oldLine: aIdx + 1, newLine: bIdx + 1, text: a[aIdx] });
  }

  return { rows, truncated };
}
