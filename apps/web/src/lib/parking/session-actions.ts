"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Actor } from "@autospace/types";
import { getDemoActor } from "./mock";
import { DEMO_SESSION_COOKIE } from "./session";
import { destinationForRole } from "./session-path";
import { accessCookie, nestMode, sessionSecure } from "./mode";
import { request } from "./http";
import { ParkingError } from "./errors";

const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: sessionSecure,
  path: "/",
};

export async function signInDemo(form: FormData) {
  if (nestMode) redirect("/login");
  const id = form.get("actorId");
  const actor = typeof id === "string" ? getDemoActor(id) : undefined;
  if (!actor) redirect("/login");
  (await cookies()).set(DEMO_SESSION_COOKIE, actor.id, {
    ...cookieOptions,
    maxAge: 8 * 60 * 60,
  });
  redirect(destinationForRole(actor.role, form.get("returnTo")));
}

export async function authenticate(
  register: boolean,
  _previous: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  if (!nestMode) redirect("/login");
  const credentials = {
    email: form.get("email"),
    password: form.get("password"),
  };
  let actor: Actor;
  try {
    if (register) {
      await request("/auth/register", {
        authenticated: false,
        body: { ...credentials, name: form.get("name") },
      });
    }
    const { accessToken } = await request<{ accessToken: string }>(
      "/auth/login",
      { authenticated: false, body: credentials },
    );
    actor = await request<Actor>("/auth/me", { token: accessToken });
    (await cookies()).set(accessCookie, accessToken, {
      ...cookieOptions,
      maxAge: 15 * 60,
    });
  } catch (error) {
    if (!(error instanceof ParkingError)) throw error;
    return {
      error:
        error.code === "UNAUTHENTICATED"
          ? "Incorrect email or password."
          : error.message,
    };
  }
  redirect(destinationForRole(actor.role, form.get("returnTo")));
}

export async function signOut() {
  const jar = await cookies();
  jar.delete(accessCookie);
  jar.delete(DEMO_SESSION_COOKIE);
  redirect("/login");
}
