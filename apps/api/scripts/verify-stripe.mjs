import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { api, setGarageVerified } from "./review-garage.mjs";

const managerPassword = process.env.AUTH_SEED_PASSWORD;
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
const container = process.env.LESSON_DB_CONTAINER;
const run = randomBytes(5).toString("hex");
const hour = 3_600_000;
const startsAt = new Date((Math.ceil(Date.now() / hour) + 48) * hour);
const endsAt = new Date(startsAt.getTime() + hour);
const hourlyRateCents = 1425;

assert.equal(
  process.env.STRIPE_MODE,
  "mock",
  "Run this script only with STRIPE_MODE=mock and a local signing secret.",
);
assert(managerPassword, "Set AUTH_SEED_PASSWORD to the local seed password.");
assert(
  webhookSecret,
  "Set STRIPE_WEBHOOK_SECRET to the local mock signing secret.",
);

const createGarage = `mutation ($input: CreateGarageInput!) {
  createGarage(input: $input) { id zone }
}`;
const searchGarages = `query ($input: GarageSearchInput!) {
  searchGarages(input: $input) { id availability { type count hourlyRateCents } }
}`;
const createBooking = `mutation ($input: CreateBookingInput!) {
  createBooking(input: $input) { id }
}`;

async function request(path, { method = "POST", body, token, signature } = {}) {
  const response = await fetch(api + path, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(signature ? { "Stripe-Signature": signature } : {}),
    },
    body:
      body === undefined || typeof body === "string"
        ? body
        : JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await response.text();
  const json = response.headers
    .get("content-type")
    ?.includes("application/json");
  return {
    status: response.status,
    body: json && payload ? JSON.parse(payload) : payload,
  };
}

function expectStatus(result, status, label) {
  assert.equal(
    result.status,
    status,
    label + ": " + JSON.stringify(result.body),
  );
  return result.body;
}

async function graphql(query, variables, token) {
  return expectStatus(
    await request("/graphql", { body: { query, variables }, token }),
    200,
    "GraphQL request",
  );
}

async function login(email, password) {
  const result = expectStatus(
    await request("/auth/login", { body: { email, password } }),
    200,
    "Login " + email,
  );
  assert.equal(typeof result.accessToken, "string");
  return result.accessToken;
}

async function customer(name) {
  const email = run + "-" + name.toLowerCase() + "@autospace.test";
  const password = "lesson7-" + randomUUID();
  const user = expectStatus(
    await request("/auth/register", { body: { email, password, name } }),
    201,
    "Customer registration",
  );
  assert.equal(user.role, "customer");
  return login(email, password);
}

async function garage(label, managerToken) {
  const zone = "Lesson 7 " + label + " " + run;
  const result = await graphql(
    createGarage,
    {
      input: {
        name: zone,
        zone,
        address: "20 Lesson Street",
        latitude: 37.77,
        longitude: -122.41,
        slots: [{ type: "CAR", count: 1, hourlyRateCents }],
      },
    },
    managerToken,
  );
  assert.equal(result.errors, undefined, JSON.stringify(result.errors));
  assertUuid(result.data.createGarage.id);
  await setGarageVerified(result.data.createGarage.id, true);
  return result.data.createGarage;
}

function bookingInput(garageId) {
  return {
    garageId,
    type: "CAR",
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    vehiclePlate: "L7-" + run,
    phone: "+14155550100",
  };
}

function checkout(input, token) {
  return request("/stripe/checkouts", { body: input, token });
}

function getCheckout(id, token) {
  return request("/stripe/checkouts/" + id, { method: "GET", token });
}

async function expectCheckoutStatus(id, token, status) {
  const result = expectStatus(
    await getCheckout(id, token),
    200,
    "Owner checkout read",
  );
  assert.equal(result.status, status);
  return result;
}

function assertUuid(value) {
  assert.match(value, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i);
}

