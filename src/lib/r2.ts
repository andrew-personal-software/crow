import { AwsClient } from "aws4fetch";

const DAY = 86_400;

const client = () =>
  new AwsClient({
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
    service: "s3",
    region: "auto",
  });

const objectUrl = (key: string) =>
  new URL(
    `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${process.env.R2_BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`,
  );

async function sign(key: string, method: string, expires: number, datetime?: string, size?: number) {
  const url = objectUrl(key);
  url.searchParams.set("X-Amz-Expires", String(expires));
  const headers = size === undefined ? undefined : { "content-length": String(size) };
  return (await client().sign(url, { method, headers, aws: { signQuery: true, datetime, allHeaders: true } })).url;
}

/** With `size`, R2 refuses a file of any other size. */
export const uploadUrl = (key: string, size?: number) => sign(key, "PUT", 3600, undefined, size);

/** Signed as of the start of the day, so the link stays the same all day and browsers can cache the file. */
export function downloadUrl(key: string) {
  const midnight = `${new Date().toISOString().slice(0, 10).replaceAll("-", "")}T000000Z`;
  return sign(key, "GET", 2 * DAY, midnight);
}

export async function putObject(key: string, body: Uint8Array<ArrayBuffer>, type: string) {
  // Not client().fetch: Next.js turns its request body into a stream, and R2 needs a content-length.
  const res = await fetch(await uploadUrl(key, body.byteLength), { method: "PUT", body, headers: { "content-type": type } });
  if (!res.ok) throw new Error(`R2 upload failed: ${res.status} ${await res.text()}`);
}

export async function getObject(key: string) {
  const res = await client().fetch(objectUrl(key));
  if (!res.ok) throw new Error(`R2 download failed: ${res.status}`);
  return res.blob();
}

/** How many objects start with `prefix`, up to `max`. */
export async function countObjects(prefix: string, max: number) {
  const url = objectUrl("");
  url.search = new URLSearchParams({ "list-type": "2", prefix, "max-keys": String(max) }).toString();
  const res = await client().fetch(url);
  if (!res.ok) throw new Error(`R2 list failed: ${res.status}`);
  return Number(/<KeyCount>(\d+)</.exec(await res.text())?.[1] ?? 0);
}

export async function deleteObject(key: string) {
  const res = await client().fetch(objectUrl(key), { method: "DELETE" });
  if (!res.ok) throw new Error(`R2 delete failed: ${res.status}`);
}
