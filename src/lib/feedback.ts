import { nanoid } from "nanoid";
import { MAX_FILES, MAX_FILE_BYTES } from "./limits";
import { countObjects, getObject, putObject, uploadUrl } from "./r2";
import { VERSION } from "./version";

const DAILY_OBJECTS = 100;
const MAX_TEXT = 10_000;
const ID = 12;
const KEY = /^feedback\/\d{4}-\d\d-\d\d\/[\w-]{12}-[\w.-]+$/;

export class FeedbackError extends Error {
  constructor(
    public status: 400 | 429,
    message: string,
  ) {
    super(message);
  }
}

const folder = () => `feedback/${new Date().toISOString().slice(0, 10)}/`;

/** Anyone can send feedback, so all viewers share one daily limit. It keeps a stranger from filling the bucket. */
async function assertRoom(adding: number) {
  if ((await countObjects(folder(), DAILY_OBJECTS)) + adding > DAILY_OBJECTS) {
    throw new FeedbackError(429, "too much feedback today, try again tomorrow");
  }
}

/** One signed link per file. R2 refuses a file whose size differs from the one given here. */
export async function feedbackUploads(files: unknown) {
  if (!Array.isArray(files) || !files.length || files.length > MAX_FILES) throw new FeedbackError(400, `send 1 to ${MAX_FILES} files`);
  for (const f of files) {
    if (typeof f?.name !== "string" || !Number.isInteger(f.size) || f.size < 0) throw new FeedbackError(400, "bad file");
    if (f.size >= MAX_FILE_BYTES) throw new FeedbackError(400, "each file must be under 10 MB");
  }
  await assertRoom(files.length);
  return Promise.all(
    files.map(async (f: { name: string; size: number }) => {
      const key = `${folder()}${nanoid(ID)}-${f.name.replace(/[^\w.-]+/g, "_").slice(-80) || "file"}`;
      return { key, url: await uploadUrl(key, f.size) };
    }),
  );
}

type Feedback = { text: string; board?: string; files: string[] };

/** Checks the message and saves it to R2, next to its files. */
export async function saveFeedback(body: Record<string, unknown> | null): Promise<Feedback> {
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) throw new FeedbackError(400, "write a message first");
  if (text.length > MAX_TEXT) throw new FeedbackError(400, `keep the message under ${MAX_TEXT} characters`);
  const files = body?.files ?? [];
  if (!Array.isArray(files) || files.length > MAX_FILES || !files.every((f) => typeof f === "string" && KEY.test(f))) {
    throw new FeedbackError(400, "bad files");
  }
  const board = typeof body?.board === "string" && /^[\w-]{1,80}$/.test(body.board) ? body.board : undefined;
  await assertRoom(1);
  const feedback = { text, board, files };
  await putObject(`${folder()}${nanoid(ID)}.json`, new TextEncoder().encode(JSON.stringify(feedback, null, 2)), "application/json");
  return feedback;
}

async function sparrow(path: string, init: RequestInit) {
  const res = await fetch(process.env.SPARROW_URL + path, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${process.env.SPARROW_SERVICE_TOKEN}` },
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res;
}

/** Copies feedback to a sparrow task. One try only: R2 already has it. */
export async function crossPost({ text, board, files }: Feedback) {
  if (!process.env.SPARROW_URL) return;
  try {
    const lines = ["From a crow viewer", ...(board ? [`Board: https://crow.andrewminghanjiang.com/c/${board}`] : []), `Crow: ${VERSION}`, "", "---", "", text];
    const res = await sparrow("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project: "CROW", title: text.split("\n")[0].slice(0, 80), body: lines.join("\n"), oneShot: false }),
    });
    const { id } = (await res.json()) as { id: string };
    for (const key of files) {
      const form = new FormData();
      form.set("file", await getObject(key), key.split("/").pop()!.slice(ID + 1));
      await sparrow(`/api/tasks/${id}/attachments`, { method: "POST", body: form });
    }
  } catch (e) {
    console.error("sparrow cross-post failed", e);
  }
}

export const errorResponse = (e: unknown) => {
  if (e instanceof FeedbackError) return Response.json({ error: e.message }, { status: e.status });
  throw e;
};
