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
