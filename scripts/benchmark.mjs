import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const exe = process.argv[2] || "src-tauri/target/release/examples/reader_bench";
const count = Number(process.argv[3] || 30);
const dir = mkdtempSync(join(tmpdir(), "mp-bench-"));
const fixture = join(dir, "sample.md");
const row = "Read and write · 中英文阅读与排版测试。**Markdown** text and `code`.";
const run = () => {
  const start = performance.now();
  const result = JSON.parse(
    execFileSync(exe, [fixture], { encoding: "utf8", timeout: 50000 }).trim().split("\n").at(-1),
  );
  console.log(JSON.stringify({ ...result, processMs: Math.round(performance.now() - start) }));
  return result.elapsed;
};
try {
  writeFileSync(
    fixture,
    "# MarkPulse\n\n" + (row + "\n\n").repeat(Math.floor(50000 / Buffer.byteLength(row + "\n\n"))),
  );
  const times = Array.from({ length: count }, run).sort((a, b) => a - b);
  const percentile = (p) => times[Math.ceil(times.length * p) - 1];
  console.log("Fresh process to rendered document (ms)", {
    count,
    p50: percentile(0.5),
    p95: percentile(0.95),
    over: times.filter((v) => v >= 500).length,
  });
  for (const lines of [5000, 10000]) {
    const block = [
      "## Reading",
      "",
      row,
      "",
      "- 文本",
      "- Text",
      "",
      "```text",
      "print(123)",
      "```",
    ];
    const text = Array.from({ length: lines }, (_, i) =>
      i === 0 ? "# Stress " + lines : block[i % block.length],
    ).join("\n");
    writeFileSync(fixture, text);
    run();
  }
} finally {
  unlinkSync(fixture);
  rmdirSync(dir);
}
