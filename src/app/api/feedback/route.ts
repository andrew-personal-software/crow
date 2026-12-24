import { after } from "next/server";
import { crossPost, errorResponse, saveFeedback } from "@/lib/feedback";

/** Open to everyone. Takes `{ text, board?, files? }`, where files are keys from /api/feedback/files. */
export async function POST(request: Request) {
  try {
    const feedback = await saveFeedback(await request.json().catch(() => null));
    after(() => crossPost(feedback));
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
