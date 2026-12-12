import assert from "node:assert/strict";
import { setGarageVerified } from "./review-garage.mjs";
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

const aria = await login("aria");
const customer = await register("Jo");
const jules = await login("jules");
const jamie = await login("jamie");
const zone = "Lesson 9 " + run;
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
        vehiclePlate: "L9-" + run,
        phone: "+14155550100",
        pickupLocation: "South Pier",
        dropoffLocation: "Pier 4",
      },
    },
    token,
  );
// 让第二程插入失败，确认车位预约、第一程和事件都没有残留。
const rejectReturn = "lesson9_create_rollback_" + run;
const garageId = uuid(garage.id);
const counts = () =>
  db(`
 SELECT count(*) FROM bookings b JOIN slots s ON b.slot_id=s.id WHERE s.garage_id='${garageId}';
 SELECT count(*) FROM valet_tasks;
 SELECT count(*) FROM booking_timeline_events;
`);
const baseline = counts();
db(`ALTER TABLE valet_tasks ADD CONSTRAINT "${rejectReturn}"
 CHECK (leg <> 'RETURN' OR location <> 'Pier 4') NOT VALID;`);
try {
  expectError(
    await create(customer),
    "INTERNAL_SERVER_ERROR",
    "task insert failed",
  );
  assert.equal(counts(), baseline);
} finally {
  db(`ALTER TABLE valet_tasks DROP CONSTRAINT "${rejectReturn}";`);
}
console.log(
  "PASS rejected return task leaves no booking, pickup task or event",
);
const id = uuid(field(await create(customer), "createBooking").id);

async function race(leg, action, send) {
  const results = await raceOnRow({ bookingId: id, leg }, action, send);
  const winners = results.flatMap((r, i) => (r.data?.[action] ? [i] : []));
  assert.equal(winners.length, 1, JSON.stringify(results));
  const [winner] = winners;
  expectError(results[1 - winner], "CONFLICT", action + " loser");
  const task = field(results[winner], action);
  assert.equal(task.leg, leg);
  assert.equal(
    task.status,
    action === "claimValetTask" ? "ASSIGNED" : "COMPLETED",
  );
  return winner;
}

const workers = [jules, jamie];
const actorIds = ["jules", "jamie", "aria"].map((name) =>
  uuid(db(`SELECT id FROM users WHERE email='${name}@autospace.test';`)),
);
const claim = (leg, index) =>
  gql(
    "mutation($id: ID!, $leg: ValetLeg!) { claimValetTask(bookingId: $id, leg: $leg) { leg status } }",
    { id, leg },
    workers[index],
  );
const complete = (leg, index, code) =>
  gql(
    "mutation($id: ID!, $leg: ValetLeg!, $code: String!) { completeValetTask(bookingId: $id, leg: $leg, code: $code) { leg status } }",
    { id, leg, code },
    workers[index],
  );
const codeFor = async (leg) =>
  field(
    await gql(
      "query($id: ID!, $leg: ValetLeg!) { handoffCode(bookingId: $id, leg: $leg) }",
      { id, leg },
      customer,
    ),
    "handoffCode",
  );

// 每次操作后都核对数据库里两个任务的归属、完成标记、预约状态和时间线操作者。
const events = [["BOOKED", ""]];
const tasks = { PICKUP: ["", "f"], RETURN: ["", "f"] };
function check() {
  const actual = db(`
    SELECT status FROM bookings WHERE id='${id}';
    SELECT leg, valet_id, completed_at IS NOT NULL FROM valet_tasks
      WHERE booking_id='${id}' ORDER BY leg::text;
    SELECT step, status, actor_id FROM booking_timeline_events
      WHERE booking_id='${id}' ORDER BY step;
  `);
  assert.deepEqual(actual.split("\n"), [
    events.at(-1)[0],
    ...Object.entries(tasks).map(([leg, row]) => [leg, ...row].join("|")),
    ...events.map((row, i) => [i + 1, ...row].join("|")),
  ]);
}

function snapshot() {
  return db(`
    SELECT to_jsonb(b) FROM bookings b WHERE b.id='${id}';
    SELECT to_jsonb(t) FROM valet_tasks t WHERE t.booking_id='${id}' ORDER BY t.leg;
    SELECT to_jsonb(e) FROM booking_timeline_events e WHERE e.booking_id='${id}' ORDER BY e.step;
  `);
}

async function probe(leg, action, send) {
  const before = snapshot();
  const constraint = "lesson9_timeline_rollback_" + run;
  db(`ALTER TABLE booking_timeline_events ADD CONSTRAINT "${constraint}"
    CHECK (booking_id <> '${id}'::uuid) NOT VALID;`);
  try {
    expectError(
      await send(0),
      "INTERNAL_SERVER_ERROR",
      action + " injected failure",
    );
    assert.equal(snapshot(), before, action + " failed to roll back");
  } finally {
    db(`ALTER TABLE booking_timeline_events DROP CONSTRAINT "${constraint}";`);
  }
  const winner = await race(leg, action, send);
  console.log(
    "PASS",
    leg,
    action,
    "rollback, two blocked transactions, one success and one CONFLICT",
  );
  return winner;
}

async function record(action, expected) {
  const result = await gql(
    "mutation($id: ID!, $action: VisitAction!) { recordVisit(bookingId: $id, action: $action) { status } }",
    { id, action },
    aria,
  );
  assert.equal(field(result, "recordVisit").status, expected);
  events.push([expected, actorIds[2]]);
  check();
}

check();
for (const leg of ["PICKUP", "RETURN"]) {
  const pickup = leg === "PICKUP";
  const index = await probe(leg, "claimValetTask", (i) => claim(leg, i));
  const actorId = actorIds[index];
  tasks[leg][0] = actorId;
  events.push([
    pickup ? "VALET_ASSIGNED_FOR_CHECK_IN" : "VALET_ASSIGNED_FOR_CHECK_OUT",
    actorId,
  ]);
  check();

  if (!pickup) await record("CHECK_OUT", "CHECKED_OUT");
  const code = await codeFor(leg);
  assert.match(code, /^\d{6}$/);
  // 领取者本人双击确认，重复请求不能多写一条事件。
  await probe(leg, "completeValetTask", () => complete(leg, index, code));
  tasks[leg][1] = "t";
  events.push([pickup ? "VALET_PICKED_UP" : "VALET_RETURNED", actorId]);
  check();
  if (pickup) await record("CHECK_IN", "CHECKED_IN");
}
console.log(
  "PASS two task owners agree with all seven ordered timeline events and final booking status",
);
