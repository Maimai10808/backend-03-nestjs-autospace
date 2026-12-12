import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { JwtService } from "@nestjs/jwt";
import {
  db,
  expectError,
  field,
  gql,
  login,
  run,
  uuid,
} from "./isolated-db.mjs";

assert.equal(process.env.STRIPE_MODE, "off");
assert(process.env.AUTH_JWT_SECRET, "Missing isolated JWT secret");

// 保留非 2xx 响应以检查 REST 和 GraphQL 校验错误，失败时只打印状态码。
async function http(path, status, body, token) {
  const response = await fetch(process.env.LESSON_API_URL + path, {
    method: body ? "POST" : "GET",
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      ...(token && { Authorization: "Bearer " + token }),
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(18_000),
  });
  assert.equal(response.status, status, path);
  return response.json();
}

for (const probe of ["live", "ready"]) {
  assert.deepEqual(await http("/health/" + probe, 200), { status: "ok" });
}
const account = {
  name: "Identity " + run,
  email: "identity-" + run + "@autospace.test",
  password: randomUUID(),
};
for (const role of ["admin", "manager", "valet"]) {
  await http("/auth/register", 400, { ...account, role });
}
const user = await http("/auth/register", 201, account);
assert.deepEqual(Object.keys(user).sort(), ["email", "id", "name", "role"]);
assert.equal(user.role, "customer");
assert.equal(user.email, account.email);
await http("/auth/register", 409, account);
await http("/auth/login", 401, {
  email: account.email,
  password: randomUUID(),
});
const { accessToken: customer } = await http("/auth/login", 200, {
  email: account.email,
  password: account.password,
});
assert.deepEqual(await http("/auth/me", 200, undefined, customer), user);
const me = "{ me { id email name role } }";
assert.deepEqual(field(await gql(me, {}, customer), "me"), user);
const jwt = new JwtService({ secret: process.env.AUTH_JWT_SECRET });
// 用真实登录令牌的声明重新签名，仅改变过期时间，排除签名错误造成的假阳性。
const claims = jwt.verify(customer);
const expired = jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) - 1 });
for (const token of [undefined, expired]) {
  await http("/auth/me", 401, undefined, token);
  expectError(
    await gql(me, {}, token),
    "UNAUTHENTICATED",
    "missing or expired JWT",
  );
}
const adminMe = (token) => gql("{ adminMe { role } }", {}, token);
expectError(await adminMe(customer), "FORBIDDEN", "customer admin access");
assert.equal(
  field(await adminMe(await login("mina")), "adminMe").role,
  "admin",
);
console.log(
  "PASS health, registration, login, REST/GraphQL identity, JWT expiry and role checks",
);

const nina = await login("nina");
const manager = field(await gql("{ me { id name role } }", {}, nina), "me");
const companyFields = "id name members { id name role }";
const mine = async () =>
  field(await gql(`{ myCompany { ${companyFields} } }`, {}, nina), "myCompany");
assert.equal(await mine(), null);
const createCompany = (token, name) =>
  gql(
    `mutation($input: CreateCompanyInput!) { createCompany(input: $input) { ${companyFields} } }`,
    { input: { name } },
    token,
  );
const name = "Company " + run;
expectError(
  await createCompany(customer, name),
  "FORBIDDEN",
  "customer creation",
);
const invalid = await http(
  "/graphql",
  400,
  {
    query: `mutation { createCompany(input: { name: "${name}", managerId: "${uuid(manager.id)}" }) { id } }`,
  },
  nina,
);
expectError(
  invalid,
  "GRAPHQL_VALIDATION_FAILED",
  "managerId is server assigned",
);

const car = { type: "CAR", count: 2, hourlyRateCents: 800 };
const bike = { type: "BIKE", count: 1, hourlyRateCents: 300 };
const createGarage = (slots) =>
  gql(
    `mutation($input: CreateGarageInput!) {
    createGarage(input: $input) { id companyId verified address slots { id type hourlyRateCents } }
  }`,
    {
      input: {
        name: "Garage " + run,
        zone: "Zone " + run,
        address: "12 Bay Street",
        latitude: 37.7,
        longitude: -122.4,
        slots,
      },
    },
    nina,
  );
