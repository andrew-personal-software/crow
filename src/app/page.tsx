import { Suspense } from "react";
import { connection } from "next/server";
import { currentAdmin } from "@/lib/auth";
import { listCanvases } from "@/lib/store";
import HomeGrid from "./HomeGrid";

async function Canvases() {
  await connection();
  const admin = await currentAdmin();
  return <HomeGrid canvases={await listCanvases(admin)} admin={admin} />;
}

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-5xl p-8">
      <Suspense fallback={<p className="text-stone-400">Loading…</p>}>
        <Canvases />
      </Suspense>
    </main>
  );
}
