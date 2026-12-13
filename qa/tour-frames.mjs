import assert from "node:assert/strict";
import { launchBrowser } from "./launch-browser.mjs";
import {once} from "node:events";
import {application} from "../server.mjs";
import {localStore} from "../lib/store.mjs";

const port = Number(process.argv[2]);
const server = port ? null : application({store:localStore()}).listen(0,"127.0.0.1");
if(server) await once(server,"listening");
const browser = await launchBrowser();
try {
  for(const width of [390,1440,320]) {
    const p = await browser.newPage({viewport:{width,height:844}, hasTouch:width<500,
      reducedMotion:width===320?"reduce":"no-preference"});
    p.setDefaultTimeout(6000);
    await p.goto("http://127.0.0.1:"+(port||server.address().port)+"/#tour");
    await p.locator(".tour-meter").waitFor();
    await p.evaluate(()=>document.fonts.ready);
    // Leave the real API and data intact, but make a loading flash reproducible.
    await p.route("**/api/practice/tour**",async route=>{
      await new Promise(resolve=>setTimeout(resolve,180));
      await route.continue();
    });
    await p.evaluate(()=>{
      const meter=document.querySelector(".tour-meter");
      const photo=document.querySelector(".tour figure img");
      window.trace={frames:0,missing:0,missingTitle:0,replaced:0,photoGaps:0,values:[],positions:[]};
      function sample(){
        const t=window.trace;
        const m=document.querySelector(".tour-meter");
        t.frames++;
        const title=document.querySelector(".tour h1");
        if (!title?.offsetWidth || title.closest("[inert]")) t.missingTitle++;
        if(!m?.offsetWidth || !m.checkVisibility({opacityProperty:true,visibilityProperty:true})) t.missing++;
        else {
          if(m!==meter) t.replaced++;
          if(t.values.at(-1)!==m.value) t.values.push(m.value);
          const rect=m.getBoundingClientRect();
          const pos=[rect.x,rect.y+scrollY,rect.width].map(Math.round).join("/");
          if(t.positions.at(-1)!==pos)t.positions.push(pos);
        }
        if(!photo.isConnected || !photo.naturalWidth) t.photoGaps++;
        requestAnimationFrame(sample);
      }
      sample();
    });
    const actions=['a[href="#tour/lost"]','[data-tour-action=lost]','a[href="#tour/found"]',
      '[data-tour-action=found]','a[href="#tour/matches"]','[data-tour-fill]','form button',
      'a[href="#tour/pickup"]','[data-tour-fill]','form button','[data-tour-action=reset]'];
    for(const [i,selector] of actions.entries()){
      const action=p.locator(".tour "+selector);
      if(width<500) await action.tap(); else await action.press("Enter");
      if(i===0 && process.env.TOUR_FRAME_CAPTURE){
        await p.waitForTimeout(55);
        await p.screenshot({path:"docs/judge-desk/"+process.env.TOUR_FRAME_CAPTURE+"-"+width+".png"});
      }
      await p.waitForFunction(value=>document.querySelector(".tour-meter")?.value===value, (i+1)%11*10);
    }
    const t=await p.evaluate(()=>window.trace);
    console.log(width,t);
    assert.equal(t.missing,0);
    assert.equal(t.missingTitle,0);
    assert.equal(t.replaced,0);
    assert.equal(t.photoGaps,0);
    assert.equal(t.positions.length,1);
    assert.deepEqual(t.values,[0,10,20,30,40,50,60,70,80,90,100,0]);
    await p.close();
  }
}finally{await browser.close();server?.close()}

