import assert from "node:assert/strict";
import test from "node:test";
import { matcherFor } from "../lib/matching.mjs";

test("one filing keeps photo attribution and reasons specific to each candidate", () => {
  const incoming = {
    kind: "lost", category: "Other", when: "2026-12-01", place: "Library",
    title: "Umbrella", description: "Wooden handle", attributes: ["tartan"],
  };
  const patterned = {
    ...incoming, kind: "found", place: "Cafeteria",
    title: "Brolly", description: "Plaid sleeve", attributes: [],
  };
  const wooden = { ...patterned, description: "Wooden handle" };
  for (const kind of ["lost", "found"]) {
    const match = matcherFor({ ...incoming, kind });
    const opposite = kind === "lost" ? "found" : "lost";
    const first = { ...patterned, kind: opposite };
    assert.equal(match({ ...first, when: "2026-06-01" }), undefined);
    assert.deepEqual(match(first).photoDetails, ["plaid"]);
    const other = match({ ...wooden, kind: opposite });
    assert.equal(other.photoDetails, undefined);
    assert.equal(other.sharedCount, 3);
    assert.equal(other.hasIdentifyingDetail, true);
    assert.deepEqual(match(first).photoDetails, ["plaid"]);
  }
});
