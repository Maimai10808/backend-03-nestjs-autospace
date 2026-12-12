import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { api, setGarageVerified } from "./review-garage.mjs";

const managerPassword = process.env.AUTH_SEED_PASSWORD;
const container = process.env.LESSON_DB_CONTAINER;
const run = randomBytes(5).toString("hex");
const hour = 3_600_000;
const start = (Math.ceil(Date.now() / hour) + 48) * hour;

assert(managerPassword, "Set AUTH_SEED_PASSWORD to the local seed password.");

const fields =
  "id garageId slotId customerId type startsAt endsAt hourlyRateCents totalCents currency status";
const createBooking = `mutation ($input: CreateBookingInput!) {
  createBooking(input: $input) { ${fields} }
}`;
const createGarage = `mutation ($input: CreateGarageInput!) {
  createGarage(input: $input) { id zone slots { id type hourlyRateCents } }
}`;
const searchGarages = `query ($input: GarageSearchInput!) {
  searchGarages(input: $input) { id availability { type count hourlyRateCents } }
}`;

async function request(path, body, token) {
  const response = await fetch(api + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // 同步 docker exec 期间连接可能已空闲超时。写入探针用新连接，避免重放请求。
      ...(container ? { Connection: "close" } : {}),
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  return { status: response.status, body: await response.json() };
}

function graphql(query, variables, token) {
  return request("/graphql", { query, variables }, token);
}

function resultField(result, field) {
  assert.equal(result.status, 200);
  assert.equal(
    result.body.errors,
    undefined,
    JSON.stringify(result.body.errors),
  );
  assert(result.body.data?.[field] != null, "Missing data." + field);
  return result.body.data[field];
}

function resultCode(result) {
  return result.body.errors?.[0]?.extensions?.code;
}

function expectError(result, code, label) {
  assert.equal(resultCode(result), code, label);
  assert(!result.body.data?.createBooking, label);
}

async function login(email, password) {
  const result = await request("/auth/login", { email, password });
  assert.equal(result.status, 200, "Login status for " + email);
  assert.equal(
    typeof result.body.accessToken,
    "string",
    "Missing access token",
  );
  return result.body.accessToken;
}

async function register(name) {
  const email = run + "-" + name.toLowerCase() + "@autospace.test";
  const password = "lesson6-" + randomUUID();
  const result = await request("/auth/register", { email, password, name });
  assert.equal(result.status, 201, "Customer registration");
  assert.equal(result.body.role, "customer");
  const id = result.body.id;
  assert.match(id, /^[\da-f-]{36}$/i);
  return { id, token: await login(email, password) };
}

async function garage(label, batches, token) {
  const result = await graphql(
    createGarage,
    {
      input: {
        name: "Lesson 6 " + label + " " + run,
        address: "20 Lesson Street",
        zone: "Lesson 6 " + label + " " + run,
        latitude: 37.77,
        longitude: -122.41,
        slots: batches,
      },
    },
    token,
  );
  const created = resultField(result, "createGarage");
  await setGarageVerified(created.id, true);
  return created;
}

function batch(hourlyRateCents, count = 1, type = "CAR") {
  return { type, count, hourlyRateCents };
}

function inputFor(garageId, offset, duration, suffix) {
  const startsAt = start + offset;
  return {
    garageId,
    type: "CAR",
    startsAt: new Date(startsAt).toISOString(),
    endsAt: new Date(startsAt + duration).toISOString(),
    vehiclePlate: "L6-" + run + suffix,
    phone: "+14155550100",
  };
}

function book(input, token) {
  return graphql(createBooking, { input }, token);
}

function expectBooking(
  booking,
  input,
  customerId,
  garage,
  slotId,
  rate,
  total,
) {
  assert.match(booking.id, /^[\da-f-]{36}$/i);
  assert.equal(booking.customerId, customerId);
  assert.equal(booking.garageId, garage.id);
  assert.equal(booking.slotId, slotId);
  assert.equal(booking.type, input.type);
  assert.equal(Date.parse(booking.startsAt), Date.parse(input.startsAt));
  assert.equal(Date.parse(booking.endsAt), Date.parse(input.endsAt));
  assert.equal(booking.hourlyRateCents, rate);
  assert.equal(booking.totalCents, total);
  assert.equal(booking.currency, "USD");
  assert.equal(booking.status, "BOOKED");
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

async function runWithInsertGate(slotId, attempt) {
  if (!container) return attempt();

  assert.match(slotId, /^[\da-f-]{36}$/i);
  const gate = "lesson6_insert_gate_" + run;
  const sequence = gate + "_seq";
  database(`
    BEGIN;
    CREATE SEQUENCE "${sequence}";
    CREATE FUNCTION "${gate}"() RETURNS trigger
    LANGUAGE plpgsql VOLATILE AS $gate$
    BEGIN
      -- Sequence increments are visible to both transactions before either can commit.
      PERFORM nextval('${sequence}');
      FOR poll IN 1..300 LOOP
        IF (SELECT last_value FROM "${sequence}") >= 2 THEN RETURN NEW; END IF;
        PERFORM pg_sleep(0.01);
      END LOOP;
      RAISE EXCEPTION 'Timed out waiting for two attempts on the same slot';
    END;
    $gate$;
    CREATE TRIGGER "${gate}" BEFORE INSERT ON bookings
    FOR EACH ROW WHEN (NEW.slot_id = '${slotId}'::uuid)
    EXECUTE FUNCTION "${gate}"();
    COMMIT;
  `);
  try {
    const results = await attempt();
    assert.equal(
      database(`SELECT last_value FROM "${sequence}";`),
      "2",
      "Both requests must first attempt the cheapest slot",
    );
    return results;
  } finally {
    database(`
      BEGIN;
      DROP TRIGGER "${gate}" ON bookings;
      DROP FUNCTION "${gate}"();
      DROP SEQUENCE "${sequence}";
      COMMIT;
    `);
  }
}

function countBookings(garage) {
  return Number(
    database(
      `SELECT count(*) FROM bookings b JOIN slots s ON s.id = b.slot_id
      WHERE s.garage_id = '${garage.id}';`,
    ),
  );
}

function verifyTimeline(booking) {
  assert.equal(
    database(
      `SELECT status FROM booking_timeline_events WHERE booking_id = '${booking.id}';`,
    ),
    "BOOKED",
    "Expected exactly one initial timeline event",
  );
}

async function verifyDatabase(
  booking,
  existingInput,
  race,
  fallback,
  only,
  customer,
) {
  assert.equal(countBookings(race), 2, "Race plus adjacent booking");
  assert.equal(countBookings(fallback), 2, "Two slots allocated once each");
  database(`
    DO $verify$
    DECLARE constraint_name text;
    BEGIN
      BEGIN
        INSERT INTO bookings (
          id, slot_id, starts_at, ends_at, customer_id, vehicle_plate,
          phone, hourly_rate_cents, total_cents, status
        ) VALUES (
          '${randomUUID()}', '${booking.slotId}', '${existingInput.startsAt}',
          '${existingInput.endsAt}', '${customer.id}', 'L6-PROBE',
          '+14155550100', ${booking.hourlyRateCents}, ${booking.totalCents}, 'BOOKED'
        );
        RAISE EXCEPTION 'Expected PostgreSQL to reject the overlapping booking';
      EXCEPTION WHEN exclusion_violation THEN
        GET STACKED DIAGNOSTICS constraint_name = CONSTRAINT_NAME;
        IF constraint_name <> 'bookings_slot_no_overlap' THEN RAISE; END IF;
      END;
    END;
    $verify$;
  `);

  const rollbackInput = inputFor(only.id, 5 * hour, hour, "R");
  const forbiddenConstraint = "lesson6_rollback_" + run;
  const before = countBookings(only);
  database(
    `ALTER TABLE booking_timeline_events ADD CONSTRAINT "${forbiddenConstraint}" CHECK (false) NOT VALID;`,
  );
  try {
    expectError(
      await book(rollbackInput, customer.token),
      "INTERNAL_SERVER_ERROR",
      "Failure to write the initial timeline",
    );
    assert.equal(countBookings(only), before, "Booking must be rolled back");
  } finally {
    database(
      `ALTER TABLE booking_timeline_events DROP CONSTRAINT "${forbiddenConstraint}";`,
    );
  }
  const retry = resultField(
    await book(rollbackInput, customer.token),
    "createBooking",
  );
  verifyTimeline(retry);
  assert.equal(
    countBookings(only),
    before + 1,
    "Booking can be retried after rollback",
  );
  console.log(
    "PASS database exclusion constraint, initial timeline, and booking rollback",
  );
}

async function main() {
  const manager = await login("aria@autospace.test", managerPassword);
  const sam = await register("Sam");
  const kim = await register("Kim");

  const cheapest = await garage(
    "Rates",
    [batch(1001), batch(1200), batch(200, 1, "BIKE")],
    manager,
  );
  const quarterHour = inputFor(cheapest.id, 0, hour / 4, "A");
  const affordable = cheapest.slots.find(
    ({ type, hourlyRateCents }) => type === "CAR" && hourlyRateCents === 1001,
  );
  const first = resultField(
    await book(quarterHour, sam.token),
    "createBooking",
  );
  expectBooking(first, quarterHour, sam.id, cheapest, affordable.id, 1001, 251);
  const other = resultField(
    await book(quarterHour, kim.token),
    "createBooking",
  );
  const next = cheapest.slots.find(
    ({ type, hourlyRateCents }) => type === "CAR" && hourlyRateCents === 1200,
  );
  expectBooking(other, quarterHour, kim.id, cheapest, next.id, 1200, 300);
  console.log(
    "PASS cheapest eligible slot, server-owned price, and ceiling cents rounding",
  );

  const single = await garage("Last space", [batch(840)], manager);
  const racers = [
    { customer: sam, input: inputFor(single.id, 0, hour, "B") },
    { customer: kim, input: inputFor(single.id, 0, hour, "C") },
  ];
  const results = await Promise.all(
    racers.map(({ customer, input }) => book(input, customer.token)),
  );
  const winners = results.filter(({ body }) => body.data?.createBooking);
  assert.equal(winners.length, 1, "Exactly one request can book a single slot");
  const winningIndex = results.indexOf(winners[0]);
  const winner = resultField(winners[0], "createBooking");
  expectBooking(
    winner,
    racers[winningIndex].input,
    racers[winningIndex].customer.id,
    single,
    single.slots[0].id,
    840,
    840,
  );
  expectError(results[1 - winningIndex], "CONFLICT", "Single-slot race loser");
  const unavailable = resultField(
    await graphql(searchGarages, {
      input: {
        zone: single.zone,
        type: "CAR",
        startsAt: racers[0].input.startsAt,
        endsAt: racers[0].input.endsAt,
      },
    }),
    "searchGarages",
  );
  assert.deepEqual(
    unavailable,
    [],
    "Created booking must affect public availability",
  );
  expectError(
    await book(inputFor(single.id, hour / 2, hour, "D"), kim.token),
    "CONFLICT",
    "Partial overlap",
  );
  const adjacentInput = inputFor(single.id, hour, hour, "E");
  const adjacent = resultField(
    await book(adjacentInput, kim.token),
    "createBooking",
  );
  expectBooking(
    adjacent,
    adjacentInput,
    kim.id,
    single,
    winner.slotId,
    840,
    840,
  );
  console.log(
    "PASS concurrent single-slot conflict, search integration, overlap and adjacent intervals",
  );

  const double = await garage(
    "Two spaces",
    [batch(1200), batch(1250)],
    manager,
  );
  const half = inputFor(double.id, 0, hour / 2, "F");
  const one = inputFor(double.id, 0, hour, "G");
  const preferred = double.slots.find(
    ({ hourlyRateCents }) => hourlyRateCents === 1200,
  );
  const fallback = await runWithInsertGate(preferred.id, () =>
    Promise.all([book(half, sam.token), book(one, kim.token)]),
  );
  const [left, right] = fallback.map((result) =>
    resultField(result, "createBooking"),
  );
  assert.notEqual(left.slotId, right.slotId);
  assert.deepEqual(
    [left.slotId, right.slotId].sort(),
    double.slots.map(({ id }) => id).sort(),
  );
  const leftRate = double.slots.find(
    ({ id }) => id === left.slotId,
  ).hourlyRateCents;
  const rightRate = double.slots.find(
    ({ id }) => id === right.slotId,
  ).hourlyRateCents;
  expectBooking(
    left,
    half,
    sam.id,
    double,
    left.slotId,
    leftRate,
    leftRate / 2,
  );
  expectBooking(right, one, kim.id, double, right.slotId, rightRate, rightRate);
  if (container) {
    console.log(
      "PASS both inserts reached the cheapest slot before the loser retried",
    );
  }

  const equalRates = await garage("Equal rates", [batch(500, 2)], manager);
  const tieInput = inputFor(equalRates.id, 0, hour, "H");
  const tie = resultField(await book(tieInput, sam.token), "createBooking");
  expectBooking(
    tie,
    tieInput,
    sam.id,
    equalRates,
    equalRates.slots.map(({ id }) => id).sort()[0],
    500,
    500,
  );
  console.log(
    "PASS second-slot fallback under concurrency and stable tie-breaking",
  );

  expectError(
    await book(quarterHour),
    "UNAUTHENTICATED",
    "Guests cannot reserve",
  );
  expectError(
    await book(quarterHour, manager),
    "FORBIDDEN",
    "Managers cannot reserve",
  );
  expectError(
    await book({ ...quarterHour, garageId: randomUUID() }, sam.token),
    "NOT_FOUND",
    "Unknown garage",
  );
  for (const [patch, label] of [
    [{ garageId: "not-a-uuid" }, "Invalid garage ID"],
    [{ endsAt: quarterHour.startsAt }, "Empty interval"],
    [{ startsAt: quarterHour.startsAt.slice(0, -1) }, "Missing timezone"],
    [
      {
        startsAt: new Date(Date.now() - hour).toISOString(),
        endsAt: new Date(Date.now() - 10_000).toISOString(),
      },
      "Past interval",
    ],
  ]) {
    expectError(
      await book({ ...quarterHour, ...patch }, sam.token),
      "BAD_REQUEST",
      label,
    );
  }
  const forged = await book(
    { ...quarterHour, totalCents: 1, customerId: kim.id },
    sam.token,
  );
  assert.equal(
    resultCode(forged),
    "BAD_USER_INPUT",
    "Client cannot set the price or customer identity",
  );
  assert(!forged.body.data?.createBooking);
  console.log(
    "PASS auth, role, garage and interval validation, and rejection of client price and identity",
  );

  if (container) {
    for (const booking of [first, other, winner, adjacent, left, right, tie])
      verifyTimeline(booking);
    await verifyDatabase(right, one, single, double, single, kim);
  } else {
    console.log(
      "SKIP direct DB checks. Set LESSON_DB_CONTAINER only for a disposable PostgreSQL instance.",
    );
  }
}

await main();
