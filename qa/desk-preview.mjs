import { launchBrowser } from "./launch-browser.mjs";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";
import { once } from "node:events";
import assert from "node:assert/strict";
const server = application({store:localStore()}).listen(0,"127.0.0.1");
await once(server,"listening");
const browser=await launchBrowser();
try {
  for (const width of [1440,390,320,768]) {
    const page=await browser.newPage({viewport:{width,height:844},deviceScaleFactor:width===1440?.65:1,hasTouch:width<500});
    page.setDefaultTimeout(5000);
    await page.goto("http://127.0.0.1:"+server.address().port);
    await page.getByText("Sample activity").waitFor();
    const bag=page.locator("[data-preview=B]");
    if (width<500) await bag.tap(); else await bag.press("Enter");
    await page.locator('[data-preview=B][aria-pressed=true]').waitFor();
    assert.equal(await bag.getAttribute("aria-pressed"),"true");
    await page.waitForTimeout(300);
    if (process.env.DESK_CAPTURE) await page.screenshot({path:"docs/judge-desk/inspection-"+width+".png"});
    for (const [key,count] of [["file",3],["proof",7],["pickup",3],["all",9]]) {
      await page.locator("[data-filter="+key+"]").press("Enter");
      assert.equal(await page.locator(".library-entry:visible").count(),count);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.close();
    console.log(width,"bag inspection and all case filters passed");
  }
} finally {await browser.close();server.close()}
