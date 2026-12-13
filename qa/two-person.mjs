import assert from "node:assert/strict";
import { once } from "node:events";
import { launchBrowser } from "./launch-browser.mjs";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";

const server = application({ store: localStore() }).listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await launchBrowser();
try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const finder = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await owner.goto(origin + "/#pair");
  await owner.getByRole("button", { name: "Start two-person practice" }).click();
  const invitation = await owner.getByRole("link", { name: "Finder invitation" }).getAttribute("href");
  await finder.goto(origin + "/" + invitation);
  await finder.getByRole("heading", { name: "You’re the finder" }).waitFor();
  await owner.getByText("Finder joined").waitFor({timeout:8000});
  await owner.getByRole("textbox", { name: /private marking/ }).fill("orbit seven");
  const verificationStarted = performance.now();
  await owner.getByRole("button", { name: "Verify claim" }).press("Enter");
  const code = await owner.locator(".code").innerText();
  await finder.getByRole("textbox", { name: "Enter the owner’s pickup code" }).waitFor({ timeout: 8000 });
  assert.equal(await owner.locator(".pickup-plan").count(), 0);
  assert.equal(await finder.locator(".pickup-plan").count(), 0);
  const finderWait = Math.round(performance.now() - verificationStarted);
  assert.equal(await finder.locator(".code").count(), 0);
  await finder.getByRole("textbox", { name: "Enter the owner’s pickup code" }).fill(code);
  const pickupStarted = performance.now();
  await finder.getByRole("button", { name: "Confirm pickup" }).tap();
  await finder.getByText("Pickup completed. The code has expired.").waitFor();
  await owner.getByText("Pickup completed. The code has expired.").waitFor({ timeout: 8000 });
  console.log("Two independent browser contexts verified ownership, transferred a code and observed one completed return.");
  console.log({ finderWaitMs: finderWait, ownerWaitMs: Math.round(performance.now() - pickupStarted) });
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
