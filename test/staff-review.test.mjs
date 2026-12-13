import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";
import { service } from "../lib/recovery.mjs";

test("staff decisions require a configured operator and record one in-person return", async t => {
  const store = localStore();
  const desk = service(store);
  const base = { title: "Canvas backpack", description: "Waxed canvas and buckle",
    category: "Bag", place: "Library", when: new Date().toISOString() };
  const found = { ...base, kind: "found", question: "contents", answer: "violet notebook" };
  await desk.report("finder-a", found);
  await desk.report("finder-b", found);
  await desk.report("owner", { ...base, kind: "lost" });
  const [first] = (await desk.dashboard("owner")).matches;
  await desk.verify("owner", first.id, found.answer);

  const key = randomBytes(32).toString("hex");
  const server = application({ store, staffKeys: JSON.stringify({ desk: key }) }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = "http://127.0.0.1:" + server.address().port;
  const cookie = (await fetch(root + "/api/desk")).headers.get("set-cookie").split(";")[0];
  const route = root + "/api/staff/reviews";
  const post = (url, data = {}, authorization) => fetch(url, {
    method: "POST", headers: { cookie, "content-type": "application/json",
      ...(authorization ? { authorization } : {}) }, body: JSON.stringify(data),
  });
  assert.equal((await post(route)).status, 401);
  assert.equal((await post(route + "/" + first.id, { decision: "returned" })).status, 401);
  const auth = "Bearer desk:" + key;
  const queue = await (await post(route, {}, auth)).json();
  assert.equal(queue.length, 2);
  assert.ok(queue.every(row => !row.code && !row.digest));
  assert.equal(new Set(queue.map(row => row.foundRef)).size, 2);
  assert.equal(new Set(queue.map(row => row.lostRef)).size, 1);
  const decisions = await Promise.all(queue.map(row => post(route + "/" + row.id, { decision: "returned" }, auth)));
  assert.deepEqual(decisions.map(res => res.status).sort(), [200, 409]);
  const states = (await desk.dashboard("owner")).matches;
  assert.deepEqual(states.map(match => match.state).sort(), ["closed", "recovered"]);
  assert.equal(states.find(match => match.state === "recovered").reviewDecision, "returned");
  assert.equal((await post(root + "/api/staff/history")).status,401);
  const history = await (await post(root + "/api/staff/history", {}, auth)).json();
  assert.equal(history[0].operator, "desk");
  assert.equal(history[0].decision, "returned");
  assert.ok(history[0].foundRef);
  const practice = root+"/api/staff/practice";
  const demo = await (await post(practice)).json();
  const bag = label => demo.reviews.find(r=>r.title.endsWith(label));
  assert.equal(demo.reviews.length,2);
  const answer = (matchId, decision) => post(practice,{ matchId, decision, runId:demo.runId });
  assert.equal((await answer(first.id,"returned")).status,404);
  assert.equal((await answer(bag("B").id,"dismissed")).status,200);
  const after = await (await answer(bag("A").id,"returned")).json();
  assert.equal(after.reviews.length,0);
  assert.deepEqual(after.history.map(e=>e.decision).sort(),["dismissed","returned"]);
  assert.equal((await (await post(root+"/api/staff/history",{},auth)).json()).length,1);
  const second = await fetch(root+"/api/desk");
  const another = await fetch(practice,{method:"POST",headers:{
    cookie:second.headers.get("set-cookie").split(";")[0],"content-type":"application/json"
  },body:"{}"});
  const otherDemo = await another.json();
  assert.equal(otherDemo.reviews.length,2);
  assert.equal(otherDemo.history.length,0);
  const restart = await (await post(practice,{reset:true})).json();
  assert.equal(restart.history.length,0);
  assert.ok(restart.runId !== demo.runId);
});

test("operators expire during a running shift and disabled credentials are refused",async()=>{
  const {staffAccess} = await import("../lib/staff-access.mjs");
  let now=Date.now();
  const key=randomBytes(32).toString("hex"), expires=new Date(now+60000).toISOString();
  const backup=randomBytes(32).toString("hex");
  const staff=staffAccess(JSON.stringify({desk:{key,expires},old:{key:backup,expires,disabled:true}}),()=>now);
  assert.equal(staff("Bearer desk:"+key),"desk");
  assert.throws(()=>staff("Bearer old:"+backup),{status:401});
  now+=60000;
  assert.throws(()=>staff("Bearer desk:"+key),{status:401});
  assert.throws(()=>staffAccess(JSON.stringify({a:key,b:key})),/distinct/);
  assert.throws(()=>staffAccess(JSON.stringify({desk:{key}})),/expiry/);
});
