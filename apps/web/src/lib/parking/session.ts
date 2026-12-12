import "server-only";

import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Actor, Role } from "@autospace/types";
import { accessCookie, nestMode } from "./mode";
import { request } from "./http";
import { ParkingError } from "./errors";
import { getDemoActor } from "./mock";
import { REQUEST_PATH_HEADER, safeReturnPath } from "./session-path";

export const DEMO_SESSION_COOKIE = "autospace-demo-actor";

export const getActor = cache(async (): Promise<Actor | null> => {
  if (nestMode) {
    if (!(await cookies()).has(accessCookie)) return null;
    try {
      return await request<Actor>("/auth/me");
    } catch (error) {
      if (error instanceof ParkingError && error.code === "UNAUTHENTICATED")
        return null;
      throw error;
    }
  }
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
