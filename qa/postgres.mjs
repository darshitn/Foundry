import { retireInactive } from "../lib/retention.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
import { fork } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { postgresStore } from "../lib/postgres.mjs";
import { service } from "../lib/recovery.mjs";
import { application } from "../server.mjs";

const url = new URL(process.env.FOUNDRY_TEST_DATABASE_URL);
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname), "Use disposable loopback PostgreSQL.");
if (process.argv[2] === "entry") {
  const { default: handler } = await import("../api/index.mjs");
  const server = http.createServer(handler);
  server.listen(0,"127.0.0.1", () => process.send({ port:server.address().port }));
  process.on("message", () => server.close(() => process.exit(0)));
} else if (process.argv[2] === "worker") {
  let calls = 0;
  const store = postgresStore(url.href);
  const server = application({ store, secure: true, analyze: async (photo) => {
    if (!photo) return { status: "No photo", attributes: [] };
    process.send({ calls: ++calls });
    return { status: "Fixture analysis", attributes: ["canvas"] };
  } });
  server.listen(0, "127.0.0.1", () => process.send({ port: server.address().port }));
  process.on("message", () => server.close(async () => { await store.close(); process.disconnect(); }));
} else {
  const name = "foundry_qa_" + randomUUID().replaceAll("-", "");
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  await admin.query("CREATE DATABASE " + name);
  url.pathname = "/" + name;
  const db = new pg.Client({ connectionString: url.href });
  const workers = [];
  let calls = 0;
  async function start(mode = "worker") {
    const proc = fork(new URL(import.meta.url), [mode], {
      env: { ...process.env, FOUNDRY_TEST_DATABASE_URL: url.href, DATABASE_URL: url.href, GEMINI_API_KEY: "" },
    });
    workers.push(proc);
    const ready = once(proc, "message");
    proc.on("message", (message) => { if (message.calls) calls++; });
    const [{ port }] = await ready;
    return "http://127.0.0.1:" + port + "/api/";
  }
  async function stop() {
    await Promise.all(workers.splice(0).map(async (proc) => {
      const exit = once(proc, "exit");
      proc.send("stop");
      await exit;
    }));
  }
  try {
    await db.connect();
    await db.query(await readFile(new URL("../db/postgres.sql", import.meta.url), "utf8"));
    const [a,b] = await Promise.all([start(), start()]);
    async function visitor() {
      const res = await fetch(a + "desk");
      const set = res.headers.get("set-cookie");
      assert.match(set, /; Secure/);
      const cookie = set.split(";")[0];
      return (host, route, data, headers = {}) => fetch(host + route, {
        method: data ? "POST" : "GET", headers: { cookie, "content-type":"application/json", ...headers },
        body: JSON.stringify(data),
      });
    }
    const owner = await visitor(), finder = await visitor(), stranger = await visitor();
    const base = { category: "Bag", place: "Library", when: new Date().toISOString() };
    const lost = { ...base, kind:"lost", title:"Waxed satchel", description:"Canvas flap" };
    const found = { ...base, kind:"found", title:"Dark carrier", description:"Single strap", place:"Transit stop",
      requestId:randomUUID(), question:"contents", answer:"amber notebook" };
    assert.equal((await owner(a,"reports",lost)).status,201);
    const initial = await owner(a,"desk");
    const conditional = { "if-none-match":initial.headers.get("etag") };
    assert.equal((await owner(b,"desk",undefined,conditional)).status,304);
    const preview = await finder(a,"photos/analyze",{photo:"synthetic image"});
    const { receipt } = await preview.json();
    assert.ok(receipt);
    assert.equal((await stranger(b,"reports",{...found,photoReceipt:receipt})).status,400);
    assert.equal((await finder(b,"reports",{...found,title:"",photo:"synthetic image"})).status,400);
    for (const host of [b,a])
      assert.equal((await finder(host,"reports",{...found,photoReceipt:receipt})).status,201);
    assert.equal((await finder(b,"reports",{...found,photo:"synthetic image"})).status,201);
    assert.equal(calls,1);
    const updated = await owner(b,"desk",undefined,conditional);
    assert.equal(updated.status,200);
    const [match] = (await updated.json()).matches;
    const rival = await visitor();
    assert.equal((await rival(a,"reports",lost)).status,201);
    const [other] = (await (await rival(b,"desk")).json()).matches;
    const claims = await Promise.all([owner(a,"matches/"+match.id+"/verify",{answer:found.answer}),
      rival(b,"matches/"+other.id+"/verify",{answer:found.answer})]);
    assert.deepEqual(claims.map((r)=>r.status).sort(),[200,409]);
    const winner = claims[0].ok ? owner : rival;
    const [verified] = (await (await winner(a,"desk")).json()).matches;
    const redeem = "matches/"+verified.id+"/redeem";
    assert.equal((await stranger(b,redeem,{code:verified.code})).status,404);
    assert.equal((await (await finder(b,"desk")).json()).matches.some((m)=>m.code),false);
    const handoffs = await Promise.all([a,b].map((host)=>finder(host,redeem,{code:verified.code})));
    assert.deepEqual(handoffs.map((r)=>r.status).sort(),[200,409]);
    const activity = await (await stranger(b,"activity")).json();
    assert.equal(activity.recovered,1);
    assert.equal(activity.recent[0].event,"returned");
    // Seed the last available desk-wide slot, then consume it on a different process.
    await db.query(`UPDATE foundry_records SET payload=jsonb_set(payload,'{count}','239')
      WHERE collection='photoLimits' AND id='desk-total'`);
    assert.equal((await stranger(b,"photos/analyze",{photo:"synthetic image"})).status,200);
    assert.equal((await finder(a,"photos/analyze",{photo:"synthetic image"})).status,429);
    assert.equal(calls,2);
    // Check the last allowance against two instances without generating load.
    const quotaVisitor = await visitor();
    const { receipt: priorReceipt } = await (await quotaVisitor(a,"photos/analyze",{})).json();
    assert.equal(priorReceipt, undefined);
    await db.query(`UPDATE foundry_records SET payload=jsonb_set(payload,'{count}','44')
      WHERE collection='writeLimits' AND payload->>'count'='1'`);
    assert.equal((await quotaVisitor(b,"photos/analyze",{})).status,200);
    assert.equal((await quotaVisitor(a,"photos/analyze",{})).status,429);
    const practice = "practice/calculator";
    const openings = await Promise.all([a,b].map(host => owner(host, practice + "/open", {})));
    assert.deepEqual(openings.map(response => response.status), [200,200]);
    const [trial, simultaneous] = await Promise.all(openings.map(response => response.json()));
    assert.equal(trial.runId, simultaneous.runId);
    assert.equal(trial.matches.length, 1);
    assert.deepEqual(await (await stranger(b, practice)).json(), {opened:false});
    const claim = {runId:trial.runId, matchId:trial.matches[0].id, answer:trial.hint};
    const checked = await owner(b, practice + "/verify", claim);
    assert.equal(checked.status, 200);
    const code = (await checked.json()).matches[0].code;
    assert.match(code, /^\d{8}$/);
    const pickup = {runId:trial.runId, matchId:trial.matches[0].id, code};
    const pickups = await Promise.all([a,b].map(host => owner(host, practice + "/redeem", pickup)));
    assert.deepEqual(pickups.map(response => response.status).sort(), [200,409]);
    const original = await visitor(), replacement = await visitor();
    assert.equal((await original(a,"reports",{...lost,category:"Keys"})).status,201);
    const {key} = await (await original(b,"access/key",{})).json();
    const restored = await replacement(a,"access/restore",{key});
    assert.equal(restored.status,200);
    const cookie = restored.headers.get("set-cookie").split(";")[0];
    assert.equal((await (await fetch(b+"desk",{headers:{cookie}})).json()).reports.length,1);
    assert.equal((await original(b,"access/key",{})).status,401);
    assert.equal((await stranger(b,"access/restore",{key})).status,400);
    console.log("PASS restored across instances and revoked old access");
    const firstBrowser = await visitor(), secondBrowser = await visitor();
    await db.query(`UPDATE foundry_records SET payload=jsonb_set(payload,'{count}','44')
      WHERE collection='networkLimits'`);
    const lastWrite = await Promise.all([firstBrowser(a,"photos/analyze",{}),secondBrowser(b,"photos/analyze",{})]);
    assert.deepEqual(lastWrite.map(r=>r.status).sort(),[200,429]);
    assert.equal(lastWrite.find(r=>r.status===429).headers.get("retry-after"),"60");
    await db.query(`UPDATE foundry_records SET payload=jsonb_set(payload,'{until}','0')
      WHERE collection='networkLimits'`);
    console.log("PASS shared address limit across sessions and instances");
    await stop();
    const fresh = await start("entry");
    assert.equal((await fetch(new URL("/",fresh))).status,200);
    assert.equal((await (await winner(fresh,"desk")).json()).matches[0].state,"recovered");
    assert.equal((await finder(fresh,redeem,{code:verified.code})).status,409);
    const resumed = await (await owner(fresh, practice)).json();
    assert.equal(resumed.matches[0].state,"recovered");
    assert.equal((await owner(fresh, practice + "/redeem", pickup)).status,409);
    for (const path of ["/case-library.js","/cases/calculator-640.jpg"])
      assert.equal((await fetch(new URL(path,fresh))).status,200);
    console.log("PASS practice through production adapter: concurrent open and pickup, session isolation, restart, photos and assets");
    console.log("PASS two processes: stable ETag, owner-bound photo review, one analysis, competing claims, single pickup, persisted recovery");
    await db.query(`INSERT INTO foundry_records SELECT 'reports', 'bench-'||i,
      jsonb_build_object('id','bench-'||i,'owner','bench-finder','scope','campus','kind','found','category','Book',\n        'title','Field journal','description','Grid pages','place','Library','created',0,'question','contents','bucket','campus|Book|found','state',CASE WHEN i%2=0 THEN 'open' ELSE 'closed' END,
        'when',CASE WHEN i<9990 THEN '2024-01-01' ELSE '2026-12-01T12:00:00.000Z' END)
      FROM generate_series(1,10000) AS i`);
    await db.query("ANALYZE foundry_records");
    for (const [label, sql] of [
      ["bucket", "SELECT payload FROM foundry_records WHERE collection='reports' AND payload->>'bucket'='campus|Book|found'"],
      ["window", `SELECT payload FROM foundry_records WHERE collection='reports' AND payload->>'bucket'='campus|Book|found'
        AND payload->>'state'='open' AND (payload->>'when') COLLATE "C" BETWEEN '2026-11-15' AND '2026-12-05'`],
    ]) {
      const {rows} = await db.query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) " + sql);
      const plan = rows[0]["QUERY PLAN"][0];
      assert.equal(plan.Plan["Actual Rows"], label === "bucket" ? 10000 : 6);
      console.log(label, plan.Plan["Node Type"], plan.Plan["Actual Rows"], "rows returned;", plan["Execution Time"], "ms");
    }
    const backend = postgresStore(url.href);
    try {
      await backend.run(tx=>tx.put("practiceRuns",{id:"expired",started:-40*86400000}));
      const retired = await retireInactive(backend,{apply:true,now:1});
      assert.equal(retired.practiceRuns,1);
      assert.equal(await backend.run(tx=>tx.get("practiceRuns","expired")),undefined);
      console.log("PASS PostgreSQL retirement");
      const paged = await service(backend).dashboard("bench-finder",false,{
        tagFor: () => "fixture", paging:{kind:"reports",number:249,size:40}
      });
      assert.equal(paged.dashboard.totals.reports,10000);
      assert.equal(paged.dashboard.reports.length,40);
      assert.equal(paged.dashboard.page.number,249);
      console.log("PASS 10000 reports, bounded final page");
      const clock = () => Date.parse("2026-12-02T00:00:00Z");
      for (const optimized of [false, true]) {
        const store = optimized ? backend : { run: (work) =>
          backend.run(({ candidates, ...tx }) => work(tx)) };
        const desk = service(store,clock), samples = [];
        for (let i=0; i<30; i++) {
          const user = "benchmark-"+optimized+"-"+i;
          const start = performance.now();
          await desk.report(user,{...lost, category:"Book",title:"Grid journal",when:"2026-12-01T00:00:00Z"});
          samples.push(performance.now()-start);
          const {matches} = await desk.dashboard(user);
          assert.equal(matches.length,6);
          assert.ok(matches.every((m)=>m.hasIdentifyingDetail));
        }
        samples.sort((x,y)=>x-y);
        console.log(optimized ? "indexed filing" : "bucket filing", "n=30 p50",samples[14].toFixed(2),"p95",samples[28].toFixed(2),"ms");
      }
    } finally { await backend.close(); }
  } finally {
    await stop();
    await db.end();
    await admin.query("DROP DATABASE " + name);
    await admin.end();
  }
}
