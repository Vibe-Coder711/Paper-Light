import { invoke } from "@tauri-apps/api/core";

export interface Boot {
  nonce: number;
  engine_error: string | null;
  prefs: string;
  include: string[];
  exclude: string[];
  startup_files: string[];
  data_dir: string;
  version: string;
  is_windows: boolean;
  is_android: boolean;
}
export interface PdfRow {
  id: number; path: string; name: string; folder: string; size: number; mtime: number; pages: number;
  last_opened: number; last_page: number; progress: number; favorite: boolean; annotated: boolean;
}
export interface OpenInfo {
  id: number; pages: number; sizes: [number, number][]; title: string; encrypted: boolean;
  read_only: string | null; has_recovery: boolean;
}
export interface OpenResult { info: OpenInfo; row: PdfRow; path: string }
export interface PageData {
  origin: [number, number]; size: [number, number]; rotation: number; text: string; boxes: number[];
  chars?: string[];
}
export interface AnnotInfo {
  page: number; index: number; kind: string; contents: string; snippet: string; rect: [number, number, number, number]; star: boolean;
}
export interface SearchHit { page: number; rects: [number, number, number, number][] }
export interface DocInfo {
  title: string; author: string; subject: string; producer: string; created: string; pages: number; size: number; path: string;
}
export interface Query {
  search?: string; filter?: string; folder?: string; sort?: string; desc?: boolean; limit?: number; offset?: number;
}
export interface AnnotSpec {
  kind: string; color: [number, number, number];
  quads?: [number, number, number, number][]; strokes?: [number, number][][]; width?: number;
  rect?: [number, number, number, number]; point?: [number, number]; text?: string; snippet?: string;
}
export interface Bookmark { id: number; pdf_id: number; page: number; label: string; name: string; path: string }
export interface StarRow { pdf_id: number; page: number; snippet: string; name: string; path: string }
export interface FolderRow { folder: string; count: number }
export interface ScanProgress { found: number; dirs: number; current: string; done: boolean }
export interface Hist { undo: number; redo: number; page: number | null }
export interface SaveState { doc: number; state: "saving" | "saved" | "error"; message: string }

export const api = {
  boot: () => invoke<Boot>("boot"),
  setPrefs: (json: string) => invoke<void>("set_prefs", { json }),
  listDrives: () => invoke<string[]>("list_drives"),
  addRoot: (path: string, kind: "include" | "exclude", background: boolean) => invoke<void>("add_root", { path, kind, background }),
  removeRoot: (path: string, background: boolean) => invoke<void>("remove_root", { path, background }),
  startScan: (roots?: string[]) => invoke<void>("start_scan", { roots: roots ?? null }),
  cancelScan: () => invoke<void>("cancel_scan"),
  setBackground: (enabled: boolean) => invoke<void>("set_background", { enabled }),
  queryLibrary: (q: Query) => invoke<{ rows: PdfRow[]; total: number }>("query_library", { q }),
  listFolders: () => invoke<FolderRow[]>("list_folders"),
  listStars: () => invoke<StarRow[]>("list_stars"),
  listBookmarks: (pdfId: number | null) => invoke<Bookmark[]>("list_bookmarks", { pdfId }),
  toggleBookmark: (pdfId: number, page: number, label: string) => invoke<boolean>("toggle_bookmark", { pdfId, page, label }),
  setFavorite: (id: number, fav: boolean) => invoke<void>("set_favorite", { id, fav }),
  setProgress: (id: number, page: number, pages: number) => invoke<void>("set_progress", { id, page, pages }),
  openPdf: (path: string, password?: string) => invoke<OpenResult>("open_pdf", { path, password: password ?? null }),
  closePdf: (id: number) => invoke<void>("close_pdf", { id }),
  saveNow: (id: number) => invoke<void>("save_now", { id }),
  pageData: (id: number, page: number) => invoke<PageData>("page_data", { id, page }),
  pageText: (id: number, page: number) => invoke<string>("page_text", { id, page }),
  pageImageB64: (id: number, page: number, width: number) => invoke<string>("page_image_b64", { id, page, width }),
  docInfo: (id: number) => invoke<DocInfo>("doc_info", { id }),
  searchDoc: (id: number, query: string, matchCase: boolean) => invoke<SearchHit[]>("search_doc", { id, query, matchCase }),
  addAnnot: (id: number, page: number, spec: AnnotSpec) => invoke<Hist>("add_annot", { id, page, spec }),
  deleteAnnot: (id: number, page: number, index: number) => invoke<Hist>("delete_annot", { id, page, index }),
  undoAnnot: (id: number) => invoke<Hist>("undo_annot", { id }),
  redoAnnot: (id: number) => invoke<Hist>("redo_annot", { id }),
  deletePdf: (path: string) => invoke<void>("delete_pdf", { path }),
  listAnnots: (id: number) => invoke<AnnotInfo[]>("list_annots", { id }),
  recoverApply: (id: number) => invoke<number>("recover_apply", { id }),
  recoverDiscard: (path: string) => invoke<void>("recover_discard", { path }),
  cacheInfo: () => invoke<{ thumbnails_bytes: number; backups_bytes: number }>("cache_info"),
  clearCache: (includeBackups: boolean) => invoke<void>("clear_cache", { includeBackups }),
  revealFile: (path: string) => invoke<void>("reveal_file", { path }),
};

