import assert from "node:assert/strict";
import { api, setGarageVerified } from "./review-garage.mjs";

const mainId = "5a000001-0000-4000-8000-000000000001";
const annexId = "5a000001-0000-4000-8000-000000000002";
const farId = "5a000001-0000-4000-8000-000000000003";
const downtownId = "5a000001-0000-4000-8000-000000000004";
const zone = "Lesson 5 Harbor";
const bounds = { south: 37.75, north: 37.8, west: -122.43, east: -122.39 };
const startsAt = "2030-04-08T10:00:00Z";
const endsAt = "2030-04-08T11:00:00Z";
const base = { startsAt, endsAt, zone, bounds, type: "CAR" };
const fields = `id name description address zone latitude longitude verified
  availability { type count hourlyRateCents }`;
const searchQuery = `query($input: GarageSearchInput!) {
  searchGarages(input: $input) { ${fields} }
}`;

async function graphql(query, variables = {}) {
  const response = await fetch(api + "/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(8000),
  });

  return { status: response.status, body: await response.json() };
}

async function search(input) {
  const { status, body } = await graphql(searchQuery, { input });
  assert.equal(status, 200, body.errors?.[0]?.message);
  assert(!body.errors?.length, body.errors?.[0]?.message);
  assert(Array.isArray(body.data?.searchGarages));
  return body.data.searchGarages;
}

function expectIds(results, expected, label) {
  assert.deepEqual(
    results.map((garage) => garage.id).sort(),
    [...expected].sort(),
    label,
  );
}

function group(type, count, hourlyRateCents) {
  return { type, count, hourlyRateCents };
}

async function expectGraphqlError(query, variables, code, label) {
  const { body } = await graphql(query, variables);
  assert(body.errors?.length, label + " must return a GraphQL error");
  assert.equal(body.errors[0].extensions?.code, code, label);
  assert(!body.data?.searchGarages, label + " returned search data");
}

for (const id of [mainId, annexId, farId, downtownId]) {
  await setGarageVerified(id, true);
}

// Pending 在区域内有便宜的空闲车位，未获审核时也不应公开。
expectIds(
  await search({ ...base, maxHourlyRateCents: 100 }),
  [],
  "pending garage stays private despite a free slot",
);
console.log("PASS public search excludes unverified inventory");

const baseResults = await search(base);
expectIds(
  baseResults,
  [mainId],
  "region, viewport, vehicle and occupied spots",
);
assert.deepEqual(baseResults[0], {
  id: mainId,
  name: "Lesson 5 Harbor Main",
  description: "Mixed inventory and one booked car slot",
  address: "1 Harbor Street",
  zone,
  latitude: bounds.south,
  longitude: bounds.west,
  verified: true,
  availability: [group("CAR", 2, 1000)],
});

const zoneOnly = await search({ startsAt, endsAt, zone, type: "CAR" });
expectIds(zoneOnly, [mainId, farId], "without viewport");

const downtown = await search({ ...base, zone: "Lesson 5 Downtown" });
expectIds(downtown, [downtownId], "different region, inside viewport");
assert.deepEqual(downtown[0].availability, [group("CAR", 1, 600)]);

const otherType = await search({ ...base, type: "BICYCLE" });
expectIds(otherType, [annexId], "booking is scoped to its specific slot");
assert.deepEqual(otherType[0].availability, [group("BICYCLE", 1, 200)]);

const allTypes = await search({ startsAt, endsAt, zone, bounds });
expectIds(allTypes, [mainId, annexId], "without vehicle filter");
const main = allTypes.find((garage) => garage.id === mainId);
assert.deepEqual(
  [...main.availability].sort((left, right) =>
    left.type.localeCompare(right.type),
  ),
  [group("BIKE", 1, 420), group("CAR", 2, 1000)],
);
assert.deepEqual(
  allTypes.find((garage) => garage.id === annexId).availability,
  [group("BICYCLE", 1, 200)],
);
expectIds(
  await search({ ...base, zone: "Lesson 5 Harbor Missing" }),
  [],
  "empty result",
);

const atBudget = await search({ ...base, maxHourlyRateCents: 1000 });
expectIds(atBudget, [mainId], "price is inclusive");
assert.deepEqual(atBudget[0].availability, [group("CAR", 1, 1000)]);
expectIds(
  await search({ ...base, maxHourlyRateCents: 999 }),
  [],
  "budget excludes all free CAR slots",
);
console.log(
  "PASS zone, inclusive map bounds, per-slot vehicle and price, counts and minimum available rate",
);

for (const [start, end] of [
  ["09:30:00", "10:30:00"],
  ["10:30:00", "11:30:00"],
  ["10:10:00", "10:50:00"],
  ["09:30:00", "11:30:00"],
  ["10:00:00", "11:00:00"],
]) {
  const result = await search({
    ...base,
    startsAt: "2030-04-08T" + start + "Z",
    endsAt: "2030-04-08T" + end + "Z",
  });
  expectIds(result, [mainId], "overlap " + start + "–" + end);
  assert.deepEqual(result[0].availability, [group("CAR", 2, 1000)]);
}
assert.deepEqual(
  await search({
    ...base,
    startsAt: "2030-04-08T06:00:00-04:00",
    endsAt: "2030-04-08T07:00:00-04:00",
  }),
  baseResults,
  "offset and UTC forms denote the same range",
);

for (const [start, end] of [
  ["09:00:00", "10:00:00"],
  ["11:00:00", "12:00:00"],
  ["12:00:00", "13:00:00"],
]) {
  const result = await search({
    ...base,
    startsAt: "2030-04-08T" + start + "Z",
    endsAt: "2030-04-08T" + end + "Z",
  });
  expectIds(result, [mainId, annexId], "non-overlap " + start + "–" + end);
  assert.deepEqual(result.find((garage) => garage.id === mainId).availability, [
    group("CAR", 3, 700),
  ]);
  assert.deepEqual(
    result.find((garage) => garage.id === annexId).availability,
    [group("CAR", 1, 800)],
  );
}
console.log(
  "PASS identical, partial, contained and enclosing overlaps; adjacent intervals and timezone equivalence",
);

for (const [input, label] of [
  [{ ...base, startsAt: endsAt, endsAt: startsAt }, "reversed interval"],
  [{ ...base, startsAt: endsAt }, "empty interval"],
  [{ ...base, startsAt: "not-a-date" }, "malformed timestamp"],
  [{ ...base, startsAt: "2030-04-08T10:00:00" }, "missing timezone"],
  [{ ...base, maxHourlyRateCents: -1 }, "negative price"],
  [
    { ...base, bounds: { ...bounds, south: bounds.north + 1 } },
    "reversed latitude bounds",
  ],
  [{ ...base, bounds: { ...bounds, west: -181 } }, "out-of-range longitude"],
  [
    { ...base, bounds: { ...bounds, west: bounds.east + 1 } },
    "reversed longitude bounds",
  ],
]) {
  await expectGraphqlError(searchQuery, { input }, "BAD_REQUEST", label);
}
await expectGraphqlError(
  `query($input: GarageSearchInput!) { searchGarages(input: $input) { id companyId slots { id } } }`,
  { input: base },
  "GRAPHQL_VALIDATION_FAILED",
  "public result omits manager inventory details",
);
await expectGraphqlError(
  "{ myGarages { id } }",
  {},
  "UNAUTHENTICATED",
  "public search does not open manager queries",
);
console.log("PASS invalid inputs, public projection, manager authentication");
