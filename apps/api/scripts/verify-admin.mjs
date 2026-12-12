import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { api } from "./review-garage.mjs";

const { AUTH_SEED_PASSWORD, STRIPE_MODE, STRIPE_WEBHOOK_SECRET } = process.env;
assert(["off", "mock"].includes(STRIPE_MODE) && AUTH_SEED_PASSWORD);
const mock = STRIPE_MODE === "mock";
if (mock) assert(STRIPE_WEBHOOK_SECRET);

async function post(path, payload, token, status = 200, headers = {}) {
  const r = await fetch(api + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
      ...headers,
    },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(r.status, status, path);
  return r.json();
}

async function gql(token, query, variables = {}, error) {
  const status = error === "GRAPHQL_VALIDATION_FAILED" ? 400 : 200;
  const result = await post("/graphql", { query, variables }, token, status);
  assert.equal(
    result.errors?.[0]?.extensions?.code,
    error,
    JSON.stringify(result.errors),
  );
  if (error) assert(!result.data);
  return result.data;
}

async function login(name, register = false) {
  const account = register
    ? { email: randomUUID() + "@autospace.test", password: randomUUID() }
    : { email: name + "@autospace.test", password: AUTH_SEED_PASSWORD };
  if (register) await post("/auth/register", { name, ...account }, null, 201);
  const { accessToken } = await post("/auth/login", account);
  assert(accessToken);
  return accessToken;
}

const mina = await login("mina");
const aria = await login("aria");
const drew = await login("drew");
const jules = await login("jules");
const customer = await login("Casey", true);
const zone = "Review " + randomUUID().slice(0, 8);
const create = `mutation($g: CreateGarageInput!) {
  createGarage(input:$g) { id name companyId verified }
}`;
const list = `query($verified: Boolean, $skip:Int!, $take:Int!) {
  adminGarages(verified:$verified, skip:$skip, take:$take) {
    total items { id name companyName verified slotCount }
  }
}`;
const detail = `query($id: ID!) {
  adminGarage(id:$id) { id companyId verified slots { id } reviews { adminName verified reviewedAt } }
}`;
const review = `mutation($id:ID!, $verified:Boolean!) {
  setGarageVerified(garageId:$id, verified:$verified) { id name verified }
}`;
const mine = "query($id:ID!) { myGarage(id:$id) { id verified } }";
const page = async (verified, skip = 0, take = 20) =>
  (await gql(mina, list, { verified, skip, take })).adminGarages;

const before = await page(false);
const admin = await gql(
  mina,
  "{ adminMe { name role } adminGarages { total items { id } } }",
);
assert.deepEqual(admin.adminMe, { name: "Mina Ito", role: "admin" });
assert(admin.adminGarages.items.length <= 20);
for (const [skip, take] of [
  [-1, 10],
  [0, 0],
  [0, 51],
]) {
  await gql(mina, list, { skip, take }, "BAD_REQUEST");
}
async function newGarage(token, name) {
  const g = {
    name,
    zone,
    address: "10 Bay Street",
    latitude: 37.77,
    longitude: -122.41,
    slots: [{ type: "CAR", count: 1, hourlyRateCents: 1200 }],
  };
  const { createGarage } = await gql(token, create, { g });
  assert.equal(createGarage.verified, false);
  return createGarage;
}
const harbor = await newGarage(aria, "Harbor " + zone);
const civic = await newGarage(drew, "Civic " + zone);
const { id } = harbor;
const unknown = randomUUID();
const set = async (verified) => {
  const { setGarageVerified } = await gql(mina, review, { id, verified });
  assert.deepEqual(setGarageVerified, { id, name: harbor.name, verified });
};

