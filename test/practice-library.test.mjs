import test from "node:test";
import assert from "node:assert/strict";
import { practiceLibrary } from "../lib/practice-library.mjs";
import { localStore } from "../lib/store.mjs";
import { service } from "../lib/recovery.mjs";

for (const id of ["calculator","bottle","keys","earbuds","textbook","glasses","wallet","umbrella"]) {
  test("private practice case: " + id, async () => {
    const store = localStore();
    const run = practiceLibrary(store);
    const trial = (action, data) => run("visitor",id,action,data);
    let state = await trial("open");
    const runId = state.runId;
    assert.equal((await trial("open")).runId, runId);
    if (["bottle","keys","textbook"].includes(id)) {
      assert.equal(state.matches.length,0);
      assert.equal(state.reports[0].kind,id === "textbook" ? "found" : "lost");
      await Promise.all([trial("advance",{runId}),trial("advance",{runId})]);
      state = await trial("read");
    }
    assert.equal(state.reports.length,2);
    assert.equal(state.matches.length,1);
    if (id === "bottle") {
      assert.deepEqual(state.beforeReasons,[]);
      assert.deepEqual(state.matches[0].photoDetails,["dent"]);
    }
    assert.deepEqual(await run("stranger",id,"read"),{opened:false});
    assert.equal((await service(store).dashboard("visitor",false)).reports.length,0);
    const claim = {runId,matchId:state.matches[0].id,answer:state.hint};
    if (id === "earbuds") {
      const rejected = await trial("verify",{...claim,answer:"wrong marking"});
      assert.equal(rejected.matches[0].attempts,1);
      assert.equal(rejected.matches[0].code,undefined);
    }
    state = await trial("verify",claim);
    const pickup = {...claim,code:state.matches[0].code};
    assert.match(pickup.code,/^\d{8}$/);
    assert.equal((await trial("redeem",pickup)).matches[0].state,"recovered");
    await assert.rejects(trial("redeem",pickup),{status:409});
    const fresh = await trial("reset",{runId});
    assert.notEqual(fresh.runId,runId);
    await assert.rejects(trial("verify",claim),{status:409});
    if (id === "earbuds") {
      let blocked;
      for(let i=0;i<3;i++) blocked = await trial("verify",{runId:fresh.runId,matchId:fresh.matches[0].id,answer:"wrong marking"});
      assert.equal(blocked.matches[0].state,"review");
    }
  });
}

test("reset isolates cases and simultaneous pickup consumes one code", async () => {
  const storage = localStore();
  const run = practiceLibrary(storage);
  const calc = await run("visitor","calculator","open");
  const keys = await run("visitor","keys","open");
  const args = {runId:calc.runId,matchId:calc.matches[0].id,answer:calc.hint};
  const verified = await run("visitor","calculator","verify",args);
  args.code = verified.matches[0].code;
  const attempts = await Promise.allSettled([run("visitor","calculator","redeem",args),run("visitor","calculator","redeem",args)]);
  assert.equal(attempts.filter(result=>result.status === "fulfilled").length,1);
  assert.equal(attempts.find(result=>result.status === "rejected").reason.status,409);
  await run("visitor","keys","reset",{runId:keys.runId});
  assert.equal((await run("visitor","calculator","read")).matches[0].state,"recovered");
  const live = await service(storage).dashboard("visitor",false);
  assert.deepEqual(live.matches,[]);
  assert.deepEqual(live.reports,[]);
});

test("guided tour files each role once, in order, outside live and calculator cases", async () => {
  const store = localStore();
  const run = practiceLibrary(store);
  const start = await run("visitor", "tour", "open");
  assert.equal(start.reports.length, 0);
  const file = kind => run("visitor", "tour", "advance", {runId:start.runId,kind});
  await assert.rejects(file("found"), /lost report first/);
  await Promise.all([file("lost"), file("lost")]);
  const waiting = await run("visitor", "tour", "read");
  assert.equal(waiting.reports.length, 1);
  assert.equal(waiting.matches.length, 0);
  assert.equal(waiting.draft.kind, "found");
  const result = await file("found");
  assert.equal(result.matches.length, 1);
  assert.equal((await file("found")).reports.length, 2);
  assert.deepEqual(await run("visitor", "calculator", "read"), {opened:false});
  assert.deepEqual(await run("other", "tour", "read"), {opened:false});
  assert.equal((await service(store).dashboard("visitor", false)).reports.length, 0);
  const fresh = await run("visitor","tour","reset",{runId:start.runId});
  assert.equal(fresh.reports.length, 0);
  await assert.rejects(file("lost"), /restarted/);
});

