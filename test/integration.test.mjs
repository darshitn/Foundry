import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { application } from "../server.mjs";
import { firestoreStore, localStore } from "../lib/store.mjs";
import { imageReader } from "../lib/vision.mjs";

test("HTTP sessions complete a live report, match, notification and handoff", async (t) => {
  const server = application({ store: localStore() });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const root = "http://127.0.0.1:" + server.address().port;
  const art = await fetch(root + "/backpacks.jpg");
  const repeated = await fetch(root + "/backpacks.jpg", {
    headers: { "If-None-Match": art.headers.get("etag") },
  });
  assert.equal(repeated.status, 304);
  assert.equal((await repeated.arrayBuffer()).byteLength, 0);
  assert.equal(
    (await fetch(root + "/api/desk")).headers.get("cache-control"),
    "no-store",
  );
  async function visitor() {
    const initial = await fetch(root + "/api/desk"),
      cookie = initial.headers.get("set-cookie").split(";")[0];
    return async (path, data, more = {}) =>
      fetch(root + "/api/" + path, {
        method: data ? "POST" : "GET",
        headers: { cookie, "content-type": "application/json", ...more },
        body: data ? JSON.stringify(data) : undefined,
      });
  }
  const owner = await visitor(),
    finder = await visitor(),
    stranger = await visitor();
  const initial = await owner("desk");
  const conditional = { "If-None-Match": initial.headers.get("etag") };
  assert.ok(conditional["If-None-Match"]);
  const unchanged = await owner("desk", undefined, conditional);
  assert.equal(unchanged.status, 304);
  assert.equal(await unchanged.text(), "");
  assert.equal((await stranger("desk", undefined, conditional)).status, 200);
  assert.equal((await owner("desk?demo=1", undefined, conditional)).status, 200);
  const base = {
    title: "Blue bottle",
    description: "Steel with blue lid",
    category: "Bottle",
    place: "Library",
    when: new Date().toISOString(),
  };
  assert.equal((await owner("reports", { ...base, kind: "lost" })).status, 201);
  assert.equal((await owner("desk", undefined, conditional)).status, 200);
  assert.equal(
    (
      await finder("reports", {
        ...base,
        kind: "found",
        question: "marking",
        answer: "hidden comet",
      })
    ).status,
    201,
  );
  const candidate = await owner("desk");
  const candidateTag = { "If-None-Match": candidate.headers.get("etag") };
  const [m] = (await candidate.json()).matches;
  for (const headers of [
    { origin: root.replace("http:", "https:") },
    { origin: "null" },
    { "sec-fetch-site": "cross-site" },
  ]) {
    const denied = await owner("matches/" + m.id + "/verify", { answer: "hidden comet" }, headers);
    assert.equal(denied.status, 403);
  }
  const oversized = await owner("matches/" + m.id + "/verify", { answer: "a".repeat(4096) });
  assert.equal(oversized.status, 413);
  assert.equal((await owner("desk", undefined, candidateTag)).status, 304);
  assert.equal(
    (await stranger("matches/" + m.id + "/verify", { answer: "hidden comet" }))
      .status,
    404,
  );
  assert.equal(
    (
      await owner(
        "matches/" + m.id + "/verify",
        { answer: "hidden comet" },
        { origin: "https://unrelated.example" },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await owner("matches/" + m.id + "/verify", {
        answer: " HIDDEN   comet! ",
      })
    ).status,
    200,
  );
  const verified = await owner("desk", undefined, candidateTag);
  assert.equal(verified.status, 200);
  const { code } = (await verified.json()).matches[0];
  const pickup = await finder("matches/" + m.id + "/redeem", { code });
  assert.equal(pickup.status, 200);
  assert.equal(
    (await (await finder("desk")).json()).matches[0].state,
    "recovered",
  );
  assert.equal(
    (await finder("matches/" + m.id + "/redeem", { code })).status,
    409,
  );
});
const photo =
  "data:image/jpeg;base64," +
  (
    await readFile(new URL("../public/backpacks.jpg", import.meta.url))
  ).toString("base64");
test("Gemini transport is cached, handles quota failures and validates image format", async () => {
  let calls = 0;
  const analyze = imageReader({
    apiKey: "test-only",
    request: async (url, opts) => {
      calls++;
      assert.equal(opts.headers["x-goog-api-key"], "test-only");
      assert.ok(!String(url).includes("test-only"));
      return Response.json({
        candidates: [
          {
            content: {
              parts: [
                { text: JSON.stringify({ attributes: ["black", "canvas"] }) },
              ],
            },
          },
        ],
      });
    },
  });
  assert.deepEqual((await analyze(photo)).attributes, ["black", "canvas"]);
  await analyze(photo);
  assert.equal(calls, 1);
  const offline = imageReader({
    apiKey: "test-only",
    request: async () => new Response("", { status: 429 }),
  });
  assert.deepEqual(await offline(photo, "black"), {
    status: "Gemini unavailable · local color", attributes: ["black"],
  });
  await assert.rejects(analyze("data:image/jpeg;base64,aGVsbG8="), {
    status: 400,
  });
});
test("Gemini diagnostics record the failure category without provider text or secrets", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const reader = imageReader({
    apiKey: "private-test-key",
    request: async () => Response.json({ error: { message: "private provider text",
      details: [{ reason: "API_KEY_INVALID" }] } }, { status: 400 }),
  });
  assert.deepEqual((await reader(photo, "black")).attributes, ["black"]);
  assert.deepEqual(warn.mock.calls[0].arguments,
    ["foundry.gemini.failure", { httpStatus: 400, category: "invalid_api_key" }]);
});
test("a transient Gemini 503 retries once within the original deadline", async () => {
  const signals = [];
  const read = imageReader({ apiKey: "test-only", request: async (url, options) => {
    assert.ok(url.endsWith("/gemini-3.5-flash-lite:generateContent"));
    signals.push(options.signal);
    if (signals.length === 1) return new Response(null, { status: 503 });
    return Response.json({ candidates: [{ content: { parts: [{ text: '{"attributes":["canvas"]}' }] } }] });
  } });
  assert.equal((await read(photo)).status, "Gemini image analysis");
  assert.equal(signals.length, 2);
  assert.equal(signals[0], signals[1]);
});
test("Vertex uses service identity with a project-scoped endpoint", async () => {
  const analyze = imageReader({
    project: "sample-id",
    token: async () => "fake-token",
    request: async (url, opts) => {
      assert.equal(url, "https://aiplatform.googleapis.com/v1/projects/sample-id/locations/global/publishers/google/models/gemini-3.5-flash-lite:generateContent");
      assert.deepEqual(JSON.parse(opts.body).contents[0].parts[1].inlineData, {
        mimeType: "image/jpeg", data: photo.split(",")[1],
      });
      assert.equal(opts.headers.Authorization, "Bearer fake-token");
      return Response.json({
        candidates: [
          { content: { parts: [{ text: '{"attributes":["canvas"]}' }] } },
        ],
      });
    },
  });
  assert.equal((await analyze(photo)).status, "Gemini image analysis");
});
test("an explicit Vertex model overrides the application default", async () => {
  let endpoint;
  const analyze = imageReader({
    project: "sample-id", model: "custom-model", token: async () => "fake-token",
    request: async (url) => { endpoint = url; return new Response(null, { status: 503 }); },
  });
  await analyze(photo);
  assert.match(endpoint, /\/models\/custom-model:generateContent$/);
});
test("Firestore retries an aborted transaction and persists indexed records", async () => {
  let commits = 0,
    begins = 0;
  const store = firestoreStore("sample-id", {
    token: async () => "fake-token",
    request: async (url, opts) => {
      const body = opts.body && JSON.parse(opts.body);
      if (url.endsWith(":beginTransaction"))
        return Response.json({ transaction: "tx" + ++begins });
      if (url.endsWith(":rollback")) return Response.json({});
      if (url.endsWith(":commit")) {
        assert.equal(body.writes[0].update.fields.owner.stringValue, "owner");
        if (++commits === 1)
          return Response.json(
            { error: { status: "ABORTED" } },
            { status: 409 },
          );
        return Response.json({});
      }
      throw Error("Unexpected Firestore operation");
    },
  });
  await store.run(async (tx) => {
    tx.put("reports", { id: "record", owner: "owner" });
    assert.equal((await tx.get("reports", "record")).owner, "owner");
  });
  assert.equal(begins, 2);
});

