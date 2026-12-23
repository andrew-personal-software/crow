"use client";

import { type ClipboardEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { type CanvasNode, type Side, type LinkPreview, type Preview, type TextNode, FONT_SIZE, fileKind } from "@/lib/canvas";

const URL_RE = /^https?:\/\/\S+$/;

const SIDES: { side: Side; cls: string }[] = [
  { side: "top", cls: "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2" },
  { side: "right", cls: "right-0 top-1/2 translate-x-1/2 -translate-y-1/2" },
  { side: "bottom", cls: "bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2" },
  { side: "left", cls: "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2" },
];

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

const fileName = (file: string) => (file.split("/").pop() ?? file).replace(/^[\w-]{8}-/, "");
const fileUrl = (file: string) => `/files/${file.split("/").map(encodeURIComponent).join("/")}`;

type Props = {
  node: CanvasNode;
  /** Signed link for a file node; missing for files added after the page loaded. */
  url?: string;
  readOnly: boolean;
  selected: boolean;
  editing: boolean;
  onPointerDown: (e: PointerEvent, id: string) => void;
  onHandleDown: (e: PointerEvent, id: string, side: Side) => void;
  onResizeDown: (e: PointerEvent, id: string) => void;
  onChange: (id: string, patch: Partial<CanvasNode>, record?: boolean) => void;
  onEditEnd: () => void;
};

/** Handles don't take focus, so a blank note being edited isn't ended (and removed) by grabbing one. */
const keepFocus = (e: MouseEvent) => e.preventDefault();

const WRAPS: Record<string, [string, string]> = { b: ["**", "**"], i: ["*", "*"] };

/**
 * Obsidian-style Cmd/Ctrl shortcuts. B/I wrap the selection (caret between markers if empty).
 * K wraps it as `[text]()`, or a selected URL as `[](url)`.
 */
function formatShortcut(e: KeyboardEvent<HTMLTextAreaElement>) {
  const key = e.key.toLowerCase();
  if (!(e.metaKey || e.ctrlKey) || !(key in WRAPS || key === "k")) return;
  const el = e.currentTarget;
  const { selectionStart: s, selectionEnd: end } = el;
  const sel = el.value.slice(s, end);
  e.preventDefault();
  if (key === "k") {
    const isUrl = URL_RE.test(sel);
    document.execCommand("insertText", false, isUrl ? `[](${sel})` : `[${sel}]()`);
    const caret = isUrl || !sel ? s + 1 : s + sel.length + 3;
    return el.setSelectionRange(caret, caret);
  }
  const [open, close] = WRAPS[key];
  document.execCommand("insertText", false, open + sel + close);
  el.setSelectionRange(s + open.length, s + open.length + sel.length);
}

/** Enter on a todo item starts the next one. Enter on an empty item ends the list. */
function continueTask(e: KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key !== "Enter" || e.shiftKey || e.metaKey || e.ctrlKey || e.nativeEvent.isComposing) return;
  const el = e.currentTarget;
  const { selectionStart: s, selectionEnd: end, value } = el;
  const start = value.lastIndexOf("\n", s - 1) + 1;
  const m = /^(\s*[-*+] )\[[ xX]\] /.exec(value.slice(start, s));
  if (s !== end || !m) return;
  e.preventDefault();
  if (m[0].length === s - start && !value.slice(s).split("\n")[0].trim()) {
    el.setSelectionRange(start, s);
    document.execCommand("delete");
  } else document.execCommand("insertText", false, `\n${m[1]}[ ] `);
}

/**
 * Obsidian-style link paste. Over a selection it makes `[selection](url)`. Elsewhere it locks the
 * note while it fetches the page title, then inserts `[page title](url)`, or the bare URL if there is no title.
 */
