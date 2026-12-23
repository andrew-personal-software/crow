import { denied } from "@/lib/auth";
import { newAsset } from "@/lib/store";

/** Returns the file's path on the board and a signed link; the browser uploads straight to R2. */
export async function POST(request: Request) {
  const no = denied(request.headers);
  if (no) return no;
  const body = await request.json().catch(() => null);
  if (typeof body?.name !== "string") return Response.json({ error: "missing name" }, { status: 400 });
  return Response.json(await newAsset(body.name));
}