async function checkHistory(expected) {
  const { adminGarage } = await gql(mina, detail, { id });
  const verified = expected[0] ?? false;
  assert.equal(adminGarage.verified, verified);
  assert.equal(adminGarage.companyId, harbor.companyId);
  assert.equal(adminGarage.slots.length, 1);
  assert.deepEqual(
    adminGarage.reviews.map((r) => r.verified),
    expected,
  );
  for (const r of adminGarage.reviews) {
    assert.equal(r.adminName, "Mina Ito");
    assert(Number.isFinite(Date.parse(r.reviewedAt)));
  }
  assert.deepEqual((await gql(aria, mine, { id })).myGarage, { id, verified });
}

// 第二轮可复用上轮的临时库，按增量和车库 ID 核对结果。
const pending = await page(false);
assert.equal(pending.total, before.total + 2);
const first = await page(false, 0, 1);
const second = await page(false, 1, 1);
assert.equal(first.total, pending.total);
assert.deepEqual([...first.items, ...second.items], pending.items.slice(0, 2));
const all = await page();
assert.deepEqual(await page(null), all);
assert.equal(all.total, pending.total + (await page(true)).total);
for (let skip = 20; skip < pending.total; skip += 20)
  pending.items.push(...(await page(false, skip)).items);
for (const [garage, name] of [
  [harbor, "Harbor Parking Co."],
  [civic, "Civic Garage Group"],
]) {
  assert.deepEqual(
    pending.items.find((g) => g.id === garage.id),
    {
      id: garage.id,
      name: garage.name,
      companyName: name,
      verified: false,
      slotCount: 1,
    },
  );
  assert.equal(
    (await gql(mina, detail, { id: garage.id })).adminGarage.companyId,
    garage.companyId,
  );
}
assert.equal((await gql(drew, mine, { id })).myGarage, null);
for (const token of [null, aria, drew, jules, customer]) {
  const error = token ? "FORBIDDEN" : "UNAUTHENTICATED";
  await gql(token, list, { skip: 0, take: 1 }, error);
  await gql(token, detail, { id }, error);
  await gql(token, review, { id, verified: true }, error);
}
await gql(mina, detail, { id: "not-a-uuid" }, "BAD_REQUEST");
await gql(mina, review, { id: "not-a-uuid", verified: true }, "BAD_REQUEST");
await gql(mina, detail, { id: unknown }, "NOT_FOUND");
await gql(mina, review, { id: unknown, verified: true }, "NOT_FOUND");
await gql(
  mina,
  `mutation($id:ID!) {
  setGarageVerified(garageId:$id,verified:true,adminId:"forged") { id }
}`,
  { id },
  "GRAPHQL_VALIDATION_FAILED",
);
await gql(
  aria,
  `mutation {
  createGarage(input:{name:"Bad",address:"10 Bay",latitude:1,longitude:1,zone:"Bay",slots:[],verified:true}) { id }
}`,
  {},
  "GRAPHQL_VALIDATION_FAILED",
);
await checkHistory([]);
console.log(
  "PASS admin scope, cross-company queue, pagination, manager ownership, forged fields and unknown IDs",
);

