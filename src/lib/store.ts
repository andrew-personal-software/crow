import { setTimeout as sleep } from "node:timers/promises";
import { neon } from "@neondatabase/serverless";
import { customAlphabet, nanoid } from "nanoid";
import type { CanvasDoc, CanvasSummary } from "./canvas";
import { deleteObject, uploadUrl } from "./r2";

const suffix = customAlphabet("abcdefghijklmnopqrstuvwxyz0123456789", 4);
const ASSET = /^assets\/[^/\\]+$/;

let client: ReturnType<typeof neon<false, false>> | undefined;
const db = () => (client ??= neon(process.env.DATABASE_URL!));

export class Conflict extends Error {}

export function slug(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "canvas"
  );
}

/** All boards for the admin, public ones for everyone else. */
export async function listCanvases(admin: boolean): Promise<CanvasSummary[]> {
  const rows = await db()`
    select id, name, public, landing, jsonb_array_length(doc->'nodes') as items, updated_at
    from canvases where public or ${admin} order by updated_at desc`;
  return rows.map((r) => ({ id: r.id, name: r.name, public: r.public, landing: r.landing, items: r.items, mtime: new Date(r.updated_at).getTime() }));
}

/** Null if the board is missing, or private and `admin` is false. */
export async function loadCanvas(id: string, admin: boolean): Promise<{ doc: CanvasDoc; version: string } | null> {
  const [row] = await db()`select doc, version from canvases where id = ${id} and (public or ${admin})`;
  return row ? { doc: row.doc, version: String(row.version) } : null;
}

export async function canvasVersion(id: string, admin: boolean): Promise<string | null> {
  const [row] = await db()`select version from canvases where id = ${id} and (public or ${admin})`;
  return row ? String(row.version) : null;
}

export async function createCanvas(name: string) {
  const id = `${slug(name)}-${suffix()}`;
  await insertCanvas(id, { name, nodes: [], edges: [] });
  return id;
}

/** Returns false if the id is taken. */
export async function insertCanvas(id: string, doc: CanvasDoc) {
  const rows = await db()`
    insert into canvases (id, name, doc) values (${id}, ${doc.name || id}, ${JSON.stringify(doc)}::jsonb)
    on conflict do nothing returning id`;
  return rows.length > 0;
}

/**
 * Load-modify-save with a version check, retrying if someone else saved in between.
 * `fn` edits the doc in place or returns a new one. Returns the new version, or null if the canvas is missing.
 */
export async function updateCanvas(id: string, fn: (doc: CanvasDoc) => CanvasDoc | void | Promise<CanvasDoc | void>) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const loaded = await loadCanvas(id, true);
    if (!loaded) return null;
    const next = (await fn(loaded.doc)) ?? loaded.doc;
    const [row] = await db()`
      update canvases set doc = ${JSON.stringify(next)}::jsonb, name = ${next.name || id}, version = version + 1, updated_at = now()
      where id = ${id} and version = ${Number(loaded.version)} returning version`;
    if (row) return String(row.version);
    await sleep(Math.random() * 10 * (attempt + 1));
  }
  throw new Conflict("canvas kept changing, try again");
}

export async function renameCanvas(id: string, name: string) {
  await updateCanvas(id, (doc) => ({ ...doc, name }));
}

export async function setPublic(id: string, value: boolean) {
  await db()`update canvases set public = ${value}, landing = landing and ${value} where id = ${id}`;
}

/** The public board that visitors see first, if the admin picked one. */
export async function landingId(): Promise<string | null> {
  const [row] = await db()`select id from canvases where landing and public limit 1`;
  return row?.id ?? null;
}

/** Does nothing if the board is missing or private. */
export async function setLanding(id: string) {
  await db()`
    update canvases set landing = (id = ${id})
    where (landing or id = ${id}) and exists (select 1 from canvases where id = ${id} and public)`;
}

export const assetsOf = (doc: CanvasDoc) => [
  ...new Set(doc.nodes.flatMap((n) => (n.type === "file" && ASSET.test(n.file) ? [n.file] : []))),
];

/** True if a board the caller can see uses this file. */
export async function canReadAsset(key: string, admin: boolean) {
  if (!ASSET.test(key)) return false;
  if (admin) return true;
  const rows = await db()`select 1 from canvases where public and doc->'nodes' @> ${JSON.stringify([{ file: key }])}::jsonb limit 1`;
  return rows.length > 0;
}

/** Deletes the board and any of its files that no other board uses. */
export async function deleteCanvas(id: string) {
  const [row] = await db()`delete from canvases where id = ${id} returning doc`;
  if (!row) return;
  for (const key of assetsOf(row.doc)) {
    const used = await db()`select 1 from canvases where doc->'nodes' @> ${JSON.stringify([{ file: key }])}::jsonb limit 1`;
    if (!used.length) await deleteObject(key);
  }
}

/** A new file's path on the board, and the link the browser uploads it to. */
export async function newAsset(fileName: string) {
  const safe = fileName.replace(/[^\w.-]+/g, "_").slice(-80) || "file";
  const path = `assets/${nanoid(8)}-${safe}`;
  return { path, url: await uploadUrl(path) };
}
