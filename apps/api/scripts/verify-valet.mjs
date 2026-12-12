import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { api, setGarageVerified } from "./review-garage.mjs";

const env = process.env;
assert.equal(env.STRIPE_MODE, "mock");
assert(env.AUTH_SEED_PASSWORD && env.STRIPE_WEBHOOK_SECRET);

async function post(path, body, token, { headers, expected } = {}) {
  const response = await fetch(api + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
      ...headers,
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  if (expected) assert.equal(response.status, expected, path);
  else assert(response.ok, JSON.stringify(result));
  return result;
}

const graph = (token, query, variables) =>
  post("/graphql", { query, variables }, token);

function ok(result) {
  assert.equal(result.errors, undefined, JSON.stringify(result.errors));
  return result.data;
}

function denied(result, code) {
  assert.equal(
    result.errors?.[0]?.extensions?.code,
    code,
    JSON.stringify(result.errors),
  );
  assert(!result.data);
}

async function login(name, customer = false) {
  const account = customer
    ? { email: randomUUID() + "@autospace.test", password: randomUUID() }
    : { email: name + "@autospace.test", password: env.AUTH_SEED_PASSWORD };
  if (customer) await post("/auth/register", { ...account, name });
  return (await post("/auth/login", account)).accessToken;
}

// 顺序准备身份，避免批量 bcrypt 运算干扰数据库连接和后续竞争实验。
const aria = await login("aria");
const jules = await login("jules");
const jamie = await login("jamie");
const sam = await login("sam");
const owner = await login("Lin", true);
const other = await login("Robin", true);
const { createGarage: garage } = ok(
  await graph(
    aria,
    "mutation($g: CreateGarageInput!) { createGarage(input: $g) { id name } }",
    {
      g: {
        name: "Lesson 9",
        zone: "Harbor",
        address: "9 Bay St",
        latitude: 37.77,
        longitude: -122.41,
        slots: [{ type: "CAR", count: 1, hourlyRateCents: 1200 }],
      },
    },
  ),
);

await setGarageVerified(garage.id, true);

const pickupLocation = "Ferry Building";
const dropoffLocation = "Union Square";
const hour = 3600000;
async function checkout(hoursFromNow, locations, expectedCents) {
  const start = Date.now() + hoursFromNow * hour;
  const draft = {
    requestId: randomUUID(),
    garageId: garage.id,
    type: "CAR",
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + hour).toISOString(),
    vehiclePlate: "LAB-9",
    phone: "+14155550100",
    ...locations,
  };
  const session = await post("/stripe/checkouts", draft, owner);
  assert.match(session.sessionId, /^cs_test_mock_[a-f0-9]{32}$/);
  assert.equal(session.status, "PENDING_PAYMENT");
  assert.equal(session.totalCents, expectedCents);
  // 同 requestId 重试应复用订单；任一段地点变化都不应复用。
  assert.equal((await post("/stripe/checkouts", draft, owner)).id, session.id);
  if (expectedCents === 1200) {
    const { pickupLocation, dropoffLocation, ...selfDrive } = draft;
    const retry = await post("/stripe/checkouts", selfDrive, owner);
    assert.equal(retry.id, session.id);
  }
  for (const field of Object.keys(locations)) {
    await post(
      "/stripe/checkouts",
      { ...draft, [field]: "Market Street" },
      owner,
      { expected: 409 },
    );
  }
  return session;
}

async function notify(c, paid = true) {
  const event = {
    id: "evt_" + randomUUID(),
    object: "event",
    livemode: false,
    type: paid ? "checkout.session.completed" : "checkout.session.expired",
    data: {
      object: {
        id: c.sessionId,
        object: "checkout.session",
        mode: "payment",
        livemode: false,
        status: paid ? "complete" : "expired",
        payment_status: paid ? "paid" : "unpaid",
        amount_total: c.totalCents,
        currency: "usd",
        client_reference_id: c.id,
        metadata: { checkoutId: c.id },
      },
    },
  };
  const signature = Stripe.webhooks.generateTestHeaderString({
    payload: JSON.stringify(event),
    secret: env.STRIPE_WEBHOOK_SECRET,
  });
  await post("/stripe/webhook", event, null, {
    headers: { "Stripe-Signature": signature },
  });
}

const fields =
  "bookingId leg status assignedToMe garageName scheduledAt location bookingStatus";
const list = async (token, id) =>
  ok(await graph(token, `{ valetTasks { ${fields} } }`)).valetTasks.filter(
    (row) => row.bookingId === id,
  );
