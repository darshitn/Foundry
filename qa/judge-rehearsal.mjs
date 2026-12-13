import assert from "node:assert/strict";
import { once } from "node:events";
import { launchBrowser } from "./launch-browser.mjs";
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
const browser = await launchBrowser();

try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    try {
      await page.goto(new URL("/#desk", origin).href);
      const challengeEntry = page.getByRole("link", { name: /Play the case/ });
      await challengeEntry.waitFor();
      assert.ok(await challengeEntry.evaluate(link => link.getBoundingClientRect().bottom <= innerHeight));
      await challengeEntry.press("Enter");
      const challenge = page.locator(".challenge");
      await challenge.getByRole("button", { name: "Front zipper" }).press("Enter");
      await challenge.getByRole("heading", { name: /didn’t verify ownership/ }).waitFor();
      await challenge.getByRole("button", { name: "Violet notebook" }).press("Enter");
      await challenge.getByRole("heading", { name: "Release Bag A" }).waitFor();
      await challenge.getByRole("button", { name: "Confirm pickup" }).press("Enter");
      await challenge.getByRole("heading", { name: "Bag A returned" }).waitFor();
      await challenge.getByRole("button", { name: "Replay with identical clues" }).press("Enter");
      await challenge.getByRole("heading", { name: /Does the same clue/ }).waitFor();
      await challenge.getByRole("button", { name: "Violet notebook" }).press("Enter");
      await challenge.getByText("Same answer, two decisions", { exact: true }).waitFor();
      assert.equal(await challenge.locator(".code").count(), 0);
      await challenge.getByRole("button", { name: "Restart original case" }).press("Enter");
      await challenge.getByRole("heading", { name: "Which detail proves ownership?" }).waitFor();
      await page.locator('[data-nav="desk"]').press("Enter");
      const entry = page.getByRole("link", { name: /Recover the lost calculator/ });
      await entry.waitFor();
      assert.ok(await entry.getByText("Recover the lost calculator", { exact: true })
        .evaluate(action => action.getBoundingClientRect().bottom <= innerHeight));
      await entry.press("Enter");
      await page.getByRole("button", { name: "Claim this calculator" }).press("Enter");
      const claim = page.getByRole("article", { name: "You’re the owner" });
      const clue = await claim.locator(".trial-hint p").innerText();
      await claim.getByRole("textbox").fill(clue);
      await claim.getByRole("button", { name: "Verify claim" }).press("Enter");
      await page.getByRole("button", { name: "Show code to the finder" }).press("Enter");
      await page.getByRole("button", { name: "Confirm pickup" }).press("Enter");
      await page.getByRole("heading", { name: "Item returned" }).waitFor();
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
      console.log(width + "px: homepage challenge, calculator handoff, bottle evidence, and full backpack comparison verified");
    } finally { await page.close(); }
  }
} finally {
  await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
}
