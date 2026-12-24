import { errorResponse, feedbackUploads } from "@/lib/feedback";

/** Open to everyone. Takes `{ files: { name, size }[] }` and returns a signed R2 link for each. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  return feedbackUploads(body?.files).then((r) => Response.json(r), errorResponse);
}
