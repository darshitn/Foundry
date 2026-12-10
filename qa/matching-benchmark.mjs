import assert from "node:assert/strict";
import { matcherFor } from "../lib/matching.mjs";

// Test just the comparison stage. No storage, networking, or provider calls.
const report = {
  title: "Campus umbrella", description: "Missing curved grip and chequered finish",
  attributes: ["tartan", "walnut", "wooden"], place: "Library",
  category: "Other", when: "2026-12-01",
};
for (const kind of ["lost", "found"]) {
  const incoming = { ...report, kind };
  const candidates = Array.from({ length: 500 }, (_, index) => ({
    ...report,
    kind: kind === "lost" ? "found" : "lost",
    title: "Brolly " + index,
    description: index % 2 ? "Checked cover with walnut handle" : "Wooden frame and tartan cover",
    place: index % 3 ? "Cafeteria" : "Library",
    attributes: index % 2 ? ["curved", "walnut"] : [],
  }));
  const independent = () => candidates.map((candidate) => matcherFor(incoming)(candidate));
  const reused = () => candidates.map(matcherFor(incoming));
  assert.deepEqual(reused(), independent());

  const samples = { independent: [], reused: [] };
  for (let run = 0; run < 35; run++) {
    // Alternate order and exclude the first five warm-up pairs.
    for (const compare of run % 2 ? [independent, reused] : [reused, independent]) {
      const start = performance.now();
      compare();
      if (run >= 5) samples[compare.name].push(performance.now() - start);
    }
  }
  for (const [strategy, durations] of Object.entries(samples)) {
    durations.sort((a, b) => a - b);
    console.log({ kind, strategy, candidates: candidates.length, runs: durations.length,
      medianMs: +((durations[14] + durations[15]) / 2).toFixed(2),
      p95Ms: +durations[28].toFixed(2) });
  }
}
