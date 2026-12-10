import type { Role } from "@autospace/types";

export const REQUEST_PATH_HEADER = "x-autospace-path";

export const roleHome = {
  customer: "/search",
  manager: "/manager",
  valet: "/valet",
  admin: "/admin",
} satisfies Record<Role, string>;

export const roleLabel = {
  customer: "Customer",
  manager: "Garage manager",
  valet: "Valet",
  admin: "Administrator",
} satisfies Record<Role, string>;

export function safeReturnPath(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//")
  )
    return null;
  const url = URL.parse(value, "https://autospace.invalid");
  if (!url || url.origin !== "https://autospace.invalid") return null;
  if (
    !/^\/(?:search|garages|bookings|checkout|manager|valet|admin)(?:\/|$)/.test(
      url.pathname,
    )
  )
    return null;
  return url.pathname + url.search;
}

export function destinationForRole(role: Role, value: unknown) {
  const path = safeReturnPath(value);
  if (!path) return roleHome[role];

  const prefix = path.split(/[/?]/)[1];
  if (prefix === "search" || prefix === "garages") return path;
  if (prefix === "bookings" || prefix === "checkout")
    return role === "customer" ? path : roleHome[role];
  return prefix === role ? path : roleHome[role];
}
