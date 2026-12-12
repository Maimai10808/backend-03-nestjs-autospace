"use client";
import { useActionState } from "react";
import Link from "next/link";
import { authenticate } from "@/lib/parking/session-actions";
export function Credentials({
  register,
  returnTo,
}: {
  register: boolean;
  returnTo: string | null;
}) {
  const [state, action, busy] = useActionState(
    authenticate.bind(null, register),
    {},
  );
  const params = new URLSearchParams();
  if (!register) params.set("register", "1");
  if (returnTo) params.set("returnTo", returnTo);
  return (
    <section
      className="login-panel my-auto max-w-lg"
      aria-labelledby="login-title"
    >
      <header className="page-heading">
        <h1 id="login-title">
          {register ? "Create a customer account" : "Sign in"}
        </h1>
        <p className="muted mt-2">
          {register
            ? "Reserve parking and track your vehicle."
            : "Use the account associated with your workspace."}
        </p>
      </header>
      <form action={action} className="card grid gap-5 p-6">
        {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
        {register && (
          <label className="field">
            Full name
            <input name="name" autoComplete="name" required maxLength={80} />
          </label>
        )}
        <label className="field">
          Email
          <input
            name="email"
            type="email"
            autoComplete="username"
            required
            maxLength={254}
          />
        </label>
        <label className="field">
          Password
          <input
            name="password"
            type="password"
            required
            minLength={12}
            maxLength={72}
            autoComplete={register ? "new-password" : "current-password"}
          />
          {register && (
            <span className="muted text-xs">
              Use at least 12 characters, up to 72 UTF-8 bytes.
            </span>
          )}
        </label>
        {state.error && (
          <p role="alert" className="text-sm text-[#973e2a]">
            {state.error}
          </p>
        )}
        <button className="button justify-center" type="submit" disabled={busy}>
          {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
        </button>
        <Link
          className="text-center text-sm underline underline-offset-4"
          href={params.size ? "/login?" + params : "/login"}
        >
          {register
            ? "Already registered? Sign in"
            : "Create a customer account"}
        </Link>
      </form>
    </section>
  );
}
