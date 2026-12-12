import assert from "node:assert/strict";
import { setGarageVerified } from "./review-garage.mjs";
import { randomUUID } from "node:crypto";
import {
  db,
  expectError,
  field,
  gql,
  login,
  raceOnRow,
  register,
  run,
  uuid,
} from "./isolated-db.mjs";

const fields = "id status timeline { id step status occurredAt actorName }";
const progress = (bookingId, token) =>
  gql(
    `query ($bookingId: ID!) { bookingProgress(bookingId: $bookingId) { ${fields} } }`,
    { bookingId },
    token,
  );
const visit = (bookingId, action, token) =>
  gql(
    `mutation ($bookingId: ID!, $action: VisitAction!) {
    recordVisit(bookingId: $bookingId, action: $action) { ${fields} }
  }`,
    { bookingId, action },
    token,
  );
const aria = await login("aria");
const drew = await login("drew");
const valet = await login("jules");
const admin = await login("mina");
const customer = await register("Kit");
const other = await register("Taylor");
const zone = "Lesson 8 " + run;
const garage = field(
  await gql(
    "mutation ($input:CreateGarageInput!) {createGarage(input:$input){id}}",
    {
      input: {
        name: zone,
        zone,
        address: "21 Lesson Street",
        latitude: 37.77,
        longitude: -122.41,
        slots: [{ type: "CAR", hourlyRateCents: 875, count: 1 }],
      },
    },
    aria,
  ),
  "createGarage",
);
await setGarageVerified(garage.id, true);
const window = {
  type: "CAR",
  startsAt: new Date(Date.now() + 7200000).toISOString(),
  endsAt: new Date(Date.now() + 10800000).toISOString(),
};
const create = (token) =>
  gql(
    "mutation ($input: CreateBookingInput!) {createBooking(input:$input){id status}}",
    {
      input: {
        ...window,
        garageId: garage.id,
        vehiclePlate: "L8-" + run,
        phone: "+14155550100",
      },
    },
    token,
  );
const id = uuid(field(await create(customer), "createBooking").id);
const actorId = uuid(
  db("SELECT id FROM users WHERE email='aria@autospace.test';"),
);
const statuses = ["BOOKED", "CHECKED_IN", "CHECKED_OUT"];
function checkView(view, step) {
  assert.equal(view.id, id);
  assert.equal(view.status, statuses[step - 1]);
  assert.deepEqual(
    view.timeline.map((e) => e.status),
    statuses.slice(0, step),
  );
  assert.deepEqual(
    view.timeline.map((e) => e.step),
    [1, 2, 3].slice(0, step),
  );
  assert.deepEqual(
    view.timeline.map((e) => e.actorName),
    [null, "Aria Patel", "Aria Patel"].slice(0, step),
  );
  assert.equal(new Set(view.timeline.map((e) => uuid(e.id))).size, step);
  assert(view.timeline.every((e) => Number.isFinite(Date.parse(e.occurredAt))));
}

async function check(step) {
  const view = field(await progress(id, customer), "bookingProgress");
  checkView(view, step);
  assert.deepEqual(field(await progress(id, aria), "bookingProgress"), view);
  const stored =
    db(`SELECT b.status, e.status, e.actor_id, e.id, e.step FROM bookings b
    JOIN booking_timeline_events e ON b.id=e.booking_id WHERE b.id='${id}'
    ORDER BY e.step;`);
  assert.deepEqual(
    stored.split("\n"),
    view.timeline.map((e, index) =>
      [view.status, e.status, index ? actorId : "", e.id, e.step].join("|"),
    ),
  );
  return view;
}

const original = await check(1);
for (const [token, code] of [
  [undefined, "UNAUTHENTICATED"],
  [drew, "NOT_FOUND"],
  [admin, "FORBIDDEN"],
  [valet, "FORBIDDEN"],
]) {
  expectError(await progress(id, token), code, "bookingProgress");
  expectError(await visit(id, "CHECK_IN", token), code, "recordVisit");
}
expectError(await progress(id, other), "NOT_FOUND", "another customer");
expectError(
  await visit(id, "CHECK_IN", customer),
  "FORBIDDEN",
  "customer write",
);
expectError(await visit(id, "CHECK_OUT", aria), "CONFLICT", "skip check-in");
expectError(
  await visit(randomUUID(), "CHECK_IN", aria),
  "NOT_FOUND",
  "unknown booking",
);
assert.deepEqual(await check(1), original);
console.log(
  "PASS owner and manager read, anonymous/other company/other customer/admin/valet denied, no skipped stages",
);

async function rollbackProbe(action, step) {
  const before = await check(step);
  const constraint = "lesson8_timeline_rollback_" + run;
  db(`ALTER TABLE booking_timeline_events ADD CONSTRAINT "${constraint}"
    CHECK (booking_id <> '${id}'::uuid) NOT VALID;`);
  try {
    expectError(
      await visit(id, action, aria),
      "INTERNAL_SERVER_ERROR",
      action + " forced fault",
    );
    assert.deepEqual(await check(step), before);
  } finally {
    db(`ALTER TABLE booking_timeline_events DROP CONSTRAINT "${constraint}";`);
  }
  console.log(
    "PASS " +
      action +
      " timeline failure leaves both status and event rows unchanged",
  );
}

async function race(action, step) {
  const results = await raceOnRow({ bookingId: id }, action, () =>
    visit(id, action, aria),
  );
  const winner = results.filter((r) => r.data?.recordVisit);
  assert.equal(winner.length, 1, JSON.stringify(results));
  const loser = results.find((r) => !r.data?.recordVisit);
  expectError(loser, "CONFLICT", "concurrent " + action);
  const view = await check(step);
  assert.deepEqual(field(winner[0], "recordVisit"), view);
  expectError(
    await visit(id, action, aria),
    "CONFLICT",
    "sequential duplicate",
  );
  assert.deepEqual(await check(step), view);
  console.log(
    "PASS " +
      action +
      " retry after rollback, two simultaneously blocked requests, one success, one CONFLICT, exactly one new event",
  );
}

await rollbackProbe("CHECK_IN", 1);
await race("CHECK_IN", 2);
expectError(
  await visit(id, "CHECK_OUT", drew),
  "NOT_FOUND",
  "cross-company check-out",
);
await check(2);
await rollbackProbe("CHECK_OUT", 2);
await race("CHECK_OUT", 3);
expectError(
  await visit(id, "CHECK_IN", aria),
  "CONFLICT",
  "no reverse transition",
);
await check(3);
assert.deepEqual(
  field(
    await gql(
      "query ($input:GarageSearchInput!) {searchGarages(input:$input){id}}",
      { input: { zone, ...window } },
    ),
    "searchGarages",
  ),
  [],
);
expectError(
  await create(other),
  "CONFLICT",
  "original time range is still held",
);
console.log(
  "PASS checked-out bookings keep the original reservation interval in search and allocation",
);
db(`DO $tests$
BEGIN
  BEGIN
    INSERT INTO booking_timeline_events (id, booking_id, step, status, actor_id) VALUES
     ('${randomUUID()}','${id}',2,'CHECKED_IN','${actorId}');
    RAISE EXCEPTION 'Repeated step unexpectedly accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO booking_timeline_events (id, booking_id, step, status, actor_id) VALUES
     ('${randomUUID()}','${id}',7,'CHECKED_OUT','${actorId}');
    RAISE EXCEPTION 'Invalid step unexpectedly accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$tests$;`);
await check(3);
console.log(
  "PASS PostgreSQL rejects duplicate timeline steps and invalid step/status pairs",
);
