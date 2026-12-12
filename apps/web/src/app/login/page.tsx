import { nestMode } from "@/lib/parking/mode";
import { Credentials } from "./credentials";
import type { Metadata } from "next";
import {
  ArrowUpRight,
  CarFront,
  KeyRound,
  ShieldCheck,
  SquareParking,
  Warehouse,
} from "lucide-react";
import type { Actor, Role } from "@autospace/types";
import { DEMO_ACTORS } from "@/lib/parking/seed";
import { signInDemo } from "@/lib/parking/session-actions";
import { roleLabel, safeReturnPath } from "@/lib/parking/session-path";

export const metadata: Metadata = { title: "Sign in" };

const icons = {
  customer: CarFront,
  manager: Warehouse,
  valet: KeyRound,
  admin: ShieldCheck,
} satisfies Record<Role, typeof CarFront>;
const companyLabels: Record<string, string> = {
  "co-harbor": "Harbor Parking Co.",
  "co-civic": "Civic Garage Group",
};

function accountDetail(actor: Actor) {
  if (actor.companyId) return companyLabels[actor.companyId];
  if (actor.role === "manager") return "Create a company";
  if (actor.role === "admin") return "Platform review";
  return undefined;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string | string[]; register?: string }>;
}) {
  const query = await searchParams;
  const returnTo = safeReturnPath(query.returnTo);
  return (
    <div className="wrap login-wrap">
      <aside className="login-banner">
        <SquareParking className="login-symbol" aria-hidden />
        <div>
          <h2>Reservation workflow</h2>
          <p>
            Switch accounts as a reservation moves from booking to check-in and
            vehicle handoff.
          </p>
        </div>
      </aside>
      {nestMode ? (
        <Credentials
          key={query.register}
          register={query.register === "1"}
          returnTo={returnTo}
        />
      ) : (
        <section className="login-panel" aria-labelledby="login-title">
          <div className="page-heading">
            <h1 id="login-title">Choose a demo account</h1>
            <p className="muted">
              Use separate browser sessions to follow the same reservation
              across roles.
            </p>
          </div>
          <form action={signInDemo}>
            {returnTo && (
              <input type="hidden" name="returnTo" value={returnTo} />
            )}
            <div className="role-grid">
              {Object.entries(icons).map(([key, Icon]) => {
                const role = key as Role;
                return (
                  <section
                    className="card role-card"
                    key={role}
                    aria-label={roleLabel[role]}
                  >
                    <h2>
                      <Icon aria-hidden />
                      {roleLabel[role]}
                    </h2>
                    {DEMO_ACTORS.filter((actor) => actor.role === role).map(
                      (actor) => (
                        <button
                          className="account-option"
                          type="submit"
                          key={actor.id}
                          name="actorId"
                          value={actor.id}
                        >
                          <span>
                            {actor.name}
                            {accountDetail(actor) && (
                              <small>{accountDetail(actor)}</small>
                            )}
                          </span>
                          <ArrowUpRight size={15} aria-hidden />
                        </button>
                      ),
                    )}
                  </section>
                );
              })}
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
