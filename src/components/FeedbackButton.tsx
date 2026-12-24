"use client";

import { useRef, useState } from "react";
import { MAX_FILES, MAX_FILE_BYTES } from "@/lib/limits";

async function post(path: string, data: unknown) {
  const res = await fetch(path, { method: "POST", body: JSON.stringify(data) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error);
  return body;
}

/** Sends the files straight to storage, then the message with their keys. */
async function submit(text: string, board: string | undefined, files: File[]) {
  const links: { key: string; url: string }[] = files.length
    ? await post("/api/feedback/files", { files: files.map((f) => ({ name: f.name, size: f.size })) })
    : [];
  await Promise.all(
    links.map(async ({ url }, i) => {
      if (!(await fetch(url, { method: "PUT", body: files[i] })).ok) throw new Error(`could not upload ${files[i].name}`);
    }),
  );
  await post("/api/feedback", { text, board, files: links.map((l) => l.key) });
}

/** Opens a form that anyone can use to send text and files. */
export default function FeedbackButton({ board, className = "" }: { board?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  function add(list: File[]) {
    const small = list.filter((f) => f.size < MAX_FILE_BYTES);
    const next = [...files, ...small];
    setFiles(next.slice(0, MAX_FILES));
    setError(small.length < list.length ? "Each file must be under 10 MB." : next.length > MAX_FILES ? `You can add up to ${MAX_FILES} files.` : "");
  }

  function close() {
    if (status === "sending") return;
    setOpen(false);
    setStatus("idle");
    setError("");
  }

  async function send() {
    setStatus("sending");
    setError("");
    try {
      await submit(text, board, files);
      setText("");
      setFiles([]);
      setStatus("done");
    } catch (e) {
      setError((e as Error).message || "Could not send. Try again.");
      setStatus("idle");
    }
  }

  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>
        Feedback
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
          onClick={close}
          onKeyDown={(e) => {
            e.stopPropagation(); // keep board shortcuts out of the form
            if (e.key === "Escape") close();
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (status === "idle") add([...e.dataTransfer.files]);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Send feedback"
            className="w-full max-w-md rounded-xl bg-white p-4 text-base shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {status === "done" ? (
              <>
                <p className="py-6 text-center">Thanks!</p>
                <button autoFocus className="w-full rounded-md bg-stone-900 py-1.5 text-sm text-white" onClick={close}>
                  Close
                </button>
              </>
            ) : (
              <fieldset disabled={status === "sending"}>
                <h2 className="mb-2 font-semibold">Send feedback</h2>
                <textarea
                  autoFocus
                  value={text}
                  maxLength={10_000}
                  onChange={(e) => setText(e.target.value)}
                  onPaste={(e) => e.clipboardData.files.length && add([...e.clipboardData.files])}
                  aria-label="Message"
                  placeholder="What is broken, confusing, or missing?"
                  className="h-32 w-full resize-none rounded-md border border-stone-300 p-2 text-sm"
                />
                <ul className="my-2 space-y-1 text-sm">
                  {files.map((f, i) => (
                    <li key={i} className="flex justify-between gap-2">
                      <span className="truncate">{f.name}</span>
                      <button aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
                <input
                  ref={picker}
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    add([...(e.target.files ?? [])]);
                    e.target.value = "";
                  }}
                />
                <button className="text-sm text-stone-500 hover:text-stone-900" onClick={() => picker.current?.click()}>
                  ⬆ Add files (up to {MAX_FILES}, under 10 MB each)
                </button>
                {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
                <div className="mt-3 flex justify-end gap-2">
                  <button className="rounded-md px-3 py-1.5 text-sm hover:bg-stone-100" onClick={close}>
                    Cancel
                  </button>
                  <button
                    disabled={!text.trim()}
                    onClick={send}
                    className="rounded-md bg-stone-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
                  >
                    {status === "sending" ? "Sending…" : "Send"}
                  </button>
                </div>
              </fieldset>
            )}
          </div>
        </div>
      )}
    </>
  );
}
