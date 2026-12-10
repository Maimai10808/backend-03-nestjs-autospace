"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Role } from "@autospace/types";
import { roleHome } from "@/lib/parking/session-path";

export function SiteNav({ role }: { role?: Role }) {
  const pathname = usePathname();
  const links = [
    { href: "/search", label: "Find parking" },
    ...(role === "customer"
      ? [{ href: "/bookings", label: "My bookings" }]
      : []),
    ...(role && role !== "customer"
      ? [{ href: roleHome[role], label: "Workspace" }]
      : []),
  ];
  return (
    <nav className="site-nav" aria-label="Main navigation">
      {links.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={
            pathname === href || pathname.startsWith(`${href}/`)
              ? "page"
              : undefined
          }
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
