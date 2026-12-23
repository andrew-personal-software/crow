import { Suspense } from "react";
import { loginAction } from "../actions";

async function Wrong({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  return (await searchParams).wrong ? <p className="text-sm text-red-600">Wrong password.</p> : null;
}

export default function Login({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto w-full max-w-xs p-8 pt-32">
      <form action={loginAction} className="flex flex-col gap-3">
        <h1 className="text-xl font-semibold tracking-tight">crow admin</h1>
        <input
          name="password"
          type="password"
          required
          autoFocus
          autoComplete="current-password"
          aria-label="Password"
          className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm"
        />
        <Suspense>
          <Wrong searchParams={searchParams} />
        </Suspense>
        <button className="rounded-md bg-stone-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-stone-700">Sign in</button>
      </form>
    </main>
  );
}