export let isAndroid = false;
let nonce = 0;
let base = "pl://localhost";
export function setImageBase(b: Boot) {
  nonce = b.nonce;
  // Windows and Android both serve custom protocols as http://<name>.localhost
  base = b.is_windows || b.is_android ? "http://pl.localhost" : "pl://localhost";
  isAndroid = b.is_android;
  if (b.is_android) document.documentElement.classList.add("android");
}
export const pageUrl = (doc: number, page: number, width: number, ver: number) => `${base}/r/${nonce}/${doc}/${page}/${width}?v=${ver}`;
export const thumbUrl = (id: number, mtime: number, width: number) => `${base}/t/${nonce}/${id}/${mtime}/${width}`;

export const errText = (e: unknown): string => (typeof e === "string" ? e : e instanceof Error ? e.message : JSON.stringify(e));
export const fmtSize = (n: number) => (n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
/** Soft, light version of a color (used for highlights and stars so text stays readable). */
export const softHex = (h: string, k = 0.58): string => {
  const [r, g, b] = hexToRgbRaw(h);
  const m = (c: number) => Math.round(c + (255 - c) * k).toString(16).padStart(2, "0");
  return "#" + m(r) + m(g) + m(b);
};
const hexToRgbRaw = (h: string): [number, number, number] => {
  const v = h.replace("#", "");
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
};
/** Opens a web page in the real browser (works on Windows and Android). */
export async function openLink(url: string) {
  try {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } catch {
    window.open(url, "_blank");
  }
}

export const hexToRgb = (h: string): [number, number, number] => {
  const v = h.replace("#", "");
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
};

export interface Prefs {
  theme: "system" | "light" | "dark";
  defaultMode: "continuous" | "single" | "book" | "grid";
  defaultZoom: "fitWidth" | "fitPage" | "actual";
  bookRtl: boolean;
  bookGap: number;
  thumbSize: number;
  backgroundScan: boolean;
  fullText: boolean;
  colors: string[];
  penWidth: number;
  reduceGlass: boolean;
  libraryLayout: "grid" | "list";
  scanAsked: boolean;
  sidebarCollapsed: boolean;
  shortcuts: Record<string, string>;
  aiKey: string;
  aiModel: string;
  aiCalc: boolean;
  aiDeep: boolean;
}
export const DEFAULT_PREFS: Prefs = {
  theme: "system", defaultMode: "continuous", defaultZoom: "fitWidth", bookRtl: false, bookGap: 0, thumbSize: 180,
  backgroundScan: true, fullText: false, colors: ["#FFD60A", "#30D158", "#0A84FF", "#FF453A", "#BF5AF2"], penWidth: 3,
  reduceGlass: false, libraryLayout: "grid", scanAsked: false, sidebarCollapsed: false, shortcuts: {}, aiKey: "", aiModel: "", aiCalc: false, aiDeep: false,
};

/** Shortcuts you can change in Settings. */
export const SHORTCUTS: { id: string; label: string; def: string }[] = [
  { id: "find", label: "Search in PDF", def: "Ctrl+F" },
  { id: "print", label: "Print", def: "Ctrl+P" },
  { id: "save", label: "Save pending changes now", def: "Ctrl+S" },
  { id: "bookmark", label: "Bookmark this page", def: "Ctrl+D" },
  { id: "zoomIn", label: "Zoom in", def: "Ctrl+=" },
  { id: "zoomOut", label: "Zoom out", def: "Ctrl+-" },
  { id: "fitPage", label: "Fit page", def: "Ctrl+0" },
  { id: "nextPage", label: "Next page", def: "ArrowRight" },
  { id: "prevPage", label: "Previous page", def: "ArrowLeft" },
  { id: "tools", label: "Show / hide the tools", def: "T" },
  { id: "stars", label: "Show / hide the star list", def: "S" },
];
export const shortcutOf = (p: { shortcuts?: Record<string, string> }, id: string) =>
  p.shortcuts?.[id] ?? SHORTCUTS.find((s) => s.id === id)!.def;
