import "server-only";

import { cookies } from "next/headers";
import { ParkingError } from "./errors";
import { accessCookie } from "./mode";

const unavailable = () =>
  new ParkingError(
    "UNAVAILABLE",
    "The parking service is unavailable. Please try again.",
  );
const endpoint = new URL(
  process.env.AUTOSPACE_API_URL ?? "http://127.0.0.1:3118",
);
if (
  !["http:", "https:"].includes(endpoint.protocol) ||
  endpoint.username ||
  endpoint.password ||
  endpoint.pathname !== "/" ||
  endpoint.search ||
  endpoint.hash
)
  throw new Error("AUTOSPACE_API_URL must be an HTTP origin.");

type Failure = { message?: string | string[]; extensions?: { code?: string } };
function failure(error: Failure, status: number) {
  const code = error.extensions?.code;
  const detail = Array.isArray(error.message)
    ? error.message[0]
    : error.message;
  const msg = typeof detail === "string" ? detail.slice(0, 200) : "";
  if (status >= 500 || code === "INTERNAL_SERVER_ERROR") return unavailable();
  if (status === 401 || code === "UNAUTHENTICATED")
    return new ParkingError("UNAUTHENTICATED", "Sign in again to continue.");
  if (status === 403 || code === "FORBIDDEN")
    return new ParkingError("FORBIDDEN", msg || "Access denied.");
  if (status === 404 || code === "NOT_FOUND")
    return new ParkingError("NOT_FOUND", "This record is unavailable.");
  if (status === 409 || code === "CONFLICT")
    return new ParkingError(
      "CONFLICT",
      msg || "The reservation changed. Please reload.",
    );
  if (code === "GRAPHQL_VALIDATION_FAILED" || code === "GRAPHQL_PARSE_FAILED")
    return unavailable();
  if (status === 400 || code === "BAD_REQUEST" || code === "BAD_USER_INPUT")
    return new ParkingError("VALIDATION", msg || "Check the entered values.");
  return unavailable();
}

type Options = {
  body?: unknown;
  authenticated?: boolean;
  token?: string;
  signature?: string;
};
export async function request<T>(
  path: string,
  { body, authenticated = true, token, signature }: Options = {},
): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  if (authenticated) {
    const jwt = token ?? (await cookies()).get(accessCookie)?.value;
    if (!jwt || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(jwt))
      throw new ParkingError("UNAUTHENTICATED", "Sign in again to continue.");
    headers.set("Authorization", "Bearer " + jwt);
  }
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (signature) headers.set("Stripe-Signature", signature);
  try {
    const res = await fetch(endpoint.origin + path, {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    const result = await res.json();
    if (!res.ok) throw failure(result?.errors?.[0] ?? result, res.status);
    return result as T;
  } catch (error) {
    if (error instanceof ParkingError) throw error;
    throw unavailable();
  }
}
export async function gql<T>(
  query: string,
  variables: Record<string, unknown> = {},
  authenticated = true,
): Promise<T> {
  const { data, errors } = await request<{ data?: T; errors?: Failure[] }>(
    "/graphql",
    { authenticated, body: { query, variables } },
  );
  if (errors?.length) throw failure(errors[0], 200);
  if (!data) throw unavailable();
  return data;
}
