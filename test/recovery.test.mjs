import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { evidence, service } from "../lib/recovery.mjs";
import { localStore } from "../lib/store.mjs";

const now = Date.UTC(2026, 11, 10, 5);
const lost = {
  kind: "lost",
  category: "Bag",
  title: "Black satchel",
  description: "Waxed canvas front flap",
  place: "Library",
  when: new Date(now).toISOString(),
};
const found = {
  ...lost,
  kind: "found",
  title: "Found satchel",
  question: "contents",
  answer: "amber sketchbook",
};
const desk = () => service(localStore(), () => now);
test("a reporter may correct extracted details but cannot include the private answer in them", async () => {
  const app = desk();
  const vision = { status: "Gemini image analysis", attributes: ["gray"] };
  const result = await app.report(
    "owner",
    { ...lost, reviewedAttributes: ["black canvas"] },
    vision,
  );
  assert.deepEqual(result.attributes, ["black canvas"]);
  await assert.rejects(
    app.report(
      "finder",
      { ...found, reviewedAttributes: [found.answer] },
      vision,
    ),
    { status: 400 },
  );
});
async function pair(app) {
  await app.report("owner", lost);
  await app.report("finder", found);
  return (await app.dashboard("owner")).matches[0];
}

test("matching uses date, location and normalized visual attributes", () => {
  const a = {
    ...lost,
    title: "Missing item",
    description: "personal item",
    attributes: ["navy"],
  };
  const b = {
    ...found,
    title: "Returned item",
    description: "small object",
    place: "Cafeteria",
    attributes: ["blue"],
  };
  assert.ok(evidence(a, b).includes("Shared details: blue"));
  assert.deepEqual(evidence(a, { ...b, attributes: [] }), []);
  assert.deepEqual(evidence(a, { ...b, category: "Bottle" }), []);
  assert.deepEqual(evidence(a, { ...b, when: "2026-11-01" }), []);
});
test("reports match in either arrival order and never match their own author", async () => {
  const app = desk();
  await app.report("finder", found);
  await app.report("finder", lost);
  await app.report("owner", lost);
  assert.equal((await app.dashboard("finder")).matches.length, 1);
  assert.equal((await app.dashboard("owner")).matches.length, 1);
});
test("request retries do not create duplicate reports or alerts", async () => {
  const app = desk(),
    requestId = randomUUID();
  await app.report("finder", found);
  const input = { ...lost, requestId };
  const [a, b] = await Promise.all([
    app.report("owner", input),
    app.report("owner", input),
  ]);
  assert.equal(a.id, b.id);
  assert.equal((await app.dashboard("owner")).matches.length, 1);
});
test("private proof is absent from responses and disk; disk survives a restart", async () => {
  const path = join(
    await mkdtemp(join(tmpdir(), "foundry-check-")),
    "cases.json",
  );
  const app = service(localStore(path), () => now);
  await pair(app);
  assert.doesNotMatch(await readFile(path, "utf8"), /amber sketchbook/);
  const afterRestart = await service(localStore(path)).dashboard("owner");
  assert.equal(afterRestart.matches.length, 1);
  assert.doesNotMatch(JSON.stringify(afterRestart), /sketchbook|digest|salt/);
});
test("a public clue, future timestamp, and invalid category are rejected", async () => {
  const app = desk();
  for (const item of [
    { ...found, description: "Has an amber sketchbook" },
    { ...lost, when: "2036-01-01" },
    { ...lost, category: "unknown" },
  ]) {
    await assert.rejects(app.report("new", item), { status: 400 });
  }
});
test("three wrong clues put a claim into manual review", async () => {
  const app = desk(),
    m = await pair(app);
  for (let i = 0; i < 3; i++) await app.verify("owner", m.id, "unknown");
  assert.equal((await app.dashboard("owner")).matches[0].state, "review");
  await assert.rejects(app.verify("owner", m.id, found.answer), {
    status: 409,
  });
});
test("an item retains its claimant retry limit across reports without blocking other owners", async () => {
  const app = desk(),
    first = await pair(app);
  for (let n = 0; n < 3; n++) await app.verify("owner", first.id, "unknown");
  await app.report("owner", { ...lost, title: "Another lost report" });
  const second = (await app.dashboard("owner")).matches.find(
    (m) => m.id !== first.id,
  );
  await app.verify("owner", second.id, found.answer);
  assert.ok(
    (await app.dashboard("owner")).matches.every(
      (m) => m.state === "review" && !m.code,
    ),
  );
  await app.report("another-owner", lost);
  const alternative = (await app.dashboard("another-owner")).matches[0];
  await app.verify("another-owner", alternative.id, found.answer);
  assert.equal(
    (await app.dashboard("another-owner")).matches[0].state,
    "verified",
  );
});
test("all three plausible items with identical clues are held together", async () => {
  const app = desk(),
    m = await pair(app);
  await app.report("second-finder", found);
  await app.report("third-finder", found);
  await app.verify("owner", m.id, found.answer);
  const list = (await app.dashboard("owner")).matches;
  assert.equal(list.length, 3);
  assert.ok(list.every((x) => x.state === "review" && !x.code));
});
test("ranks stronger detail overlap above an alphabetical lookalike at equal time and place", async () => {
  const app = desk();
  await app.report("first", {
    ...found,
    title: "A black item",
    description: "Fabric handle",
  });
  await app.report("second", { ...found, title: "Zippered black satchel" });
  await app.report("owner", lost);
  const [best, decoy] = (await app.dashboard("owner")).matches;
  assert.equal(best.title, "Zippered black satchel");
  assert.ok(best.sharedCount > decoy.sharedCount);
});
test("failed local transactions preserve the committed record after staged mutations", async () => {
  const store = localStore();
  await store.run(async (tx) =>
    tx.put("reports", { id: "one", owner: "student", labels: ["bag"] }),
  );
  await assert.rejects(
    store.run(async (tx) => {
      const [r] = await tx.find("reports", "owner", "student");
      r.labels.push("temporary");
      tx.put("reports", r);
      throw new Error("cancelled");
    }),
    /cancelled/,
  );
  assert.deepEqual((await store.run((tx) => tx.get("reports", "one"))).labels, [
    "bag",
  ]);
});
test("pickup codes expire; only the owner can renew, and renewal is idempotent", async () => {
  let at = now;
  const app = service(localStore(), () => at),
    m = await pair(app);
  await app.verify("owner", m.id, found.answer);
  const status = async () => (await app.dashboard("owner")).matches[0];
  const old = (await status()).code;
  at += 30 * 60 * 1000;
  assert.ok((await status()).pickupExpired);
  assert.equal((await status()).code, undefined);
  await assert.rejects(app.redeem("finder", m.id, old), { status: 409 });
  await assert.rejects(app.renew("finder", m.id), { status: 404 });
  await app.renew("owner", m.id);
  const current = (await status()).code;
  assert.notEqual(current, old);
  await app.renew("owner", m.id);
  assert.equal((await status()).code, current);
  await app.redeem("finder", m.id, current);
  await assert.rejects(app.renew("owner", m.id), { status: 409 });
});
test("a locked pickup stays locked across code renewal", async () => {
  const app = desk(),
    m = await pair(app);
  await app.verify("owner", m.id, found.answer);
  for (let n = 0; n < 5; n++) await app.redeem("finder", m.id, "00000000");
  const [result] = (await app.dashboard("owner")).matches;
  assert.ok(result.pickupLocked);
  assert.equal(result.code, undefined);
  await assert.rejects(app.renew("owner", m.id), { status: 429 });
});
test("indistinguishable proof holds both candidates for review", async () => {
  const app = desk(),
    m = await pair(app);
  await app.report("second-finder", {
    ...found,
    title: "Similar black satchel",
  });
  await app.verify("owner", m.id, found.answer);
  assert.deepEqual(
    (await app.dashboard("owner")).matches.map((x) => x.state),
    ["review", "review"],
  );
});
test("only one competing claimant reserves an item; only the finder redeems it once", async () => {
  const app = desk(),
    m = await pair(app);
  await app.report("second-owner", lost);
  const other = (await app.dashboard("second-owner")).matches[0];
  const attempts = await Promise.allSettled([
    app.verify("owner", m.id, found.answer),
    app.verify("second-owner", other.id, found.answer),
  ]);
  assert.equal(attempts.filter((x) => x.status === "fulfilled").length, 1);
  const [verified] = (await app.dashboard("owner")).matches;
  assert.match(verified.code, /^\d{8}$/);
  assert.ok((await app.dashboard("finder")).matches.every((x) => !x.code));
  await assert.rejects(app.redeem("owner", m.id, verified.code), {
    status: 404,
  });
  const pickups = await Promise.allSettled([
    app.redeem("finder", m.id, verified.code),
    app.redeem("finder", m.id, verified.code),
  ]);
  assert.equal(pickups.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal((await app.dashboard("owner")).reports[0].state, "recovered");
});
test("practice mode is private, resettable and separate from live reports", async () => {
  const app = desk();
  await Promise.all([app.demo("guest"), app.demo("guest")]);
  const demo = await app.dashboard("guest", true);
  assert.equal(demo.matches.length, 2);
  assert.deepEqual((await app.dashboard("guest")).matches, []);
  assert.deepEqual((await app.dashboard("another", true)).matches, []);
  await assert.rejects(
    app.verify("another", demo.matches[0].id, "violet notebook"),
    { status: 404 },
  );
  await app.verify("guest", demo.matches[0].id, "violet notebook");
  await app.replay("guest");
  assert.ok(
    (await app.dashboard("guest", true)).matches.every(
      (m) => m.state === "candidate" && !m.code,
    ),
  );
});
test("the same practice answer releases one bag in the original and neither in the shared-clue replay", async () => {
  const app = desk();
  await app.demo("judge");
  const first = (await app.dashboard("judge", true)).matches[0];
  await app.verify("judge", first.id, "violet notebook");
  assert.equal(
    (await app.dashboard("judge", true)).matches.filter((m) => m.code).length,
    1,
  );
  await app.replay("judge", true);
  await app.verify("judge", first.id, "violet notebook");
  const replay = await app.dashboard("judge", true);
  assert.ok(replay.sharedClue);
  assert.ok(replay.matches.every((m) => m.state === "review" && !m.code));
});
