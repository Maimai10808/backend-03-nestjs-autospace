import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const {
  AUTOSPACE_E2E,
  LESSON_WEB_URL,
  AUTH_SEED_PASSWORD,
  AUTOSPACE_CHECKOUT_MODE: mode,
  PLAYWRIGHT_CHANNEL: channel = "chrome",
} = process.env;
assert.equal(AUTOSPACE_E2E, "1", "Run only against the disposable E2E stack.");
assert.match(LESSON_WEB_URL ?? "", /^http:\/\/127\.0\.0\.1:\d+\/?$/);
assert(
  ["off", "mock"].includes(mode),
  "Only direct or simulated checkout is allowed.",
);
assert(AUTH_SEED_PASSWORD, "The test stack must provide the seed password.");

const origin = new URL(LESSON_WEB_URL).origin;
const run = randomUUID().slice(0, 8);
const garage = "Harbor " + run;
const zone = "Waterfront " + run;
const plate = "LAB-" + run.toUpperCase();
const customerEmail = "customer-" + run + "@autospace.test";
const customerPassword = randomUUID();
const browser = await chromium.launch({ channel, headless: true });
const button = (root, name) => root.getByRole("button", { name, exact: true });
const link = (root, name) => root.getByRole("link", { name, exact: true });
const text = (root, name) => root.getByText(name, { exact: true }).waitFor();
const field = (root, name) => root.locator(`input[name="${name}"]`);
const card = (root) => root.getByRole("article").filter({ hasText: garage });
const onPath = (page, path) => page.waitForURL((url) => url.pathname === path);

async function newPage() {
  const ctx = await browser.newContext({
    baseURL: origin,
    serviceWorkers: "block",
  });
  ctx.setDefaultTimeout(20_000);
  await ctx.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  return ctx.newPage();
}

async function credentials(page, email, password, register = false) {
  if (register) await field(page, "name").fill("Test Customer");
  await field(page, "email").fill(email);
  await field(page, "password").fill(password);
  await button(page, register ? "Create account" : "Sign in").click();
}

async function staff(handle, destination) {
  const page = await newPage();
  await page.goto("/login");
  await credentials(page, handle + "@autospace.test", AUTH_SEED_PASSWORD);
  await onPath(page, destination);
  return page;
}

async function claim(valet, leg) {
  await valet.goto("/valet");
  await button(card(valet), "Claim " + leg).click();
  await valet.waitForURL(
    (url) =>
      url.pathname === "/valet" && url.searchParams.get("view") === "mine",
  );
}

async function confirmLeg(customer, valet, leg) {
  await customer.reload();
  const code = (
    await customer.locator('[aria-label^="Handoff code "]').innerText()
  ).trim();
  assert(/^\d{6}$/.test(code), "Customer must see a six-digit handoff code.");
  await valet.goto("/valet?view=mine");
  const task = valet
    .locator('section[aria-labelledby="assigned-tasks-heading"] article')
    .filter({ hasText: garage });
  await field(task, "code").fill(code);
  await button(task, "Confirm " + leg).click();
  await task.waitFor({ state: "detached" });
  const completed = card(
    valet.locator('section[aria-labelledby="completed-tasks-heading"]'),
  );
  const count = leg === "pickup" ? 1 : 2;
  await completed.nth(count - 1).waitFor();
  assert.equal(await completed.count(), count);
}

async function visit(manager, garagePath, action, nextStatus) {
  await manager.goto(garagePath);
  const row = manager.getByRole("row").filter({ hasText: plate });
  await button(row, action).click();
  await row.locator(".chip").filter({ hasText: nextStatus }).waitFor();
}

