"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import HomeGrid from "@/app/HomeGrid";
import Board from "@/components/board/Board";
import type { CanvasSummary } from "@/lib/canvas";
import { listCanvases, loadCanvas, subscribe } from "@/lib/demo";

const NONE: CanvasSummary[] = [];
const noop = () => () => {};

/** The home grid, listing boards from browser storage. */
export function DemoHome() {
  const canvases = useSyncExternalStore(subscribe, listCanvases, () => NONE);
  return <HomeGrid canvases={canvases} owner="demo" storage="saved in this browser" />;
}

/** A board loaded from browser storage. */
export function DemoBoard({ id }: { id: string }) {
  // Storage exists only in the browser, so the server render shows nothing.
  const browser = useSyncExternalStore(noop, () => true, () => false);
  const loaded = useMemo(() => (browser ? loadCanvas(id) : undefined), [browser, id]);
  if (loaded === undefined) return null;
  if (!loaded)
    return (
      <main className="p-8 text-stone-500">
        No board here. <Link href="/" className="underline">All canvases</Link>
      </main>
    );
  return <Board id={id} initial={loaded.doc} version={loaded.version} />;
}
