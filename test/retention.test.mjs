import { test } from "node:test";
import assert from "node:assert/strict";
import { localStore } from "../lib/store.mjs";
import { retireInactive } from "../lib/retention.mjs";
import { day } from "../lib/session-access.mjs";
import { service } from "../lib/recovery.mjs";

test("inactive retirement preserves active, held and reserved records and invalidates cached totals",async()=>{
  const now=Date.now(), old=now-100*day;
  const store=localStore(), app=service(store);
  await store.run(tx=>{
    for (const id of ["old","active","held","reserved","recent"]) {
      tx.put("reports",{id,owner:id,created:id==="recent"?now:old,scope:"campus",state:"open",category:"Bag",kind:"lost"});
    }
    tx.put("sessions",{id:"active",owner:"active",seen:now});
    for(const [lost,state] of [["held","review"],["reserved","verified"],["old","candidate"]])
      tx.put("matches",{id:lost,scope:"campus",lost,state,owner:lost,finder:"other"});
    tx.put("practiceRuns",{id:"stale",started:old});
    tx.put("practiceRuns",{id:"current",started:old,updated:now});
    tx.put("photoReviews",{id:"stale",entries:[{until:old}]});
    tx.put("networkLimits",{id:"expired",until:old});
  });
  assert.equal((await app.campusActivity()).open,5);
  const preview=await retireInactive(store,{now});
  assert.ok(store.snapshot().reports.old);
  assert.deepEqual(preview,{networkLimits:1,photoReviews:1,practiceRuns:1,reports:1,matches:1});
  assert.deepEqual(await retireInactive(store,{now,apply:true}),preview);
  assert.equal((await app.campusActivity()).open,4);
  assert.deepEqual(Object.keys(store.snapshot().matches),["held","reserved"]);
  assert.deepEqual(await retireInactive(store,{now,apply:true}),{});
});

test("audit retention requires explicit days and supports a non-writing preview",async()=>{
  const store=localStore(), now=Date.now();
  await store.run(tx=>{
    tx.put("reviewEvents",{id:"old",at:now-30*day});
    tx.put("reviewEvents",{id:"new",at:now});
  });
  assert.deepEqual(await retireInactive(store,{now,apply:true}),{});
  assert.throws(()=>retireInactive(store,{auditDays:0}));
  assert.deepEqual(await retireInactive(store,{now,auditDays:30}),{reviewEvents:1});
  assert.equal(Object.keys(store.snapshot().reviewEvents).length,2);
  await retireInactive(store,{now,auditDays:30,apply:true});
  assert.deepEqual(Object.keys(store.snapshot().reviewEvents),["new"]);
});

test("retention preview leaves mixed receipts and legacy sessions untouched, apply keeps active returns", async () => {
  const store = localStore();
  const now = Date.now();
  const old = now - 100 * day;
  await store.run(tx => {
    tx.put("sessions", {id:"legacy",owner:"old",legacy:true,seen:old});
    tx.put("sessions", {id:"key",owner:"active",seen:old,keyUntil:now+day});
    tx.put("photoReviews", {id:"mixed",entries:[{until:now},{until:now+day}]});
    tx.put("practiceRuns", {id:"room-old",started:now-46*60000});
    for (const id of ["old","active","other"])
      tx.put("reports",{id,owner:id,scope:"campus",created:old,state:"recovered",recoveredAt:old});
    tx.put("matches",{id:"return",scope:"campus",lost:"active",found:"other",
      owner:"active",finder:"other",state:"recovered",recoveredAt:old});
  });
  const before = store.snapshot();
  const preview = await retireInactive(store,{now});
  assert.deepEqual(store.snapshot(),before);
  assert.deepEqual(await retireInactive(store,{now,apply:true}),preview);
  const after = store.snapshot();
  assert.equal(after.sessions.legacy.revoked,true);
  assert.equal(after.practiceRuns["room-old"],undefined);
  assert.deepEqual(after.photoReviews.mixed.entries,[{until:now+day}]);
  assert.deepEqual(Object.keys(after.reports),["active","other"]);
  assert.equal(after.matches.return.state,"recovered");
});
