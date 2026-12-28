"use client";

import Link from "next/link";
import { type DragEvent, type MouseEvent, type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  type CanvasDoc,
  type CanvasNode,
  type Preview,
  type Side,
  type TextNode,
  FONT_SIZE,
  fileKind,
  newId,
} from "@/lib/canvas";
import { applyChanges, diff } from "@/lib/diff";
import FeedbackButton from "../FeedbackButton";
import EdgeLayer from "./EdgeLayer";
import Help from "./Help";
import NodeView from "./NodeView";
import Toolbar, { type Tool } from "./Toolbar";
import { DIR, type Point, type Rect, anchor, intersects, nearestSides, normalize } from "./geometry";
import { useHistory } from "./useHistory";

type View = { x: number; y: number; zoom: number };
type Drag =
  | { kind: "pan"; sx: number; sy: number; vx: number; vy: number; moved: boolean }
  | { kind: "move"; sx: number; sy: number; start: Map<string, Point>; moved: boolean }
  | { kind: "resize"; id: string; sx: number; sy: number; w: number; h: number; fs?: number; moved: boolean }
  | { kind: "connect"; from: string; side: Side }
  | { kind: "marquee"; start: Point };
type Ghost = { rect: Rect } | { from: Point; to: Point } | null;
type ClientPoint = { clientX: number; clientY: number };

const POLL_MS = 5000;
const NOTE = { width: 260, height: 140 };
const URL_RE = /^https?:\/\/\S+$/;
const URL_IN_TEXT = /https?:\/\/[^\s<>()]+/;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);

function initialView(nodes: CanvasNode[]): View {
  if (!nodes.length) return { x: 0, y: 0, zoom: 1 };
  return { x: 80 - Math.min(...nodes.map((n) => n.x)), y: 80 - Math.min(...nodes.map((n) => n.y)), zoom: 1 };
}

/** Sends the file straight to storage and returns its path on the board. */
async function upload(file: File) {
  const res = await fetch("/api/assets", { method: "POST", body: JSON.stringify({ name: file.name }) });
  if (!res.ok) throw new Error("not allowed");
  const { path, url } = (await res.json()) as { path: string; url: string };
  if (!(await fetch(url, { method: "PUT", body: file })).ok) throw new Error("upload failed");
  return path;
}

