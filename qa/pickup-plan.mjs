import {once} from "node:events";
import assert from "node:assert/strict";
import { launchBrowser } from "./launch-browser.mjs";
import {application} from "../server.mjs";
import {localStore} from "../lib/store.mjs";
import {createRequire} from "node:module";
const browser = await launchBrowser();
const server = application({store:localStore()});
server.listen(0,"127.0.0.1");
await once(server,"listening");
const origin = "http://127.0.0.1:"+server.address().port;
async function capture(page,name) {
  await page.waitForTimeout(350);
  await page.screenshot({path:"docs/judge-desk/"+name+".png",fullPage:!name.startsWith("report-")});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name);
  const issues = await page.evaluate(async()=> (await axe.run()).violations.map(v=>v.id));
  assert.deepEqual(issues,[],name);
}
async function file(found,width) {
  const p = await browser.newPage({viewport:{width,height:844},hasTouch:true});
  p.setDefaultTimeout(8000);
  await p.addInitScript({path:createRequire(import.meta.url).resolve("axe-core/axe.min.js")});
  await p.goto(origin);
  await p.locator('[data-nav="matches"]').tap();
  await p.locator(".empty-route").waitFor();
  await capture(p,"route-"+width);
  await p.locator('[data-nav="desk"]').tap();
  await p.locator('.intake-choices [data-report="'+(found?"found":"lost")+'"]').tap();
  await capture(p,"report-"+width);
  await p.getByLabel("Item name").fill("Black canvas backpack");
  await p.getByLabel("Item description").fill("Canvas with stitched heron");
  if(found) await p.getByLabel("Expected answer").fill("violet notebook");
  await p.getByRole("button",{name:"File report"}).tap();
  await p.locator(".report-ticket").waitFor();
  return p;
}
try {
  const owner = await file(false,390);
  const finder = await file(true,320);
  await owner.locator('[data-nav="matches"]').tap();
  await owner.locator('.case input[name=answer]').fill("violet notebook");
  await owner.locator('.case input[name=answer]').press("Enter");
  const time = new Date(Date.now()+3600000);
  await owner.locator('input[name=at]').fill(new Date(+time-time.getTimezoneOffset()*60000).toISOString().slice(0,16));
  await owner.getByText("Propose time",{exact:true}).tap();
  await owner.getByText("Waiting for agreement").waitFor();
  await finder.locator('[data-nav="matches"]').tap();
  await finder.getByText("Accept time").waitFor();
  await capture(finder,"proposal-320");
  await finder.getByText("Accept time").tap();
  await finder.getByText("Pickup agreed").waitFor();
  await owner.getByText("Pickup agreed").waitFor({timeout:16000});
  await owner.reload();
  await owner.getByText("Pickup agreed").waitFor();
  await capture(owner,"agreement-390");
  await finder.locator("input[name=code]").fill(await owner.locator(".code").innerText());
  await finder.getByText("Confirm pickup",{exact:true}).tap();
  await finder.locator(".return-path").waitFor();
  assert.equal(await finder.locator(".pickup-plan").count(),0);
  await owner.locator(".return-path").waitFor({timeout:16000});
  console.log("Two sessions, mobile forms, scheduling, reload and pickup passed. Six axe scans clean.");
} finally { await browser.close();server.close(); }

