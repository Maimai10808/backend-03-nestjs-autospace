import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const api = process.env.LESSON_API_URL;
const pass = process.env.AUTH_SEED_PASSWORD;
const container = process.env.LESSON_DB_CONTAINER;
const run = randomBytes(5).toString("hex");
assert(pass && container && container === process.env.AUTOSPACE_TEST_CONTAINER);
assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.STRIPE_MODE, "off");
assert.match(
  execFileSync("docker", ["inspect", "--format", "{{.Name}}", container], {
    encoding: "utf8",
  }).trim(),
  /^\/autospace-api-verify-[a-f\d]{12}$/,
);
const psql = [
  "exec",
  "-i",
  container,
  "psql",
  "-XAtq",
  "-v",
  "ON_ERROR_STOP=1",
  "-U",
  process.env.LESSON_DB_USER,
  "-d",
  process.env.LESSON_DB_NAME,
];

function db(input) {
  return execFileSync("docker", psql, {
    input,
    encoding: "utf8",
    timeout: 12_000,
  }).trim();
}

function uuid(id) {
  assert.match(id, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  return id;
}

async function request(path, body, token) {
  const res = await fetch(api + path, {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    redirect: "error",
    signal: AbortSignal.timeout(18_000),
  });
  const result = await res.json();
  assert.equal(res.ok, true, JSON.stringify(result));
  return result;
}
const login = async (name, password = pass) => {
  const response = await request("/auth/login", {
    email: name + "@autospace.test",
    password,
  });
  assert(response.accessToken, "Missing accessToken");
  return response.accessToken;
};
async function register(name) {
  const handle = "isolated-" + name.toLowerCase() + "-" + run;
  const password = "test-" + randomUUID();
  await request("/auth/register", {
    email: handle + "@autospace.test",
    name,
    password,
  });
  return login(handle, password);
}
const gql = (query, variables, token) =>
  request("/graphql", { query, variables }, token);
function field(result, name) {
  assert(!result.errors, JSON.stringify(result.errors));
  assert.notEqual(result.data?.[name], undefined);
  return result.data[name];
}
function expectError(result, code, reason) {
  assert.equal(
    result.errors?.[0]?.extensions?.code,
    code,
    reason + " " + JSON.stringify(result),
  );
  assert(!result.data, reason + " unexpectedly returned data");
}

async function waitForSql(query, expected, label) {
  const deadline = Date.now() + 2800;
  while (Date.now() < deadline) {
    if (db(query) === expected) return;
    await delay(45);
  }
  throw new Error("Timed out waiting for " + label);
}

// 让两个 HTTP 请求同时在 PostgreSQL 内等待，不能只靠 Promise.all 推断锁竞争。
async function raceOnRow({ bookingId, leg }, action, send) {
  const id = uuid(bookingId);
  if (leg !== undefined) assert(["PICKUP", "RETURN"].includes(leg));
  const lock = leg
    ? `SELECT leg FROM valet_tasks WHERE booking_id='${id}' AND leg='${leg}' FOR UPDATE;`
    : `SELECT id FROM bookings WHERE id='${id}' FOR UPDATE;`;
  const name = "autospace_gate_" + run;
  const holder = spawn("docker", psql, {
    stdio: ["pipe", "ignore", "inherit"],
  });
  const closed = once(holder, "close");
  holder.stdin.write(
    `BEGIN;
    SET LOCAL application_name='${name}';
    SET LOCAL idle_in_transaction_session_timeout='8s';
    ${lock}
  ` + "\n",
  );
  let operations;
  try {
    await waitForSql(
      `SELECT count(*) FROM pg_stat_activity
        WHERE application_name='${name}' AND state='idle in transaction';`,
      "1",
      "a held row",
    );
    operations = Promise.allSettled([send(0), send(1)]);
    await waitForSql(
      `WITH RECURSIVE blockers(pid) AS (
        SELECT pid FROM pg_stat_activity WHERE application_name='${name}'
        UNION
        SELECT a.pid FROM pg_stat_activity a INNER JOIN blockers b ON b.pid=ANY(pg_blocking_pids(a.pid))
      )
      SELECT count(*) - 1 FROM blockers;`,
      "2",
      "two blocked " + action + " transactions",
    );
  } finally {
    holder.stdin.end("COMMIT;\n");
    const [exit] = await closed;
    assert.equal(exit, 0, "PostgreSQL test gate");
  }
  return (await operations).map((item) => {
    if (item.status === "rejected") throw item.reason;
    return item.value;
  });
}

export { db, expectError, field, gql, login, raceOnRow, register, run, uuid };
