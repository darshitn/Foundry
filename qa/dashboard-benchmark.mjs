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
  const report = {
    category: "Bag", title: "Waxed satchel", description: "Canvas flap",
    place: "Library", when: new Date().toISOString(),
  };
  await desk.report(owner, { ...report, kind: "lost" });
  let found = 0;
  for (const candidates of [0, 20, 100]) {
    while (found < candidates) {
      await desk.report("finder-" + found++, {
        ...report, kind: "found", question: "contents", answer: "hidden compass",
      });
    }
    const initial = await fetch(url, { headers });
    const body = await initial.text();
    assert.equal(JSON.parse(body).matches.length, candidates);
    const conditional = { ...headers, "If-None-Match": initial.headers.get("etag") };
    const durations = [];
    pointReads = queries = 0;
    for (let i = 0; i < 30; i++) {
      const start = performance.now();
      const poll = await fetch(url, { headers: conditional });
      assert.equal(poll.status, 304);
      assert.equal((await poll.arrayBuffer()).byteLength, 0);
      durations.push(performance.now() - start);
    }
    assert.equal(pointReads, 30);
    assert.equal(queries, 0);
    durations.sort((a, b) => a - b);
    console.log({ candidates, fullBodyBytes: Buffer.byteLength(body), unchangedBodyBytes: 0,
      pointReads, queries, polls: durations.length, p50ms: +durations[14].toFixed(2), p95ms: +durations[28].toFixed(2) });
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
}
