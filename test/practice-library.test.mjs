import test from "node:test";
import assert from "node:assert/strict";
import { practiceLibrary } from "../lib/practice-library.mjs";
import { localStore } from "../lib/store.mjs";
import { service } from "../lib/recovery.mjs";

import { fieldCases } from "../public/practice-index.js";

for (const id of ["calculator","bottle","keys","earbuds","textbook", ...Object.keys(fieldCases)]) {
  test("private practice case: " + id, async () => {
    const store = localStore();
    const run = practiceLibrary(store);
    const trial = (action, data) => run("visitor",id,action,data);
    let state = await trial("open");
    const runId = state.runId;
    assert.equal((await trial("open")).runId, runId);
    if (state.pending) {
      assert.equal(state.matches.length,0);
      assert.equal(state.reports[0].kind,state.pending === "lost" ? "found" : "lost");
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

test("full walkthrough files in order, hides a reservation and keeps live data empty", async () => {
  const storage = localStore();
  const run = practiceLibrary(storage);
  const act = (action, data) => run("visitor", "intake", action, data);
  let state = await act("open");
  const data = {runId:state.runId};
  assert.equal(state.reports.length, 0);
  await assert.rejects(act("filelost", data), {status:409});
  await Promise.all([act("filefound",data), act("filefound",data)]);
  state = await act("read");
  assert.equal(state.pendingIntake, "lost");
  assert.deepEqual(state.listings, [{category:"Electronics",place:"Lecture hall",count:1}]);
  state = await act("filelost", data);
  const claim = {...data, matchId:state.matches[0].id, answer:state.hint};
  state = await act("verify", claim);
  assert.deepEqual(state.listings, []);
  assert.equal(state.matches[0].pickupPlace, "Library");
  await act("redeem", {...claim,code:state.matches[0].code});
  assert.equal((await act("read")).matches[0].state, "recovered");
  assert.deepEqual(await service(storage).foundBoard(), []);
  assert.deepEqual((await service(storage).dashboard("visitor", false)).reports, []);
});
test("the lab timer can expire and renew just its own practice code", async () => {
  const run = practiceLibrary(localStore());
  const act = (action,data) => run("visitor","timer",action,data);
  let state = await act("open");
  const data = {runId:state.runId};
  await assert.rejects(act("wait", data), {status:409});
  state = await act("advance", data);
  const claim = {...data, matchId:state.matches[0].id, answer:state.hint};
  state = await act("verify", claim);
  const original = state.matches[0].code;
  state = await act("wait", data);
  assert.equal(state.matches[0].pickupExpired, true);
  state = await act("renew", claim);
  assert.ok(state.matches[0].code);
  assert.notEqual(state.matches[0].code, original);
  assert.equal((await act("redeem",{...claim,code:state.matches[0].code})).matches[0].state,"recovered");
});
