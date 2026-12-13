import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { application } from "../server.mjs";
import { service } from "../lib/recovery.mjs";
import { localStore } from "../lib/store.mjs";

const store = localStore();
const desk = service(store);
let pointReads = 0, queries = 0;
const measuredStore = {
  run: (work) => store.run((tx) => work({
    ...tx,
    get(...args) { pointReads++; return tx.get(...args); },
    find(...args) { queries++; return tx.find(...args); },
  })),
};
const server = application({ store: measuredStore });
server.listen(0, "127.0.0.1");
await once(server, "listening");
try {
  const url = "http://127.0.0.1:" + server.address().port + "/api/desk";
  const session = randomBytes(32).toString("hex");
  const owner = createHash("sha256").update(session).digest("hex");
  const headers = { cookie: "foundry=" + session };
  const campus = service(measuredStore);
  const cold = await campus.campusActivity();
  pointReads = queries = 0;
  for (let i=0;i<30;i++) assert.deepEqual(await campus.campusActivity(),cold);
  assert.equal(pointReads,30);
  assert.equal(queries,0);
  console.log("30 unchanged activity reads, no history scans");
  const report = {
    category: "Bag", title: "Waxed satchel", description: "Canvas flap",
    place: "Library", when: new Date().toISOString(),
  };
  await desk.report(owner, { ...report, kind: "lost" });
  assert.equal((await campus.campusActivity()).open,1);
  let found = 0;
  for (const candidates of [0, 20, 100]) {
    while (found < candidates) {
      await desk.report("finder-" + found++, {
        ...report, kind: "found", question: "contents", answer: "hidden compass",
      });
    }
    const initial = await fetch(url, { headers });
    const body = await initial.text();
    assert.equal(JSON.parse(body).matches.length, Math.min(candidates,40));
    assert.equal(JSON.parse(body).totals.matches, candidates);
    const conditional = { ...headers, "If-None-Match": initial.headers.get("etag") };
    if (candidates === 100) {
      const seen = new Set(JSON.parse(body).matches.map(m=>m.id));
      for (const page of [1,2]) {
        const response = await fetch(url,{headers:{...conditional,"X-Foundry-Page":"matches:"+page}});
        assert.equal(response.status,200);
        const result = await response.json();
        assert.equal(result.totals.alerts,100);
        assert.equal(result.matches.length,page===1?40:20);
        result.matches.forEach(m=>seen.add(m.id));
      }
      assert.equal(seen.size,100);
    }
    const durations = [];
    pointReads = queries = 0;
    for (let i = 0; i < 30; i++) {
      const start = performance.now();
      const poll = await fetch(url, { headers: conditional });
      assert.equal(poll.status, 304);
      assert.equal((await poll.arrayBuffer()).byteLength, 0);
      durations.push(performance.now() - start);
    }
    assert.equal(pointReads, 60); // One session and one desk revision per poll.
    assert.equal(queries, 0);
    durations.sort((a, b) => a - b);
    console.log({ candidates, fullBodyBytes: Buffer.byteLength(body), unchangedBodyBytes: 0,
      pointReads, queries, polls: durations.length, p50ms: +durations[14].toFixed(2), p95ms: +durations[28].toFixed(2) });
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
}
