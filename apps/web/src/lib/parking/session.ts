import "server-only";

import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Actor, Role } from "@autospace/types";
import { getDemoActor } from "./mock";
import { REQUEST_PATH_HEADER, safeReturnPath } from "./session-path";

export const DEMO_SESSION_COOKIE = "autospace-demo-actor";

export const getActor = cache(async (): Promise<Actor | null> => {
  const id = (await cookies()).get(DEMO_SESSION_COOKIE)?.value;
  return id ? (getDemoActor(id) ?? null) : null;
});

export async function requireActor(role?: Role, path?: string): Promise<Actor> {
  const actor = await getActor();
  if (!actor) {
    const target = safeReturnPath(
      path ?? (await headers()).get(REQUEST_PATH_HEADER),
    );
    redirect(
      target ? `/login?${new URLSearchParams({ returnTo: target })}` : "/login",
    );
  }
  if (role && actor.role !== role) redirect("/forbidden");
  return actor;
}
