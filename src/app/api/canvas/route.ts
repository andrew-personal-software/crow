import { connection } from "next/server";
import { denied, isAdmin } from "@/lib/auth";
import { createCanvas, listCanvases } from "@/lib/store";

export async function GET(request: Request) {
  await connection();
  return Response.json(await listCanvases(isAdmin(request.headers)));
}

export async function POST(request: Request) {
  const no = denied(request.headers);
  if (no) return no;
  const body = await request.json().catch(() => null);
  if (typeof body?.name !== "string" || !body.name) return Response.json({ error: "missing name" }, { status: 400 });
  return Response.json({ id: await createCanvas(body.name) });
}
