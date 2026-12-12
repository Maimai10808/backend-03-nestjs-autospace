import type { Metadata } from "next";
import Link from "next/link";
import { LogOut, SquareParking } from "lucide-react";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/manrope";
import { Button } from "@/components/ui/button";
import { SiteNav } from "@/components/site-nav";
import { getActor } from "@/lib/parking/session";
import { signOut } from "@/lib/parking/session-actions";
import { roleLabel } from "@/lib/parking/session-path";
import { nestMode, checkoutMode } from "@/lib/parking/mode";
import { ParkingError } from "@/lib/parking/errors";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Autospace Lab", template: "%s · Autospace Lab" },
  description: "A local parking reservation and garage operations workspace.",
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const actor = await getActor().catch((error: unknown) => {
    if (error instanceof ParkingError && error.code === "UNAVAILABLE")
      return null;
    throw error;
  });
  return (
    <html lang="en">
      <body>
        <a className="button skip-link" href="#main-content">
          Skip to content
        </a>
        <header className="site-bar">
          <div className="wrap site-inner">
            <Link className="brand" href="/search">
              <span className="brand-mark">
                <SquareParking width={19} height={19} aria-hidden />
              </span>
              Autospace<span className="sr-only"> Lab</span>
            </Link>
            <SiteNav role={actor?.role} />
            <div className="site-controls">
              {actor ? (
                <>
                  <div className="site-actor">
                    {actor.name}
                    <small>{roleLabel[actor.role]}</small>
                  </div>
                  <Link className="button button-ghost button-sm" href="/login">
                    Switch account
                  </Link>
                  <form action={signOut}>
                    <Button
                      variant="outline"
                      size="icon"
                      title="Sign out"
                      aria-label="Sign out"
                    >
                      <LogOut aria-hidden />
                    </Button>
                  </form>
                </>
              ) : (
                <Button asChild size="sm">
                  <Link href="/login">
                    {nestMode ? "Sign in" : "Demo sign in"}
                  </Link>
                </Button>
              )}
            </div>
          </div>
        </header>
        <main className="site-main" id="main-content">
          {children}
        </main>
        <footer className="site-footer">
          <div className="wrap">
            <span>Autospace Lab</span>
            <span>
              {nestMode
                ? checkoutMode === "off"
                  ? "Direct reservations"
                  : checkoutMode === "mock"
                    ? "Local test payments"
                    : "Stripe test payments"
                : "Local demo · Mock reservations"}
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
