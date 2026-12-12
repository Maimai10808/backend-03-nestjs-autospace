import { isIP } from "node:net";
import { stripeEnv } from "../stripe/stripe.config";

function origins(value: unknown): string[] {
  if (value == null || value === "") return [];
  if (typeof value !== "string") throw new Error("Invalid CORS_ORIGINS.");
  return value.split(",").map((part) => {
    const origin = part.trim();
    const url = URL.parse(origin);
    if (
      !url ||
      !["https:", "http:"].includes(url.protocol) ||
      !url.hostname ||
      origin.includes("*") ||
      (origin !== url.origin && origin !== url.origin + "/")
    ) {
      throw new Error("Use exact HTTP or HTTPS origins in CORS_ORIGINS.");
    }
    return url.origin;
  });
}

export function validateEnv(env: Record<string, unknown>) {
  const mode = env.NODE_ENV ?? "development";
  if (mode !== "production" && mode !== "development" && mode !== "test") {
    throw new Error("NODE_ENV must be development, test or production.");
  }
  if (mode === "production" && env.STRIPE_MODE === "mock") {
    throw new Error("STRIPE_MODE=mock is disabled in production.");
  }
  const host = env.HOST ?? "127.0.0.1";
  if (typeof host !== "string" || (!isIP(host) && host !== "localhost")) {
    throw new Error("HOST must be an IP address or localhost.");
  }
  const swagger =
    env.SWAGGER_ENABLED ?? (mode === "production" ? "false" : "true");
  if (swagger !== "true" && swagger !== "false") {
    throw new Error("SWAGGER_ENABLED must be true or false.");
  }
  const port = Number(env.PORT ?? 3118);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const databaseUrl = env.DATABASE_URL;
  const parsedUrl =
    typeof databaseUrl === "string" ? URL.parse(databaseUrl) : null;
  if (
    !parsedUrl ||
    !["postgresql:", "postgres:"].includes(parsedUrl.protocol) ||
    !parsedUrl.hostname ||
    parsedUrl.pathname.length < 2
  ) {
    throw new Error(
      "DATABASE_URL must be a PostgreSQL URL with a database name.",
    );
  }

  const jwtSecret = env.AUTH_JWT_SECRET;
  if (
    typeof jwtSecret !== "string" ||
    Buffer.byteLength(jwtSecret.trim()) < 32
  ) {
    throw new Error("AUTH_JWT_SECRET must contain at least 32 bytes.");
  }

  const codeSecret = env.VALET_CODE_SECRET;
  if (
    typeof codeSecret !== "string" ||
    Buffer.byteLength(codeSecret.trim()) < 32 ||
    codeSecret.trim() === jwtSecret.trim()
  ) {
    throw new Error(
      "Set an independent VALET_CODE_SECRET of at least 32 bytes.",
    );
  }

  return {
    ...env,
    PORT: port,
    HOST: host,
    NODE_ENV: mode,
    SWAGGER_ENABLED: swagger === "true",
    CORS_ORIGINS: origins(env.CORS_ORIGINS),
    DATABASE_URL: databaseUrl,
    AUTH_JWT_SECRET: jwtSecret,
    ...stripeEnv(env, port),
  };
}
