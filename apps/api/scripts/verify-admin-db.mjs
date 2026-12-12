import assert from "node:assert/strict";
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

const admin = await login("mina");
const manager = await login("aria");
const customer = await register("Morgan");
const garageId = uuid(
  field(
    await gql(
      "mutation($g:CreateGarageInput!){createGarage(input:$g){id}}",
      {
        g: {
          name: "Hold " + run,
          zone: "Lock " + run,
          address: "10 Bay Street",
          latitude: 37.7,
          longitude: -122.4,
          slots: [{ type: "CAR", count: 1, hourlyRateCents: 1200 }],
        },
      },
      manager,
    ),
    "createGarage",
  ).id,
);
const set = (verified) =>
  gql(
    "mutation($garageId:ID!,$verified:Boolean!){setGarageVerified(garageId:$garageId,verified:$verified){verified}}",
    { garageId, verified },
    admin,
  );
const t = Date.now() + 3600000 * 5;
const book = () =>
  gql(
    "mutation($input:CreateBookingInput!){createBooking(input:$input){id status}}",
    {
      input: {
        garageId,
        type: "CAR",
        vehiclePlate: "LAW-10",
        phone: "+14155550100",
        startsAt: new Date(t).toISOString(),
        endsAt: new Date(t + 3600000).toISOString(),
      },
    },
    customer,
  );
const state = () =>
  db(`SELECT verified,
  (SELECT count(*) FROM garage_reviews WHERE garage_id = g.id),
  (SELECT count(*) FROM bookings b JOIN slots s ON s.id=b.slot_id WHERE s.garage_id=g.id)
  FROM garages g WHERE id='${garageId}';`);
assert.equal(state(), "f|0|0");
db(
  `ALTER TABLE garage_reviews ADD CONSTRAINT lesson10_fail_audit CHECK (garage_id <> '${garageId}'::uuid) NOT VALID;`,
);
try {
  expectError(await set(true), "INTERNAL_SERVER_ERROR", "reject audit");
  assert.equal(state(), "f|0|0");
} finally {
  db("ALTER TABLE garage_reviews DROP CONSTRAINT lesson10_fail_audit;");
}
console.log("PASS failed audit insert rolls back garage verification");
const race = (label, first, second) =>
  raceOnRow({ garageId }, label, (n) => (n === 0 ? first() : second()));
const approve = () => set(true);
const revoke = () => set(false);
const reviewed = (res, expected) =>
  assert.equal(field(res, "setGarageVerified").verified, expected);
for (const res of await race("approve twice", approve, approve))
  reviewed(res, true);
assert.equal(state(), "t|1|0");
console.log("PASS two concurrent approvals, one audit record");
const [hidden, denied] = await race("unlist first", revoke, book);
reviewed(hidden, false);
expectError(denied, "NOT_FOUND", "booking after unlisting");
assert.equal(state(), "f|2|0");
console.log(
  "PASS unlist locks first, reservation rechecks visibility and creates nothing",
);
reviewed(await approve(), true);
const [accepted, unlisted] = await race("reserve first", book, revoke);
assert.equal(field(accepted, "createBooking").status, "BOOKED");
reviewed(unlisted, false);
assert.equal(state(), "f|4|1");
console.log("PASS booking locks first, order survives unlisting");

// 历史只限制详情里的展示数量，不能删除较早的记录。
for (let step = 5; step <= 21; step++) {
  const verified = step % 2 === 1;
  reviewed(await set(verified), verified);
}
assert.equal(state(), "t|21|1");
const detail = field(
  await gql(
    "query($id:ID!){adminGarage(id:$id){reviews{verified}}}",
    { id: garageId },
    admin,
  ),
  "adminGarage",
);
assert.deepEqual(
  detail.reviews.map((review) => review.verified),
  Array.from({ length: 20 }, (_, i) => i % 2 === 0),
);
console.log(
  "PASS admin detail returns the latest 20 reviews without truncating stored history",
);
