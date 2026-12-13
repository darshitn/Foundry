import { randomUUID } from "node:crypto";
import { service } from "./recovery.mjs";
import { localStore } from "./store.mjs";

async function seed(store, now) {
  // Use the normal report, match and claim paths to produce two held claims.
  const desk = service(store, () => now);
  const common = { category:"Bag", place:"Library", when:new Date(now).toISOString(),
    description:"Black canvas backpack with waxed fabric and brass zipper." };
  for (const bag of ["A", "B"]) {
    await desk.report("finder-" + bag, { ...common, kind:"found", title:"Library backpack " + bag,
      question:"contents", answer:"violet notebook" });
  }
  await desk.report("owner", { ...common, kind:"lost", title:"Missing library backpack" });
  const [match] = (await desk.dashboard("owner")).matches;
  await desk.verify("owner", match.id, "violet notebook");
}

export function staffPractice(store, clock = Date.now) {
  return (user, input) => store.run(async tx => {
    // Same storage collection and expiry as the other browser-private exercises.
    const id = user + "-staff";
    const saved = await tx.get("practiceRuns", id);
    const now = clock();
    const fresh = !saved || input.reset === true;
    const scenario = fresh ? { id, runId:randomUUID(), started:now } : saved;
    const practice = localStore(undefined, scenario.data);
    if (fresh) await seed(practice, now);
    const desk = service(practice, clock);
    let message;
    if (input.matchId) {
      if (input.runId !== scenario.runId) {
        return { ...(await read(desk, scenario)), message:"The practice desk was restarted. Review the current claims." };
      }
      ({ message } = await desk.resolveReview(input.matchId, input.decision, "Practice reviewer"));
    }
    if (fresh || input.matchId) tx.put("practiceRuns", { ...scenario, updated:now, data:practice.snapshot() });
    return { ...(await read(desk, scenario)), message };
  });
}

async function read(desk, scenario) {
  return { runId:scenario.runId, reviews:await desk.reviewQueue(), history:await desk.reviewHistory() };
}
