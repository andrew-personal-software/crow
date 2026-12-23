import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "../proxy";
import { parsePreview } from "./preview";
import { slug } from "./store";
import { VERSION, compareVersions } from "./version";

describe("parsePreview", () => {
  it("reads og tags and resolves relative images", () => {
    const html = `<meta property="og:title" content="ColBERT &amp; friends"><meta content="/img.png" property="og:image"><meta name="description" content="Late interaction">`;
    expect(parsePreview(html, "https://www.arxiv.org/abs/1")).toEqual({
      title: "ColBERT & friends",
      description: "Late interaction",
      image: "https://www.arxiv.org/img.png",
      site: "arxiv.org",
    });
  });

  it("falls back to <title> and hostname", () => {
    expect(parsePreview("<title>Hi</title>", "https://example.com/x")).toEqual({
      title: "Hi",
      image: undefined,
      site: "example.com",
    });
  });
});

describe("slug", () => {
  it("slugs names", () => {
    expect(slug("RAG research!")).toBe("rag-research");
    expect(slug("???")).toBe("canvas");
  });
});

describe("compareVersions", () => {
  it("matches majors", () => {
    expect(compareVersions("1.2.3", "1.2.3")).toBe("same");
    expect(compareVersions("1.2.3", "1.9.0")).toBe("compatible");
    expect(compareVersions("1.2.3", "2.0.0")).toBe("incompatible");
  });
});

describe("proxy", () => {
  const req = (version?: string) =>
    new NextRequest("http://x/api/canvas", { headers: version ? { "X-Crow-Version": version } : {} });

  it("rejects an incompatible CLI", async () => {
    const res = proxy(req("99.0.0"));
    expect(res.status).toBe(426);
    expect((await res.json()).error).toMatch(/crow upgrade/);
  });

  it("lets browsers and matching CLIs through", () => {
    expect(proxy(req()).status).toBe(200);
    expect(proxy(req(VERSION)).headers.get("X-Crow-Version")).toBe(VERSION);
  });
});