function assertCheckout(value) {
  assertUuid(value.id);
  assertUuid(value.bookingId);
  assert.equal(value.status, "PENDING_PAYMENT");
  assert.equal(value.totalCents, hourlyRateCents);
  assert.equal(value.currency, "USD");
  assert.equal(value.sessionId, "cs_test_mock_" + value.id.replaceAll("-", ""));
  assert.match(value.url, /^https?:\/\//);
}

async function expectSearch(garage, available) {
  const result = await graphql(searchGarages, {
    input: {
      zone: garage.zone,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      type: "CAR",
    },
  });
  assert.equal(result.errors, undefined, JSON.stringify(result.errors));
  assert.deepEqual(
    result.data.searchGarages,
    available
      ? [
          {
            id: garage.id,
            availability: [{ count: 1, hourlyRateCents, type: "CAR" }],
          },
        ]
      : [],
  );
}

function eventFor(checkout, { expired = false, changes = {} } = {}) {
  assert.match(checkout.sessionId, /^cs_test_mock_[\da-f]{32}$/);
  return {
    id: "evt_lesson7_" + randomBytes(10).toString("hex"),
    object: "event",
    livemode: false,
    type: expired ? "checkout.session.expired" : "checkout.session.completed",
    data: {
      object: {
        id: checkout.sessionId,
        object: "checkout.session",
        livemode: false,
        mode: "payment",
        status: expired ? "expired" : "complete",
        payment_status: expired ? "unpaid" : "paid",
        currency: "usd",
        amount_total: checkout.totalCents,
        client_reference_id: checkout.id,
        metadata: { checkoutId: checkout.id },
        ...changes,
      },
    },
  };
}

function sign(raw, timestamp = Math.floor(Date.now() / 1000)) {
  const signature = createHmac("sha256", webhookSecret)
    .update(timestamp + "." + raw, "utf8")
    .digest("hex");
  return "t=" + timestamp + ",v1=" + signature;
}

function webhook(event) {
  const body = JSON.stringify(event, null, 2) + "\n";
  return request("/stripe/webhook", { body, signature: sign(body) });
}

function database(sql) {
  const result = spawnSync(
    "docker",
    [
      "exec",
      "-i",
      container,
      "psql",
      "-XAtq",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      process.env.LESSON_DB_USER ?? "autospace",
      "-d",
      process.env.LESSON_DB_NAME ?? "autospace",
    ],
    { input: sql, encoding: "utf8", timeout: 15_000, maxBuffer: 64 * 1024 },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function expectSingleConfirmation(value, event) {
  assertUuid(value.id);
  assertUuid(value.bookingId);
  assert.match(event.id, /^evt_lesson7_[\da-f]{20}$/);
  assert.equal(
    database(
      `SELECT count(*) FROM payment_checkouts WHERE id = '${value.id}' AND booking_id = '${value.bookingId}';`,
    ),
    "1",
  );
  assert.equal(
    database(`SELECT status FROM bookings WHERE id = '${value.bookingId}';`),
    "BOOKED",
  );
  assert.equal(
    database(
      `SELECT count(*) FROM booking_timeline_events WHERE booking_id = '${value.bookingId}' AND status = 'BOOKED';`,
    ),
    "1",
  );
  assert.equal(
    database(
      `SELECT count(*) FROM stripe_webhook_events WHERE id = '${event.id}' AND checkout_id = '${value.id}';`,
    ),
    "1",
  );
}

async function main() {
  const manager = await login("aria@autospace.test", managerPassword);
  const firstCustomer = await customer("First");
  const secondCustomer = await customer("Second");
  const paidGarage = await garage("Paid", manager);
  const input = { ...bookingInput(paidGarage.id), requestId: randomUUID() };
  await expectSearch(paidGarage, true);

  expectStatus(await checkout(input), 401, "Anonymous checkout denied");
  expectStatus(await checkout(input, manager), 403, "Manager checkout denied");
  expectStatus(
    await checkout({ ...input, totalCents: 1 }, firstCustomer),
    400,
    "Client-provided amount rejected",
  );
  for (const durationMs of [60_000, 80_000 * hour]) {
    expectStatus(
      await checkout(
        {
          ...input,
          endsAt: new Date(startsAt.getTime() + durationMs).toISOString(),
        },
        firstCustomer,
      ),
      400,
      "Out-of-range prices roll back the hold",
    );
    await expectSearch(paidGarage, true);
  }
  const direct = await graphql(
    createBooking,
    { input: bookingInput(paidGarage.id) },
    firstCustomer,
  );
  assert.equal(
    direct.errors?.[0]?.extensions?.code,
    "FORBIDDEN",
    "Direct booking disabled in Stripe mode",
  );

  const [firstCreate, secondCreate] = await Promise.all([
    checkout(input, firstCustomer),
    checkout(input, firstCustomer),
  ]);
  const value = expectStatus(firstCreate, 201, "Create Checkout");
  assertCheckout(value);
  const replay = expectStatus(secondCreate, 201, "Replay Checkout creation");
  assert.equal(replay.id, value.id);
  assert.equal(replay.bookingId, value.bookingId);
  assert.equal(replay.sessionId, value.sessionId);
  expectStatus(
    await checkout({ ...input, vehiclePlate: "DIFFERENT" }, firstCustomer),
    409,
    "Request ID cannot be reused with different input",
  );
  expectStatus(
    await getCheckout(value.id, secondCustomer),
    404,
    "Checkout is owner-only",
  );
  expectStatus(
    await getCheckout(value.id),
    401,
    "Anonymous checkout read denied",
  );
  await expectSearch(paidGarage, false);
  expectStatus(
    await checkout(input, secondCustomer),
    409,
    "A different customer cannot book the held slot or reuse its checkout",
  );
  console.log(
    "PASS authorized server-priced Checkout, idempotent creation, access boundaries, and a held slot",
  );

  const pendingEvent = eventFor(value);
  const raw = JSON.stringify(pendingEvent);
  expectStatus(
    await request("/stripe/webhook", { body: raw }),
    400,
    "Unsigned event denied",
  );
  expectStatus(
    await request("/stripe/webhook", {
      body: raw + "\n",
      signature: sign(raw),
    }),
    400,
    "Signature is checked against original bytes",
  );
  expectStatus(
    await request("/stripe/webhook", {
      body: raw,
      signature: sign(raw, Math.floor(Date.now() / 1000) - 900),
    }),
    400,
    "Stale signature timestamp denied",
  );
  const landing = await request(
    "/stripe/return?session_id=" + encodeURIComponent(value.sessionId),
    {
      method: "GET",
    },
  );
  expectStatus(landing, 200, "Read-only browser return");
  await expectCheckoutStatus(value.id, firstCustomer, "PENDING_PAYMENT");

  for (const changes of [
    { id: "cs_test_mock_" + randomBytes(16).toString("hex") },
    { client_reference_id: randomUUID() },
    { metadata: { checkoutId: randomUUID() } },
    { amount_total: value.totalCents + 1 },
    { currency: "eur" },
    { payment_status: "unpaid" },
  ]) {
    expectStatus(
      await webhook(eventFor(value, { changes })),
      200,
      "Unfulfillable signed event acknowledged",
    );
    await expectCheckoutStatus(value.id, firstCustomer, "PENDING_PAYMENT");
  }
  console.log(
    "PASS original-body signature verification, browser return, amount, and paid-status checks",
  );

  const paidEvent = eventFor(value);
  const anotherEventSameSession = eventFor(value);
  for (const item of await Promise.all([
    webhook(paidEvent),
    webhook(paidEvent),
    webhook(anotherEventSameSession),
  ])) {
    expectStatus(item, 200, "Concurrent signed delivery acknowledged");
  }
  const paid = await expectCheckoutStatus(value.id, firstCustomer, "BOOKED");
  assert.equal(paid.bookingId, value.bookingId);
  assert.equal(paid.url, null);
  expectStatus(
    await webhook(eventFor(value, { expired: true })),
    200,
    "Late expiry acknowledged",
  );
  const repeat = expectStatus(
    await checkout(input, firstCustomer),
    201,
    "Replay after payment",
  );
  assert.deepEqual(repeat, paid);
  await expectSearch(paidGarage, false);
  if (container) expectSingleConfirmation(value, paidEvent);
  console.log(
    "PASS concurrent duplicates and distinct event IDs confirm the same booking",
  );

  const expiryGarage = await garage("Expiry", manager);
  const expiryValue = expectStatus(
    await checkout(
      { ...bookingInput(expiryGarage.id), requestId: randomUUID() },
      firstCustomer,
    ),
    201,
    "Reserve an expiring Checkout",
  );
  await expectSearch(expiryGarage, false);
  expectStatus(
    await webhook(eventFor(expiryValue, { expired: true })),
    200,
    "Signed expiry",
  );
  const expired = await expectCheckoutStatus(
    expiryValue.id,
    firstCustomer,
    "EXPIRED",
  );
  assert.equal(expired.url, null);
  await expectSearch(expiryGarage, true);
  const replacement = expectStatus(
    await checkout(
      { ...bookingInput(expiryGarage.id), requestId: randomUUID() },
      secondCustomer,
    ),
    201,
    "Reserve the released slot",
  );
  assertCheckout(replacement);
  assert.notEqual(replacement.bookingId, expired.bookingId);
  await expectSearch(expiryGarage, false);
  expectStatus(
    await webhook(eventFor(replacement, { expired: true })),
    200,
    "Release replacement",
  );
  await expectSearch(expiryGarage, true);
  console.log(
    "PASS expiry releases the slot for a new booking and late expiry cannot undo payment",
  );

  if (container) {
    const rollbackGarage = await garage("Rollback", manager);
    const rollbackValue = expectStatus(
      await checkout(
        { ...bookingInput(rollbackGarage.id), requestId: randomUUID() },
        firstCustomer,
      ),
      201,
      "Reserve a Checkout for the rollback check",
    );
    const rollbackEvent = eventFor(rollbackValue);
    const constraint = "lesson7_timeline_rollback_" + run;
    assertUuid(rollbackValue.bookingId);
    database(
      `ALTER TABLE booking_timeline_events ADD CONSTRAINT "${constraint}" CHECK (booking_id <> '${rollbackValue.bookingId}'::uuid) NOT VALID;`,
    );
    try {
      expectStatus(
        await webhook(rollbackEvent),
        500,
        "Timeline failure returns a retryable response",
      );
      await expectCheckoutStatus(
        rollbackValue.id,
        firstCustomer,
        "PENDING_PAYMENT",
      );
      assert.equal(
        database(
          `SELECT count(*) FROM stripe_webhook_events WHERE id = '${rollbackEvent.id}';`,
        ),
        "0",
      );
      assert.equal(
        database(
          `SELECT count(*) FROM booking_timeline_events WHERE booking_id = '${rollbackValue.bookingId}' AND status = 'BOOKED';`,
        ),
        "0",
      );
    } finally {
      database(
        `ALTER TABLE booking_timeline_events DROP CONSTRAINT "${constraint}";`,
      );
    }
    expectStatus(
      await webhook(rollbackEvent),
      200,
      "Same event succeeds after timeline fault is removed",
    );
    await expectCheckoutStatus(rollbackValue.id, firstCustomer, "BOOKED");
    expectSingleConfirmation(rollbackValue, rollbackEvent);
    console.log(
      "PASS booking state and event receipt roll back together and webhook retry succeeds",
    );
  } else {
    console.log(
      "SKIP database checks. Set LESSON_DB_CONTAINER only for a disposable PostgreSQL instance.",
    );
  }
}

await main();
