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
    await page.getByRole("button", { name: "Report a lost item" }).tap();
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
  assert.equal(await page.locator("#desk-cases .library-entry").count(), 6);
  await page.locator('#desk-cases a[href="#lab/backpacks"]').tap();
  await page.getByText("Compare the original photograph").tap();
  await page.getByRole("radio", { name: "Inspect bag B" }).tap();
  await page.getByText("Bag B · Background", { exact: true }).waitFor();
  const closeup = page.locator(".detail-view summary");
  await closeup.tap();
  const crop = page.locator(".detail-crop");
  await crop.waitFor();
  const backgroundPosition = () => crop.evaluate(el => getComputedStyle(el).backgroundPosition);
  const secondBagPosition = await backgroundPosition();
  await page.getByRole("radio", { name: "Inspect bag A" }).tap();
  assert.notEqual(await backgroundPosition(), secondBagPosition);
  await closeup.tap();
  assert.ok(await crop.isHidden());
  await page.locator('[data-nav="desk"]').tap();
  await page.getByRole("button", { name: "Report a found item" }).tap();
  assert.ok(await page.getByRole("radio", { name: "I found an item" }).isChecked());
  await page.getByRole("button", { name: "Close report form" }).tap();
  await page.locator('[data-nav="lab"]').tap();
  await page.locator('a[href="#lab/backpacks"]').tap();
  const bag = page.getByRole("article", { name: "Black canvas backpack A" });
  await bag.getByText("Inspect match record", { exact: true }).tap();
  assert.ok(await bag.getByRole("cell", { name: "Library" }).count() === 2);
  await page.getByRole("button", { name: "Inspect bag B", exact: true }).tap();
  const bagB = page.getByRole("article", { name: "Black canvas backpack B" });
  assert.ok(await bagB.getByRole("heading", { name: "Bag B", exact: true }).evaluate(el => el === document.activeElement));
  await bagB.getByLabel("Toggle close-up of Bag B").tap();
  await bagB.getByText(/pocket contents are hidden/).waitFor();
  await page.getByText("Read the original lost report", { exact: true }).tap();
  await page.locator(".demo-report").getByText("My black campus backpack", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Use the owner’s clue for bag A" }).tap();
  assert.equal(await bag.getByRole("textbox").inputValue(), "violet notebook");
  await bag.getByRole("button", { name: "Verify claim" }).tap();
  const code = await bag.locator(".code").innerText();
  assert.match(await page.locator('.journey [aria-current="step"]').innerText(), /Confirm pickup/);
  await bag.locator("input[name=code]").fill(code);
  await bag.getByRole("button", { name: "Confirm pickup" }).tap();
  await bag.getByText("Pickup completed. The code has expired.").waitFor();
  assert.deepEqual(await page.locator(".dispositions dd").allTextContents(), ["recovered", "closed"]);
  assert.match(await page.locator('.journey [aria-current="step"]').innerText(), /Item returned/);
  console.log("Practice pickup completed with touch controls.");
  await page.getByText("1 of 2 observed this visit").waitFor();
  await page.getByRole("button", { name: "Replay with identical clues" }).tap();
  await page.getByRole("button", { name: "Use the owner’s clue for bag A" }).tap();
  await bag.getByRole("button", { name: "Verify claim" }).tap();
  await page.getByText("2 of 2 observed this visit").waitFor();
  assert.deepEqual(await page.locator(".trial[data-observed=true] strong").allTextContents(),
    ["One returned · competing claim closed", "Both held · no pickup authorized"]);
  await page.reload();
  await page.getByText("2 of 2 observed this visit").waitFor();
  assert.deepEqual(await page.locator(".trial[data-observed=true] strong").allTextContents(),
    ["One returned · competing claim closed", "Both held · no pickup authorized"]);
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
    await early.getByRole("button", { name: "Report a lost item" }).tap();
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
