import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const api = process.env.LESSON_API_URL;
const pass = process.env.AUTH_SEED_PASSWORD;
const container = process.env.LESSON_DB_CONTAINER;
const run = randomBytes(5).toString("hex");
assert(pass && container && container === process.env.AUTOSPACE_TEST_CONTAINER);
assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/);
assert(["off", "mock"].includes(process.env.STRIPE_MODE));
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

// 确认各个请求都在 PostgreSQL 内等待，不能只靠 Promise.all 推断锁竞争。
async function raceOnRow(
  { bookingId, leg, garageId },
  action,
  send,
  count = 2,
) {
  const id = uuid(garageId ?? bookingId);
  if (leg !== undefined) assert(["PICKUP", "RETURN"].includes(leg));
  const lock = garageId
    ? `SELECT id FROM garages WHERE id='${id}' FOR UPDATE;`
    : leg
      ? `SELECT leg FROM valet_tasks WHERE booking_id='${id}' AND leg='${leg}' FOR UPDATE;`
      : `SELECT id FROM bookings WHERE id='${id}' FOR UPDATE;`;
  const holder = spawn("docker", psql, {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const closed = once(holder, "close");
  // 复用持锁连接观察等待队列，避免每次检查都启动 docker exec 和 psql。
  const output = createInterface({ input: holder.stdout })[
    Symbol.asyncIterator
  ]();
  async function query(sql) {
    holder.stdin.write(sql + "\n");
    const line = await output.next();
    assert(!line.done, "PostgreSQL test connection closed");
    return line.value;
  }
  async function waitForBlocked(expected) {
    const blockedSql = `WITH RECURSIVE blockers(pid) AS (
      SELECT pg_backend_pid()
      UNION
      SELECT l.pid FROM pg_locks l JOIN blockers b ON b.pid = ANY(pg_blocking_pids(l.pid))
      WHERE NOT l.granted
    )
    SELECT count(*) - 1 FROM blockers;`;
    const deadline = Date.now() + 1300;
    while (Date.now() < deadline) {
      if (Number(await query(blockedSql)) === expected) return;
      await delay(15);
    }
    throw new Error(
      `Timed out waiting for ${expected} blocked requests in ${action}`,
    );
  }
  const operations = [];
  try {
    const locked = await query(`BEGIN;
      SET LOCAL idle_in_transaction_session_timeout='8s';
      SET LOCAL lock_timeout='2s';
      ${lock}`);
    assert.equal(locked, leg ?? id);
    for (let i = 0; i < count; i++) {
      // 车库审核与预约需要指定排队顺序。先观察当前请求被阻塞，再发下一条。
      operations.push(Promise.allSettled([send(i)]));
      if (garageId || i === count - 1) await waitForBlocked(i + 1);
    }
  } finally {
    holder.stdin.end("COMMIT;\n");
    const [exit] = await closed;
    assert.equal(exit, 0, "PostgreSQL test gate");
  }
  return (await Promise.all(operations)).map(([item]) => {
    if (item.status === "rejected") throw item.reason;
    return item.value;
  });
}

export { db, expectError, field, gql, login, raceOnRow, register, run, uuid };
