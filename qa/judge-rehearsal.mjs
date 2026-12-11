import assert from "node:assert/strict";
import { once } from "node:events";
import { chromium } from "playwright-core";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";
import judgeFlow from "./judge-flow.cjs";

// An explicit origin runs the same practice-only journey against that deployment.
const hosted = process.env.FOUNDRY_TEST_ORIGIN;
const server = hosted ? undefined : application({ store: localStore() });
if (server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
}
const origin = hosted ?? "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({
  channel: process.env.BROWSER_PATH ? undefined : process.platform === "win32" ? "msedge" : "chromium",
  executablePath: process.env.BROWSER_PATH,
});

try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    try {
      if (width === 390) {
        await page.addInitScript(() => Object.defineProperty(window, "sessionStorage", {
          get() { throw new DOMException("Storage is disabled", "SecurityError"); },
        }));
      }
      await page.goto(new URL("/#desk", origin).href);
      const entry = page.getByRole("link", { name: "Start demo", exact:true });
      await entry.waitFor();
      assert.ok(await entry
        .evaluate(action => action.getBoundingClientRect().bottom <= innerHeight));
      let practiceReads = 0;
      page.on("request", request => {
        if (request.method() === "GET" && new URL(request.url()).pathname === "/api/practice/intake") practiceReads++;
      });
      await entry.press("Enter");
      await page.getByRole("button", { name: "File the found report" }).press("Enter");
      await page.getByText("Practice found-items board", {exact:true}).waitFor();
      await page.reload();
      await page.getByRole("button", { name: "File my lost report" }).press("Enter");
      await page.getByRole("button", { name: "This could be mine" }).press("Enter");
      const claim = page.getByRole("article", { name: "You’re the owner" });
      const clue = await claim.locator(".trial-hint p").innerText();
      await claim.getByRole("textbox").fill(clue);
      await claim.getByRole("button", { name: "Verify claim" }).press("Enter");
      await page.getByRole("button", { name: "Show code and switch to finder" }).press("Enter");
      await page.getByRole("button", { name: "Confirm pickup" }).press("Enter");
      await page.getByRole("heading", { name: "Item returned" }).waitFor();
      assert.equal(practiceReads, 2, "Only opening the case and reloading it should fetch the intake snapshot");
      await page.getByRole("link", { name: /Try the bottle’s photo evidence/ }).press("Enter");
      await page.getByText(/Before review: no eligible match/).waitFor();
      await page.getByRole("button", { name: /Apply reviewed dent/ }).press("Enter");
      const comparison = page.getByRole("region", { name: "What the photo changed" });
      await comparison.getByText("Match found · dent", { exact: true }).waitFor();
      await page.getByRole("link", { name: /Try the two lookalike backpacks/ }).press("Enter");
      const outcomes = [];
      await judgeFlow.backpackTrials({ page, assert, checkpoint: async outcome => outcomes.push(outcome) });
      assert.deepEqual(outcomes, ["rejected", "recovered", "held"]);
      assert.deepEqual(errors, []);
      console.log(width + "px: calculator returned, dent created the bottle match, both backpack decisions verified");
    } finally { await page.close(); }
  }
} finally {
  await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
}
