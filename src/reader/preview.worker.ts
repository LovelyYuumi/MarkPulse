import { compilePreview } from "./render";

self.onmessage = ({
  data: { version, text, outline, split },
}: MessageEvent<{ version: number; text: string; outline: boolean; split: boolean }>) => {
  self.postMessage({ version, ...compilePreview(text, outline, split) });
};
