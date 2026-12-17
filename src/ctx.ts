import type { AnnotInfo, AnnotSpec, OpenInfo, PageData } from "./api";

export type Tool = "select" | "pen" | "rect" | "circle" | "note";
export type Rect4 = [number, number, number, number];

export interface Ctx {
  docId: number;
  sizes: [number, number][];
  scale: number; // CSS pixels per PDF point
  vers: Record<number, number>;
  tool: Tool;
  color: string;
  penWidth: number;
  readOnly: string | null;
  colors: string[];
  setColor: (c: string) => void;
  getData: (page: number) => Promise<PageData | null>;
  annotate: (page: number, spec: AnnotSpec) => Promise<boolean>;
  hits: Map<number, Rect4[][]>;
  curHit: { page: number; i: number } | null;
  toast: (text: string, kind?: "error" | "info") => void;
  page: number;
  goto: (p: number, y?: number) => void;
  stars: AnnotInfo[];
  removeStar: (a: AnnotInfo) => void;
  askAi: (text: string, page: number) => void;
  flash: { page: number; rect: Rect4; k: number } | null;
}

export type Mode = "continuous" | "single" | "book" | "grid";

export interface OpenDoc {
  key: number;
  docId: number;
  path: string;
  name: string;
  libId: number;
  info: OpenInfo;
  page: number;
  favorite: boolean;
}
