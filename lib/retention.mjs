import { randomUUID } from "node:crypto";
import { day } from "./session-access.mjs";

const liveLifetime = 90 * day;
const practiceLifetime = 30 * day;
const expiringCollections = ["writeLimits", "networkLimits", "photoLimits", "recoveryKeys", "practiceRooms"];

async function activeOwners({tx, now, apply, remove}) {
  const active = new Set();
  for (const row of await tx.all("sessions")) {
    if (row.seen > now - liveLifetime || row.keyUntil > now) active.add(row.owner);
    else if (!row.legacy) await remove("sessions", row.id);
    // Preserve a tombstone so a retired legacy cookie cannot recreate the session.
    else if (apply && !row.revoked)
      tx.put("sessions", {id: row.id, legacy: true, revoked: true, until: now});
  }
  return active;
}

async function retireTemporaryData({tx, now, apply, remove}) {
  for (const collection of expiringCollections) {
    for (const row of await tx.all(collection))
      if (row.until <= now) await remove(collection, row.id);
  }
  for (const row of await tx.all("photoReviews")) {
    const entries = row.entries.filter(entry => entry.until > now);
    if (!entries.length) await remove("photoReviews", row.id);
    else if (apply && entries.length !== row.entries.length) tx.put("photoReviews", {...row, entries});
  }
  for (const row of await tx.all("practiceRuns")) {
    const ttl = row.id.startsWith("room-") ? 45 * 60000 : practiceLifetime;
    if ((row.updated ?? row.started) <= now - ttl) await remove("practiceRuns", row.id);
  }
}

function protectedReports(matches, active, now) {
  const protectedIds = new Set();
  for (const match of matches) {
    if (match.scope !== "campus") continue;
    const ongoing = match.state === "verified" || match.state === "review";
    const keepReturn = match.state === "recovered" && (!match.recoveredAt ||
      active.has(match.owner) || active.has(match.finder) || match.recoveredAt > now - liveLifetime);
    if (ongoing || keepReturn) {
      protectedIds.add(match.lost);
      protectedIds.add(match.found);
    }
  }
  return protectedIds;
}

async function retireReports({tx, now, remove}, active, protectedIds, changed) {
  const retired = new Set();
  for (const report of await tx.all("reports")) {
    const live = report.scope === "campus";
    if (live && (active.has(report.owner) || report.state === "reserved" || protectedIds.has(report.id))) continue;
    const cutoff = now - (live ? liveLifetime : practiceLifetime);
    if (!Number.isFinite(report.created) || (report.recoveredAt ?? report.created) > cutoff) continue;
    retired.add(report.id);
    changed.add(live ? "campus-" + report.owner : report.scope);
    if (live) changed.add("activity");
    await remove("reports", report.id);
  }
  return retired;
}

async function retireCases(run, active) {
  const {tx, now, remove, apply} = run;
  const changed = new Set();
  const matches = await tx.all("matches");
  const retained = protectedReports(matches, active, now);
  const retired = await retireReports(run, active, retained, changed);
  for (const match of matches) {
    if (!retired.has(match.lost) && !retired.has(match.found)) continue;
    if (match.scope === "campus") {
      changed.add("campus-" + match.owner);
      changed.add("campus-" + match.finder);
    }
    await remove("matches", match.id);
  }
  if (apply) for (const id of changed) tx.put("deskVersions", {id, version:randomUUID()});
}

// Scheduled maintenance only. The default is a read-only inventory.
export function retireInactive(store, {now=Date.now(), apply=false, auditDays}={}) {
  if (auditDays !== undefined && (!Number.isSafeInteger(auditDays) || auditDays < 1 || auditDays > 3650))
    throw new Error("Audit retention must be 1 to 3650 days.");
  return store.run(async tx => {
    const counts = {};
    const remove = async (collection,id) => {
      counts[collection] = (counts[collection] ?? 0)+1;
      if (apply) await tx.remove(collection,id);
    };
    if (auditDays !== undefined) {
      for (const event of await tx.all("reviewEvents"))
        if (Number.isFinite(event.at) && event.at <= now - auditDays*day)
          await remove("reviewEvents",event.id);
    }
    const run = {tx, now, apply, remove};
    const active = await activeOwners(run);
    await retireTemporaryData(run);
    await retireCases(run, active);
    return counts;
  });
}

export function scheduleRetention(store, {apply=true, auditDays}={}) {
  const run = async () => {
    try {
      const counts = await retireInactive(store,{apply,auditDays});
      console.info("Foundry retention",apply ? "applied" : "preview",counts);
    } catch (error) { console.error("Retention run failed",error.name); }
  };
  void run();
  const timer = setInterval(run,day);
  timer.unref();
  return timer;
}