const claim = (token, id, leg) =>
  graph(
    token,
    `mutation($id: ID!, $leg: ValetLeg!) {
    claimValetTask(bookingId: $id, leg: $leg) { ${fields} }
  }`,
    { id, leg },
  );
const complete = (token, id, leg, code) =>
  graph(
    token,
    `mutation($id: ID!, $leg: ValetLeg!, $code: String!) {
    completeValetTask(bookingId: $id, leg: $leg, code: $code) { ${fields} }
  }`,
    { id, leg, code },
  );
const codeFor = (token, id, leg) =>
  graph(
    token,
    "query($id: ID!, $leg: ValetLeg!) { handoffCode(bookingId: $id, leg: $leg) }",
    { id, leg },
  );
const visit = (id, action) =>
  graph(
    aria,
    "mutation($id: ID!, $action: VisitAction!) { recordVisit(bookingId: $id, action: $action) { status } }",
    { id, action },
  );

async function progress(id, statuses) {
  const { bookingProgress: view } = ok(
    await graph(
      owner,
      "query($id: ID!) { bookingProgress(bookingId: $id) { status timeline { step status actorName } } }",
      { id },
    ),
  );
  assert.equal(view.status, statuses.at(-1));
  assert.deepEqual(
    view.timeline.map((e) => [e.step, e.status]),
    statuses.map((s, i) => [i + 1, s]),
  );
  return view.timeline;
}

const expired = await checkout(2, { pickupLocation }, 1900);
await notify(expired, false);
assert.deepEqual(await list(jules, expired.bookingId), []);
denied(await claim(jules, expired.bookingId, "PICKUP"), "CONFLICT");

const both = await checkout(4, { pickupLocation, dropoffLocation }, 2600);
const id = both.bookingId;
assert.deepEqual(await list(jules, id), []);
denied(await claim(jules, id, "PICKUP"), "CONFLICT");
// 在已预留的订单付款前下架，验证双程代泊仍可履约。
await setGarageVerified(garage.id, false);
await notify(both);
await progress(id, ["BOOKED"]);
console.log(
  "PASS valet fees, checkout retries, changed location conflict, pending and expired tasks",
);

denied(await graph(null, "{ valetTasks { leg } }"), "UNAUTHENTICATED");
denied(await graph(owner, "{ valetTasks { leg } }"), "FORBIDDEN");
for (const token of [jules, jamie]) {
  const rows = await list(token, id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].leg, "PICKUP");
  assert.equal(rows[0].status, "AVAILABLE");
  assert.equal(rows[0].assignedToMe, false);
  assert.equal(rows[0].garageName, garage.name);
}
assert.deepEqual(await list(sam, id), []);
denied(await claim(sam, id, "PICKUP"), "NOT_FOUND");
denied(await claim(owner, id, "PICKUP"), "FORBIDDEN");
denied(await claim(aria, id, "PICKUP"), "FORBIDDEN");
denied(await claim(jules, id, "RETURN"), "CONFLICT");
denied(await visit(id, "CHECK_IN"), "CONFLICT");
denied(await codeFor(owner, id, "PICKUP"), "CONFLICT");

// 先并发请求，后根据响应识别赢家，不假定网络顺序。
const workers = [jules, jamie];
const results = await Promise.all(
  workers.map((token) => claim(token, id, "PICKUP")),
);
assert.equal(results.filter((r) => r.data?.claimValetTask).length, 1);
const winner = results.findIndex((r) => r.data?.claimValetTask);
const pickup = workers[winner];
const dropoff = workers[1 - winner];
const task = ok(results[winner]).claimValetTask;
assert.equal(task.status, "ASSIGNED");
assert.equal(task.assignedToMe, true);
assert.equal(task.location, pickupLocation);
assert.equal(task.bookingStatus, "VALET_ASSIGNED_FOR_CHECK_IN");
denied(results[1 - winner], "CONFLICT");
denied(await claim(pickup, id, "PICKUP"), "CONFLICT");
assert.deepEqual(await list(dropoff, id), []);
assert.deepEqual(await list(pickup, id), [task]);
denied(await visit(id, "CHECK_IN"), "CONFLICT");
console.log(
  "PASS company scope, role checks, one winning pickup claim and one CONFLICT",
);

