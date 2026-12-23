import { isAdmin } from "@/lib/auth";
import { downloadUrl } from "@/lib/r2";
import { canReadAsset } from "@/lib/store";

/** Sends the browser to a signed R2 link. Boards load with links already made; this covers files added since. */
export async function GET(request: Request, ctx: RouteContext<"/files/[...path]">) {
  const { path } = await ctx.params;
  const key = path.map(decodeURIComponent).join("/");
  if (!(await canReadAsset(key, isAdmin(request.headers)))) return new Response("not found", { status: 404 });
  return new Response(null, { status: 302, headers: { location: await downloadUrl(key), "cache-control": "private, max-age=3600" } });
}
