import { compilePreview } from "./render";

self.onmessage = ({
  data: { version, text, outline, split, allowRemote },
}: MessageEvent<{
  version: number;
  text: string;
  outline: boolean;
  split: boolean;
  allowRemote?: boolean;
}>) => {
  self.postMessage({ version, ...compilePreview(text, outline, split, allowRemote) });
};
