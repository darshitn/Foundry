import assert from "node:assert/strict";
import { once } from "node:events";
import { createRequire } from "node:module";
import { launchBrowser } from "./launch-browser.mjs";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";

const server = application({store:localStore()}).listen(0,"127.0.0.1");
await once(server,"listening");
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await launchBrowser();
try {
  const [owner, finder, visitor] = await Promise.all([1440,390,320].map(async width => {
    const page = await browser.newPage({viewport:{width,height:880}});
    page.setDefaultTimeout(8000);
    await page.addInitScript({path:createRequire(import.meta.url).resolve("axe-core/axe.min.js")});
    await page.goto(origin);
    await page.getByRole("heading",{name:"Sample activity"}).waitFor();
    return page;
  }));
  async function inspect(page, name) {
    const board = page.locator("#activity-board");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const violations = await page.evaluate(async () => (await window.axe.run()).violations.map(v => [v.id,v.nodes[0].target]));
    assert.deepEqual(violations,[],name);
    if (process.env.ACTIVITY_CAPTURE) await board.screenshot({path:"docs/judge-desk/activity-"+name+".png"});
  }
  await inspect(owner,"empty");
  await inspect(finder,"phone");
  await owner.getByRole("button",{name:"I lost something"}).click();
  assert.equal(await owner.locator("#report-form input:checked").inputValue(),"lost");
  await owner.keyboard.press("Escape");
  const api = async (page,path,data) => {
    const response = await page.request.fetch(origin+"/api/"+path,{method:data?"POST":"GET",data});
    assert.ok(response.ok(),path+" "+response.status());
    return response.json();
  };
  const item = {title:"Private satchel",description:"Waxed canvas flap",category:"Bag",place:"Library",when:new Date().toISOString()};
  await api(owner,"reports",{...item,kind:"lost"});
  await api(finder,"reports",{...item,kind:"found",question:"contents",answer:"amber sketchbook"});
  const refresh = page => page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await refresh(owner);
  await owner.getByRole("heading",{name:"Your reports"}).waitFor();
  await owner.waitForFunction(()=>document.getElementById("personal-count").textContent==="1");
  assert.deepEqual(await owner.locator("#stats dd").allTextContents(),["2","1","0"]);
  await inspect(owner,"matched");
  const [candidate] = (await api(owner,"desk")).matches;
  const path = "matches/"+candidate.id;
  await api(owner,path+"/verify",{answer:"amber sketchbook"});
  const [verified] = (await api(owner,"desk")).matches;
  await api(finder,path+"/redeem",{code:verified.code});
  for (const page of [owner,finder,visitor]) {
    await refresh(page);
    await page.locator(".event-returned").waitFor();
    assert.deepEqual(await page.locator("#stats dd").allTextContents(),["0","0","1"]);
    if (page !== visitor) assert.equal(await page.locator("#recent .return-path li").count(),3);
  }
  const publicFeed = await api(visitor,"activity");
  assert.deepEqual(Object.keys(publicFeed.recent[0]).sort(),["category","event","hour"]);
  assert.equal(await visitor.locator("#recent .row").count(),0);
  await inspect(visitor,"visitor");
  await inspect(finder,"phone-return");
  await inspect(owner,"return");
  console.log("Six activity scans passed. Sample, match, single return and third-visitor isolation verified.");
} finally {
  await browser.close();
  server.close();
}
