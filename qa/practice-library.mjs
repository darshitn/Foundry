import { once } from "node:events";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";

const server = application({store:localStore()});
server.listen(0,"127.0.0.1");
await once(server,"listening");
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({channel: process.platform === "win32" ? "msedge" : "chromium",executablePath:process.env.BROWSER_PATH});
import { fieldCases } from "../public/practice-index.js";
const ids = ["calculator","bottle","keys","earbuds","textbook", ...Object.keys(fieldCases)];
const extraServers = [];
const errors = [];
let scans = 0;
try {
  const page = await browser.newPage({viewport:{width:390,height:844},reducedMotion:"reduce",hasTouch:true});
  page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript({path:createRequire(import.meta.url).resolve("axe-core/axe.min.js")});
  async function audit(label) {
    const failures = await page.evaluate(async()=> (await window.axe.run(document,{
      runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21aa","wcag22aa"]}
    })).violations.map(v=>[v.id,v.nodes.map(n=>n.target)]));
    assert.deepEqual(failures,[],label);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),label + " overflow");
    scans++;
  }
  let releaseDesk;
  let deskPending = false;
  const coldDesk = new Promise(resolve => { releaseDesk = resolve; });
  await page.route("**/api/desk", async route => {
    deskPending = true;
    await coldDesk;
    await route.continue();
  }, {times:1});
  const casePhotos = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/cases/")) casePhotos.push(request.url());
  });
  await page.goto(origin + "/#desk");
  const entry = page.getByRole("link", {name:"Start demo",exact:true});
  try {
    await entry.waitFor({timeout:5000});
    assert.ok(deskPending, "The calculator entry appears before the desk API responds");
  } finally { releaseDesk(); }
  assert.ok(await entry.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
  await audit("homepage entry");
  assert.ok(casePhotos.length > 0);
  assert.ok(casePhotos.every(url => !/(?:bottle|keys|earbuds|textbook|dent)-640\.jpg$/.test(url)));
  await page.route("**/api/practice/calculator", route =>
    route.fulfill({status:503,json:{error:"Temporarily unavailable"}}), {times:1});
  await page.locator('#desk-cases a[href="#lab/calculator"]').click();
  const retry = page.getByRole("button",{name:"Try again"});
  await retry.waitFor();
  assert.ok(await page.locator("#load-title").evaluate(el=>el===document.activeElement));
  await audit("failed case load");
  await retry.click();
  const calculatorHeading = page.getByRole("heading",{name:"The chipped calculator",level:1});
  await calculatorHeading.waitFor();
  assert.ok(await calculatorHeading.evaluate(el=>el===document.activeElement));
  await page.getByRole("button",{name:"This could be mine"}).click();
  assert.ok(await page.locator('.guided-claim input[name="answer"]').evaluate(el=>el===document.activeElement));
  const accessibility = await page.context().newCDPSession(page);
  const { nodes } = await accessibility.send("Accessibility.getFullAXTree");
  const answerField = nodes.find(node =>
    node.role?.value === "textbox" && node.name?.value === "What private marking or inscription is on it?");
  assert.equal(answerField?.description?.value, "orbit seven");
  await accessibility.detach();
  await page.locator(".back-library").click();
  await page.locator(".library-entry").first().waitFor();
  assert.equal(await page.locator(".library-entry").count(),19);
  await audit("gallery");
  const search = page.getByRole("searchbox",{name:"Search practice cases"});
  await search.fill("library sketch");
  assert.equal(await page.locator(".library-entry:visible").count(),1);
  await page.getByLabel("Practice focus").selectOption("Confirming pickup");
  await page.getByRole("button",{name:"Clear filters"}).press("Enter");
  assert.equal(await page.locator(".library-entry:visible").count(),19);
  assert.ok(await search.evaluate(el => el === document.activeElement));
  let caseOrigin = origin;
  for (const [index, id] of ids.entries()) {
    // Each group gets a fresh desk; the human-facing rate limits stay active.
    if (index >= 5 && (index - 5) % 5 === 0) {
      const group = application({store:localStore()});
      group.listen(0, "127.0.0.1");
      await once(group, "listening");
      extraServers.push(group);
      caseOrigin = "http://127.0.0.1:" + group.address().port;
      await page.goto(caseOrigin + "/#lab");
    }
    await page.locator('.library-entry[href="#lab/'+id+'"]').click();
    await page.locator(".item-bench").waitFor();
    await audit(id);
    const advance = page.locator('[data-trial-action="advance"]');
    if(await advance.count()) {
      await advance.click();
      await page.locator(".trial-hint").waitFor();
      const expectedHeading = {
        bottle: "What the photo changed",
        keys: "New match after the finder filed",
        textbook: "You’re the owner",
      }[id];
      if (expectedHeading) assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), expectedHeading);
      await audit(id + " after second filing");
    }
    if (id === "calculator") assert.ok(await page.locator(".guided-claim").isVisible(), "Returning to the case resumes the claim");
    if (!(await page.locator(".trial-hint").evaluate(el=>el.open))) await page.locator(".trial-hint summary").click();
    const answer = await page.locator(".trial-hint p").innerText();
    await page.locator('.item-bench input[name="answer"]').fill(answer);
    await page.getByRole("button",{name:"Verify claim"}).click();
    let code = await page.locator(".code").innerText();
    if (id === "timer") {
      await page.getByRole("button",{name:"Advance practice clock by 31 minutes"}).click();
      await page.getByRole("heading",{name:"Code expired"}).waitFor();
      await page.getByRole("button",{name:"Get a fresh pickup code"}).click();
      const renewed = await page.locator(".code").innerText();
      assert.notEqual(renewed,code);
      code = renewed;
    }
    await page.getByRole("heading",{name:"Ready for pickup"}).waitFor();
    assert.equal(await page.getByRole("button",{name:"Confirm pickup"}).count(),0);
    if (id === "calculator") await audit("verified pickup");
    await page.getByRole("button",{name:"Show code and switch to finder"}).click();
    const finderCode = page.locator('.guided-claim input[name="code"]');
    await page.getByRole("heading",{name:"You’re the finder"}).waitFor();
    assert.equal(await finderCode.inputValue(),code);
    assert.ok(await finderCode.evaluate(el=>el===document.activeElement));
    await page.getByRole("button",{name:"Confirm pickup"}).click();
    await page.getByText("Pickup completed. The code has expired.").waitFor();
    if (id === "calculator") {
      await page.getByRole("link",{name:/Try the bottle/}).click();
      await page.getByRole("button",{name:/Apply reviewed dent/}).waitFor();
    }
    await page.goto(caseOrigin + "/#lab/" + id);
    await page.reload();
    await page.getByText("Pickup completed. The code has expired.").waitFor();
    if (id === "textbook") {
      await page.locator("#spent-code").fill(code);
      await page.getByRole("button",{name:"Try pickup again"}).click();
      await page.getByRole("status").filter({hasText:/already completed/}).waitFor();
    }
    await page.locator(".back-library").click();
  }
  await page.goto(origin + "/#lab");
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({forcedColors:"active"});
  await audit("desktop high contrast gallery");
  await page.locator('.library-entry[href="#lab/textbook"]').click();
  await page.locator("#spent-code").waitFor();
  await audit("high contrast recovered case");
  await page.emulateMedia({forcedColors:"none"});
  for (const [width, fontScale] of [[320,100],[390,200],[768,200]]) {
    await page.setViewportSize({width,height:844});
    for (const [route, selector] of [
      ["desk","#desk-cases .library-entry"],
      ["lab/calculator",".guided-claim"],
      ["lab/bottle",".evidence-change"],
      ["lab/backpacks",".exhibit"],
    ]) {
      await page.goto(origin + "/#" + route);
      await page.locator(selector).first().waitFor();
      await page.evaluate(scale => { document.documentElement.style.fontSize = scale + "%"; }, fontScale);
      const label = route + " at " + width + "px and " + fontScale + "% text";
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label);
    }
  }
  assert.deepEqual(errors,[]);
  console.log("All 17 individual cases recovered and survived refresh; spent code rejected;",scans,"accessibility scans passed.");
} finally { await browser.close(); await Promise.all([server, ...extraServers].map(s => new Promise(resolve=>s.close(resolve)))); }
