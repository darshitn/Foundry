import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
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
  const base = {
    title: "Blue bottle",
    description: "Steel with blue lid",
    category: "Bottle",
    place: "Library",
    when: new Date().toISOString(),
  };
  assert.equal((await owner("reports", { ...base, kind: "lost" })).status, 201);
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
  const [m] = (await (await owner("desk")).json()).matches;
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
  const { code } = (await (await owner("desk")).json()).matches[0];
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
  assert.deepEqual((await offline(photo, "black")).attributes, ["black"]);
  await assert.rejects(analyze("data:image/jpeg;base64,aGVsbG8="), {
    status: 400,
  });
});
test("Vertex uses service identity with a project-scoped endpoint", async () => {
  const analyze = imageReader({
    project: "sample-id",
    token: async () => "fake-token",
    request: async (url, opts) => {
      assert.match(url, /locations\/global\/publishers\/google/);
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
      tx.put("reports", { id: "new", owner: "finder" });
      assert.deepEqual(await tx.find("reports", "owner", "finder"), [
        { id: "new", owner: "finder" },
      ]);
      throw new Error("cancel change");
    }),
    /cancel change/,
  );
  assert.deepEqual(operations, ["rollback"]);
});
