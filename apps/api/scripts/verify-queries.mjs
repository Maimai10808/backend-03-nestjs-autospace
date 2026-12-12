import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  db,
  expectError,
  field,
  gql,
  login,
  register,
  run,
} from "./isolated-db.mjs";
import { api, setGarageVerified } from "./review-garage.mjs";
import { compareQueryCounts } from "./query-count.mjs";
import { notifyCheckout } from "./mock-checkout.mjs";

const mock = process.env.STRIPE_MODE === "mock";
const aria = await login("aria");
const drew = await login("drew");
const alice = await register("Alice");
const bob = await register("Bob");
const zone = "Queries " + run;
const start = Date.now() + 4 * 3_600_000;
const interval = {
  startsAt: new Date(start).toISOString(),
  endsAt: new Date(start + 1_800_000).toISOString(),
};

async function createGarage(token, name, slots) {
  const input = {
    name: name + " " + run,
    zone,
    address: "10 Bay Street",
    latitude: 37.7,
    longitude: -122.4,
    slots,
  };
  return field(
    await gql(
      "mutation($input:CreateGarageInput!) { createGarage(input:$input) { id name } }",
      { input },
      token,
    ),
    "createGarage",
  );
}

const car = (count, hourlyRateCents) => ({
  type: "CAR",
  count,
  hourlyRateCents,
});
const harbor = await createGarage(aria, "Harbor", [car(1, 1001), car(9, 1400)]);
const civic = await createGarage(drew, "Civic", [car(1, 900)]);
const id = harbor.id;
const input = {
  ...interval,
  garageId: id,
  type: "CAR",
  pickupLocation: " Pier ",
  dropoffLocation: "Union Square",
};
const draft = (quoteInput) => ({
  ...quoteInput,
  vehiclePlate: "LAB-11",
  phone: "+14155550100",
});
const fields = `total items { id garageId garageName type customerName vehiclePlate
  status startsAt endsAt hourlyRateCents totalCents hasPickup hasDropoff timeline {step status} }`;
const myQuery = `query($s:Int!, $t:Int!) { myBookings(skip:$s,take:$t){${fields}} }`;
const companyQuery = `query($g:ID,$s:Int!,$t:Int!) { companyBookings(garageId:$g,skip:$s,take:$t){${fields}} }`;
const detailQuery = `query($id:ID!,$startsAt:String!,$endsAt:String!){
  publicGarage(id:$id,startsAt:$startsAt,endsAt:$endsAt){
    id name zone verified supportedTypes availability{type count hourlyRateCents}
  }
}`;
const quoteQuery = `query($input:QuoteInput!){
  quoteBooking(input:$input){hourlyRateCents parkingCents pickupCents dropoffCents totalCents currency}
}`;
const page = { s: 0, t: 20 };
const mine = async (token, t = 20, s = 0) =>
  field(await gql(myQuery, { s, t }, token), "myBookings");
const company = async (token, g, t = 20, s = 0) =>
  field(await gql(companyQuery, { g, s, t }, token), "companyBookings");
const detail = async (window = interval) =>
  field(await gql(detailQuery, { ...window, id }), "publicGarage");
const quote = async (overrides = {}) =>
  field(
    await gql(quoteQuery, { input: { ...input, ...overrides } }, alice),
    "quoteBooking",
  );
const empty = { total: 0, items: [] };

assert.deepEqual(await mine(alice), empty);
assert.deepEqual(await company(aria, id), empty);
assert.deepEqual(
  field(await gql("{myBookings{total items{id}}}", {}, alice), "myBookings"),
  empty,
);
expectError(
  await gql(companyQuery, { ...page, g: "not-a-uuid" }, aria),
  "BAD_REQUEST",
  "malformed manager garage ID",
);
for (const token of [undefined, aria]) {
  const error = token ? "FORBIDDEN" : "UNAUTHENTICATED";
  expectError(await gql(myQuery, page, token), error, "customer list role");
  expectError(await gql(quoteQuery, { input }, token), error, "quote role");
}
expectError(
  await gql(companyQuery, page, alice),
  "FORBIDDEN",
  "manager list role",
);
for (const g of [id, randomUUID()]) {
  expectError(
    await gql(companyQuery, { ...page, g }, drew),
    "NOT_FOUND",
    "company scope",
  );
}
for (const variables of [
  { s: -1, t: 5 },
  { s: 0, t: 0 },
  { s: 0, t: 51 },
]) {
  expectError(
    await gql(myQuery, variables, alice),
    "BAD_REQUEST",
    "customer pagination",
  );
  expectError(
    await gql(companyQuery, variables, aria),
    "BAD_REQUEST",
    "manager pagination",
  );
}

