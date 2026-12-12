import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Stripe from "stripe";

const env = process.env;
const api = env.LESSON_API_URL ?? "http://127.0.0.1:" + (env.PORT ?? 3118);
assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(env.STRIPE_MODE, "mock");
assert(env.AUTH_SEED_PASSWORD && env.STRIPE_WEBHOOK_SECRET);

async function post(path, body, token, extra = {}) {
  const res = await fetch(api + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
      ...extra,
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  const result = await res.json();
  assert(res.ok, JSON.stringify(result));
  return result;
}

async function gql(token, query, variables) {
  const result = await post("/graphql", { query, variables }, token);
  assert.equal(result.errors, undefined, JSON.stringify(result.errors));
  return result.data;
}

const account = {
  email: randomUUID() + "@autospace.test",
  password: randomUUID(),
};
await post("/auth/register", { ...account, name: "Lin" });
const customer = (await post("/auth/login", account)).accessToken;
const aria = (
  await post("/auth/login", {
    email: "aria@autospace.test",
    password: env.AUTH_SEED_PASSWORD,
  })
).accessToken;
const { createGarage } = await gql(
  aria,
  "mutation($g: CreateGarageInput!) { createGarage(input: $g) { id } }",
  {
    g: {
      name: "Lesson 8",
      zone: "Harbor",
      address: "8 Bay St",
      latitude: 37.77,
      longitude: -122.41,
      slots: [{ type: "CAR", count: 1, hourlyRateCents: 1200 }],
    },
  },
);

const start = Date.now() + 7200000;
async function checkout() {
  const value = await post(
    "/stripe/checkouts",
    {
      requestId: randomUUID(),
      garageId: createGarage.id,
      type: "CAR",
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(start + 3600000).toISOString(),
      vehiclePlate: "LAB-8",
      phone: "+14155550100",
    },
    customer,
  );
  assert.match(value.sessionId, /^cs_test_mock_[a-f0-9]{32}$/);
  assert.equal(value.status, "PENDING_PAYMENT");
  return value;
}

async function notify(c, paid) {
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
  await post("/stripe/webhook", event, null, { "Stripe-Signature": signature });
}

async function progress(id, status, expected) {
  const { bookingProgress: view } = await gql(
    customer,
    `query($id: ID!) {
       bookingProgress(bookingId: $id) {
         id status timeline { id step status occurredAt actorName }
       }
     }`,
    { id },
  );
  assert.equal(view.id, id);
  assert.equal(view.status, status);
  assert.deepEqual(
    view.timeline.map((e) => [e.step, e.status, e.actorName]),
    expected,
  );
  return view;
}

const visit = (id, action) =>
  post(
    "/graphql",
    {
      query: `mutation($id: ID!, $action: VisitAction!) {
        recordVisit(bookingId: $id, action: $action) { status }
      }`,
      variables: { id, action },
    },
    aria,
  );
const outcome = (r) =>
  r.errors?.[0]?.extensions?.code ?? r.data.recordVisit.status;

async function doubleSubmit(id, action, status) {
  const results = await Promise.all([visit(id, action), visit(id, action)]);
  assert.deepEqual(results.map(outcome).sort(), [status, "CONFLICT"]);
}

const expired = await checkout();
assert.equal(outcome(await visit(expired.bookingId, "CHECK_IN")), "CONFLICT");
await progress(expired.bookingId, "PENDING_PAYMENT", []);
await notify(expired, false);
assert.equal(outcome(await visit(expired.bookingId, "CHECK_IN")), "CONFLICT");
await progress(expired.bookingId, "EXPIRED", []);
console.log("PASS pending and expired reservations cannot check in");

const c = await checkout();
const id = c.bookingId;
const events = [
  [1, "BOOKED", null],
  [2, "CHECKED_IN", "Aria Patel"],
  [3, "CHECKED_OUT", "Aria Patel"],
];
await notify(c, true);
const confirmed = await progress(id, "BOOKED", events.slice(0, 1));
assert.equal(outcome(await visit(id, "CHECK_OUT")), "CONFLICT");
assert.deepEqual(await progress(id, "BOOKED", events.slice(0, 1)), confirmed);
console.log(
  "PASS signed payment confirms one booking and checkout cannot skip check-in",
);

await doubleSubmit(id, "CHECK_IN", "CHECKED_IN");
const inside = await progress(id, "CHECKED_IN", events.slice(0, 2));
assert.deepEqual(inside.timeline[0], confirmed.timeline[0]);
await doubleSubmit(id, "CHECK_OUT", "CHECKED_OUT");
const view = await progress(id, "CHECKED_OUT", events);
assert.deepEqual(view.timeline.slice(0, 2), inside.timeline);
// 同一 Session 的另一条成功通知不能把状态改回 BOOKED。
await notify(c, true);
assert.deepEqual(await progress(id, "CHECKED_OUT", events), view);
console.log(view.id, view.status);
console.table(view.timeline);
console.log("PASS payment, visit, duplicate delivery and ordered timeline");
