import assert from "node:assert/strict";

const env = process.env;
export const api = (
  env.LESSON_API_URL ?? "http://127.0.0.1:" + (env.PORT ?? 3118)
).replace(/\/$/, "");
assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/);

async function post(path, body, token) {
  const res = await fetch(api + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert(res.ok, path + " returned HTTP " + res.status);
  return res.json();
}

// 新建车库默认未审核。像真实管理员一样通过 GraphQL 上架，保留审核记录。
let adminToken;
export async function setGarageVerified(garageId, verified) {
  if (!adminToken) {
    assert(
      env.AUTH_SEED_PASSWORD,
      "Set AUTH_SEED_PASSWORD and seed Mina first.",
    );
    const session = await post("/auth/login", {
      email: "mina@autospace.test",
      password: env.AUTH_SEED_PASSWORD,
    });
    assert(session.accessToken, "Missing Mina's access token");
    adminToken = session.accessToken;
  }
  const result = await post(
    "/graphql",
    {
      query: `mutation ReviewGarage($id: ID!, $verified: Boolean!) {
        setGarageVerified(garageId: $id, verified: $verified) { id verified }
      }`,
      variables: { id: garageId, verified },
    },
    adminToken,
  );
  assert.equal(result.errors, undefined, JSON.stringify(result.errors));
  assert.deepEqual(result.data?.setGarageVerified, {
    id: garageId,
    verified,
  });
}
