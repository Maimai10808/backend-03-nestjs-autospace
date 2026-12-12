import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { validateEnv } from "../dist/platform/environment.js";

assert(
  process.env.AUTOSPACE_TEST_CONTAINER,
  "Run verify-isolated.sh --platform",
);
const secret = randomUUID();
const allowed = "http://127.0.0.1:3208";
const env = { ...process.env, NODE_ENV: "production", STRIPE_MODE: "off" };
delete env.SWAGGER_ENABLED;
assert.equal(validateEnv(env).SWAGGER_ENABLED, false);
assert.throws(() => validateEnv({ ...env, STRIPE_MODE: "mock" }), /mock/);
assert.throws(() => validateEnv({ ...env, CORS_ORIGINS: "*" }), /CORS_ORIGINS/);
assert.throws(
  () => validateEnv({ ...env, CORS_ORIGINS: allowed + "/login" }),
  /CORS_ORIGINS/,
);
assert.throws(
  () => validateEnv({ ...env, VALET_CODE_SECRET: env.AUTH_JWT_SECRET }),
  /VALET_CODE_SECRET/,
);
console.log("PASS production defaults and startup configuration validation");

async function verify(production) {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const api = "http://127.0.0.1:" + port;
  const request = (path, init = {}) =>
    fetch(api + path, { signal: AbortSignal.timeout(4000), ...init });
  const child = spawn(process.execPath, ["dist/main.js"], {
    env: {
      ...env,
      PORT: String(port),
      NODE_ENV: production ? "production" : "test",
      SWAGGER_ENABLED: String(!production),
      CORS_ORIGINS: production ? "" : allowed,
    },
  });
  const closed = once(child, "close");
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (data) => {
      output += data;
    });
  let requestId, graphqlId;
  try {
    for (let i = 0; i < 100; i++) {
      assert.equal(child.exitCode, null, "API stopped during startup");
      if ((await request("/health/ready").catch(() => null))?.ok) break;
      await delay(150);
    }
    assert.equal((await request("/health/live")).status, 200);
    assert.equal((await request("/health/ready")).status, 200);
    const docs = await request("/docs-json");
    assert.equal(docs.status, production ? 404 : 200);
    assert.equal((await request("/docs")).status, production ? 404 : 200);
    if (!production) {
      const { paths } = await docs.json();
      for (const path of [
        "/health/live",
        "/health/ready",
        "/auth/login",
        "/auth/register",
        "/auth/me",
        "/stripe/return",
        "/stripe/checkouts",
        "/stripe/checkouts/{id}",
        "/stripe/webhook",
      ])
        assert(paths[path], path);
      assert(paths["/auth/me"].get.security[0].bearer);
      assert(!paths["/graphql"]);
    }
    for (const origin of [allowed, "https://untrusted.invalid"]) {
      const res = await request("/auth/me", {
        method: "OPTIONS",
        headers: {
          origin,
          "Access-Control-Request-Method": "GET",
          "Access-Control-Request-Headers": "authorization",
        },
      });
      assert.equal(
        res.headers.get("access-control-allow-origin"),
        !production && origin === allowed ? allowed : null,
      );
    }
    const denied = await request("/auth/me?secret=" + secret, {
      headers: { authorization: "Bearer " + secret },
    });
    assert.equal(denied.status, 401);
    requestId = denied.headers.get("x-request-id");
    assert.match(requestId, /^[0-9a-f-]{36}$/);
    const body = await denied.json();
    assert.equal(body.requestId, requestId);
    assert.equal(body.code, "UNAUTHENTICATED");
    assert(!JSON.stringify(body).includes(secret));
    const bad = await request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: secret,
    });
    assert.equal(bad.status, 400);
    assert(!(await bad.text()).includes(secret));
    const large = await request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: secret.repeat(3500) }),
    });
    assert.equal(large.status, 413);
    assert.equal((await large.json()).code, "PAYLOAD_TOO_LARGE");
    const gql = (query) =>
      request("/graphql", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query }),
      });
    const introspection = await (
      await gql("{ __schema { queryType {name} } }")
    ).json();
    assert.equal(Boolean(introspection.data?.__schema), !production);
    const me = await gql("{ me {id} }");
    const error = (await me.json()).errors[0];
    assert.equal(error.extensions.code, "UNAUTHENTICATED");
    graphqlId = me.headers.get("x-request-id");
    assert.equal(error.extensions.requestId, graphqlId);
    assert(!error.extensions.stacktrace);
  } finally {
    child.kill("SIGTERM");
    await closed;
  }
  assert(!output.includes(secret));
  const records = output
    .trim()
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line));
  assert(
    records.some(
      (record) =>
        record.message?.requestId === requestId &&
        record.message?.statusCode === 401,
    ),
  );
  assert(
    records.some(
      ({ message }) =>
        message?.requestId === graphqlId &&
        message.route === "/graphql" &&
        message.errorCode === "UNAUTHENTICATED",
    ),
  );
  console.log(
    "PASS health, Swagger, CORS, redacted request logs and REST/GraphQL errors",
    production ? "production" : "test",
  );
}
await verify(false);
await verify(true);
