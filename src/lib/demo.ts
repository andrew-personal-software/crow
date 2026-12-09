import type { CanvasDoc, CanvasSummary } from "./canvas";
import { type Change, applyChanges } from "./diff";
import { DEMO_SEED } from "./demo-seed";

/**
 * The demo build (`NEXT_PUBLIC_DEMO=1`, served at /crow) keeps every board in this browser's
 * localStorage. `demoFetch` answers the board's API calls the way the server routes do.
 */
export const DEMO = process.env.NEXT_PUBLIC_DEMO === "1";

type Stored = { name: string; doc: CanvasDoc; mtime: number };
type State = { canvases: Record<string, Stored>; files: Record<string, string> };

const KEY = "crow-demo";
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const listeners = new Set<() => void>();

function read(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as State;
  } catch {}
  const at = Date.now();
  return {
    canvases: Object.fromEntries(DEMO_SEED.map((d, i) => [d.id, { name: d.doc.name ?? d.id, doc: d.doc, mtime: at - i * 3600_000 }])),
    files: {},
  };
}

let state: State | null = null;
const db = () => (state ??= read());

function write(next: State): void {
  localStorage.setItem(KEY, JSON.stringify(next));
  state = next;
  cached = null;
  listeners.forEach((l) => l());
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    state = null;
    cached = null;
    listeners.forEach((l) => l());
  });
}

export function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

let cached: CanvasSummary[] | null = null;
export function listCanvases(): CanvasSummary[] {
  return (cached ??= Object.entries(db().canvases)
    .map(([id, c]) => ({ id, name: c.name, items: c.doc.nodes.length, mtime: c.mtime }))
    .sort((a, b) => b.mtime - a.mtime));
}

export function loadCanvas(id: string): { doc: CanvasDoc; version: string } | null {
  const c = db().canvases[id];
  return c ? { doc: c.doc, version: String(c.mtime) } : null;
}

const slug = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "canvas";

function update(id: string, fn: (c: Stored) => Stored | null): void {
  const s = db();
  const c = s.canvases[id];
  if (!c) return;
  const next = fn(c);
  const canvases = { ...s.canvases };
  if (next) canvases[id] = next;
  else delete canvases[id];
  write({ ...s, canvases });
}

export const demoActions = {
  async createCanvasAction(name: string): Promise<{ id: string } | { error: string }> {
    let id = slug(name);
    while (db().canvases[id]) id = `${slug(name)}-${Math.random().toString(36).slice(2, 6)}`;
    write({ ...db(), canvases: { ...db().canvases, [id]: { name, doc: { name, nodes: [], edges: [] }, mtime: Date.now() } } });
    return { id };
  },
  async renameCanvasAction(id: string, name: string) {
    update(id, (c) => ({ name, doc: { ...c.doc, name }, mtime: Date.now() }));
  },
  async deleteCanvasAction(id: string) {
    update(id, () => null);
  },
  async actAsAction() {},
};

export function resetDemo(): void {
  localStorage.removeItem(KEY);
  state = null;
  cached = null;
  listeners.forEach((l) => l());
}

export function demoFileUrl(path: string): string {
  return db().files[path] ?? "#";
}

/** Live updates from other tabs, in place of /api/canvas/[id]/events. */
export function demoEvents(id: string): { onmessage: (() => void) | null; close(): void } {
  const source = { onmessage: null as (() => void) | null, close: () => unsubscribe() };
  let version = loadCanvas(id)?.version;
  const unsubscribe = subscribe(() => {
    const next = loadCanvas(id)?.version;
    if (next === version) return;
    version = next;
    source.onmessage?.();
  });
  return source;
}

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

/** Same answers as the server routes the board calls, from localStorage. */
export async function demoFetch(input: string, init?: RequestInit): Promise<Response> {
  const url = new URL(input, "http://demo");
  const canvas = /^\/api\/canvas\/([^/]+)$/.exec(url.pathname)?.[1];
  if (canvas && (!init?.method || init.method === "GET")) {
    const loaded = loadCanvas(canvas);
    return loaded ? Response.json(loaded.doc, { headers: { "x-version": loaded.version } }) : new Response("not found", { status: 404 });
  }
  if (canvas && init?.method === "PATCH") {
    const changes = JSON.parse(String(init.body)) as Change[];
    if (!db().canvases[canvas]) return new Response("not found", { status: 404 });
    // Keep this tab's own save from looking like a change from another tab.
    const mtime = Date.now();
    try {
      update(canvas, (c) => {
        const doc = applyChanges(c.doc, changes, "after");
        return { name: doc.name || c.name, doc, mtime };
      });
    } catch {
      return Response.json({ error: "browser storage is full; delete some files or reset the demo" }, { status: 413 });
    }
    return new Response(null, { status: 204, headers: { "x-version": String(mtime) } });
  }
  if (url.pathname === "/api/assets") {
    const file = (init?.body as FormData).get("file") as File;
    if (file.size > MAX_FILE_BYTES) return Response.json({ error: "the demo keeps files in this browser, so the limit is 2 MB" }, { status: 413 });
    const path = `assets/${Math.random().toString(36).slice(2, 10)}-${file.name}`;
    try {
      write({ ...db(), files: { ...db().files, [path]: await readAsDataUrl(file) } });
    } catch {
      return Response.json({ error: "browser storage is full; reset the demo" }, { status: 413 });
    }
    return Response.json({ path });
  }
  // Link previews need a server to fetch the page, so the demo has none.
  if (url.pathname === "/api/preview") return Response.json({});
  return new Response("not available in the demo", { status: 404 });
}

/** `fetch` for the board's API calls; the demo build answers them from browser storage. */
export const request = (input: string, init?: RequestInit) => (DEMO ? demoFetch(input, init) : fetch(input, init));