function pasteLink(e: ClipboardEvent<HTMLTextAreaElement>, insert: (s: number, end: number, link: string) => void) {
  const url = e.clipboardData.getData("text/plain").trim();
  const el = e.currentTarget;
  const { selectionStart: s, selectionEnd: end, value } = el;
  const sel = value.slice(s, end);
  if (!URL_RE.test(url) || URL_RE.test(sel) || /[(<]$/.test(value.slice(0, s))) return;
  e.preventDefault();
  if (sel.trim()) return void document.execCommand("insertText", false, `[${sel}](${url})`);
  el.readOnly = true;
  fetch(`/api/preview?url=${encodeURIComponent(url)}`)
    .then((r) => r.json() as Promise<Preview>)
    .catch((): Preview => ({}))
    .then(({ title }) => {
      el.readOnly = false;
      const link = title ? `[${title.replace(/[[\]]/g, "\\$&")}](${url})` : url;
      if (document.activeElement !== el) return insert(s, end, link);
      el.setSelectionRange(s, end);
      document.execCommand("insertText", false, link);
    });
}

/** Flips the checkbox of the todo item that starts at `offset` in the text. */
function toggleTask(text: string, offset: number) {
  const m = /^(?:[-*+]|\d+[.)])\s+\[([ xX])\]/.exec(text.slice(offset));
  if (!m) return text;
  const i = offset + m[0].length - 2;
  return text.slice(0, i) + (m[1] === " " ? "x" : " ") + text.slice(i + 1);
}

/** List items carry their source offset so a checkbox click can find its `[ ]`. Checkboxes skip focus so ⌘Z still works. */
const MD: Components = {
  a: (p) => <a href={p.href} target="_blank" rel="noreferrer" data-nodrag>{p.children}</a>,
  li: ({ node, ...p }) => <li {...p} data-offset={node?.position?.start.offset} />,
  input: (p) => <input type="checkbox" checked={p.checked} readOnly data-nodrag onMouseDown={keepFocus} />,
};

const card = "h-full w-full overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm";

function PreviewCard({ preview: p, onDismiss }: { preview: LinkPreview; onDismiss?: () => void }) {
  return (
    <div className={`relative shrink-0 border-b border-stone-200 bg-stone-50 ${p.small ? "flex gap-3 p-3 pr-7" : ""}`}>
      {p.image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={p.image}
          alt=""
          draggable={false}
          className={`bg-stone-100 object-cover ${p.small ? "h-16 w-16 shrink-0 rounded" : "aspect-[1.91/1] max-h-48 w-full"}`}
        />
      )}
      <div className={p.small ? "min-w-0 flex-1" : "p-3 pr-7"}>
        <a data-nodrag href={p.url} target="_blank" rel="noreferrer" className="line-clamp-2 text-sm font-medium hover:underline">
          {p.title ?? p.url}
        </a>
        {p.description && <div className="mt-0.5 line-clamp-2 text-xs text-stone-500">{p.description}</div>}
        <div className="mt-1 truncate text-xs text-stone-400">{p.site ?? host(p.url)}</div>
      </div>
      {onDismiss && (
        <button
          data-nodrag
          title="Remove preview"
          className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white/90 text-xs text-stone-500 shadow-sm hover:text-stone-900"
          onClick={onDismiss}
        >
          ×
        </button>
      )}
    </div>
  );
}

/** True when the pointer is in the textarea's padding, which drags the note instead of selecting text. */
function onEdge(e: PointerEvent<HTMLTextAreaElement>) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const s = r.width / el.offsetWidth;
  const pad = parseFloat(getComputedStyle(el).paddingTop);
  const [x, y] = [(e.clientX - r.left) / s, (e.clientY - r.top) / s];
  return x < pad || y < pad || y > el.clientHeight - pad || (x > el.clientWidth - pad && x < el.clientWidth);
}