async function runFlow() {
  const manager = await staff("aria", "/manager");
  await link(manager, "New garage").click();
  for (const [name, value] of Object.entries({
    name: garage,
    zone,
    address: "10 Bay Street",
    latitude: "37.7919",
    longitude: "-122.403",
  }))
    await field(manager, name).fill(value);
  await button(manager, "Create garage").click();
  await manager.waitForURL(/\/manager\/garages\/[a-f0-9-]{36}$/);
  const garagePath = new URL(manager.url()).pathname;
  const garageId = garagePath.split("/").at(-1);
  await text(manager, "2 slots configured.");
  await button(manager, "Add slots").click();
  await text(manager, "4 slots configured.");
  await manager.reload();
  await text(manager, "4 slots configured.");
  const other = await staff("drew", "/manager");
  await other.goto(garagePath);
  await other
    .getByRole("heading", { name: "Not found", exact: true })
    .waitFor();
  await other.context().close();
  console.log(
    "PASS manager created a garage, added inventory and isolated another company",
  );

  const customer = await newPage();
  await customer.goto("/login?register=1");
  await credentials(customer, customerEmail, customerPassword, true);
  await onPath(customer, "/search");
  const access = (await customer.context().cookies()).find(
    ({ name }) => name === "autospace-access",
  );
  assert(access?.httpOnly && access.sameSite === "Lax" && access.path === "/");
  await customer.goto("/admin");
  await onPath(customer, "/forbidden");
  await customer.goto("/search?zone=" + encodeURIComponent(zone));
  await text(customer, "No available garages");
  await customer.goto("/garages/" + garageId);
  await text(customer, "Not found");

  const admin = await staff("mina", "/admin");
  await link(card(admin), "Review details").click();
  await onPath(admin, "/admin/garages/" + garageId);
  await text(admin, "No review decisions yet.");
  await button(admin, "Verify garage").click();
  await button(admin, "Unverify garage").waitFor();
  await admin.getByText("verified this garage").waitFor();
  console.log(
    "PASS customer role guard, hidden unreviewed garage, admin approval and review history",
  );

  await customer.goto("/search");
  await customer.locator('select[name="zone"]').selectOption({ label: zone });
  await button(customer, "Search").click();
  await customer.waitForURL((url) => url.searchParams.get("zone") === zone);
  await link(customer, "View garage " + garage).click();
  await onPath(customer, "/garages/" + garageId);
  await field(customer, "vehiclePlate").fill(plate);
  await field(customer, "phone").fill("+14155550100");
  await customer.getByText("Add valet service", { exact: true }).click();
  await field(customer, "pickupLocation").fill("Pier " + run);
  await field(customer, "dropoffLocation").fill("Union Square " + run);
  await button(customer, "Review quote").click();
  await customer.getByText("$30.00", { exact: true }).first().waitFor();
  // Reverting an edit must require another review, not create an order.
  await field(customer, "vehiclePlate").fill("OTHER");
  await field(customer, "vehiclePlate").fill(plate);
  await button(customer, "Review quote").click();
  await customer.getByRole("region", { name: "Reservation quote" }).waitFor();
  if (mode === "mock") {
    await button(customer, "Continue to checkout").click();
    await button(customer, "Simulate successful payment").click();
  } else {
    await button(customer, "Confirm booking").click();
  }
  await customer.waitForURL(/\/bookings\/[a-f0-9-]{36}$/);
  const receipt = new URL(customer.url()).pathname;
  await text(customer.locator("main header"), "Booked");
  await text(customer, "$30.00");
  await customer.goto("/bookings");
  await link(customer, `View booking for ${garage}, ${plate}`).click();
  await onPath(customer, receipt);
  console.log(
    "PASS search, two-hour quote with both valet legs, booking and receipt in " +
      mode +
      " mode",
  );

  const valet = await staff("jules", "/valet");
  await claim(valet, "pickup");
  await confirmLeg(customer, valet, "pickup");
  await visit(manager, garagePath, "Check in", "Checked in");
  await claim(valet, "return");
  await text(valet, "Waiting for the garage manager to check out the vehicle.");
  await visit(manager, garagePath, "Check out", "Checked out");
  await confirmLeg(customer, valet, "return");
  await customer.reload();
  const events = customer.locator(
    'section[aria-labelledby="timeline-heading"] li p:first-child',
  );
  await events.nth(6).waitFor();
  assert.deepEqual(await events.allTextContents(), [
    "Booked",
    "Pickup assigned",
    "Vehicle picked up",
    "Checked in",
    "Return assigned",
    "Checked out",
    "Vehicle returned",
  ]);
  assert.equal(
    await customer.locator('[aria-label^="Handoff code "]').count(),
    0,
  );
  console.log(
    "PASS both valet handoffs and manager visits produced seven ordered customer events",
  );

  await button(admin, "Unverify garage").click();
  await button(admin, "Verify garage").waitFor();
  await customer.goto("/search?zone=" + encodeURIComponent(zone));
  await text(customer, "No available garages");
  await customer.goto(receipt);
  await events.nth(6).waitFor();
  await button(customer, "Sign out").click();
  await onPath(customer, "/login");
  await customer.goto(receipt);
  await onPath(customer, "/login");
  assert.equal(new URL(customer.url()).searchParams.get("returnTo"), receipt);
  await credentials(customer, customerEmail, randomUUID());
  await text(customer, "Incorrect email or password.");
  await credentials(customer, customerEmail, customerPassword);
  await onPath(customer, receipt);
  await events.nth(6).waitFor();
  console.log(
    "PASS unlisting preserves the receipt, logout protects the deep link and sign-in restores it",
  );
}

try {
  await runFlow();
} catch (error) {
  // Playwright errors can include form values. Do not publish credentials or handoff codes.
  const message = String(error)
    .replaceAll(AUTH_SEED_PASSWORD, "[redacted]")
    .replaceAll(customerPassword, "[redacted]")
    .replace(/\b\d{6}\b/g, "[redacted]");
  console.error(message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
