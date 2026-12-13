import { launchBrowser } from "./launch-browser.mjs";
import { createRequire } from "node:module";
import { once } from "node:events";
import assert from "node:assert/strict";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";

const server = application({store:localStore()}).listen(0,"127.0.0.1");
await once(server,"listening");
const origin = "http://127.0.0.1:"+server.address().port;
const browser = await launchBrowser();
try {
  async function open(width) {
    const page=await browser.newPage({viewport:{width,height:844}});
    page.setDefaultTimeout(6000);
    await page.addInitScript({path:createRequire(import.meta.url).resolve("axe-core/axe.min.js")});
    await page.goto(origin+"/#reports");
    await page.locator(".access-open").waitFor();
    return page;
  }
  async function check(page) {
    assert.deepEqual(await page.evaluate(async()=> (await axe.run()).violations.map(v=>[v.id,v.nodes[0].target])),[]);
    assert.ok(await page.locator("#access-dialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  const first=await open(390);
  const response=await first.request.post(origin+"/api/reports",{data:{
    title:"Blue journal",description:"Striped binding",category:"Book",place:"Library",kind:"lost",when:new Date().toISOString()
  }});
  assert.equal(response.status(),201);
  await first.reload();
  await first.locator(".access-open").press("Enter");
  await first.locator("#make-key").press("Enter");
  await first.locator("#issued-key").waitFor();
  await check(first);
  const key=await first.locator("#key-value").inputValue();
  await first.keyboard.press("Escape");
  await first.waitForFunction(()=>document.getElementById("key-value").value==="");
  const second=await open(320);
  await second.locator(".access-open").click();
  await check(second);
  await second.locator("#restore-access input").fill(key);
  await second.locator("#restore-access button").click();
  await second.getByRole("heading",{name:"Blue journal"}).waitFor();
  await first.reload();
  await first.getByText("No reports yet").waitFor();
  await first.locator(".access-open").click();
  await first.locator("#restore-access input").fill(key);
  await first.locator("#restore-access button").click();
  await first.getByText(/already used/).waitFor();
  console.log("Recovery key created, restored once, old browser revoked, replay rejected. Two accessibility scans passed.");
} finally { await browser.close();server.close(); }
