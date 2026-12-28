import { nanoid } from "nanoid";

export type Side = "top" | "right" | "bottom" | "left";

export type BaseNode = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  [k: string]: unknown;
};

export type Preview = { title?: string; description?: string; image?: string; site?: string; small?: boolean };
export type LinkPreview = Preview & { url: string; hidden?: boolean };
export type TextNode = BaseNode & { type: "text"; text: string; preview?: LinkPreview; fontSize?: number };
export const FONT_SIZE = 14;
export type FileNode = BaseNode & { type: "file"; file: string };
export type CanvasNode = TextNode | FileNode;

export type CanvasEdge = {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: Side;
  toSide?: Side;
  label?: string;
  [k: string]: unknown;
};

export type CanvasDoc = {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  name?: string;
  [k: string]: unknown;
};

export type CanvasSummary = { id: string; name: string; items: number; mtime: number; public: boolean; landing: boolean };

export const newId = () => nanoid(16);

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i;
const VIDEO = /\.(mp4|webm|mov|m4v|ogv)$/i;

export function fileKind(path: string): "image" | "video" | "other" {
  if (IMAGE.test(path)) return "image";
  if (VIDEO.test(path)) return "video";
  return "other";
}

export const TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".bmp": "image/bmp",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".ogv": "video/ogg",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};
