import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import Board from "@/components/board/Board";
import { currentAdmin } from "@/lib/auth";
import { downloadUrl } from "@/lib/r2";
import { assetsOf, loadCanvas } from "@/lib/store";

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const admin = await currentAdmin();
  const loaded = await loadCanvas(id, admin);
  if (!loaded) notFound();
  const urls = Object.fromEntries(await Promise.all(assetsOf(loaded.doc).map(async (f) => [f, await downloadUrl(f)])));
  return <Board id={id} initial={loaded.doc} version={loaded.version} urls={urls} admin={admin} />;
}

export default function CanvasPage(props: PageProps<"/c/[id]">) {
  return (
    <Suspense fallback={null}>
      <Loaded params={props.params} />
    </Suspense>
  );
}