test("Firestore queries decode existing records, merge staged changes and roll back on failure", async () => {
  const stored = { id: "existing", owner: "finder", state: "open" };
  const responseDoc = {
    fields: { payload: { stringValue: JSON.stringify(stored) } },
  };
  const operations = [];
  const db = firestoreStore("sample-id", {
    token: async () => "test-token",
    request: async (url, options) => {
      const body = options.body && JSON.parse(options.body);
      assert.equal(options.headers.Authorization, "Bearer test-token");
      if (url.endsWith(":beginTransaction"))
        return Response.json({ transaction: "t/1" });
      if (url.includes("/foundry_reports/existing?transaction=")) {
        assert.equal(new URL(url).searchParams.get("transaction"), "t/1");
        return Response.json(responseDoc);
      }
      if (url.includes("/foundry_reports/absent?"))
        return new Response(null, { status: 404 });
      if (url.endsWith(":runQuery")) {
        assert.equal(body.transaction, "t/1");
        assert.equal(
          body.structuredQuery.from[0].collectionId,
          "foundry_reports",
        );
        assert.deepEqual(body.structuredQuery.where.fieldFilter, {
          field: { fieldPath: "owner" },
          op: "EQUAL",
          value: { stringValue: "finder" },
        });
        return Response.json([
          { document: responseDoc },
          { readTime: new Date().toISOString() },
        ]);
      }
      if (url.endsWith(":rollback") || url.endsWith(":commit")) {
        operations.push(url.split(":").at(-1));
        return Response.json({});
      }
      throw new Error("Unexpected Firestore path");
    },
  });
  await assert.rejects(
    db.run(async (tx) => {
      assert.equal(await tx.get("reports", "absent"), undefined);
      assert.deepEqual(await tx.get("reports", "existing"), stored);
      assert.deepEqual(await tx.find("reports", "owner", "finder"), [stored]);
      tx.put("reports", { ...stored, owner: "other" });
      const staged = { id: "new", owner: "finder" };
      tx.put("reports", staged);
      staged.owner = "edited after put";
      (await tx.get("reports", "new")).owner = "edited after get";
      const queried = await tx.find("reports", "owner", "finder");
      queried[0].owner = "edited after find";
      assert.deepEqual(await tx.find("reports", "owner", "finder"), [
        { id: "new", owner: "finder" },
      ]);
      throw new Error("cancel change");
    }),
    /cancel change/,
  );
  assert.deepEqual(operations, ["rollback"]);
});

