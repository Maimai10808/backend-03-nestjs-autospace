import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const { STRIPE_MODE: mode, LESSON_API_URL: api } = process.env;
assert(process.env.AUTOSPACE_TEST_CONTAINER, "Run pnpm verify:web.");
assert.match(api ?? "", /^http:\/\/127\.0\.0\.1:\d+$/);
assert(["off", "mock"].includes(mode));
const web = fileURLToPath(new URL("..", import.meta.url));

async function availablePort() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function withWeb(source, endpoint, check) {
  const port = await availablePort();
  const origin = "http://127.0.0.1:" + port;
  const child = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    {
      cwd: web,
      stdio: ["ignore", "ignore", "inherit"],
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
        PARKING_MODE: source,
        AUTOSPACE_API_URL: endpoint,
        AUTOSPACE_CHECKOUT_MODE: mode,
        AUTOSPACE_COOKIE_SECURE: "false",
        AUTOSPACE_MOCK_WEBHOOK_SECRET:
          mode === "mock" ? process.env.STRIPE_WEBHOOK_SECRET : "",
      },
    },
  );
  const stopped = once(child, "close");
  const stop = () => child.kill("SIGTERM");
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    for (let i = 0; i < 80; i++) {
      assert.equal(child.exitCode, null, "Next.js exited during startup.");
      const res = await fetch(origin + "/login", {
        signal: AbortSignal.timeout(3000),
      }).catch(() => null);
      if (res?.ok) return await check(origin);
      await delay(200);
    }
    throw new Error("Next.js did not become ready.");
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    stop();
    await stopped;
  }
}

await withWeb("nest", api, async (origin) => {
  Object.assign(process.env, {
    AUTOSPACE_E2E: "1",
    LESSON_WEB_URL: origin,
    AUTOSPACE_CHECKOUT_MODE: mode,
  });
  await import("./verify-roles.mjs");
});

if (mode === "off") {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL ?? "chrome",
  });
  try {
    const offline = "http://127.0.0.1:" + (await availablePort());
    await withWeb("mock", offline, async (origin) => {
      const page = await browser.newPage({ baseURL: origin });
      await page.goto("/login");
      await page.locator(".account-option").first().click();
      await page.waitForURL(origin + "/search");
      await page
        .getByRole("link", { name: /^View garage / })
        .first()
        .waitFor();
      await page.getByRole("button", { name: "Sign out" }).click();
      await page.waitForURL(origin + "/login");
      await page.close();
      console.log(
        "PASS standalone demo sign-in, garage search and sign-out without Nest",
      );
    });
    await withWeb("nest", offline, async (origin) => {
      const page = await browser.newPage({ baseURL: origin });
      await page.goto("/search");
      await page
        .getByText("The parking service is unavailable. Please try again.")
        .waitFor();
      assert.equal(
        await page.getByRole("link", { name: /^View garage / }).count(),
        0,
      );
      await page.goto("/bookings");
      await page.waitForURL(
        (url) =>
          url.pathname === "/login" &&
          url.searchParams.get("returnTo") === "/bookings",
      );
      assert.equal(await page.locator(".account-option").count(), 0);
      await page.close();
      console.log(
        "PASS unavailable API shows an error and never serves demo data",
      );
    });
  } finally {
    await browser.close();
  }
}
