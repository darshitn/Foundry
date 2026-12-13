import assert from "node:assert/strict";
import { launchBrowser } from "./launch-browser.mjs";
import { once } from "node:events";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";
const host = process.env.FOUNDRY_TEST_ORIGIN;
const server = host ? null : application({store:localStore()});
if (server) {
  server.listen(0, "127.0.0.1");
  await once(server,"listening");
}
const origin = host || "http://127.0.0.1:" + server.address().port;
const browser = await launchBrowser();
try {
  for (const width of [390,1440,320]) {
    const context = await browser.newContext({viewport:{width,height:844},hasTouch:width<500});
    context.setDefaultTimeout(8000);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{if(r.method()==="POST" && !r.url().includes("/api/practice/tour/")) errors.push(r.url());});
    const milestones = {intro:0,lost:10,report:20,finder:30,match:40,proof:50,verified:70,pickup:90,returned:100};
    async function progress(tab,completed) {
      await tab.locator(".tour header strong").waitFor();
      assert.equal(await tab.locator(".tour header strong").innerText(), "Guided demo · "+completed+"% complete");
      const meter = tab.getByRole("progressbar",{name:"Guided demo progress"});
      assert.equal(await meter.evaluate(el=>el.value),completed);
      const ends = [20,40,50,70,100];
      const labels = ["Lost","Found","Inbox","Proof","Pickup"];
      assert.equal(await tab.locator(".tour li.done").count(),ends.filter(end=>end<=completed).length);
      assert.deepEqual(await tab.locator(".tour li[aria-current=step]").allTextContents(),
        completed===100?[]:[labels[ends.findIndex(end=>completed<end)]]);
      // Read actual pixels in the center row, including empty and full endpoints.
      // The native progress fill animates for 160 ms. Check its final pixels here.
      // tour-frames.mjs independently checks continuity while the page is changing.
      if (await tab.evaluate(()=>matchMedia("(prefers-reduced-motion:no-preference)").matches))
        await tab.waitForTimeout(200);
      const image = await meter.screenshot({scale:"css"});
      const {width,filled,holes} = await tab.evaluate(async encoded=>{
        const bytes = Uint8Array.from(atob(encoded), c=>c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes],{type:"image/png"}));
        const {width,height} = bitmap;
        const ctx = new OffscreenCanvas(width,height).getContext("2d");
        ctx.drawImage(bitmap,0,0);
        bitmap.close();
        const pixels = ctx.getImageData(0,Math.floor(height/2),width,1).data;
        let filled=0,holes=0;
        for(let x=0;x<width;x++){
          const [r,g,b] = pixels.subarray(x*4,x*4+3);
          if(g-r>35 && g>b && g<160) {
            if(x>filled+1) holes++;
            filled=x+1;
          }
        }
        return {width,filled,holes};
      },image.toString("base64"));
      assert.equal(holes,0);
      assert.ok(Math.abs(filled-width*completed/100)<=1.5,
        completed+"% expected, painted "+filled+"/"+width+"px");
    }
    const snap = async (name, selector) => {
      await page.locator(selector).first().waitFor();
      await page.waitForTimeout(290);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+" "+width);
      if (name in milestones) await progress(page,milestones[name]);
      if (process.env.TOUR_CAPTURE) await page.screenshot({path:"docs/judge-desk/tour-"+width+"-"+name+".png"});
    };
    const activate = selector => width<500 ? page.locator(selector).tap() : page.locator(selector).click();
    await page.goto(origin);
    await snap("desk",".case-library");
    await activate("#start-demo");
    await snap("intro",'.tour a[href="#tour/lost"]');
    await activate('.tour a[href="#tour/lost"]');
    await snap("lost",'[data-tour-action="lost"]');
    assert.equal(await page.locator(".tour h1").innerText(),"Review your lost report");
    assert.equal(await page.locator(".tour-stamp").innerText(),"Draft ready");
    await page.reload();
    await progress(page,10);
    await activate('[data-tour-action="lost"]');
    await snap("report",'.tour a[href="#tour/found"]');
    await activate('.tour a[href="#tour/found"]');
    await snap("finder",'[data-tour-action="found"]');
    await activate('[data-tour-action="found"]');
    await snap("match",'.tour a[href="#tour/matches"]');
    await activate('[data-nav="matches"]');
    await snap("proof",'.tour input[name="answer"]');
    const other = await page.context().newPage();
    await other.goto(origin+"/#tour");
    await progress(other,50);
    await other.close();
    const answer = page.locator(".tour input");
    await answer.fill("a");
    await progress(page,50);
    await answer.fill("wrong answer");
    await progress(page,60);
    await answer.clear();
    await progress(page,50);
    await answer.fill("wrong answer");
    await activate('.tour form button');
    await page.locator(".tour [role=alert]").waitFor();
    await progress(page,50);
    await activate('[data-tour-fill]');
    await progress(page,60);
    await activate('.tour form button');
    await snap("verified",'.tour .code');
    const code = await page.locator(".tour .code").innerText();
    await page.reload();
    await progress(page,70);
    await activate('.tour a[href="#tour/pickup"]');
    await page.locator('.tour input[name=code]').waitFor();
    await progress(page,80);
    await page.locator('.tour input').fill("123");
    await progress(page,80);
    await activate('[data-tour-fill]');
    assert.equal(await page.locator(".tour input").inputValue(),code);
    await snap("pickup",'.tour input');
    await page.locator('.tour input').clear();
    await progress(page,80);
    await page.locator('.tour input').fill(code);
    await progress(page,90);
    await activate('.tour form button');
    await snap("returned",'.tour-receipt');
    await activate('[data-tour-action="reset"]');
    await page.locator('.tour a[href="#tour/lost"]').waitFor();
    await progress(page,0);
    await activate('.tour a[href="#desk"]');
    await page.getByText("Start your first report").waitFor();
    assert.deepEqual(errors,[]);
    console.log(width,"painted bar, stages, manual edits, filing, navigation, claim, reload, pickup, reset and isolation passed");
    await context.close();
  }
} finally {
  await browser.close();
  server?.close();
}
