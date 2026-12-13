import { randomBytes } from "node:crypto";
import { check } from "./validation.mjs";

const lifetime = 45 * 60 * 1000;

export function pairedPractice(store, practice, clock = Date.now) {
  return async function run(user, id, action, input = {}) {
    if (action === "create") {
      id = randomBytes(16).toString("hex");
      await store.run(tx => tx.put("practiceRooms", { id, owner: user, until: clock() + lifetime }));
      return { id };
    }

    const {role, joined} = await store.run(async tx => {
      const room = await tx.get("practiceRooms", id);
      check(room && room.until > clock(), "Practice room unavailable or expired.", 404);
      if (room.owner === user) return {role:"owner", joined:Boolean(room.finder)};
      if (room.finder === user) return {role:"finder", joined:true};
      check(action === "join" && !room.finder, "This practice room is unavailable to this browser.", 404);
      tx.put("practiceRooms", { ...room, finder: user });
      return {role:"finder", joined:true};
    });

    const allowed = role === "owner" ? ["verify", "renew"] : ["redeem"];
    check(["read", "join"].includes(action) || allowed.includes(action),
      "This action belongs to the other participant.", 403);
    const namespace = "room-" + id;
    const state = await practice(namespace, "calculator", action === "read" || action === "join" ? "open" : action, input);
    const matches = state.matches.map(match => {
      const { code, ...shared } = match;
      return {
        ...shared, canClaim: role === "owner", canRedeem: role === "finder",
        ...(role === "owner" && code ? { code } : {}),
      };
    });
    return { id, role, joined, runId: state.runId, matches, message: state.message,
      ...(role === "owner" ? { hint: state.hint } : {}) };
  };
}