const start = Date.now() + 4 * 3600000;
const period = (offset) => ({
  startsAt: new Date(start + offset * 3600000).toISOString(),
  endsAt: new Date(start + (offset + 1) * 3600000).toISOString(),
});
// 时段 2 从未被时段 0 的旧订单占用，避免把满位误判为下架。
async function search(visible) {
  const { searchGarages } = await gql(
    null,
    "query($g:GarageSearchInput!){searchGarages(input:$g){id verified}}",
    { g: { zone, type: "CAR", ...period(2) } },
  );
  assert.deepEqual(searchGarages, visible ? [{ id, verified: true }] : []);
}
const request = (garageId, offset) => ({
  garageId,
  ...period(offset),
  type: "CAR",
  vehiclePlate: "LAB-10",
  phone: "+14155550100",
  ...(mock && { requestId: randomUUID() }),
});
async function reserve(input, blocked = false) {
  if (mock)
    return post("/stripe/checkouts", input, customer, blocked ? 404 : 201);
  const result = await gql(
    customer,
    "mutation($input:CreateBookingInput!){createBooking(input:$input){id status}}",
    { input },
    blocked ? "NOT_FOUND" : undefined,
  );
  if (!blocked)
    return {
      bookingId: result.createBooking.id,
      status: result.createBooking.status,
    };
}
async function confirm(session) {
  assert.match(session.sessionId, /^cs_test_mock_[a-f0-9]{32}$/);
  const event = {
    id: "evt_" + randomUUID(),
    object: "event",
    livemode: false,
    type: "checkout.session.completed",
    data: {
      object: {
        id: session.sessionId,
        object: "checkout.session",
        mode: "payment",
        livemode: false,
        status: "complete",
        payment_status: "paid",
        amount_total: session.totalCents,
        currency: "usd",
        client_reference_id: session.id,
        metadata: { checkoutId: session.id },
      },
    },
  };
  const signature = Stripe.webhooks.generateTestHeaderString({
    payload: JSON.stringify(event),
    secret: STRIPE_WEBHOOK_SECRET,
  });
  await post("/stripe/webhook", event, null, 200, {
    "Stripe-Signature": signature,
  });
}

await search(false);
await reserve(request(id, 2), true);
await reserve(request(unknown, 2), true);
const verifiedBefore = (await page(true)).total;
await Promise.all([set(true), set(true)]);
await checkHistory([true]);
assert.equal((await page(true)).total, verifiedBefore + 1);
assert.equal((await page(false)).total, pending.total - 1);
await search(true);
const original = request(id, 0);
const booking = await reserve(original);
assert.equal(booking.status, mock ? "PENDING_PAYMENT" : "BOOKED");
await set(false);
await set(false);
await checkHistory([false, true]);
await search(false);
await reserve(request(id, 2), true);
console.log(
  "PASS hidden while unverified, one audit event per decision, new reservations blocked after unlisting",
  STRIPE_MODE,
);

if (mock) {
  assert.deepEqual(await reserve(original), booking);
  await confirm(booking);
}
const bookingId = booking.bookingId;
for (const [action, expected] of [
  ["CHECK_IN", "CHECKED_IN"],
  ["CHECK_OUT", "CHECKED_OUT"],
]) {
  const { recordVisit } = await gql(
    aria,
    "mutation($id:ID!,$action:VisitAction!){recordVisit(bookingId:$id,action:$action){status}}",
    { id: bookingId, action },
  );
  assert.equal(recordVisit.status, expected);
}
const { bookingProgress } = await gql(
  customer,
  "query($id:ID!){bookingProgress(bookingId:$id){timeline{status}}}",
  { id: bookingId },
);
assert.deepEqual(
  bookingProgress.timeline.map((e) => e.status),
  ["BOOKED", "CHECKED_IN", "CHECKED_OUT"],
);
await set(true);
await checkHistory([true, false, true]);
await search(true);
assert.equal(
  (await reserve(request(id, 2))).status,
  mock ? "PENDING_PAYMENT" : "BOOKED",
);
console.log(
  "PASS existing reservation survives unlisting, relisting restores search and new reservations",
  STRIPE_MODE,
);

if (mock && process.env.AUTOSPACE_TEST_CONTAINER) {
  // 两个相同的请求都查不到现有 Checkout，然后按下单、下架、重试的顺序获得锁。
  const { raceOnRow } = await import("./isolated-db.mjs");
  const input = request(id, 4);
  const [created, , retry] = await raceOnRow(
    { garageId: id },
    "checkout, unlist, retry",
    (i) => (i === 1 ? set(false) : reserve(input)),
    3,
  );
  assert.equal(created.status, "PENDING_PAYMENT");
  assert.deepEqual(retry, created);
  await reserve(request(id, 6), true);
  await post(
    "/stripe/checkouts",
    { ...input, vehiclePlate: "OTHER" },
    customer,
    409,
  );
  console.log(
    "PASS concurrent checkout retry across unlisting reuses the original reservation",
  );
}
