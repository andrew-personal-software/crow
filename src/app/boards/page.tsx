import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { currentAdmin } from "@/lib/auth";
import { listCanvases } from "@/lib/store";
import BoardGrid from "./BoardGrid";

async function Boards() {
  await connection();
  if (!(await currentAdmin())) redirect("/login");
  return <BoardGrid canvases={await listCanvases(true)} />;
}

export default function BoardsPage() {
  return (
    <main className="mx-auto w-full max-w-5xl p-8">
      <Suspense fallback={<p className="text-stone-400">Loading…</p>}>
        <Boards />
      </Suspense>
    </main>
  );
}
