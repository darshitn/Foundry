import { randomUUID } from "node:crypto";
import { localStore } from "./store.mjs";
import { service } from "./recovery.mjs";
import { assessMatch } from "./matching.mjs";
import { check } from "./validation.mjs";

const cases = {
  calculator: {
    category: "Electronics", place: "Lecture hall",
    lost: ["My scientific calculator", "The slide cover has a chipped corner."],
    found: ["Found scientific calculator", "Chipped plastic slide cover near the keypad."],
    question: "marking", clue: "orbit seven",
  },
  wallet: {
    category: "Other", place: "Lecture hall",
    lost: ["Brown leather wallet", "Bifold with cream stitching along the edges."],
    found: ["Brown bifold wallet", "Worn leather and cream stitching under a lecture seat."],
    question: "contents", clue: "pressed maple leaf",
  },
  glasses: {
    category: "Other", place: "Library",
    lost: ["Tortoiseshell glasses", "Rounded frames with a green felt case."],
    found: ["Tortoiseshell reading glasses", "Green felt case beside the window."],
    question: "marking", clue: "tiny silver moon",
  },
  umbrella: {
    category: "Other", place: "Cafeteria",
    lost: ["Teal folding umbrella", "Tan wrist strap and a brass snap."],
    found: ["Teal umbrella", "Folding canopy with a tan strap and brass snap."],
    question: "marking", clue: "three gold stars",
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

cases.tour = { ...cases.calculator, delayed: "both" };

function fixture(spec, kind, start) {
  const [title, description] = spec[kind];
  return { kind, title, description, category: spec.category,
    place: kind === "found" ? spec.foundPlace ?? spec.place : spec.place,
    when: new Date(start - (kind === "lost" ? 40 : 10) * 60000).toISOString(),
    ...(kind === "found" ? { question: spec.question, answer: spec.clue } : {}) };
}

function pendingReport(spec, run) {
  if (!spec.delayed || run.advanced) return null;
  if (spec.delayed === "both") return run.lostFiled ? "found" : "lost";
  return spec.delayed;
}

async function advancePractice(caseId, run, input, file) {
  const spec = cases[caseId];
  check(spec.delayed, "This case has no pending report.");
  const pending = pendingReport(spec, run);
  if (caseId === "tour") {
    check(["lost","found"].includes(input.kind), "Choose a practice report.");
    if (input.kind === "found") check(run.lostFiled, "File the lost report first.", 409);
    if (input.kind !== pending) return; // A repeated filing already succeeded.
  }
  if (!pending) return;
  await file(pending, caseId === "bottle");
  if (caseId === "tour" && pending === "lost") run.lostFiled = true;
  else run.advanced = true;
}

async function practiceView(desk, run, caseId, message) {
  const spec = cases[caseId];
  const owner = await desk.dashboard("owner", false);
  const finder = await desk.dashboard("finder", false);
  const pending = pendingReport(spec, run);
  const before = caseId === "bottle" && assessMatch(
    fixture(spec, "lost", run.started), fixture(spec, "found", run.started));
  return {
    caseId, runId: run.runId, opened:true, demo:true, advanced:run.advanced,
    pending, message, hint:spec.clue,
    ...(caseId === "tour" && pending ? {draft:fixture(spec,pending,run.started)} : {}),
    beforeReasons:before?.reasons ?? [],
    reports:[...owner.reports,...finder.reports],
    // Scheduling belongs to the live desk. Practice rooms accept pickup actions only.
    matches:owner.matches.map(({plan, planRevision, ...match}) => ({...match, canRedeem:true})),
  };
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
      const desk = service(memory, clock);
      async function file(kind, observation) {
        const data = fixture(spec, kind, run.started);
        if (observation) data.reviewedAttributes = ["dent"];
        return desk.report(kind === "lost" ? "owner" : "finder", data,
          observation ? { status: "Pre-reviewed practice photo", attributes: ["dent"] } : null);
      }
      if (create && caseId !== "tour") {
        for (const kind of ["found","lost"]) if (spec.delayed !== kind) await file(kind);
      }
      let message;
      if (action === "advance") {
        await advancePractice(caseId, run, input, file);
      } else if (action === "verify") {
        ({message} = await desk.verify("owner", input.matchId, input.answer));
      } else if (action === "redeem") {
        ({message} = await desk.redeem("finder", input.matchId, input.code));
      } else if (action === "renew") {
        ({message} = await desk.renew("owner", input.matchId));
      } else check(["open","read","reset"].includes(action), "Unknown practice action.", 404);
      const snapshot = await practiceView(desk, run, caseId, message);
      if (create || !["open","read"].includes(action)) {
        run.updated = clock();
        run.data = memory.snapshot();
        tx.put("practiceRuns", run);
      }
      return snapshot;
    });
  };
}
