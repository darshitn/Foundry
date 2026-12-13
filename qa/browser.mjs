// Start a fresh, in-memory desk for each run. All uploads and claims stay local.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { launchBrowser } from "./launch-browser.mjs";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";
import { imageReader } from "../lib/vision.mjs";

const require = createRequire(import.meta.url);
const browser = await launchBrowser();
const server = application({ store: localStore() });
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const failures = [];
const findings = [];
let scans = 0;
async function visit(width = 1280, base = origin) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
  });
  await context.addInitScript({ path: require.resolve("axe-core/axe.min.js") });
  const page = await context.newPage();
  page.on("pageerror", (error) => failures.push(error.message));
  await page.clock.install();
  await page.goto(base);
  await page.getByText("Start your first report").waitFor();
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
async function openNotifiedMatch(page, title) {
  const link = page.getByRole("link", { name: "Open match for " + title, exact: true });
  await link.focus();
  await page.keyboard.press("Enter");
  const card = page.getByRole("article", { name: title, exact: true });
  await focusCheck(page, card.getByRole("heading", {level:2}), "Match notice must focus the named case");
  assert.equal(new URL(page.url()).hash, "#matches");
  assert.equal(await link.count(), 0);
}
async function poll(page, base = origin) {
  const response = page.waitForResponse(base + "/api/desk");
  // Allow one full polling tick beyond the thirty-second refresh threshold.
  await page.clock.fastForward(31000);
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
  await page.getByRole("button", { name: /^(New report|Report a lost item)$/ }).click();
  if (found) await page.getByRole("radio", { name: "I found an item" }).check();
  await page.getByLabel("Item name").fill(title);
  await page
    .getByLabel("Item description")
    .fill(description);
  if (found) {
    await page.getByLabel("Expected answer").fill(photo ? "violet notebook" : "hidden thimble");
  }
  if (photo) {
    assert.equal(await page.locator("#photo-review").isHidden(), true);
    const photoField = page.getByLabel(/Item photo/);
    await photoField.focus();
    await page.evaluate(() => {
      window.photoAnnouncements = [];
      const region = document.querySelector("#photo-status");
      new MutationObserver(() => window.photoAnnouncements.push(region.textContent))
        .observe(region, { childList: true, subtree: true, characterData: true });
    });
    await photoField.setInputFiles(
      fileURLToPath(new URL("../public/backpacks.jpg", import.meta.url)),
    );
    const expectedStatus = "Local color analysis only. Add missing visible details before filing.";
    await page.getByText(expectedStatus, { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.photoAnnouncements), [
      "Reading photo…",
      expectedStatus,
    ]);
    await focusCheck(page, photoField, "Photo completion must preserve keyboard focus");
    const detailsField = page.getByLabel("Visual details for matching");
    await page.keyboard.press("Tab");
    await focusCheck(page, detailsField, "Tab after photo upload must focus visual details");
    assert.equal(await detailsField.inputValue(), "black");
    await detailsField.fill("black, stitched");
  } else {
    assert.equal(await page.locator("#photo-review").isHidden(), true);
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
  await focusCheck(page, page.getByRole("heading", { name: title, exact: true }),
    "Filing a report must focus the saved item");
  await page.getByRole("status").filter({hasText: title + " filed."}).waitFor();
  assert.ok(await page.getByRole("link", {name: "Open match inbox", exact: true}).isVisible());
}
try {
  const owner = await visit(),
    finder = await visit(320);
  await audit(owner, "desktop desk");
  await audit(finder, "320px desk");
  for (const colorScheme of ["light", "dark"]) {
    await finder.emulateMedia({ forcedColors: "active", colorScheme });
    await audit(finder, "320px desk in " + colorScheme + " forced colors");
  }
  await finder.emulateMedia({ forcedColors: "none", colorScheme: "light" });
  await finder.locator('#desk-cases a[href="#lab/backpacks"]').click();
  await finder.getByText("Compare the original photograph").click();
  const firstBag = finder.getByRole("radio", { name: "Inspect bag A" });
  const secondBag = finder.getByRole("radio", { name: "Inspect bag B" });
  await firstBag.focus();
  await firstBag.press("ArrowRight");
  assert.equal(await secondBag.isChecked(), true);
  await focusCheck(finder, secondBag, "Arrow navigation must retain focus on the inspected bag");
  await finder.getByText("Bag B · Left", { exact: true }).waitFor();
  assert.equal(await finder.getByText("Bag A · Right", { exact: true }).isVisible(), false);
  await audit(finder, "second bag selected by keyboard");
  await finder.locator('[data-nav="desk"]').click();
  await owner.keyboard.press("Tab");
  await focusCheck(
    owner,
    owner.getByText("Skip to workspace"),
    "First tab must reach skip link",
  );
  await owner.keyboard.press("Enter");
  await focusCheck(owner, owner.locator("main"), "Skip link must focus main");
  const newReport = owner.getByRole("button", { name: "Report a lost item" });
  await newReport.focus();
  await owner.keyboard.press("Enter");
  await focusCheck(owner, owner.locator("#report-title"), "New report must open at its heading");
  const titleInput = owner.getByLabel("Item name", { exact: true });
  await owner.getByRole("button", { name: "File report" }).press("Enter");
  await focusCheck(owner, titleInput, "Invalid submission must focus the first missing field");
  assert.equal(await titleInput.getAttribute("aria-invalid"), "true");
  const cdp = await owner.context().newCDPSession(owner);
  const { root } = await cdp.send("DOM.getDocument");
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: 'input[name="title"]' });
  const { nodes } = await cdp.send("Accessibility.getPartialAXTree", { nodeId });
  assert.equal(nodes[0].name.value, "Item name");
  assert.equal(nodes[0].description.value, await titleInput.evaluate(el => el.validationMessage));
  await cdp.detach();
  await audit(owner, "report with persistent field errors");
  await titleInput.fill("Canvas satchel");
  assert.equal(await titleInput.getAttribute("aria-invalid"), null);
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
  await openNotifiedMatch(owner, firstTitle);
  await owner.getByText("Possible lead", { exact: true }).waitFor();
  const card = owner.getByRole("article", { name: firstTitle, exact: true });
  await card.getByText("Matching reviewed photo details: stitched", { exact: true }).waitFor();
  await card.getByText(/answer the finder’s private question/).waitFor();
  const draft = card.getByRole("textbox");
  await draft.fill("private draft");
  const secondTitle = "Canvas suitcase";
  await fileReport(finder, true, secondTitle, "Brass wheels and stitched seams", false);
  await poll(owner);
  await owner.getByRole("status").filter({ hasText: secondTitle }).waitFor();
  await owner.getByRole("link", { name: "Match inbox, 2 potential matches", exact: true }).waitFor();
  assert.equal(await draft.inputValue(), "private draft");
  await focusCheck(owner, draft, "New arrival must preserve draft focus");
  await openNotifiedMatch(owner, secondTitle);
  assert.equal(await draft.inputValue(), "private draft", "Opening another case must retain the existing draft");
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
  assert.equal(
    await owner
      .getByRole("article", { name: secondTitle })
      .getByText(/Matching reviewed photo details/)
      .count(),
    0,
  );
  await audit(owner, "rejected claim");
  await card.getByRole("textbox").fill("violet notebook");
  await card.getByRole("textbox").press("Enter");
  await owner.locator(".code").waitFor();
  await card.getByText(/Show your pickup code to the finder/).waitFor();
  // Isolate the browser clipboard contract from the developer's system clipboard.
  await owner.evaluate(() => Object.defineProperty(navigator, "clipboard", {
    configurable: true, value: { async writeText(text) { window.copiedCode = text; } },
  }));
  await owner.getByRole("button", { name: "Copy pickup code" }).press("Enter");
  await owner.getByText("Pickup code copied.", { exact: true }).waitFor();
  assert.equal(await owner.evaluate(() => window.copiedCode), await owner.locator(".code").innerText());
  await owner.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await owner.getByRole("button", { name: "Copy pickup code" }).press("Enter");
  await owner.getByText(/Pickup code selected/).waitFor();
  assert.equal(await owner.evaluate(() => getSelection().toString()), await owner.locator(".code").innerText());
  await audit(owner, "verified owner");
  await poll(finder);
  await finder.getByRole("status").filter({ hasText: "Ready for pickup: " + firstTitle }).waitFor();
  await openNotifiedMatch(finder, firstTitle);
  await finder.getByText(/Ask the owner for their code/).waitFor();
  assert.equal(await finder.locator(".code").count(),0);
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
  await finder.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  const inspector = await finder.context().newCDPSession(finder);
  await inspector.send("DOM.enable");
  await inspector.send("CSS.enable");
  const { frameTree } = await inspector.send("Page.getFrameTree");
  const { styleSheetId } = await inspector.send("CSS.createStyleSheet", { frameId: frameTree.frame.id });
  await inspector.send("CSS.setStyleSheetText", { styleSheetId, text:
    "* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }" });
  assert.ok(await finder.evaluate(() => parseFloat(getComputedStyle(document.body).letterSpacing) > 0));
  await audit(finder, "320px recovered handoff with forced colors and enlarged text spacing");
  await inspector.send("CSS.setStyleSheetText", { styleSheetId, text: "" });
  await inspector.detach();
  await finder.emulateMedia({ forcedColors: "none", reducedMotion: "no-preference" });
  await poll(owner);
  await owner.getByRole("status").filter({ hasText: "Pickup confirmed: " + firstTitle }).waitFor();
  await openNotifiedMatch(owner, firstTitle);
  await card.getByText("Pickup completed. The code has expired.").waitFor();
  await open(owner, "Practice cases");
  await owner.locator('a[href="#lab/backpacks"]').click();
  await owner.getByText("Black canvas backpack B").waitFor();
  await audit(owner, "two candidate practice case");
  const stage = owner.locator('.journey [aria-current="step"]');
  assert.match(await stage.innerText(), /Verify ownership/);
  await owner
    .getByRole("button", { name: "Replay with identical clues" })
    .click();
  await owner.getByText(/Identical-clue trial/).waitFor();
  const answer = owner
    .getByRole("article")
    .filter({ hasText: "Black canvas backpack A" })
    .getByRole("textbox");
  await answer.fill("violet notebook");
  await answer.press("Enter");
  await owner.getByText(/both claims are held/i).waitFor();
  await owner
    .getByText(/No pickup code was issued/)
    .first()
    .waitFor();
  await audit(owner, "ambiguous claims");
  assert.deepEqual(await owner.locator(".dispositions dd").allTextContents(), ["review", "review"]);
  assert.match(await stage.innerText(), /Desk review/);
  const mockServer = application({
    store: localStore(),
    analyze: imageReader({
      apiKey: "test-only",
      request: async () =>
        Response.json({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      attributes: ["black", "canvas", "zipper"],
                    }),
                  },
                ],
              },
            },
          ],
        }),
    }),
  });
  mockServer.listen(0, "127.0.0.1");
  await once(mockServer, "listening");
  const mockOrigin = "http://127.0.0.1:" + mockServer.address().port;
  try {
    const mockOwner = await visit(1280, mockOrigin),
      mockFinder = await visit(320, mockOrigin);
    await fileReport(
      mockOwner,
      false,
      "Campus daypack",
      "Black canvas pack with stitched pocket",
    );
    await mockFinder.getByRole("button", { name: /^(New report|Report a lost item)$/ }).click();
    await mockFinder.getByRole("radio", { name: "I found an item" }).check();
    await mockFinder.getByLabel("Item name").fill("Dark carrier");
    await mockFinder.getByLabel("Item description").fill("Black canvas pack");
    await mockFinder.getByLabel("Expected answer").fill("amber notebook");
    const mockPhotoField = mockFinder.getByLabel(/Item photo/);
    await mockPhotoField.focus();
    await mockFinder.evaluate(() => {
      window.photoAnnouncements = [];
      const region = document.querySelector("#photo-status");
      new MutationObserver(() =>
        window.photoAnnouncements.push(region.textContent),
      ).observe(region, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    });
    await mockPhotoField.setInputFiles(
      fileURLToPath(new URL("../public/backpacks.jpg", import.meta.url)),
    );
    const geminiMessage =
      "Gemini image analysis. Gemini suggested these visible details. Edit them before filing.";
    await mockFinder.getByText(geminiMessage, { exact: true }).waitFor();
    assert.deepEqual(
      await mockFinder.evaluate(() => window.photoAnnouncements),
      ["Reading photo…", geminiMessage],
    );
    await focusCheck(
      mockFinder,
      mockPhotoField,
      "Gemini photo completion must preserve keyboard focus",
    );
    const mockDetailsField = mockFinder.getByLabel(
      "Visual details for matching",
    );
    await mockFinder.keyboard.press("Tab");
    await focusCheck(
      mockFinder,
      mockDetailsField,
      "Tab after Gemini photo must reach visual details field",
    );
    assert.equal(
      await mockDetailsField.inputValue(),
      "black, canvas, zipper",
    );
    const describedByText = await mockDetailsField.evaluate(
      (el) =>
        document.getElementById(el.getAttribute("aria-describedby"))?.textContent,
    );
    assert.equal(describedByText, geminiMessage);
    await mockDetailsField.fill("black, canvas, stitched");
    await audit(mockFinder, "320px mocked Gemini photo review");
    await mockFinder.getByRole("button", { name: "File report" }).press("Enter");
    await mockFinder
      .getByRole("heading", { name: "My reports", exact: true })
      .waitFor();
    await mockFinder.getByText(/Gemini image analysis/).waitFor();
    await mockFinder
      .getByText("Visual details: black, canvas, stitched", { exact: true })
      .waitFor();
    await poll(mockOwner, mockOrigin);
    await open(mockOwner, "Match inbox, 1 potential match");
    const mockCard = mockOwner.getByRole("article", {
      name: "Dark carrier",
      exact: true,
    });
    await mockCard
      .getByText("Matching reviewed photo details: stitched", { exact: true })
      .waitFor();
    await audit(mockOwner, "mocked Gemini match card");
  } finally {
    await new Promise((resolve) => mockServer.close(resolve));
  }
  const retryingStudent = await visit(390);
  await retryingStudent.getByRole("button", {name:"Report a lost item"}).click();
  await retryingStudent.getByLabel("Item name", {exact:true}).fill("Striped pencil pouch");
  await retryingStudent.getByLabel("Item description", {exact:true}).fill("Green stripes and a triangular zipper pull.");
  let savedRequest;
  await retryingStudent.route("**/api/reports", async route => {
    savedRequest = route.request().postDataJSON().requestId;
    const response = await route.fetch();
    assert.equal(response.status(),201);
    await route.fulfill({status:503,json:{error:"Simulated lost response after commit"}});
  }, {times:1});
  await retryingStudent.getByRole("button",{name:"File report"}).click();
  await retryingStudent.getByText(/Couldn’t confirm that your report was saved/).waitFor();
  assert.equal(await retryingStudent.getByLabel("Item name",{exact:true}).inputValue(),"Striped pencil pouch");
  await audit(retryingStudent, "report retry with preserved draft");
  const retryTitle = retryingStudent.getByLabel("Item name", {exact:true});
  await retryTitle.fill("Green pencil pouch");
  await retryingStudent.getByRole("button",{name:"File report"}).click();
  await retryingStudent.getByText(/An earlier version was already filed/).waitFor();
  assert.equal(await retryTitle.inputValue(), "Green pencil pouch");
  await retryTitle.fill("Striped pencil pouch");
  const retried = retryingStudent.waitForRequest(request => request.url().endsWith("/api/reports"));
  await retryingStudent.getByRole("button",{name:"File report"}).click();
  assert.equal((await retried).postDataJSON().requestId,savedRequest);
  await retryingStudent.getByRole("article",{name:"Striped pencil pouch",exact:true}).waitFor();
  assert.equal(await retryingStudent.getByRole("article",{name:"Striped pencil pouch",exact:true}).count(),1);
  const guided = await visit(320);
  await guided.locator(".challenge-entry").press("Enter");
  const challenge = guided.locator(".challenge");
  await challenge.getByRole("button", {name:"Front zipper"}).press("Enter");
  await challenge.getByText(/didn’t verify ownership/).waitFor();
  await challenge.getByRole("button",{name:"Violet notebook"}).press("Enter");
  await challenge.getByText("Release Bag A").waitFor();
  await audit(guided, "challenge pickup");
  await challenge.getByRole("button",{name:"Confirm pickup"}).press("Enter");
  await challenge.getByText("Bag A returned").waitFor();
  await challenge.getByRole("button",{name:"Replay with identical clues"}).press("Enter");
  await challenge.getByText(/Does the same clue/).waitFor();
  await challenge.getByRole("button",{name:"Violet notebook"}).press("Enter");
  await challenge.getByText("Hold both bags").waitFor();
  assert.equal(await challenge.locator(".code").count(),0);
  await challenge.getByText("Same answer, two decisions").waitFor();
  await audit(guided, "challenge review");
  await guided.locator('[data-nav="desk"]').press("Enter");
  // The desk link stays in the DOM while navigation loads and moves focus.
  await guided.locator("#desk-view h1:focus").waitFor();
  await guided.emulateMedia({ reducedMotion: "reduce" });
  const entry = guided.locator("#start-demo");
  await entry.press("Enter");
  const tour = guided.locator(".tour");
  await tour.getByRole("link", { name: "Report a lost item" }).press("Enter");
  await audit(guided, "guided demo with reduced motion");
  await tour.getByRole("button", { name: "File lost report" }).press("Enter");
  await tour.getByRole("link", { name: "Report a found item" }).press("Enter");
  await tour.getByRole("button", { name: "File found report" }).press("Enter");
  await tour.getByRole("link", { name: "Open Match inbox" }).press("Enter");
  await tour.locator("input").fill("wrong answer");
  await tour.getByRole("button", {name:"Verify claim"}).press("Enter");
  await tour.getByText(/2 attempts left/).waitFor();
  await audit(guided, "guided wrong answer");
  await tour.locator("[data-tour-fill]").press("Enter");
  await tour.getByRole("button", {name:"Verify claim"}).press("Enter");
  await tour.locator(".code").waitFor();
  await audit(guided, "guided code");
  await tour.getByRole("link", {name:"Show code to the finder"}).press("Enter");
  await tour.locator("[data-tour-fill]").press("Enter");
  await tour.getByRole("button", {name:"Confirm pickup"}).press("Enter");
  await tour.getByText("Calculator returned").waitFor();
  await audit(guided, "guided return");
  await tour.getByRole("link", {name:"Exit demo"}).press("Enter");
  await guided.locator("#desk-view h1").waitFor();
  await focusCheck(guided, guided.locator("#desk-view h1"), "Closing the demo must focus the desk");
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
