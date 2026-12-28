import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { currentAdmin } from "@/lib/auth";
import { landingId } from "@/lib/store";

async function Landing() {
  await connection();
  const id = await landingId();
  if (id) redirect(`/c/${id}`);
  if (await currentAdmin()) redirect("/boards");
  return <p className="p-8 text-stone-400">Nothing here yet.</p>;
}

export default function Home() {
  return (
    <Suspense fallback={null}>
      <Landing />
    </Suspense>
  );
}
