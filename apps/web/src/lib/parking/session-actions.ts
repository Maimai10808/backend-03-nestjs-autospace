"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDemoActor } from "./mock";
import { DEMO_SESSION_COOKIE } from "./session";
import { destinationForRole } from "./session-path";

export async function signInDemo(form: FormData) {
  const id = form.get("actorId");
  const actor = typeof id === "string" ? getDemoActor(id) : undefined;
  if (!actor) redirect("/login");

  (await cookies()).set(DEMO_SESSION_COOKIE, actor.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 8 * 60 * 60,
  });
  redirect(destinationForRole(actor.role, form.get("returnTo")));
}

export async function signOut() {
  (await cookies()).delete(DEMO_SESSION_COOKIE);
  redirect("/login");
}
