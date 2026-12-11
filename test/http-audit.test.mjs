import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";

async function openDesk(t, store = localStore()) {
  const server = application({ store });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const root = "http://127.0.0.1:" + server.address().port;
  const desk = await fetch(root + "/api/desk");
  const cookie = desk.headers.get("set-cookie").split(";")[0];
  return { root, cookie };
}

test("report intake preserves Unicode and rejects invalid encoding and cross-origin writes", async (t) => {
  const { root, cookie } = await openDesk(t);
  const report = JSON.stringify({
    kind: "lost", category: "Bag", place: "Library", when: new Date().toISOString(),
    title: "Blue café satchel", description: "Canvas bag with woven straps",
  });
  const headers = { cookie, "content-type": "Application/JSON; charset=utf-8" };
  const post = (body, extraHeaders) => fetch(root + "/api/reports", {
    method: "POST", headers: { ...headers, ...extraHeaders }, body,
  });
  const damaged = Buffer.from(report);
  damaged[damaged.indexOf(Buffer.from("é"))] = 0xff;
  assert.equal((await post(damaged)).status, 400);
  assert.equal((await post(report, { origin: "https://unrelated.example" })).status, 403);
  const snapshot = await fetch(root + "/api/desk", { headers: { cookie } });
  assert.deepEqual((await snapshot.json()).reports, []);
  const accepted = await post(report);
  assert.equal(accepted.status, 201);
  assert.equal((await accepted.json()).title, "Blue café satchel");
});

test("a streamed action over the byte limit receives a JSON size error", async (t) => {
  const { root, cookie } = await openDesk(t);
  const upload = request(root + "/api/demo", {
    method: "POST", headers: { cookie, "content-type": "application/json" },
  });
  const received = once(upload, "response");
  upload.write('{"note":"');
  upload.end("x".repeat(4096) + '"}');
  const [response] = await received;
  assert.equal(response.statusCode, 413);
  let payload = "";
  for await (const chunk of response) payload += chunk;
  assert.deepEqual(JSON.parse(payload), { error: "Request exceeds the size limit." });
  const snapshot = await fetch(root + "/api/desk?demo=1", { headers: { cookie } });
  assert.deepEqual((await snapshot.json()).reports, []);
});

test("public assets preserve HEAD and conditional GET while keeping server files private", async (t) => {
  const { root } = await openDesk(t);
  const url = root + "/app.js";
  const get = await fetch(url);
  assert.equal(get.status, 200);
  assert.equal(get.headers.get("content-type"), "text/javascript");
  const etag = get.headers.get("etag");
  assert.ok(etag);
  const length = (await get.arrayBuffer()).byteLength;
  assert.ok(length > 0);

  const head = await fetch(url, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("etag"), etag);
  assert.equal(Number(head.headers.get("content-length")), length);
  assert.equal(await head.text(), "");

  const cached = await fetch(url, { headers: { "if-none-match": etag } });
  assert.equal(cached.status, 304);
  assert.equal(await cached.text(), "");
  assert.equal((await fetch(root + "/server.mjs")).status, 404);
  assert.equal((await fetch(url, { method: "POST" })).status, 404);
});

test("browsing public listings leaves the private desk session to the desk request", async t => {
  const {root} = await openDesk(t);
  const response = await fetch(root + "/api/found-board");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
  assert.equal(response.headers.get("set-cookie"), null);
});

test("image intake validates the file before reserving either photo budget", async t => {
  const store = localStore();
  const {root, cookie} = await openDesk(t, store);
  const preview = photo => fetch(root + "/api/photos/analyze", {
    method:"POST", headers:{cookie,"content-type":"application/json"}, body:JSON.stringify({photo}),
  });
  assert.equal((await preview("incomplete photo")).status, 400);
  assert.equal(store.snapshot().photoLimits, undefined);
  const sample = Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(24)]);
  assert.equal((await preview("data:image/jpeg;base64," + sample.toString("base64"))).status, 200);
  const budgets = Object.values(store.snapshot().photoLimits);
  assert.equal(budgets.length, 2);
  assert.ok(budgets.every(budget => budget.count === 1));
});