// 验证 Schema 不接受伪造的身份或金额，也不向列表暴露敏感字段。
async function post(path, body, token, status) {
  const response = await fetch(api + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  assert.equal(response.status, status, JSON.stringify(result));
  return result;
}
for (const query of [
  `{myBookings(customerId:"${randomUUID()}"){total}}`,
  `{companyBookings(companyId:"${randomUUID()}"){total}}`,
  `{myBookings{items{phone}}}`,
  `{quoteBooking(input:{garageId:"${id}",type:CAR,startsAt:"${input.startsAt}",endsAt:"${input.endsAt}",totalCents:1}){totalCents}}`,
]) {
  const result = await post("/graphql", { query }, alice, 400);
  assert.equal(result.errors[0].extensions.code, "GRAPHQL_VALIDATION_FAILED");
}
console.log(
  "PASS empty pages, role and tenant scope, pagination bounds and restricted GraphQL fields",
);

async function hidden(garageId) {
  expectError(
    await gql(detailQuery, { id: garageId, ...interval }),
    "NOT_FOUND",
    "garage visibility",
  );
  expectError(
    await gql(quoteQuery, { input: { ...input, garageId } }, alice),
    "NOT_FOUND",
    "quote visibility",
  );
}
const areas = async () => field(await gql("{garageAreas}", {}), "garageAreas");
assert(!(await areas()).includes(zone));
await hidden(id);
await hidden(randomUUID());
await setGarageVerified(id, true);
await setGarageVerified(civic.id, true);
assert.equal((await areas()).filter((x) => x === zone).length, 1);
expectError(
  await gql(detailQuery, { id, ...interval, endsAt: interval.startsAt }),
  "BAD_REQUEST",
  "invalid window",
);
expectError(
  await gql(quoteQuery, { input: { ...input, garageId: "invalid" } }, alice),
  "BAD_REQUEST",
  "malformed ID",
);

const counts = () =>
  db(`SELECT
  (SELECT count(*) FROM bookings), (SELECT count(*) FROM payment_checkouts),
  (SELECT count(*) FROM valet_tasks), (SELECT count(*) FROM booking_timeline_events);`);
const before = counts();
assert.deepEqual(await detail(), {
  id,
  name: harbor.name,
  zone,
  verified: true,
  supportedTypes: ["CAR"],
  availability: [{ type: "CAR", count: 10, hourlyRateCents: 1001 }],
});
const offered = await quote();
assert.deepEqual(offered, {
  hourlyRateCents: 1001,
  parkingCents: 501,
  pickupCents: 700,
  dropoffCents: 700,
  totalCents: 1901,
  currency: "USD",
});
assert.equal((await quote({ pickupLocation: "   " })).totalCents, 1201);
assert.equal(
  (await quote({ pickupLocation: null, dropoffLocation: null })).totalCents,
  501,
);
assert.deepEqual(await quote(), offered);
assert.equal(counts(), before);
console.log(
  "PASS verified detail, lowest available rate, cent rounding, valet fees and no quote writes",
);

const priceChanged = {
  ...draft(input),
  expectedTotalCents: offered.totalCents + 1,
};
if (mock) {
  await post(
    "/stripe/checkouts",
    { ...priceChanged, requestId: randomUUID() },
    alice,
    409,
  );
} else {
  expectError(
    await gql(
      "mutation($input:CreateBookingInput!){createBooking(input:$input){id}}",
      { input: priceChanged },
      alice,
    ),
    "CONFLICT",
    "stale price",
  );
}
assert.equal(counts(), before);

async function receipt(id, status) {
  const query = `query Receipt($id:ID!){myBooking(id:$id){id status pickupLocation dropoffLocation quote{hourlyRateCents parkingCents pickupCents dropoffCents totalCents currency} timeline{step status}}}`;
  expectError(
    await gql(query, { id }, bob),
    "NOT_FOUND",
    "other customer receipt",
  );
  expectError(
    await gql(query, { id }, aria),
    "FORBIDDEN",
    "manager cannot read customer receipt",
  );
  const row = field(await gql(query, { id }, alice), "myBooking");
  assert.deepEqual(row, {
    id,
    status,
    pickupLocation: "Pier",
    dropoffLocation: "Union Square",
    quote: offered,
    timeline: status === "BOOKED" ? [{ step: 1, status }] : [],
  });
}
console.log(
  "PASS price drift rejects booking before any reservation or payment is stored",
);
if (mock) {
  for (const changes of [
    { startsAt: new Date(Date.now() + 600000).toISOString() },
    {
      pickupLocation: null,
      dropoffLocation: null,
      endsAt: new Date(start + 60000).toISOString(),
    },
  ]) {
    expectError(
      await gql(quoteQuery, { input: { ...input, ...changes } }, alice),
      "BAD_REQUEST",
      "checkout constraints",
    );
  }
  const checkout = () =>
    post(
      "/stripe/checkouts",
      { ...draft(input), requestId: randomUUID() },
      alice,
      201,
    );
  const held = await checkout();
  assert.equal(held.totalCents, offered.totalCents);
  assert.equal(held.status, "PENDING_PAYMENT");
  assert.deepEqual(await mine(alice), empty);
  assert.deepEqual(await company(aria, id), empty);
  assert.equal((await quote()).hourlyRateCents, 1400);
  console.log(
    "PASS Checkout agrees with quote; pending reservations occupy inventory but stay out of confirmed lists",
  );
  await receipt(held.bookingId, "PENDING_PAYMENT");
  await notifyCheckout(held, false);
  await receipt(held.bookingId, "EXPIRED");
  assert.deepEqual(await mine(alice), empty);
  assert.deepEqual(await company(aria, id), empty);
  assert.deepEqual(await quote(), offered);
  const paid = await checkout();
  await notifyCheckout(paid);
  await receipt(paid.bookingId, "BOOKED");
  const confirmed = await mine(alice);
  assert.equal(confirmed.total, 1);
  assert.equal(confirmed.items.length, 1);
  assert.equal(confirmed.items[0].id, paid.bookingId);
  assert.equal(confirmed.items[0].totalCents, offered.totalCents);
  assert.equal(confirmed.items[0].status, "BOOKED");
  assert.deepEqual(confirmed.items[0].timeline, [
    { step: 1, status: "BOOKED" },
  ]);
  assert.deepEqual(await company(aria, id), confirmed);
  assert.deepEqual(await mine(bob), empty);
  console.log(
    "PASS expired Checkout releases the cheapest slot; only the confirmed reservation appears in both lists",
  );
} else {
  const reserve = async (token, params) =>
    field(
      await gql(
        "mutation($input:CreateBookingInput!){createBooking(input:$input){id totalCents}}",
        { input: draft(params) },
        token,
      ),
      "createBooking",
    );
  const previous = (await company(aria)).total;
  const first = await reserve(alice, input);
  assert.equal(first.totalCents, offered.totalCents);
  assert.equal((await quote()).hourlyRateCents, 1400);
  const ids = [first.id];
  for (let i = 1; i < 10; i++)
    ids.push(
      (
        await reserve(alice, {
          ...input,
          pickupLocation: null,
          dropoffLocation: null,
        })
      ).id,
    );
  ids.sort().reverse();
  const other = await reserve(bob, { ...input, garageId: civic.id });
  const full = await detail();
  assert.deepEqual(full.supportedTypes, ["CAR"]);
  assert.deepEqual(full.availability, []);
  expectError(
    await gql(quoteQuery, { input }, alice),
    "CONFLICT",
    "full garage",
  );
  assert.equal(
    (
      await detail({
        startsAt: interval.endsAt,
        endsAt: new Date(start + 3600000).toISOString(),
      })
    ).availability[0].count,
    10,
  );

  const page1 = await mine(alice, 4);
  const page2 = await mine(alice, 6, 4);
  assert.equal(page1.total, 10);
  assert.deepEqual(
    [...page1.items, ...page2.items].map((b) => b.id),
    ids,
  );
  assert.deepEqual(await mine(alice, 4, 10), { total: 10, items: [] });
  assert.deepEqual(
    (await mine(bob)).items.map((b) => b.id),
    [other.id],
  );
  assert.equal((await company(aria)).total, previous + 10);
  assert.deepEqual(await company(aria, id, 6, 4), page2);
  assert.deepEqual(
    (await company(drew, civic.id)).items.map((b) => b.id),
    [other.id],
  );
  const snapshot = await mine(alice);
  const row = snapshot.items.find((b) => b.id === first.id);
  assert.deepEqual(row, {
    id: first.id,
    garageId: id,
    garageName: harbor.name,
    type: "CAR",
    customerName: "Alice",
    vehiclePlate: "LAB-11",
    status: "BOOKED",
    ...interval,
    hourlyRateCents: 1001,
    totalCents: 1901,
    hasPickup: true,
    hasDropoff: true,
    timeline: [{ step: 1, status: "BOOKED" }],
  });
  console.log(
    "PASS stable pages, cross-company isolation, saved total, full garage and adjacent interval",
  );
  await compareQueryCounts((take) => mine(alice, take), "myBookings");
  // 同一车库的另一位顾客不能改变 Alice 的总数。
  const another = await reserve(bob, {
    ...input,
    startsAt: interval.endsAt,
    endsAt: new Date(start + 3600000).toISOString(),
    pickupLocation: null,
    dropoffLocation: null,
  });
  assert.deepEqual(await mine(alice), snapshot);
  assert.equal((await company(aria, id)).total, 11);
  field(
    await gql(
      "mutation($id:ID!){recordVisit(bookingId:$id,action:CHECK_IN){status}}",
      { id: another.id },
      aria,
    ),
    "recordVisit",
  );
  const latest = (await company(aria, id)).items[0];
  assert.equal(latest.id, another.id);
  assert.deepEqual(latest.timeline, [
    { step: 1, status: "BOOKED" },
    { step: 2, status: "CHECKED_IN" },
  ]);
  await compareQueryCounts(
    (take) => company(aria, id, take),
    "companyBookings(garageId)",
  );
  await setGarageVerified(id, false);
  await hidden(id);
  await receipt(first.id, "BOOKED");
  assert.deepEqual(await mine(alice), snapshot);
  assert.equal((await company(aria, id)).total, 11);
  assert((await areas()).includes(zone));
  await setGarageVerified(civic.id, false);
  assert(!(await areas()).includes(zone));
  console.log(
    "PASS unlisted garage disappears from public queries, historical orders remain accessible",
  );
}
