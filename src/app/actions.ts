"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE, currentAdmin, isToken, sessionValue } from "@/lib/auth";
import { createCanvas, deleteCanvas, renameCanvas, setLanding, setPublic } from "@/lib/store";

async function assertAdmin() {
  if (!(await currentAdmin())) throw new Error("not signed in");
}

export async function loginAction(form: FormData) {
  if (!isToken(String(form.get("password") ?? ""))) redirect("/login?wrong=1");
  (await cookies()).set(COOKIE, sessionValue(), {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 30,
  });
  redirect("/boards");
}

export async function logoutAction() {
  (await cookies()).delete(COOKIE);
  redirect("/");
}

export async function createCanvasAction(name: string): Promise<string> {
  await assertAdmin();
  return createCanvas(name);
}

export async function renameCanvasAction(id: string, name: string) {
  await assertAdmin();
  await renameCanvas(id, name);
}

export async function deleteCanvasAction(id: string) {
  await assertAdmin();
  await deleteCanvas(id);
}

export async function setPublicAction(id: string, value: boolean) {
  await assertAdmin();
  await setPublic(id, value);
}

export async function setLandingAction(id: string) {
  await assertAdmin();
  await setLanding(id);
}
