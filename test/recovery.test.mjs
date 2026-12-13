import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { evidence, service } from "../lib/recovery.mjs";
import { candidateWindow } from "../lib/matching.mjs";
import { localStore } from "../lib/store.mjs";
import { photoReviews } from "../lib/photo-reviews.mjs";
import { imageReader } from "../lib/vision.mjs";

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
test("the indexed search and the matcher agree on both inclusive time boundaries", () => {
  for (const report of [lost, found]) {
    const [first, last] = candidateWindow(report).map(Date.parse);
    for (const [time, expected] of [[first - 1, false], [first, true], [last, true], [last + 1, false]]) {
      const counterpart = { ...report, when: new Date(time).toISOString() };
      const reasons = report.kind === "lost" ? evidence(report, counterpart) : evidence(counterpart, report);
      assert.equal(reasons.length > 0, expected);
    }
  }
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
test("edited retries preserve the original report and reject conflicting details", async () => {
  const app = desk();
  const input = { ...found, requestId: randomUUID() };
  const saved = await app.report("finder", input);
  assert.deepEqual(await app.report("finder", input), saved);
  for (const edit of [{ title: "Different satchel" }, { answer: "different clue" }]) {
    await assert.rejects(app.report("finder", { ...input, ...edit }), { status: 409 });
  }
  assert.deepEqual((await app.dashboard("finder")).reports, [saved]);
  assert.equal(saved.filingFingerprint, undefined);
});
test("photo explanation distinguishes alert changes from match eligibility", async () => {
  for (const [place, expected] of [["Library", "alert"], ["Transit stop", "eligible"]]) {
    const app = desk();
    await app.report("owner", { ...lost, title: "Missing bag", description: "A stitched heron" });
    await app.report("finder", { ...found, place, title: "Found bag", description: "Looks used" },
      { status: "Reviewed photo", attributes: ["heron"] });
    const [match] = (await app.dashboard("owner")).matches;
    assert.equal(match.photoImpact, expected);
    assert.deepEqual(match.photoDetails, ["heron"]);
  }
});
test("photo quota charges provider work after validation and cache lookup", async () => {
  const store = localStore();
  let calls = 0;
  const analyze = imageReader({ apiKey: "fixture", request: async () => {
    calls++;
    return Response.json({ candidates: [{ content: { parts: [{ text: '{"attributes":["canvas"]}' }] } }] });
  } });
  const reviews = photoReviews(store, analyze);
  await assert.rejects(reviews.preview("session", { photo: "invalid" }), { status: 400 });
  assert.equal(store.snapshot().photoLimits, undefined);
  const data = { photo: "data:image/jpeg;base64," + Buffer.from([255, 216, 255, ...new Array(30).fill(0)]).toString("base64") };
  await reviews.preview("session", data);
  await reviews.preview("session", data);
  assert.equal(calls, 1);
  assert.equal(store.snapshot().photoLimits["desk-total"].count, 1);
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
    { ...lost, when: [lost.when] },
    { ...found, question: ["contents"] },
    { ...lost, category: "unknown" },
  ]) {
    await assert.rejects(app.report("new", item), { status: 400 });
  }
});

test("a conditional dashboard follows paired updates and time-based pickup expiry", async () => {
  let time = now;
  const store = localStore();
  const writer = service(store, () => time);
  const reader = service(store, () => time);
  const match = await pair(writer);
  const tagFor = (version) => version;
  const poll = (user, previous) => reader.dashboard(user, false, { previous, tagFor });
  const owner = await poll("owner");
  const finder = await poll("finder");
  assert.deepEqual(await poll("finder", finder.tag), { tag: finder.tag });
  await writer.verify("owner", match.id, found.answer);
  const active = await poll("owner", owner.tag);
  assert.ok(active.dashboard.matches[0].code);
  assert.equal(active.tag, undefined);
  assert.ok((await poll("finder", finder.tag)).dashboard);
  time += 31 * 60 * 1000;
  const expired = await poll("owner", "active-response");
  assert.equal(expired.dashboard.matches[0].pickupExpired, true);
  assert.equal(expired.dashboard.matches[0].code, undefined);
  assert.ok(expired.tag);
  await writer.renew("owner", match.id);
  assert.ok((await poll("owner", expired.tag)).dashboard.matches[0].code);
});

