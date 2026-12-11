import { randomUUID } from "node:crypto";
import { localStore } from "./store.mjs";
import { service } from "./recovery.mjs";
import { assessMatch } from "./matching.mjs";
import { check } from "./validation.mjs";

import { fieldCases } from "../public/practice-index.js";

const rehearsalClues = {
  umbrella: ["marking", "rain parade"], sketchbook: ["contents", "pressed fern"],
  charger: ["marking", "comet eleven"], scarf: ["marking", "winter wren"],
  thermos: ["marking", "cedar noon"], tote: ["contents", "paper windmill"],
  fob: ["marking", "hazel path"], jacket: ["contents", "cinema stub"],
  pencilcase: ["contents", "copper nib"], atlas: ["contents", "blue tram ticket"],
  timer: ["marking", "minute meadow"], lunchbox: ["marking", "maple fox"],
};
const cases = {
  ...Object.fromEntries(Object.entries(fieldCases).map(([id, item]) =>
    [id, { ...item, question: rehearsalClues[id][0], clue: rehearsalClues[id][1] }])),
  calculator: {
    category: "Electronics", place: "Lecture hall",
    lost: ["My scientific calculator", "The slide cover has a chipped corner."],
    found: ["Found scientific calculator", "Chipped plastic slide cover near the keypad."],
    question: "marking", clue: "orbit seven",
  },
  bottle: {
    category: "Bottle", place: "Sports complex", foundPlace: "Cafeteria", delayed: "found",
    lost: ["Missing flask", "Dented near the base."],
    found: ["Steel bottle", "Brushed metal finish."],
    question: "marking", clue: "lunar tide",
  },
  keys: {
    category: "Keys", place: "Transit stop", delayed: "found",
    lost: ["Lost brass keys", "Attached to a braided blue loop."],
    found: ["Keys at the bus stop", "Three brass keys with braided cord."],
    question: "marking", clue: "orchard six",
  },
  earbuds: {
    category: "Electronics", place: "Student centre",
    lost: ["White wireless earbuds", "Oval charging case with a scuffed hinge."],
    found: ["Earbuds in charging case", "White shell with a scuffed hinge."],
    question: "marking", clue: "quiet comet",
  },
  textbook: {
    category: "Book", place: "Library", delayed: "lost",
    lost: ["Annotated green textbook", "Clothbound book with staggered page tabs."],
    found: ["Green clothbound textbook", "Tabbed pages and a worn spine."],
    question: "contents", clue: "folded train ticket",
  },
};

cases.intake = { ...cases.calculator, fullIntake: true };
function fixture(spec, kind, start) {
  const [title, description] = spec[kind];
  return { kind, title, description, category: spec.category,
    place: kind === "found" ? spec.foundPlace ?? spec.place : spec.place,
    when: new Date(start - (kind === "lost" ? 40 : 10) * 60000).toISOString(),
    ...(kind === "found" ? { question: spec.question, answer: spec.clue } : {}),
    ...(kind === "found" && spec.fullIntake ? { listOnBoard: true, pickupPlace: "Library" } : {}) };
}

// Each session/case owns one bounded, transactional snapshot. Actions use the same
// recovery service as a live filing, with two local roles and no live inbox writes.
export function practiceLibrary(store, clock = Date.now) {
  return async function run(user, caseId, action, input = {}) {
    check(Object.hasOwn(cases, caseId), "Unknown practice case.", 404);
    const spec = cases[caseId];
    const key = user + "-" + caseId;
    return store.run(async tx => {
      let run = await tx.get("practiceRuns", key);
      if (!run && action === "read") return { opened: false };
      const create = !run || action === "reset";
      if (create) {
        check(action === "open" || action === "reset", "Open this practice case first.", 409);
        if (action === "reset") check(run && input.runId === run.runId, "Case already restarted.", 409);
        run = { id: key, runId: randomUUID(), started: clock(), advanced: false, data: {} };
      }
      if (!["open","read","reset"].includes(action))
        check(input.runId === run.runId, "This practice case has restarted.", 409);
      const memory = localStore(undefined, run.data);
      const desk = service(memory, () => clock() + (run.timeShift ?? 0));
      async function file(kind, observation) {
        const data = fixture(spec, kind, run.started);
        if (observation) data.reviewedAttributes = ["dent"];
        return desk.report(kind === "lost" ? "owner" : "finder", data,
          observation ? { status: "Pre-reviewed practice photo", attributes: ["dent"] } : null);
      }
      if (create && !spec.fullIntake) {
        for (const kind of ["found","lost"]) if (spec.delayed !== kind) await file(kind);
      }
      let message;
      if (action === "filefound" || action === "filelost") {
        check(spec.fullIntake, "This case uses prepared reports.");
        const kind = action === "filefound" ? "found" : "lost";
        check(kind === "found" || run.filedFound, "File the found report first.", 409);
        const flag = kind === "found" ? "filedFound" : "filedLost";
        if (!run[flag]) { await file(kind); run[flag] = true; }
      } else if (action === "advance") {
        check(spec.delayed, "This case has no pending report.");
        if (!run.advanced) { await file(spec.delayed, caseId === "bottle"); run.advanced = true; }
      } else if (action === "wait") {
        check(caseId === "timer", "This case has no timed pickup.");
        if (!run.timeShift) {
          const { matches } = await desk.dashboard("owner", false);
          check(matches[0]?.code, "Verify the claim before advancing the practice clock.", 409);
          run.timeShift = 31 * 60000;
        }
      } else if (action === "verify") {
        ({message} = await desk.verify("owner", input.matchId, input.answer));
      } else if (action === "redeem") {
        ({message} = await desk.redeem("finder", input.matchId, input.code));
      } else if (action === "renew") {
        ({message} = await desk.renew("owner", input.matchId));
      } else check(["open","read","reset"].includes(action), "Unknown practice action.", 404);
      const owner = await desk.dashboard("owner", false);
      const finder = await desk.dashboard("finder", false);
      if (create || !["open","read"].includes(action)) {
        run.data = memory.snapshot();
        tx.put("practiceRuns", run);
      }
      const before = caseId === "bottle" && assessMatch(fixture(spec,"lost",run.started), fixture(spec,"found",run.started));
      const pendingIntake = spec.fullIntake && (!run.filedFound ? "found" : !run.filedLost ? "lost" : null);
      return { caseId, ...(caseId === "timer" ? { waited: Boolean(run.timeShift) } : {}), ...(spec.fullIntake ? {
          pendingIntake, listings: await desk.foundBoard(),
          draft: pendingIntake ? spec[pendingIntake] : undefined,
        } : {}), runId: run.runId, opened: true, demo: true, advanced: run.advanced,
        pending: spec.delayed && !run.advanced ? spec.delayed : null, message, hint: spec.clue,
        beforeReasons: before?.reasons ?? [], reports: [...owner.reports,...finder.reports],
        matches: owner.matches.map(match => ({...match, canRedeem: true})) };
    });
  };
}