/** A markdown note; grows taller when its text or link preview no longer fits. */
function Note({ node, readOnly, editing, onChange, onEditEnd }: Props & { node: TextNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = area.current;
    if (editing && el) el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);
  const last = useRef({ text: node.text, preview: node.preview, fontSize: node.fontSize });
  useLayoutEffect(() => {
    const l = last.current;
    if (l.text === node.text && l.preview === node.preview && l.fontSize === node.fontSize) return;
    last.current = { text: node.text, preview: node.preview, fontSize: node.fontSize };
    const el = ref.current!;
    const over = [...el.children].reduce((sum, c) => sum + Math.max(c.scrollHeight, (c as HTMLElement).offsetHeight), 0) - el.clientHeight;
    if (over > 0) onChange(node.id, { height: node.height + over });
  });
  const text = useRef(node.text);
  useLayoutEffect(() => void (text.current = node.text));
  const insert = (s: number, end: number, link: string) =>
    onChange(node.id, { text: text.current.slice(0, s) + link + text.current.slice(end) });
  const [grab, setGrab] = useState(false);
  const p = node.preview;
  const font = { fontSize: node.fontSize ?? FONT_SIZE, lineHeight: 1.43 };
  const dismiss = (url: string) => {
    const shown = (ref.current!.firstElementChild as HTMLElement).offsetHeight;
    onChange(node.id, { preview: { url, hidden: true }, height: Math.max(40, node.height - shown) });
  };
  return (
    <div ref={ref} className={`${card} flex flex-col`}>
      {p && !p.hidden && (p.title || p.image) && (
        <PreviewCard preview={p} onDismiss={readOnly ? undefined : () => dismiss(p.url)} />
      )}
      {editing ? (
        <textarea
          ref={area}
          data-body
          data-nodrag={grab ? undefined : true}
          autoFocus
          className="min-h-0 flex-1 resize-none select-text p-[0.86em] outline-none"
          style={{ ...font, cursor: grab ? "default" : undefined }}
          onPointerMove={(e) => setGrab(onEdge(e))}
          onPointerDown={(e) => grab && e.preventDefault()}
          value={node.text}
          onChange={(e) => onChange(node.id, { text: e.target.value })}
          onBlur={() => document.hasFocus() && onEditEnd()}
          onPaste={(e) => pasteLink(e, insert)}
          onKeyDown={(e) => {
            if (e.key === "Escape") e.currentTarget.blur();
            else {
              formatShortcut(e);
              continueTask(e);
            }
          }}
        />
      ) : (
        <div
          data-body
          data-scroll
          className="md min-h-0 flex-1 overflow-auto p-[0.86em]"
          style={font}
          onClick={(e) => {
            const t = e.target as HTMLElement;
            const at = t instanceof HTMLInputElement && t.type === "checkbox" && t.closest("li")?.dataset.offset;
            if (at) onChange(node.id, { text: toggleTask(node.text, Number(at)) }, true);
          }}
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD}>
            {node.text}
          </ReactMarkdown>
        </div>
      )}
    </div>
  );
}

function Body(props: Props) {
  const { node } = props;
  switch (node.type) {
    case "text":
      return <Note {...props} node={node} />;
    case "file": {
      const kind = fileKind(node.file);
      const url = props.url ?? fileUrl(node.file);
      if (kind === "image")
        return (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" draggable={false} className={`${card} object-contain`} />
        );
      if (kind === "video")
        return (
          <div className={`${card} flex flex-col bg-stone-900`}>
            <div className="truncate px-2 py-1 text-xs text-stone-300">▶ {fileName(node.file)}</div>
            <video data-nodrag src={url} controls className="min-h-0 w-full flex-1" />
          </div>
        );
      return (
        <div className={`${card} flex items-center gap-2 px-3`}>
          <span className="text-xl">📄</span>
          <a
            data-nodrag
            href={url}
            target="_blank"
            rel="noreferrer"
            className="truncate text-sm font-medium hover:underline"
          >
            {fileName(node.file)}
          </a>
        </div>
      );
    }
  }
}

export default function NodeView(props: Props) {
  const { node, readOnly, selected, onPointerDown, onHandleDown, onResizeDown } = props;
  return (
    <div
      data-node-id={node.id}
      className={`group/node absolute rounded-lg ${selected ? "ring-2 ring-blue-500" : ""}`}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
      onPointerDown={(e) => onPointerDown(e, node.id)}
    >
      <Body {...props} />
      {!readOnly && SIDES.map(({ side, cls }) => (
        <div
          key={side}
          className={`absolute ${cls} flex h-7 w-7 cursor-crosshair items-center justify-center opacity-0 group-hover/node:opacity-100`}
          onMouseDown={keepFocus}
          onPointerDown={(e) => {
            e.stopPropagation();
            onHandleDown(e, node.id, side);
          }}
        >
          <div className="h-3 w-3 rounded-full border-2 border-blue-500 bg-white" />
        </div>
      ))}
      {!readOnly && selected && (
        <div
          className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize rounded-sm border-2 border-blue-500 bg-white"
          onMouseDown={keepFocus}
          onPointerDown={(e) => {
            e.stopPropagation();
            onResizeDown(e, node.id);
          }}
        />
      )}
    </div>
  );
}
