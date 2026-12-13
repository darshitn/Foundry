import assert from "node:assert/strict";
import { localStore } from "../lib/store.mjs";
import { service } from "../lib/recovery.mjs";

// Fictional student descriptions. Each search runs against the same inventory,
// including nearby lookalikes and items whose owner never shows up.
const sampleInventory = [
  ["Bag", "Library", "Black canvas backpack", "Front pocket, carabiner and a stitched star"],
  ["Bag", "Library", "Black canvas satchel", "Front zip pocket, magnetic clasp"],
  ["Bottle", "Cafeteria", "Silver thermos", "Brushed steel, dented base"],
  ["Bottle", "Cafeteria", "Silver bottle", "Steel bottle with a purple lid"],
  ["Electronics", "Lecture hall", "Scientific calculator", "Chipped corner of the slide cover"],
  ["Electronics", "Lecture hall", "Graphing calculator", "Rubber sleeve with a worn keypad"],
  ["Keys", "Transit stop", "Three brass keys", "Blue braided loop and a brass octopus"],
  ["Keys", "Transit stop", "Two spare keys", "Red cord and steel ring"],
  ["Book", "Library", "Green chemistry textbook", "Clothbound with uneven yellow page tabs"],
  ["Book", "Library", "Green economics textbook", "Glossy cover and plastic sleeve"],
  ["Clothing", "Sports complex", "Running windbreaker", "Reflective triangles on the cuffs"],
  ["Clothing", "Student centre", "Blue sweatshirt", "Embroidered heron near the hem"],
  ["Other", "Transit stop", "Folding umbrella", "Plaid sleeve and curved walnut grip"],
  ["Other", "Library", "Reading glasses", "Tortoiseshell frames in a rigid case"],
  ["Electronics", "Student centre", "Wireless earbuds", "Oval case with a scuffed hinge"],
  ["Other", "Cafeteria", "Ceramic cup", "Glazed handle with painted daisies"],
];
const sampleSearches = [
  [0, "Library", "My old knapsack", "Stitched star and a carabiner"],
  [1, "Library", "Missing canvas satchel", "Magnetic clasp"],
  [2, "Sports complex", "Flask", "Dent at the base"],
  [3, "Cafeteria", "Steel water bottle", "Purple lid"],
  [4, "Lecture hall", "Exam calculator", "Chipped slide cover"],
  [6, "Transit stop", "Apartment keys", "Brass octopus on a braided loop"],
  [8, "Library", "My chemistry book", "Clothbound, uneven tabs"],
  [10, "Sports complex", "Light jacket", "Triangles on cuffs"],
  [11, "Student centre", "Missing navy hoodie", "Embroidered heron"],
  [12, "Transit stop", "Rain brolly", "Tartan sleeve and walnut grip"],
  [14, "Sports complex", "My earphones", "Scuffed hinge on oval case"],
  [15, "Cafeteria", "Lost mug", "Painted daisies"],
  ["Bag", "Library", "Black backpack", "Black backpack from the library"],
  ["Book", "Library", "Lab journal", "Marbled spine and elastic band"],
  ["Other", "Transit stop", "Pencil case", "Transparent mesh"],
  ["Clothing", "Sports complex", "Red scarf", "Knitted tassels"],
  ["Bottle", "Cafeteria", "Glass flask", "Bamboo cap"],
  ["Keys", "Transit stop", "Campus office key", "Orange hexagonal cap"],
];
// Optional de-identified data. An index identifies an item even with duplicate titles.
const file = process.argv[2];
const {inventory,searches} = file
  ? JSON.parse(await (await import("node:fs/promises")).readFile(file,"utf8"))
  : {inventory:sampleInventory,searches:sampleSearches};
assert.ok(inventory.length && searches.length);
const now = Date.UTC(2026, 10, 15);
const store = localStore();
const ids = [];
const desk = service(store, () => now);
const when = new Date(now).toISOString();
for (const [index, [category, place, title, description]] of inventory.entries()) {
  const report = await desk.report("finder-" + index, { kind: "found", category, place, title, description,
    when, question: "marking", answer: "inside inscription " + index });
  ids.push(report.id);
}
let hits = 0;
let topHits = 0, absentAlerts = 0, falseAlerts = 0, trueCases = 0, absentCases = 0;
for (const [index, [expected, place, title, description]] of searches.entries()) {
  assert.ok(typeof expected === "string" || (Number.isInteger(expected) && ids[expected]), "Invalid search target at row "+index);
  const category = typeof expected === "number" ? inventory[expected][0] : expected;
  const user = "student-" + index;
  await desk.report(user, { kind: "lost", category, place, title, description, when });
  const { matches } = await desk.dashboard(user);
  const alerts = matches.filter(match => match.hasIdentifyingDetail);
  if (typeof expected === "number") {
    trueCases++;
    const foundIds = await store.run(async tx => Promise.all(alerts.map(async m=>(await tx.get("matches",m.id)).found)));
    if (foundIds[0] === ids[expected]) topHits++;
    if (foundIds.includes(ids[expected])) hits++;
    falseAlerts += foundIds.filter(id=>id!==ids[expected]).length;
  } else {
    absentCases++;
    if (alerts.length) absentAlerts++;
    falseAlerts += alerts.length;
  }
}
console.log({source:file?"provided data":"fictional",inventory:inventory.length,topHits,trueCases,absentAlerts,absentCases,falseAlerts,
  alertPrecision:hits+falseAlerts ? hits/(hits+falseAlerts):null,
  alertRecall:trueCases ? hits/trueCases:null});
if (!file) {
  assert.equal(topHits,trueCases);
  assert.equal(absentAlerts,0);
  assert.equal(falseAlerts,0);
}
