// Start a fresh, in-memory desk for each run. All uploads and claims stay local.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";

const require = createRequire(import.meta.url);
const browser = await chromium.launch({
  executablePath: process.env.BROWSER_PATH,
  channel: process.env.BROWSER_PATH
    ? undefined
    : process.platform === "win32"
      ? "msedge"
      : "chromium",
});
const server = application({ store: localStore() });
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const failures = [];
const findings = [];
let scans = 0;
async function visit(width = 1280) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
  });
  await context.addInitScript({ path: require.resolve("axe-core/axe.min.js") });
  const page = await context.newPage();
  page.on("pageerror", (error) => failures.push(error.message));
  await page.clock.install();
  await page.goto(origin);
  await page.getByText("Your casebook is empty").waitFor();
  return page;
}
async function audit(page, name) {
  const issues = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: {
        type: "tag",
        values: [
          "wcag2a",
          "wcag2aa",
          "wcag21a",
          "wcag21aa",
          "wcag22aa",
          "best-practice",
        ],
      },
    });
    return result.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    }));
  });
  scans++;
  if (issues.length) findings.push({ screen: name, issues });
  if (
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  )
    failures.push(name + ": horizontal overflow");
}
async function focusCheck(page, locator, label) {
  if (!(await locator.evaluate((el) => document.activeElement === el)))
    failures.push(label);
}
async function open(page, name) {
  await page.getByRole("link", { name, exact: true }).click();
}
async function poll(page) {
  const response = page.waitForResponse(origin + "/api/desk");
  await page.clock.fastForward(30000);
  const completed = await response;
  await completed.finished();
  // Flush the page's response handler before examining live-region mutations.
  await page.evaluate(() => new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { channel.port1.close(); channel.port2.close(); resolve(); };
    channel.port2.postMessage(null);
  }));
  return completed.status();
}
async function fileReport(page, found, title = "Black canvas campus bag", description = "Canvas backpack with front zipper", photo = found) {
  await page.getByRole("button", { name: "New report" }).click();
  if (found) await page.getByRole("radio", { name: "I found an item" }).check();
  await page.getByLabel("Item name").fill(title);
  await page
    .getByLabel("Item description")
    .fill(description);
  if (found) {
    await page.getByLabel("Expected answer").fill(photo ? "violet notebook" : "hidden thimble");
  }
  if (photo) {
    await page
      .locator("input[type=file]")
      .setInputFiles(
        fileURLToPath(new URL("../public/backpacks.jpg", import.meta.url)),
      );
    await page.getByText(/Local color analysis\. Correct/).waitFor();
    await page.getByLabel("Visual details for matching").fill("black, stitched");
  }
  await audit(page, found ? "found report with photo" : "lost report");
  await page.getByRole("button", { name: "File report" }).press("Enter");
  await page
    .getByRole("heading", { name: "My reports", exact: true })
    .waitFor();
  await page
    .getByRole("article")
    .getByText(title, { exact: true })
    .waitFor();
  await focusCheck(page, page.getByRole("heading", { name: "My reports", exact: true }),
    "Filing a report must focus the reports heading");
}
try {
  const owner = await visit(),
    finder = await visit(320);
  await audit(owner, "desktop desk");
  await audit(finder, "320px desk");
  await owner.keyboard.press("Tab");
  await focusCheck(
    owner,
    owner.getByText("Skip to workspace"),
    "First tab must reach skip link",
  );
  await owner.keyboard.press("Enter");
  await focusCheck(owner, owner.locator("main"), "Skip link must focus main");
  const newReport = owner.getByRole("button", { name: "New report" });
  await newReport.focus();
  await owner.keyboard.press("Enter");
  for (let i = 0; i < 15; i++) {
    await owner.keyboard.press("Tab");
    if (
      !(await owner.evaluate(
        () =>
          document.activeElement === document.body ||
          !!document.activeElement.closest("dialog"),
      ))
    )
      failures.push("Tab escaped the modal into the workspace");
  }
  await owner.keyboard.press("Escape");
  await focusCheck(owner, newReport, "Escape must restore trigger focus");
  await fileReport(owner, false, "Black canvas campus bag", "Canvas backpack with stitched front zipper");
  await owner.bringToFront();
  await owner.evaluate(() => {
    window.announcements = [];
    const region = document.querySelector("#notice");
    new MutationObserver(() => window.announcements.push(region.textContent))
      .observe(region, { childList: true, subtree: true, characterData: true });
  });
  const messages = () => owner.evaluate(() => window.announcements.filter((m) => m.startsWith("New match")));
  const firstTitle = "Black canvas campus bag";
  await fileReport(finder, true, "Leather clutch", "Snap clasp", false);
  await poll(owner);
  assert.deepEqual(await messages(), []);
  await owner.getByRole("link", { name: "Match inbox", exact: true }).waitFor();
  await fileReport(finder, true);
  await poll(owner);
  await owner.getByRole("status").filter({ hasText: firstTitle }).waitFor();
  const firstAlert = "New match in your inbox: " + firstTitle + ".";
  assert.deepEqual(await messages(), [firstAlert]);
  assert.equal(new URL(owner.url()).hash, "#reports");
  assert.equal(await poll(owner), 304);
  assert.deepEqual(await messages(), [firstAlert]);
  await audit(owner, "populated reports");
  await open(owner, "Match inbox, 1 potential match");
  await owner.getByText("Possible lead", { exact: true }).waitFor();
  const card = owner.getByRole("article", { name: firstTitle, exact: true });
  await card.getByText("Matching photo detail: stitched", { exact: true }).waitFor();
  const draft = card.getByRole("textbox");
  await draft.fill("private draft");
  const secondTitle = "Canvas suitcase";
  await fileReport(finder, true, secondTitle, "Brass wheels", false);
  await poll(owner);
  await owner.getByRole("status").filter({ hasText: secondTitle }).waitFor();
  await owner.getByRole("link", { name: "Match inbox, 2 potential matches", exact: true }).waitFor();
  assert.equal(await draft.inputValue(), "private draft");
  await focusCheck(owner, draft, "New arrival must preserve draft focus");
  await card.getByRole("textbox").fill("wrong answer");
  await card.getByRole("textbox").press("Enter");
  await owner.getByText(/That detail did not verify/).waitFor();
  await owner.waitForFunction(
    () => !document.querySelector(".case button")?.disabled,
  );
  await focusCheck(
    owner,
    card.getByRole("textbox"),
    "Incorrect claim must return focus to its answer field",
  );
  await owner.getByRole("article", { name: secondTitle }).waitFor();
  await audit(owner, "rejected claim");
  await card.getByRole("textbox").fill("violet notebook");
  await card.getByRole("textbox").press("Enter");
  await owner.locator(".code").waitFor();
  await audit(owner, "verified owner");
  await poll(finder);
  await finder.getByRole("status").filter({ hasText: "Ready for pickup: " + firstTitle }).waitFor();
  await open(finder, "Match inbox");
  const pickup = finder.getByLabel("Enter the owner’s pickup code");
  await pickup.fill(await owner.locator(".code").innerText());
  await pickup.press("Enter");
  await finder.getByText("Pickup completed. The code has expired.").waitFor();
  await focusCheck(
    finder,
    finder.getByRole("heading", { name: "Black canvas campus bag" }),
    "Handoff must restore focus to the recovered case",
  );
  await audit(finder, "320px recovered handoff");
  await poll(owner);
  await owner.getByRole("status").filter({ hasText: "Pickup confirmed: " + firstTitle }).waitFor();
  await open(owner, "Practice case");
  await owner.getByText("Black canvas backpack B").waitFor();
  await audit(owner, "two candidate practice case");
  await owner
    .getByRole("button", { name: "Replay with identical clues" })
    .click();
  await owner.getByText(/both bags contain one/).waitFor();
  const answer = owner
    .getByRole("article")
    .filter({ hasText: "Black canvas backpack A" })
    .getByRole("textbox");
  await answer.fill("violet notebook");
  await answer.press("Enter");
  await owner.getByText(/both claims are held/i).waitFor();
  await owner
    .getByText(/Bring additional identifying evidence/)
    .first()
    .waitFor();
  await audit(owner, "ambiguous claims");
  console.log(JSON.stringify({ scans, findings, failures }, null, 2));
  assert.equal(
    findings.length + failures.length,
    0,
    "Review accessibility and workflow findings above",
  );
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
