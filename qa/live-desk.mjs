import { launchBrowser } from "./launch-browser.mjs";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const port = Number(process.argv[2]);
const label = process.argv.includes("--baseline")?"baseline":"live";
const browser=await launchBrowser();
const failures=[];
try {
for (const width of [1440,390,320]) {
  const p=await browser.newPage({viewport:{width,height:844},deviceScaleFactor:width===1440?.6:1,hasTouch:width<500,reducedMotion:width===320?"reduce":"no-preference"});
  await p.addInitScript({path:createRequire(import.meta.url).resolve("axe-core/axe.min.js")});
  p.setDefaultTimeout(8000);
  p.on("pageerror",e=>failures.push(e.message));
  p.on("response",r=>{if(r.status()>=400)failures.push([r.status(),new URL(r.url()).pathname])});
  const snap=async name=>{
    await p.waitForTimeout(360);
    await p.screenshot({path:"docs/judge-desk/"+label+"-"+name+width+".png"});
    const result=await p.evaluate(async()=>({wide:document.documentElement.scrollWidth>innerWidth,issues:(await axe.run()).violations.map(v=>[v.id,v.nodes[0].target])}));
    if(result.wide||result.issues.length) failures.push([width,name,result]);
  };
  for(const [hash,selector] of Object.entries({desk:".challenge-entry",tour:".tour-board",reports:".empty-route",matches:".empty-route",pair:".pair-stage, [data-room], #other-view h1",staff:"#staff-login","staff/practice":".staff-review",lab:".case-library"})){
    await p.goto("http://127.0.0.1:"+port+"/#"+hash);
    await p.locator(selector).first().waitFor();
    await snap(hash.replace("/","-"));
  }
  console.log(width,failures);
  await p.close();
}
assert.deepEqual(failures,[]);
} finally {await browser.close()}

