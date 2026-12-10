// Evaluation only. Keep these reports outside the matcher tuning fixtures.
import { service } from "../lib/recovery.mjs";
import { localStore } from "../lib/store.mjs";

const now = Date.UTC(2026, 11, 10);
const desk = service(localStore(), () => now);
const base = { when: new Date(now).toISOString(), place: "Library" };
const found = [
  ["Other", "Folding umbrella", "Wooden crook handle and tartan cover"],
  ["Other", "Compact camera", "Wrist loop and cracked lens cap"],
  ["Keys", "Brass house keys", "Attached to a tiny enamel otter"],
  ["Keys", "Bike lock key", "Plain black rubber head"],
  ["Book", "Field notebook", "Graph paper and a copper spiral"],
  ["Book", "Bird guide", "Illustrated paperback, feather bookmark"],
];
for (const [category, title, description] of found)
  await desk.report("finder", { ...base, category, title, description,
    kind: "found", question: "marking", answer: "private comet" });

const queries = [
  ["Other", "Rain brolly", "Plaid sleeve over a hooked timber grip", 0],
  ["Other", "My little camera", "Lens cover is split", 1],
  ["Keys", "Apartment set", "Little otter charm", 2],
  ["Keys", "Cycle key", "Black head on it", 3],
  ["Book", "Lab notes", "Squared sheets with copper binding", 4],
  ["Book", "Wildlife handbook", "I keep a feather between the pages", 5],
  ["Other", "Spectacle case", "A rigid cover for my reading glasses", null],
  ["Keys", "Mailbox opener", "On a purple lanyard", null],
  ["Book", "Poetry anthology", "Clothbound with a ribbon", null],
];
let first = 0, alerted = 0, unrelatedAlerts = 0, absentWithAlerts = 0;
for (const [category, title, description, index] of queries) {
  await desk.report(title, { ...base, category, title, description, kind: "lost" });
  const { matches } = await desk.dashboard(title);
  const expected = index === null ? undefined : found[index][1];
  const alerts = matches.filter((m) => m.hasIdentifyingDetail);
  if (expected) {
    first += Number(matches[0]?.title === expected);
    alerted += Number(alerts.some((m) => m.title === expected));
  } else if (alerts.length) absentWithAlerts++;
  unrelatedAlerts += alerts.filter((m) => m.title !== expected).length;
}
console.log({ genuine: 6, first, alerted, silent: 6 - alerted, absent: 3,
  absentWithAlerts, unrelatedAlerts });
