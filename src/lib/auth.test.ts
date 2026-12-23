import { beforeEach, describe, expect, it } from "vitest";
import * as board from "../app/api/canvas/[id]/route";
import * as ops from "../app/api/canvas/[id]/ops/route";
import * as assets from "../app/api/assets/route";
import * as boards from "../app/api/canvas/route";
import * as preview from "../app/api/preview/route";
import { isAdmin, sessionValue } from "./auth";

beforeEach(() => void (process.env.CROW_TOKEN = "secret"));

const h = (headers: Record<string, string>) => new Headers(headers);

describe("isAdmin", () => {
  it("accepts the token or the login cookie", () => {
    expect(isAdmin(h({ authorization: "Bearer secret" }))).toBe(true);
    expect(isAdmin(h({ cookie: `a=b; crow-admin=${sessionValue()}` }))).toBe(true);
  });

  it("rejects everyone else", () => {
    expect(isAdmin(h({}))).toBe(false);
    expect(isAdmin(h({ authorization: "Bearer nope" }))).toBe(false);
    expect(isAdmin(h({ cookie: "crow-admin=secret" }))).toBe(false);
    delete process.env.CROW_TOKEN;
    expect(isAdmin(h({ authorization: "Bearer undefined" }))).toBe(false);
  });
});

it("refuses every write from a viewer", async () => {
  const ctx = { params: Promise.resolve({ id: "x" }) };
  const req = () => new Request("http://x", { method: "POST", body: "[]" });
  const results = await Promise.all([
    board.PATCH(req(), ctx),
    board.PUT(req(), ctx),
    board.DELETE(req(), ctx),
    ops.POST(req(), ctx),
    boards.POST(req()),
    assets.POST(req()),
    preview.GET(new Request("http://x")),
  ]);
  expect(results.map((r) => r.status)).toEqual(Array(7).fill(401));
});