test("paraphrased owner descriptions rank the right finder and unrelated reports stay quiet", async (t) => {
  const app = desk();
  const inventory = [
    ["Bag", "Blue shoulder satchel", "One buckle on the flap"],
    ["Bag", "Green tote", "Two handles on top"],
    ["Bottle", "Vacuum flask", "Dented base"],
    ["Bottle", "Travel cup", "Handle on the side"],
    ["Electronics", "In-ear earbuds", "Charging case"],
    ["Electronics", "Computer mouse", "Scroll wheel"],
    ["Clothing", "Hooded sweatshirt", "Front pouch"],
    ["Clothing", "Denim jacket", "Metal snaps"],
  ];
  for (const [category, title, description] of inventory)
    await app.report("finder", { ...found, category, title, description });
  const queries = [
    ["Bag", "My satchel", "The strap has brass buckles", 0],
    ["Bag", "Shopping carrier", "Pair of upright handles", 1],
    ["Bottle", "My thermos", "There was a dent underneath", 2],
    ["Bottle", "Coffee mug", "Used it during lectures", 3],
    ["Electronics", "Bluetooth earphones", "They fit inside my ears", 4],
    ["Electronics", "USB pointer", "Rubber scrolling wheel", 5],
    ["Clothing", "Missing hoodie", "Kangaroo pocket in front", 6],
    ["Clothing", "Jean coat", "Blue denim sleeves", 7],
    ["Bag", "Instrument case", "Left on top of the lockers", null],
    ["Bottle", "Water jug", "On the side of my bike", null],
    ["Electronics", "Power adapter", "Under the computer desk", null],
    ["Clothing", "Striped scarf", "Dropped near the front entrance", null],
  ];
  let first = 0, silent = 0, falseAlerts = 0;
  for (const [category, title, description, index] of queries) {
    await app.report(title, { ...lost, category, title, description });
    const { matches } = await app.dashboard(title);
    const alerts = matches.filter((m) => m.hasIdentifyingDetail);
    if (index === null) {
      falseAlerts += alerts.length;
    } else {
      const expected = inventory[index][1];
      first += Number(matches[0]?.title === expected);
      silent += Number(!alerts.some((m) => m.title === expected));
      falseAlerts += alerts.filter((m) => m.title !== expected).length;
    }
  }
  t.diagnostic(JSON.stringify({ first, genuine: 8, silent, falseAlerts, absent: 4 }));
  assert.deepEqual([first, silent, falseAlerts], [8, 0, 0]);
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

test("reconstructed inventory ranks seven counterparts first and leaves five absent items quiet", async () => {
  const app = desk();
  const inventory = [
    ["Bag", "Canvas satchel", "Waxed flap"],
    ["Bag", "Hiking pack", "Mesh trekking straps"],
    ["Bag", "Drawstring sack", "Braided cords"],
    ["Bottle", "Steel flask", "Hammered finish"],
    ["Bottle", "Travel mug", "Sliding lid"],
    ["Electronics", "Wireless headphones", "Padded earcups"],
    ["Electronics", "Gaming mouse", "Braided cable"],
    ["Keys", "Key ring", "Brass medallion"],
    ["Book", "Calculus textbook", "Spiral binding"],
  ];
  for (const [category, title, description] of inventory)
    await app.report("finder", { ...found, category, title, description });
  const queries = [
    [0, "Shoulder bag", "Waxed canvas"],
    [1, "Trail backpack", "Mesh straps"],
    [3, "Metal bottle", "Hammered steel"],
    [5, "Audio headset", "Wireless padded earcups"],
    [6, "USB pointer", "Gaming mouse"],
    [7, "House keys", "Brass medallion"],
    [8, "Math book", "Calculus spiral"],
  ];
  for (const [index, title, description] of queries) {
    const [category, expected] = inventory[index];
    await app.report(title, { ...lost, category, title, description });
    const [first] = (await app.dashboard(title)).matches;
    assert.equal(first?.title, expected, title);
    assert.equal(first.hasIdentifyingDetail, true);
  }
  for (const [category, title, description] of [
    ["Bag", "Leather purse", "Snap clasp"],
    ["Bottle", "Cycling bottle", "Squeeze nozzle"],
    ["Electronics", "Power bank", "Portable battery"],
    ["Clothing", "Rain jacket", "Foldaway hood"],
    ["Keys", "Car fob", "Rubber buttons"],
  ]) {
    await app.report(title, { ...lost, category, title, description });
    const { matches } = await app.dashboard(title);
    assert.ok(matches.every((m) => !m.hasIdentifyingDetail), title);
    assert.equal(matches.length, inventory.filter(([c]) => c === category).length);
  }
});

test("sparse and color-only leads survive, and a cross-location photo detail changes alert eligibility in either order", async () => {
  for (const ownerFirst of [true, false]) {
    for (const [place, attributes, expected] of [
      ["Library", [], false], ["Transit stop", [], undefined],
      ["Transit stop", ["teal"], false], ["Transit stop", ["heron"], true],
    ]) {
      const app = desk();
      const owner = () => app.report("owner", { ...lost, title: "Missing bag", description: "teal heron" });
      const finder = () => app.report("finder", { ...found, title: "Returned backpack",
        description: "small item", place },
        { status: "Fixture", attributes });
      for (const file of ownerFirst ? [owner, finder] : [finder, owner]) await file();
      const [match] = (await app.dashboard("owner")).matches;
      assert.equal(match?.hasIdentifyingDetail, expected);
    }
  }
});

test("shared accessory words keep a lead visible and a distinctive pattern can trigger an alert", async () => {
  for (const [description, attributes, shouldAlert] of [
    ["Rigid cover", [], false],
    ["Rigid herringbone cover", [], true],
    ["Rigid shell", ["cover"], false],
    ["Rigid shell", ["herringbone", "cover"], true],
  ]) {
    const app = desk();
    await app.report("owner", { ...lost, category: "Other", title: "Glasses case",
      description: "Herringbone cover" });
    await app.report("finder", { ...found, category: "Other", title: "Found object",
      description, place: "Transit stop" }, { status: "Fixture", attributes });
    const { matches } = await app.dashboard("owner");
    assert.equal(matches.length, 1, "A sparse cross-location lead stays available");
    assert.equal(matches[0].hasIdentifyingDetail, shouldAlert);
  }
});

test("a shared pattern distinguishes two umbrellas while the type alone stays a quiet lead", async () => {
  const app = desk();
  for (const [title, description] of [["Folding umbrella", "Tartan canopy"], ["Pocket umbrella", "Solid grey"]]) {
    await app.report("finder", { ...found, category: "Other", title, description });
  }
  await app.report("owner", { ...lost, category: "Other", title: "Rain brolly", description: "Plaid fabric" });
  const { matches } = await app.dashboard("owner");
  assert.equal(matches.length, 2);
  assert.equal(matches[0].title, "Folding umbrella");
  assert.equal(matches[0].hasIdentifyingDetail, true);
  assert.equal(matches[0].foundWhen, found.when);
  assert.equal(matches[1].hasIdentifyingDetail, false);
});

test("legacy matches retain stored strength and infer alert eligibility from displayed details", async () => {
  const store = localStore();
  const app = service(store, () => now);
  const match = await pair(app);
  for (const [details, expected] of [["black, library", false], ["black, satchel", true]]) {
    await store.run(async (tx) => {
      const old = await tx.get("matches", match.id);
      delete old.hasIdentifyingDetail;
      tx.put("matches", { ...old, sharedCount: 5, reasons: ["Shared details: " + details] });
    });
    const [row] = (await app.dashboard("owner")).matches;
    assert.equal(row.hasIdentifyingDetail, expected);
    assert.equal(row.sharedCount, 5);
  }
});

test("campus activity omits practice and private fields and counts a handoff only once", async () => {
  let time = now + 14000;
  const app = service(localStore(), () => time);
  await app.demo("visitor");
  assert.deepEqual(await app.campusActivity(), {open:0, recovered:0, recent:[]});
  await app.report("owner", lost);
  time += 100;
  await app.report("finder", found);
  assert.deepEqual(await app.campusActivity(), {open:2, recovered:0, recent:[
    {category:"Bag", event:"found", hour:now}, {category:"Bag",event:"lost",hour:now}
  ]});
  const [match] = (await app.dashboard("owner", false)).matches;
  await app.verify("owner", match.id, found.answer);
  const verifiedAt = time;
  const [ready] = (await app.dashboard("owner", false)).matches;
  assert.equal((await app.campusActivity()).open,0);
  time += 60000;
  await app.redeem("finder", match.id, ready.code);
  assert.deepEqual(await app.campusActivity(), {open:0, recovered:1, recent:[
    {category:"Bag", event:"returned", hour:now}
  ]});
  const [done] = (await app.dashboard("owner", false)).matches;
  assert.equal(done.verifiedAt,verifiedAt);
  assert.equal(done.recoveredAt,time);
});

test("only the verified pair can agree on a current proposal without extending the code", async () => {
  let time = now;
  const app = service(localStore(),()=>time);
  const {id} = await pair(app);
  const at = now + 3600000;
  const propose = {intent:"propose",revision:0,at};
  await assert.rejects(app.schedule("owner",id,propose),{status:409});
  await app.verify("owner",id,found.answer);
  await assert.rejects(app.schedule("other",id,propose),{status:404});
  for (const invalid of [now,now+8*86400000,null,"tomorrow"])
    await assert.rejects(app.schedule("owner",id,{...propose,at:invalid}),{status:400});
  await app.schedule("owner",id,propose);
  const accept = {intent:"accept",revision:1};
  await assert.rejects(app.schedule("owner",id,accept),{status:409});
  await app.schedule("finder",id,accept);
  assert.deepEqual((await app.dashboard("owner")).matches[0].plan,{at,mine:true,accepted:true});
  await assert.rejects(app.schedule("finder",id,accept),{status:409});
  await app.schedule("finder",id,{...propose,revision:2});
  time = at;
  await assert.rejects(app.schedule("owner",id,{...accept,revision:3}),{status:409});
  await app.schedule("owner",id,{intent:"cancel",revision:3});
  const expired = (await app.dashboard("finder")).matches[0];
  assert.equal(expired.plan,null);
  assert.equal(expired.pickupExpired,true);
  await app.renew("owner",id);
  await app.redeem("finder",id,(await app.dashboard("owner")).matches[0].code);
  await assert.rejects(app.schedule("owner",id,{...propose,revision:4}),{status:409});
});

test("verified claim reads related lost matches once and batches report reads where available", async () => {
  const store = localStore();
  let queries = 0;
  const batches = [];
  const instrumented = {run:work=>store.run(tx=>work({
    ...tx,
    async matchesForLost(lost) {
      queries++;
      return tx.find("matches","lost",lost);
    },
    async getMany(collection,ids) {
      batches.push(ids.length);
      return Promise.all(ids.map(id=>tx.get(collection,id)));
    },
  }))};
  const app = service(instrumented,()=>now);
  const match = await pair(app);
  await app.report("another-finder",{...found,answer:"orange notebook"});
  queries = 0;
  batches.length = 0;
  await app.verify("owner",match.id,found.answer);
  assert.equal(queries,1);
  assert.deepEqual(batches,[2,1]);
  const states=(await app.dashboard("owner")).matches.map(item=>item.state).sort();
  assert.deepEqual(states,["closed","verified"]);
});
