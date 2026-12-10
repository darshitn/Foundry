import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { once } from "node:events";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";

const server = process.env.FOUNDRY_TEST_ORIGIN ? undefined : application({ store: localStore() });
if (server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
}
const origin = process.env.FOUNDRY_TEST_ORIGIN || "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : "chromium",
  executablePath: process.env.BROWSER_PATH || undefined,
});
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await client.send("Network.enable");
  await client.send("Network.emulateNetworkConditions", {
    offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8,
  });
  const start = performance.now();
  await page.goto(origin);
  await page.getByText("Your casebook is empty").waitFor({ timeout: 60000 });
  console.log("Initial desk ready (ms)", Math.round(performance.now() - start));
  for (const [tab, heading] of [["reports", "My reports"], ["matches", "Match inbox"], ["desk", "Recovery desk"]]) {
    const link = page.locator('[data-nav="' + tab + '"]');
    await link.evaluate((anchor) => anchor.addEventListener("click", () => {
      window.navigationStart = performance.now();
    }, { once: true }));
    await link.tap();
    await page.getByRole("heading", { name: heading, exact: true }).waitFor();
    console.log(tab, "tap to visible heading (ms)", await page.evaluate(() => Math.round(performance.now() - window.navigationStart)));
  }
  for (const [width, height] of [[320, 640], [390, 844], [844, 390], [720, 900], [721, 900]]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "New report" }).tap();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), "Dialog overflow at " + width);
    const submit = dialog.getByRole("button", { name: "File report" });
    await submit.scrollIntoViewIfNeeded();
    await submit.tap({ trial: true });
    await dialog.locator("[data-close]").first().tap();
    console.log("Dialog touch controls reachable at", width, "x", height);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-nav="lab"]').tap();
  const bag = page.getByRole("article", { name: "Black canvas backpack A" });
  await bag.getByRole("textbox").fill("violet notebook");
  await bag.getByRole("button", { name: "Verify claim" }).tap();
  const code = await bag.locator(".code").innerText();
  await bag.locator("input[name=code]").fill(code);
  await bag.getByRole("button", { name: "Confirm pickup" }).tap();
  await bag.getByText("Pickup completed. The code has expired.").waitFor();
  console.log("Practice pickup completed with touch controls.");
  // Keep the first dashboard request pending until the user has started typing.
  const early = await page.context().newPage();
  let releaseDesk;
  const gate = new Promise(resolve => { releaseDesk = resolve; });
  await early.route("**/api/desk", async route => {
    await gate;
    await route.continue();
  });
  try {
    await early.goto(origin, { waitUntil: "domcontentloaded" });
    await early.getByRole("button", { name: "New report" }).tap();
    const form = early.getByRole("dialog");
    await form.getByLabel("Item name").fill("Canvas satchel");
    assert.equal(await form.getByRole("button", { name: "File report" }).isDisabled(), true);
    releaseDesk();
    await early.waitForFunction(() => document.querySelector("select[name=category]").options.length > 0);
    assert.equal(await form.getByLabel("Item name").inputValue(), "Canvas satchel");
  } finally { releaseDesk(); }
  await early.getByRole("button", { name: "Close report form" }).tap();
  await early.getByText("Your casebook is empty").waitFor();
  // The session snapshot must remain navigable even if revalidation fails.
  await early.route("**/api/desk", route => route.abort());
  await early.locator('[data-nav="matches"]').tap();
  await early.getByText("No matches yet", { exact: true }).waitFor();
} finally {
  await browser.close();
  server?.close();
}
