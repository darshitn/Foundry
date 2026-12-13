// One consenting participant per run. Record task milestones only.
import { once } from "node:events";
import { launchBrowser } from "./launch-browser.mjs";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";
import assert from "node:assert/strict";
const smoke = process.argv.includes("--smoke");
const browser = await launchBrowser({headless:smoke});
const server = application({store:localStore()});
server.listen(0,"127.0.0.1");
await once(server,"listening");
try {
  const page = await browser.newPage();
  const times = {};
  let start;
  await page.exposeFunction("recordStage", stage => {
    if (start && ["opened","verified","returned","held","guided"].includes(stage))
      times[stage] ??= Math.round(performance.now()-start);
  });
  await page.addInitScript(() => {
    const seen = new Set();
    const selectors = {opened:".challenge", verified:".verdict-pair [data-state=verified]",
      returned:".verdict-pair [data-state=recovered]", held:".trial-comparison",guided:".tour"};
    new MutationObserver(() => {
      for (const [key,selector] of Object.entries(selectors)) {
        if (seen.has(key) || !document.querySelector(selector)) continue;
        seen.add(key);
        void window.recordStage(key);
      }
    }).observe(document,{childList:true,subtree:true});
  });
  await page.goto("http://127.0.0.1:"+server.address().port);
  await page.locator(".challenge-entry").waitFor();
  start = performance.now();
  if (smoke) {
    await page.locator(".challenge-entry").click();
    const notebook = page.getByText("Violet notebook",{exact:true});
    await notebook.click();
    await page.getByText("Confirm pickup",{exact:true}).click();
    await page.getByText("Replay with identical clues").click();
    await notebook.click();
    await page.locator(".trial-comparison").waitFor();
    assert.deepEqual(Object.keys(times),["opened","verified","returned","held"]);
  } else {
    console.log("Close the participant tab to finish. The observation ends after 90 seconds.");
    await page.waitForEvent("close",{timeout:90000}).catch(error=>{
      if(error.name!=="TimeoutError") throw error;
    });
  }
  console.log({run:smoke?"automation only":"observed session",milliseconds:times,
    bothWithinMinute:times.held<=60000});
} finally { await browser.close(); server.close(); }

