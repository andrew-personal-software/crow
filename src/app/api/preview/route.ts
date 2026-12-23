import { denied } from "@/lib/auth";
import { fetchPreview } from "@/lib/preview";

/** Admin only, so strangers cannot make the server fetch pages. */
export async function GET(request: Request) {
  const no = denied(request.headers);
  if (no) return no;
  const url = new URL(request.url).searchParams.get("url") ?? "";
  return Response.json(await fetchPreview(url));
}