async function imageSize(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const width = clamp(img.naturalWidth, 120, 320);
    return { width, height: Math.round((width * img.naturalHeight) / img.naturalWidth) };
  } catch {
    return { width: 320, height: 240 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

type Props = { id: string; initial: CanvasDoc; version: string; urls: Record<string, string>; admin: boolean };

/** Only the admin edits and saves. Viewers can move things around, and a refresh puts them back. */
export default function Board({ id, initial, version: initialVersion, urls, admin }: Props) {
  const { doc, get, set, undo, redo, checkpoint, merge } = useHistory(initial);
  const [view, setViewState] = useState(() => initialView(initial.nodes));
  const viewRef = useRef(view);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [ghost, setGhost] = useState<Ghost>(null);
  const [status, setStatus] = useState<"saved" | "saving" | "error">("saved");
  const [errorMsg, setErrorMsg] = useState("");
  const [renaming, setRenaming] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const pointer = useRef<Point | null>(null);
  const space = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const previewTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastDoc = useRef(initial);
  const synced = useRef(initial);
  const version = useRef(initialVersion);
  const queue = useRef(Promise.resolve());
  // Touch points on screen, and the pinch in progress (distance, midpoint and view when it began).
  const touches = useRef(new Map<number, Point>());
  const pinch = useRef<{ dist: number; mid: Point; view: View } | null>(null);

  const setView = useCallback((v: View) => {
    viewRef.current = v;
    setViewState(v);
  }, []);

  const toWorld = useCallback(({ clientX, clientY }: ClientPoint): Point => {
    const r = canvasRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (clientX - r.left - v.x) / v.zoom, y: (clientY - r.top - v.y) / v.zoom };
  }, []);

  const viewportCenter = () => {
    const r = canvasRef.current!.getBoundingClientRect();
    return toWorld({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
  };

  // --- autosave + live reload ---
  // `synced` is the server's doc as last seen here. Saves send only local changes since then.
  // Reloads take the server's doc and replay unsaved local changes on top (they win when they save).
  // Saves and reloads run one at a time.
  const enqueue = useCallback((task: () => Promise<void>) => {
    queue.current = queue.current.then(task).catch(() => setStatus("error"));
  }, []);

  const reload = useCallback(async () => {
    const r = await fetch(`/api/canvas/${id}?have=${version.current}`);
    const v = r.headers.get("x-version");
    if (!r.ok || !v || v === version.current) return;
    const remote = (await r.json()) as CanvasDoc;
    merge(applyChanges(remote, diff(synced.current, get()), "after"), diff(synced.current, remote));
    lastDoc.current = get();
    synced.current = remote;
    version.current = v;
  }, [id, get, merge]);

  const save = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    enqueue(async () => {
      const changes = diff(synced.current, get());
      if (changes.length) {
        const body = JSON.stringify(changes);
        const r = await fetch(`/api/canvas/${id}`, { method: "PATCH", body, keepalive: body.length < 60000 });
        if (!r.ok) {
          setErrorMsg(r.status === 401 ? "signed out, not saved" : "");
          return setStatus("error");
        }
        synced.current = applyChanges(synced.current, changes, "after");
        version.current = r.headers.get("x-version") ?? version.current;
      }
      setStatus((s) => (saveTimer.current ? s : "saved"));
    });
  }, [id, get, enqueue]);

  useEffect(() => {
    if (!admin) return;
    const timer = setInterval(() => document.hidden || enqueue(() => reload().catch(() => {})), POLL_MS);
    return () => clearInterval(timer);
  }, [admin, enqueue, reload]);

  useEffect(() => {
    if (!admin || doc === lastDoc.current) return;
    lastDoc.current = doc;
    setStatus("saving");
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(save, 500);
  }, [admin, doc, save]);

  useEffect(() => {
    const flush = () => saveTimer.current && save();
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!saveTimer.current) return;
      if (JSON.stringify(get()).length >= 60000) e.preventDefault();
      save();
    };
    const onBlur = () => (space.current = false);
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("blur", onBlur);
      flush();
    };
  }, [save, get]);

  // --- doc edits ---
  const patchNode = (nid: string, patch: Partial<CanvasNode>, record = false) =>
    set((d) => ({ ...d, nodes: d.nodes.map((n) => (n.id === nid ? ({ ...n, ...patch } as CanvasNode) : n)) }), {
      record,
    });

  const addNode = (node: CanvasNode, edit = false) => {
    set((d) => ({ ...d, nodes: [...d.nodes, node] }));
    setSelected(new Set([node.id]));
    setEditing(edit ? node.id : null);
  };

  /** Keeps a note's preview in step with the first link in its text (debounced while typing). */
  const syncPreview = (nid: string, text: string) => {
    clearTimeout(previewTimer.current);
    const url = text.match(URL_IN_TEXT)?.[0];
    const current = () => get().nodes.find((n): n is TextNode => n.id === nid && n.type === "text");
    if (!url) return void (current()?.preview && patchNode(nid, { preview: undefined }));
    if (current()?.preview?.url === url) return;
    previewTimer.current = setTimeout(() => {
      fetch(`/api/preview?url=${encodeURIComponent(url)}`)
        .then((r) => r.json() as Promise<Preview>)
        .catch(() => ({}))
        .then((p) => {
          const n = current();
          if (n && n.text.match(URL_IN_TEXT)?.[0] === url) patchNode(nid, { preview: { url, ...p } });
        });
    }, 500);
  };

  const addNote = (at: Point, text = "") => {
    const node: TextNode = { id: newId(), type: "text", text, x: Math.round(at.x), y: Math.round(at.y), ...NOTE };
    addNode(node, !text);
    if (text) syncPreview(node.id, text);
  };

  const addFiles = async (files: File[], at: Point) => {
    for (const [i, file] of files.entries()) {
      const path = await upload(file).catch(() => null);
      if (!path) {
        setErrorMsg(`could not upload ${file.name}`);
        setStatus("error");
        continue;
      }
      const kind = fileKind(path);
      const size =
        kind === "image" ? await imageSize(file) : kind === "video" ? { width: 400, height: 260 } : { width: 260, height: 64 };
      const x = Math.round(at.x + i * 24);
      const y = Math.round(at.y + i * 24);
      addNode({ id: newId(), type: "file", file: path, x, y, ...size });
    }
  };

  const deleteSelected = () => {
    set((d) => {
      const gone = new Set(d.nodes.filter((n) => selected.has(n.id)).map((n) => n.id));
      return {
        ...d,
        nodes: d.nodes.filter((n) => !gone.has(n.id)),
        edges: d.edges.filter((e) => !selected.has(e.id) && !gone.has(e.fromNode) && !gone.has(e.toNode)),
      };
    });
    setSelected(new Set());
  };

  const startEdit = (eid: string) => {
    checkpoint();
    setEditing(eid);
  };

  const endEdit = () => setEditing(null);

  // --- pointer input ---
  const startPan = (e: ClientPoint) => {
    const v = viewRef.current;
    drag.current = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y, moved: false };
  };

  const onCanvasDown = (e: PointerEvent) => {
    if ((e.target as Element).closest("[data-nodrag]")) return;
    if (e.button === 1 || (e.button === 0 && space.current)) return startPan(e);
    if (e.button !== 0) return;
    const p = toWorld(e);
    if (tool === "note") {
      e.preventDefault();
      addNote(p);
      return setTool("select");
    }
    if (e.shiftKey) {
      drag.current = { kind: "marquee", start: p };
      return;
    }
    startPan(e);
  };

  const onNodeDown = (e: PointerEvent, nid: string) => {
    if (e.button !== 0 || (e.target as Element).closest("[data-nodrag]")) return;
    e.stopPropagation();
    if (space.current) return startPan(e);
    let sel = selected;
    if (e.shiftKey) {
      sel = new Set(selected);
      if (sel.has(nid)) {
        sel.delete(nid);
        return setSelected(sel);
      }
      sel.add(nid);
    } else if (!selected.has(nid)) sel = new Set([nid]);
    setSelected(sel);
    if (editing && editing !== nid) endEdit();
    const start = new Map(get().nodes.filter((n) => sel.has(n.id)).map((n) => [n.id, { x: n.x, y: n.y }]));
    drag.current = { kind: "move", sx: e.clientX, sy: e.clientY, start, moved: false };
  };

  const onEdgeDown = (e: PointerEvent, eid: string) => {
    if ((e.target as Element).closest("[data-nodrag]")) return;
    e.stopPropagation();
    if (!e.shiftKey) return setSelected(new Set([eid]));
    const sel = new Set(selected);
    if (sel.has(eid)) sel.delete(eid);
    else sel.add(eid);
    setSelected(sel);
  };

  const onResizeDown = (e: PointerEvent, nid: string) => {
    const n = get().nodes.find((n) => n.id === nid)!;
    const fs = n.type === "text" ? (n.fontSize ?? FONT_SIZE) : undefined;
    drag.current = { kind: "resize", id: nid, sx: e.clientX, sy: e.clientY, w: n.width, h: n.height, fs, moved: false };
  };

  const onHandleDown = (e: PointerEvent, nid: string, side: Side) => {
    if (e.button !== 0) return;
    drag.current = { kind: "connect", from: nid, side };
  };

  const finish = (e: ClientPoint) => {
    const d = drag.current;
    drag.current = null;
    setGhost(null);
    if (!d) return;
    const p = toWorld(e);
    const nodes = get().nodes;
    if (d.kind === "pan" && !d.moved) {
      if (editing) endEdit();
      setSelected(new Set());
    } else if (d.kind === "connect") {
      const pad = 32 / viewRef.current.zoom;
      const target = nodes.findLast(
        (n) => n.id !== d.from && p.x > n.x - pad && p.x < n.x + n.width + pad && p.y > n.y - pad && p.y < n.y + n.height + pad,
      );
      const from = nodes.find((n) => n.id === d.from);
      if (target && from && target.id !== from.id) {
        const toSide = nearestSides(from, target)[1];
        set((doc) => ({
          ...doc,
          edges: [...doc.edges, { id: newId(), fromNode: from.id, fromSide: d.side, toNode: target.id, toSide }],
        }));
      } else if (!target && from?.type === "text") {
        // Released on blank canvas: new note whose facing side sits at the release point.
        const a = anchor(from, d.side);
        const [dx, dy] = [p.x - a.x, p.y - a.y];
        if (Math.hypot(dx, dy) < pad) return;
        const toSide: Side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "left" : "right") : dy > 0 ? "top" : "bottom";
        const x = Math.round(p.x - ((DIR[toSide].x + 1) * NOTE.width) / 2);
        const y = Math.round(p.y - ((DIR[toSide].y + 1) * NOTE.height) / 2);
        const node: TextNode = { id: newId(), type: "text", text: "", x, y, ...NOTE };
        set((doc) => ({
          ...doc,
          nodes: [...doc.nodes, node],
          edges: [...doc.edges, { id: newId(), fromNode: from.id, fromSide: d.side, toNode: node.id, toSide }],
        }));
        setSelected(new Set([node.id]));
        setEditing(node.id);
      }
    } else if (d.kind === "marquee") {
      const r = normalize(d.start, p);
      setSelected(new Set(nodes.filter((n) => intersects(r, n)).map((n) => n.id)));
    }
  };

  // --- touch: one finger pans (via the pointer handlers above), two fingers pinch to zoom ---
  const twoTouches = () => {
    const [a, b] = [...touches.current.values()];
    const r = canvasRef.current!.getBoundingClientRect();
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top } };
  };

  const onTouchDown = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.current.size !== 2) return;
    // A second finger turns whatever the first one started into a pinch.
    e.stopPropagation();
    drag.current = null;
    setGhost(null);
    pinch.current = { ...twoTouches(), view: viewRef.current };
  };

  const onTouchUp = (e: PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (!pinch.current) return finish(e);
    // The finger left on screen must not pan or count as a tap.
    if (touches.current.size < 2) pinch.current = null;
    drag.current = null;
  };

  const onPointerMove = (e: PointerEvent) => {
    if (touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const p = pinch.current;
      if (p && touches.current.size === 2) {
        const { dist, mid } = twoTouches();
        const zoom = clamp((p.view.zoom * dist) / p.dist, 0.1, 4);
        // Keep the world point under the starting midpoint under the fingers.
        const wx = (p.mid.x - p.view.x) / p.view.zoom;
        const wy = (p.mid.y - p.view.y) / p.view.zoom;
        return setView({ zoom, x: mid.x - wx * zoom, y: mid.y - wy * zoom });
      }
    }
    if (canvasRef.current?.contains(e.target as Node)) pointer.current = toWorld(e);
    const d = drag.current;
    if (!d) return;
    if (e.buttons === 0) return finish(e);
    const z = viewRef.current.zoom;
    const dx = e.clientX - ("sx" in d ? d.sx : 0);
    const dy = e.clientY - ("sy" in d ? d.sy : 0);
    const far = Math.abs(dx) + Math.abs(dy) > 3;
    switch (d.kind) {
      case "pan":
        if (far) d.moved = true;
        if (d.moved) setView({ ...viewRef.current, x: d.vx + dx, y: d.vy + dy });
        break;
      case "move": {
        if (!d.moved && !far) break;
        if (!d.moved) checkpoint();
        d.moved = true;
        // Shift locks the move to the main axis.
        const lock = !e.shiftKey ? null : Math.abs(dx) > Math.abs(dy) ? "y" : "x";
        let mx = lock === "x" ? 0 : dx / z;
        let my = lock === "y" ? 0 : dy / z;
        // Snap centers to connected, unmoved notes so their arrows run straight (free axes only).
        const { nodes, edges } = get();
        const byId = new Map(nodes.map((n) => [n.id, n]));
        let [gx, gy] = [8 / z, 8 / z];
        for (const ed of edges) {
          const [mid, oid] = d.start.has(ed.fromNode) ? [ed.fromNode, ed.toNode] : [ed.toNode, ed.fromNode];
          const m = byId.get(mid);
          const o = byId.get(oid);
          const s = d.start.get(mid);
          if (!m || !o || !s || d.start.has(oid)) continue;
          const cx = o.x + o.width / 2 - (s.x + mx + m.width / 2);
          const cy = o.y + o.height / 2 - (s.y + my + m.height / 2);
          if (lock !== "x" && Math.abs(cx) < Math.abs(gx)) gx = cx;
          if (lock !== "y" && Math.abs(cy) < Math.abs(gy)) gy = cy;
        }
        if (Math.abs(gx) < 8 / z) mx += gx;
        if (Math.abs(gy) < 8 / z) my += gy;
        set(
          (doc) => ({
            ...doc,
            nodes: doc.nodes.map((n) => {
              const s = d.start.get(n.id);
              return s ? { ...n, x: Math.round(s.x + mx), y: Math.round(s.y + my) } : n;
            }),
          }),
          { record: false },
        );
        break;
      }
      case "resize": {
        if (!d.moved) checkpoint();
        d.moved = true;
        // Shift keeps the aspect ratio; Option scales the text with the box.
        let w = Math.max(80, d.w + dx / z);
        let h = Math.max(40, d.h + dy / z);
        if (e.shiftKey) {
          const s = Math.max(w / d.w, h / d.h);
          [w, h] = [d.w * s, d.h * s];
        }
        const patch: Partial<TextNode> = { width: Math.round(w), height: Math.round(h) };
        if (d.fs && e.altKey) patch.fontSize = Math.round(clamp((d.fs * w) / d.w, 6, 200) * 10) / 10;
        patchNode(d.id, patch);
        break;
      }
      case "connect": {
        const from = get().nodes.find((n) => n.id === d.from);
        if (from) setGhost({ from: anchor(from, d.side), to: toWorld(e) });
        break;
      }
      case "marquee":
        setGhost({ rect: normalize(d.start, toWorld(e)) });
        break;
    }
  };

  const onDoubleClick = (e: MouseEvent) => {
    if (!admin) return;
    const t = e.target as Element;
    if (t.closest("[data-nodrag]") || t.closest("[data-edge-id]")) return;
    const n = get().nodes.find((n) => n.id === t.closest("[data-node-id]")?.getAttribute("data-node-id"));
    if (n?.type === "text") return startEdit(n.id);
    if (n) return;
    addNote(toWorld(e));
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    if (!admin) return;
    const at = toWorld(e);
    const files = [...e.dataTransfer.files];
    if (files.length) return void addFiles(files, at);
    const uris = e.dataTransfer.getData("text/uri-list").split(/\r?\n/);
    const url = [...uris, e.dataTransfer.getData("text/plain")].map((s) => s.trim()).find((s) => URL_RE.test(s));
    if (url) addNote(at, url);
  };

  // --- wheel: pan, ctrl/cmd or pinch to zoom ---
  useEffect(() => {
    const el = canvasRef.current!;
    function onWheel(e: WheelEvent) {
      const zooming = e.ctrlKey || e.metaKey;
      const scroller = (e.target as Element).closest?.("[data-scroll]");
      if (!zooming && scroller && scroller.scrollHeight > scroller.clientHeight) return;
      e.preventDefault();
      const v = viewRef.current;
      if (!zooming) return setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
      const r = el.getBoundingClientRect();
      const sx = e.clientX - r.left;
      const sy = e.clientY - r.top;
      const zoom = clamp(v.zoom * Math.exp(-clamp(e.deltaY, -50, 50) * 0.01), 0.1, 4);
      setView({ zoom, x: sx - ((sx - v.x) * zoom) / v.zoom, y: sy - ((sy - v.y) * zoom) / v.zoom });
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [setView]);

  const resetZoom = () => {
    const r = canvasRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    const sx = r.width / 2;
    const sy = r.height / 2;
    setView({ zoom: 1, x: sx - (sx - v.x) / v.zoom, y: sy - (sy - v.y) / v.zoom });
  };

  // --- keyboard + paste (re-bound each render so handlers see current state) ---
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isTyping(e.target)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === " ") {
        space.current = true;
        e.preventDefault();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (admin && selected.size) deleteSelected();
      } else if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        setSelected(new Set());
      } else if (e.key === "Escape") {
        setSelected(new Set());
        setTool("select");
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.key === " ") space.current = false;
    }
    function onPaste(e: ClipboardEvent) {
      if (!admin || isTyping(e.target) || isTyping(document.activeElement)) return;
      const at = pointer.current ?? viewportCenter();
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) {
        e.preventDefault();
        return void addFiles(files, at);
      }
      const text = e.clipboardData?.getData("text/plain").trim();
      if (!text) return;
      e.preventDefault();
      addNote(at, text);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("paste", onPaste);
    };
  });

  const nodeView = (n: CanvasNode) => (
    <NodeView
      key={n.id}
      node={n}
      url={n.type === "file" ? urls[n.file] : undefined}
      readOnly={!admin}
      selected={selected.has(n.id)}
      editing={editing === n.id}
      onPointerDown={onNodeDown}
      onHandleDown={onHandleDown}
      onResizeDown={onResizeDown}
      onChange={(nid, patch, record) => {
        if (!admin) return;
        patchNode(nid, patch, record);
        if (typeof patch.text === "string") syncPreview(nid, patch.text);
      }}
      onEditEnd={endEdit}
    />
  );

  return (
    <div
      className="flex min-h-0 flex-1 flex-col select-none"
      onPointerDownCapture={onTouchDown}
      onPointerMove={onPointerMove}
      onPointerUp={onTouchUp}
      onPointerCancel={onTouchUp}
    >
      <header className="flex h-11 shrink-0 items-center gap-3 border-b border-stone-200 bg-white px-4 text-sm">
        {admin && (
          <Link href="/boards" className="text-stone-500 hover:text-stone-900" title="All canvases">
            ←
          </Link>
        )}
        {renaming ? (
          <input
            autoFocus
            className="rounded px-1 font-medium outline-1 outline-blue-500"
            defaultValue={doc.name ?? id}
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (name && name !== doc.name) set({ ...get(), name });
              setRenaming(false);
            }}
            onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && e.currentTarget.blur()}
          />
        ) : (
          <button
            className="font-medium enabled:hover:text-stone-600"
            disabled={!admin}
            onClick={() => setRenaming(true)}
            title={admin ? "Rename" : undefined}
          >
            {doc.name ?? id}
          </button>
        )}
        <span className={`ml-auto ${status === "error" ? "text-red-600" : "text-stone-400"}`}>
          {!admin ? "Move things around. A refresh puts them back." : status === "saving" ? "saving…" : status === "error" ? errorMsg || "save failed" : ""}
        </span>
        <FeedbackButton board={id} className="text-stone-500 hover:text-stone-900" />
        <Help readOnly={!admin} />
      </header>
      <div className="relative min-h-0 flex-1">
        <div
          ref={canvasRef}
          className={`absolute inset-0 touch-none overflow-hidden ${tool === "select" ? "cursor-default" : "cursor-crosshair"}`}
          onPointerDown={onCanvasDown}
          onDoubleClick={onDoubleClick}
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
        >
          <div
            className="absolute left-0 top-0 origin-top-left"
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
          >
            <EdgeLayer
              nodes={doc.nodes}
              edges={doc.edges}
              selected={selected}
              editing={editing}
              ghost={ghost && "from" in ghost ? ghost : null}
              onSelect={onEdgeDown}
              onEdit={(eid) => admin && startEdit(eid)}
              onLabel={(eid, label) =>
                set(
                  (d) => ({ ...d, edges: d.edges.map((x) => (x.id === eid ? { ...x, label: label || undefined } : x)) }),
                  { record: false },
                )
              }
              onEditEnd={() => setEditing(null)}
            />
            {doc.nodes.map(nodeView)}
            {ghost && "rect" in ghost && (
              <div
                className="pointer-events-none absolute rounded border border-dashed border-blue-500 bg-blue-500/5"
                style={{ left: ghost.rect.x, top: ghost.rect.y, width: ghost.rect.width, height: ghost.rect.height }}
              />
            )}
          </div>
        </div>
        <Toolbar
          tool={tool}
          zoom={view.zoom}
          onTool={setTool}
          onResetZoom={resetZoom}
          readOnly={!admin}
          onFiles={(files) => addFiles(files, viewportCenter())}
        />
      </div>
    </div>
  );
}
