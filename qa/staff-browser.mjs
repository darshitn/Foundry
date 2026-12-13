import {once} from "node:events";
import {randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import { launchBrowser } from "./launch-browser.mjs";
import {application} from "../server.mjs";
import {localStore} from "../lib/store.mjs";
import {service} from "../lib/recovery.mjs";
const store = localStore();
const desk = service(store);
const base = {title:"Canvas satchel", category:"Bag",description:"Brass buckle and blue strap",place:"Library",when:new Date().toISOString()};
for (const id of ["one","two"]) await desk.report(id,{...base,kind:"found",question:"contents",answer:"violet notebook"});
await desk.report("owner",{...base,kind:"lost"});
await desk.verify("owner",(await desk.dashboard("owner")).matches[0].id,"violet notebook");
const key=randomBytes(32).toString("hex");
const server=application({store,staffKeys:JSON.stringify({tester:key})}).listen(0,"127.0.0.1");
await once(server,"listening");
const browser=await launchBrowser();
try {
  const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  p.setDefaultTimeout(8000);
  const decide=async (card,value)=>{
    await card.locator("select").selectOption(value);
    await card.getByRole("button",{name:"Record decision"}).tap();
    await p.getByText(value==="returned"?"In-person return recorded":"Claim dismissed",{exact:true}).first().waitFor();
  };
  await p.goto("http://127.0.0.1:"+server.address().port+"/#staff");
  await p.getByText("Open practice desk").tap();
  await decide(p.locator(".staff-review").filter({hasText:"Library backpack B"}),"dismissed");
  await decide(p.locator(".staff-review").filter({hasText:"Library backpack A"}),"returned");
  await p.reload();
  await p.getByText("No claims are waiting for review.").waitFor();
  assert.equal(await p.locator(".staff-history li").count(),2);
  await p.getByText("Restart practice").tap();
  await p.locator(".staff-review").nth(1).waitFor();
  await p.locator(".back-library").tap();
  await p.getByLabel("Operator name").fill("tester");
  await p.getByLabel("Staff access key").fill(key);
  await p.getByRole("button",{name:"Sign in"}).tap();
  await p.locator(".staff-review").nth(1).waitFor();
  assert.equal(await p.locator(".staff-history li").count(),0);
  await decide(p.locator(".staff-review").first(),"returned");
  await p.getByText("Sign out",{exact:true}).tap();
  await p.locator("#staff-login").waitFor();
  assert.equal((await desk.reviewHistory()).length,1);
  console.log("Practice decisions, reload, reset, isolation, operator return and sign-out passed");
} finally {await browser.close();server.close()}

