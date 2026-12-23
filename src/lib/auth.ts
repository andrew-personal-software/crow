import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";

export const COOKIE = "crow-admin";

const hash = (s: string) => createHash("sha256").update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(hash(a), hash(b));

export function isToken(value: string) {
  const token = process.env.CROW_TOKEN;
  return !!token && same(value, token);
}

/** The cookie holds this instead of the token, so a leaked cookie does not reveal the token. */
export const sessionValue = () => createHmac("sha256", process.env.CROW_TOKEN!).update("crow-session").digest("hex");

/** True for the CLI's bearer token or the web login cookie. Nobody is admin when CROW_TOKEN is not set. */
export function isAdmin(h: Headers): boolean {
  if (!process.env.CROW_TOKEN) return false;
  const bearer = /^Bearer (.+)$/.exec(h.get("authorization") ?? "")?.[1];
  if (bearer) return isToken(bearer);
  const cookie = /(?:^|;\s*)crow-admin=([^;]+)/.exec(h.get("cookie") ?? "")?.[1];
  return !!cookie && same(cookie, sessionValue());
}

/** A 401 for non-admins, or null. */
export const denied = (h: Headers) => (isAdmin(h) ? null : Response.json({ error: "not signed in" }, { status: 401 }));

export const currentAdmin = async () => isAdmin(await headers());
