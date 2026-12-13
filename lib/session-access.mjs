import { createHash, randomBytes } from "node:crypto";
import { check } from "./validation.mjs";

export const day = 86400000;
const lifetime = 30 * day;
const digest = value => createHash("sha256").update(value).digest("hex");
const fresh = () => "v2." + randomBytes(32).toString("hex");

export function sessionAccess(store, clock = Date.now) {
  function record(token, owner) {
    const id = digest(token);
    return {id, owner:owner ?? id, seen:clock(), until:clock()+lifetime,
      legacy:!token.startsWith("v2.")};
  }
  return {
    async open(token, read) {
      return store.run(async tx => {
        const existing = token && await tx.get("sessions", digest(token));
        if (existing && !existing.revoked && existing.until > clock()) {
          const refresh = clock() - existing.seen >= day;
          if (refresh) tx.put("sessions",{...existing,seen:clock(),until:clock()+lifetime});
          return {user:existing.owner, id:existing.id, cookie:refresh ? token : undefined};
        }
        // Adopt cookies issued before server-side sessions were introduced once.
        const legacy = !existing && token && !token.startsWith("v2.");
        check(read || legacy, "Session ended. Reload the desk before submitting.", 401);
        const cookie = legacy ? token : fresh();
        const row = record(cookie);
        tx.put("sessions",row);
        return {user:row.owner,id:row.id,cookie};
      });
    },
    async issue(id) {
      const key = randomBytes(24).toString("hex");
      const hash = digest(key);
      return store.run(async tx => {
        const current = await tx.get("sessions",id);
        check(current && !current.revoked && current.until > clock(), "Session ended.", 401);
        const until = clock()+90*day;
        tx.put("recoveryKeys",{id:hash,session:id,until});
        tx.put("sessions",{...current,keyHash:hash,keyUntil:until});
        return {key,until};
      });
    },
    async restore(id, key) {
      const message = "This key is invalid, expired or already used.";
      check(typeof key === "string" && /^[a-f0-9]{48}$/.test(key),message,400);
      const hash = digest(key);
      return store.run(async tx => {
        const saved = await tx.get("recoveryKeys",hash);
        check(saved?.until > clock(),message,400);
        const prior = await tx.get("sessions",saved.session);
        check(prior?.keyHash === hash && !prior.revoked,message,400);
        const target = await tx.get("sessions",id);
        check(target && !target.revoked && target.until > clock(), "Session ended.",401);
        check(prior.owner !== target.owner, "Your reports are already open in this browser.",409);
        check(!(await tx.find("reports","owner",target.owner)).some(r=>r.scope==="campus"),
          "This browser has its own reports. Restore in an empty browser profile.",409);
        const token = fresh();
        for (const session of [prior,target])
          tx.put("sessions",{id:session.id,revoked:true,legacy:session.legacy,until:clock()});
        tx.put("recoveryKeys",{id:hash,until:clock()});
        tx.put("sessions",record(token,prior.owner));
        return token;
      });
    }
  };
}