expectError(await createGarage([car]), "FORBIDDEN", "manager without company");
const attempts = await Promise.all([
  createCompany(nina, name + " A"),
  createCompany(nina, name + " B"),
]);
const winners = attempts.filter((response) => response.data?.createCompany);
assert.equal(winners.length, 1);
expectError(
  attempts.find((response) => response.errors),
  "CONFLICT",
  "second membership",
);
const company = field(winners[0], "createCompany");
assert.deepEqual(company.members, [manager]);
assert.deepEqual(await mine(), company);
assert.equal(
  db(`SELECT count(*), count(m.user_id) FROM companies c
  LEFT JOIN company_memberships m ON c.id=m.company_id
  WHERE c.name IN ('${name}', '${name} A', '${name} B');`),
  "1|1",
);
console.log(
  "PASS concurrent company creation produced one company and one manager membership",
);

// 先测入参校验，再让合法车位在数据库写入时失败，分别验证拒绝与事务回滚。
const counts = () =>
  db(`SELECT (SELECT count(*) FROM garages),
  (SELECT count(*) FROM garage_addresses), (SELECT count(*) FROM slots);`);
const before = counts();
expectError(
  await createGarage([car, { ...bike, count: 0 }]),
  "BAD_REQUEST",
  "empty batch",
);
assert.equal(counts(), before);
const constraint = "lesson4_reject_" + run;
db(
  `ALTER TABLE slots ADD CONSTRAINT ${constraint} CHECK (hourly_rate_cents <> 301) NOT VALID;`,
);
try {
  expectError(
    await createGarage([car, { ...bike, hourlyRateCents: 301 }]),
    "INTERNAL_SERVER_ERROR",
    "failed slot insert",
  );
  assert.equal(counts(), before);
} finally {
  db(`ALTER TABLE slots DROP CONSTRAINT ${constraint};`);
}

const garage = field(await createGarage([car]), "createGarage");
assert.equal(garage.companyId, company.id);
assert.equal(garage.verified, false);
assert.equal(garage.address, "12 Bay Street");
assert.deepEqual(
  garage.slots.map(({ type, hourlyRateCents }) => [type, hourlyRateCents]),
  [
    ["CAR", 800],
    ["CAR", 800],
  ],
);
const append = (token, batch) =>
  gql(
    "mutation($id: ID!, $batch: SlotBatchInput!) { addSlots(garageId: $id, batch: $batch) { slots { id type hourlyRateCents } } }",
    { id: garage.id, batch },
    token,
  );
for (const handle of ["aria", "drew"]) {
  const outsider = await login(handle);
  const other = await gql(
    `query($company: ID!, $garage: ID!) {
      company(id: $company) { id }
      myGarage(id: $garage) { id }
    }`,
    { company: company.id, garage: garage.id },
    outsider,
  );
  assert.equal(field(other, "company"), null);
  assert.equal(field(other, "myGarage"), null);
  expectError(
    await append(outsider, bike),
    "NOT_FOUND",
    "cross-company inventory",
  );
}
expectError(
  await append(nina, { ...bike, hourlyRateCents: -1 }),
  "BAD_REQUEST",
  "negative rate",
);
const slots = field(await append(nina, bike), "addSlots").slots;
assert.equal(slots.length, 3);
assert(
  slots.some((slot) => slot.type === "BIKE" && slot.hourlyRateCents === 300),
);
assert.deepEqual(
  slots.filter((slot) => slot.type === "CAR"),
  garage.slots,
);
const list = field(
  await gql("{ myGarages { id slots { id type hourlyRateCents } } }", {}, nina),
  "myGarages",
);
assert.deepEqual(list, [{ id: garage.id, slots }]);
console.log(
  "PASS garage ownership, inventory creation and append, tenant isolation and rollback",
);
