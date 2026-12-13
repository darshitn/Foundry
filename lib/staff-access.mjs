import { createHash, timingSafeEqual } from "node:crypto";
import { check } from "./validation.mjs";

const digest = value => createHash("sha256").update(value).digest();

export function staffAccess(config = "", clock = Date.now) {
  const operators = new Map();
  if (config) {
    const credentials = JSON.parse(config);
    if (!credentials || typeof credentials !== "object" || Array.isArray(credentials))
      throw new Error("STAFF_ACCESS_KEYS must map operator names to access keys.");
    const used = new Set();
    for (const [operator, entry] of Object.entries(credentials)) {
      const legacy = typeof entry === "string";
      const key = legacy ? entry : entry?.key;
      const expires = legacy ? Infinity : Date.parse(entry?.expires);
      if (!legacy && (!Number.isFinite(expires) || !/T.*Z$/.test(entry?.expires) ||
          (entry?.disabled !== undefined && typeof entry.disabled !== "boolean")))
        throw new Error("Staff entries require a UTC expiry and optional boolean disabled flag.");
      if (!/^[a-zA-Z0-9_.-]{1,60}$/.test(operator) || typeof key !== "string" || !/^[a-f0-9]{64}$/.test(key))
        throw new Error("Each desk operator requires a name and a 64-character lowercase hex access key.");
      if (used.has(key)) throw new Error("Each operator requires a distinct staff key.");
      used.add(key);
      if (!entry.disabled) operators.set(operator, {hash:digest(key),expires});
    }
  }
  return header => {
    check(operators.size, "Staff review is unavailable on this desk.", 404);
    const match = /^Bearer ([a-zA-Z0-9_.-]{1,60}):([a-f0-9]{64})$/.exec(header ?? "");
    const key = match && operators.get(match[1]);
    check(key && timingSafeEqual(key.hash, digest(match[2])) && clock() < key.expires, "Staff credentials were refused.", 401);
    return match[1];
  };
}