async function handoff(token, colleague, leg, next) {
  denied(await codeFor(other, id, leg), "NOT_FOUND");
  denied(await codeFor(token, id, leg), "FORBIDDEN");
  const code = ok(await codeFor(owner, id, leg)).handoffCode;
  assert.match(code, /^\d{6}$/);
  const wrong = code === "123456" ? "654321" : "123456";
  denied(await complete(sam, id, leg, code), "NOT_FOUND");
  denied(await complete(colleague, id, leg, code), "FORBIDDEN");
  denied(await complete(token, id, leg, "123"), "FORBIDDEN");
  denied(await complete(token, id, leg, wrong), "FORBIDDEN");
  const done = ok(await complete(token, id, leg, code)).completeValetTask;
  assert.equal(done.status, "COMPLETED");
  assert.equal(done.bookingStatus, next);
  denied(await complete(token, id, leg, code), "CONFLICT");
  denied(await codeFor(owner, id, leg), "CONFLICT");
}

await handoff(pickup, dropoff, "PICKUP", "VALET_PICKED_UP");
denied(await claim(dropoff, id, "RETURN"), "CONFLICT");
ok(await visit(id, "CHECK_IN"));
denied(await visit(id, "CHECK_OUT"), "CONFLICT");
assert.equal((await list(dropoff, id))[0].leg, "RETURN");
assert.equal(
  ok(await claim(dropoff, id, "RETURN")).claimValetTask.location,
  dropoffLocation,
);
denied(await codeFor(owner, id, "RETURN"), "CONFLICT");
denied(await complete(dropoff, id, "RETURN", "123456"), "CONFLICT");
ok(await visit(id, "CHECK_OUT"));
await handoff(dropoff, pickup, "RETURN", "VALET_RETURNED");
await notify(both);
const stages = [
  "BOOKED",
  "VALET_ASSIGNED_FOR_CHECK_IN",
  "VALET_PICKED_UP",
  "CHECKED_IN",
  "VALET_ASSIGNED_FOR_CHECK_OUT",
  "CHECKED_OUT",
  "VALET_RETURNED",
];
const timeline = await progress(id, stages);
const nameOf = async (token) =>
  ok(await graph(token, "{ me { name } }")).me.name;
const first = await nameOf(pickup);
const second = await nameOf(dropoff);
assert.deepEqual(
  timeline.map((e) => e.actorName),
  [null, first, first, "Aria Patel", second, "Aria Patel", second],
);
console.table(timeline);
console.log("PASS existing two-leg valet booking survives garage unlisting");
await setGarageVerified(garage.id, true);
console.log(
  "PASS owner-only codes, assignee-only completion, wrong code, no skipping, seven events after replay",
);

// 只选一程时另一程不存在，经理办理缺少代泊的那一侧不用等领取。
for (const leg of ["PICKUP", "RETURN"]) {
  const inbound = leg === "PICKUP";
  const c = await checkout(
    inbound ? 6 : 8,
    inbound ? { pickupLocation } : { dropoffLocation },
    1900,
  );
  await notify(c);
  const bookingId = c.bookingId;
  denied(
    await claim(jules, bookingId, inbound ? "RETURN" : "PICKUP"),
    "NOT_FOUND",
  );
  if (!inbound) ok(await visit(bookingId, "CHECK_IN"));
  ok(await claim(jules, bookingId, leg));
  if (!inbound) ok(await visit(bookingId, "CHECK_OUT"));
  const { handoffCode } = ok(await codeFor(owner, bookingId, leg));
  ok(await complete(jules, bookingId, leg, handoffCode));
  if (inbound) {
    ok(await visit(bookingId, "CHECK_IN"));
    ok(await visit(bookingId, "CHECK_OUT"));
  }
  await progress(
    bookingId,
    inbound
      ? [...stages.slice(0, 4), "CHECKED_OUT"]
      : ["BOOKED", ...stages.slice(3)],
  );
  console.log("PASS " + leg + "-only booking, one fee and five events");
}

const selfDrive = await checkout(
  10,
  { pickupLocation: "  ", dropoffLocation: null },
  1200,
);
const selfDriveId = selfDrive.bookingId;
await notify(selfDrive);
for (const leg of ["PICKUP", "RETURN"]) {
  denied(await claim(jules, selfDriveId, leg), "NOT_FOUND");
}
ok(await visit(selfDriveId, "CHECK_IN"));
ok(await visit(selfDriveId, "CHECK_OUT"));
await progress(selfDriveId, ["BOOKED", "CHECKED_IN", "CHECKED_OUT"]);
console.log(
  "PASS blank addresses match a self-drive retry, no extra fee or task",
);