test("reviewed photo detail changes the shortlist and pickup survives an HTTP server restart", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-photo-proof-"));
  const file = join(dir, "cases.json");
  let calls = 0;
  const analyze = imageReader({
    project: "fixture-project", token: async () => "fixture-token",
    request: async () => {
      calls++;
      return Response.json({ candidates: [{ content: { parts: [
        { text: JSON.stringify({ attributes: ["canvas", "zipper"] }) },
      ] } }] });
    },
  });
  let server, url;
  async function start() {
    server = application({ store: localStore(file), analyze });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = "http://127.0.0.1:" + server.address().port + "/api/";
  }
  const stop = () => new Promise((resolve) => server.close(resolve));
  t.after(async () => {
    if (server?.listening) await stop();
    await rm(dir, { recursive: true, force: true });
  });
  await start();
  async function visitor() {
    const initial = await fetch(url + "desk");
    const cookie = initial.headers.get("set-cookie").split(";")[0];
    return async (route, data, expected = 200) => {
      const response = await fetch(url + route, { method: data ? "POST" : "GET",
        headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(data) });
      assert.equal(response.status, expected);
      return response.json();
    };
  }
  const owner = await visitor(), finder = await visitor();
  const base = { category: "Bag", when: new Date().toISOString() };
  await owner("reports", { ...base, kind: "lost", place: "Library",
    title: "Shoulder satchel", description: "Waxed canvas" }, 201);
  const item = { ...base, kind: "found", place: "Transit stop", title: "Dark carrier",
    description: "One strap", question: "contents", answer: "amber notebook" };
  await finder("reports", item, 201);
  assert.equal((await owner("desk")).matches.length, 0);
  const review = await finder("photos/analyze", { photo });
  assert.equal(review.status, "Gemini image analysis");
  assert.ok(review.attributes.includes("canvas"));
  await finder("reports", { ...item, photo, reviewedAttributes: ["waxed"] }, 201);
  assert.equal(calls, 1);
  const { matches } = await owner("desk");
  assert.equal(matches.length, 1);
  const [match] = matches;
  assert.deepEqual(match.photoDetails, ["waxed"]);
  assert.equal(match.photoImpact, "eligible");
  assert.equal(match.hasIdentifyingDetail, true);
  const path = "matches/" + match.id;
  await owner(path + "/verify", { answer: item.answer });
  const code = (await owner("desk")).matches[0].code;
  await finder(path + "/redeem", { code });
  await stop();
  await start();
  for (const session of [owner, finder]) {
    const saved = (await session("desk")).matches[0];
    assert.equal(saved.id, match.id);
    assert.equal(saved.state, "recovered");
    assert.equal(saved.code, undefined);
    assert.deepEqual(saved.photoDetails, ["waxed"]);
    assert.equal(saved.photoImpact, "eligible");
  }
  await finder(path + "/redeem", { code }, 409);
});
