export interface TreeEntry {
  path: string;
  name: string;
  is_dir: boolean;
  supported: boolean;
  ext: string;
}

export interface WorkspaceFile {
  path: string;
  relative: string;
  name: string;
}

export interface FolderSnapshot {
  root: string;
  name: string;
  entries: TreeEntry[];
  files: WorkspaceFile[];
}

export interface SearchMatch {
  line: number;
  column: number;
  preview: string;
  match_start: number;
  match_end: number;
}

export interface SearchFileHit {
  path: string;
  relative: string;
  name: string;
  matches: SearchMatch[];
}

export type SidebarTab = "files" | "outline" | "charts" | "search";

export interface TocEntry {
  line: number;
  level: number;
  title: string;
}
