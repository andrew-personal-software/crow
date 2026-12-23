import { connection } from "next/server";
import { denied, isAdmin } from "@/lib/auth";
import { type Change, applyChanges } from "@/lib/diff";
import { canvasVersion, deleteCanvas, loadCanvas, renameCanvas, updateCanvas } from "@/lib/store";

/** With `?have=<version>`, answers 204 when the caller is already up to date. */
export async function GET(request: Request, ctx: RouteContext<"/api/canvas/[id]">) {
  await connection();
  const { id } = await ctx.params;
  const admin = isAdmin(request.headers);
  const have = new URL(request.url).searchParams.get("have");
  if (have && have === (await canvasVersion(id, admin))) return new Response(null, { status: 204 });
  const loaded = await loadCanvas(id, admin);
  if (!loaded) return Response.json({ error: `no board "${id}"` }, { status: 404 });
  return Response.json(loaded.doc, { headers: { "x-version": loaded.version } });
}

const isChange = (c: unknown): c is Change =>
  typeof c === "object" &&
  c !== null &&
  ["node", "edge", "meta"].includes((c as Change).kind) &&
  typeof (c as Change).id === "string";

/** Applies a client's per-object changes on top of whatever is saved now. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/canvas/[id]">) {
  const no = denied(request.headers);
  if (no) return no;
  const { id } = await ctx.params;
  const changes: unknown = await request.json().catch(() => null);
  if (!Array.isArray(changes) || !changes.every(isChange)) return new Response("bad request", { status: 400 });
  const version = await updateCanvas(id, (doc) => applyChanges(doc, changes, "after"));
  if (!version) return new Response("not found", { status: 404 });
  return new Response(null, { status: 204, headers: { "x-version": version } });
}

export async function PUT(request: Request, ctx: RouteContext<"/api/canvas/[id]">) {
  const no = denied(request.headers);
  if (no) return no;
  const { id } = await ctx.params;
  const body = await request.json().catch(() => null);
  if (typeof body?.name !== "string" || !body.name) return Response.json({ error: "missing name" }, { status: 400 });
  if (!(await canvasVersion(id, true))) return Response.json({ error: `no board "${id}"` }, { status: 404 });
  await renameCanvas(id, body.name);
  return Response.json({ id, name: body.name });
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/canvas/[id]">) {
  const no = denied(request.headers);
  if (no) return no;
  const { id } = await ctx.params;
  if (!(await canvasVersion(id, true))) return Response.json({ error: `no board "${id}"` }, { status: 404 });
  await deleteCanvas(id);
  return Response.json({ deleted: id });
}
