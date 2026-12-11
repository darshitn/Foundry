import { identifyingDetail } from "./matching.mjs";
import { hasActivePickup, hasPickupAttemptsRemaining, maxPickupAttempts } from "./pickup.mjs";

const shortReference = (id) => id.replaceAll("-", "").slice(0, 6).toUpperCase();

export function reportView(report) {
  return {
    id: report.id,
    ref: shortReference(report.id),
    title: report.title,
    kind: report.kind,
    category: report.category,
    place: report.place,
    when: report.when,
    created: report.created,
    state: report.state,
    description: report.description,
    attributes: report.attributes,
    imageStatus: report.imageStatus,
  };
}

export function matchView(match, user, demo, now) {
  // Older cases stored shared details only in the displayed reasons.
  const legacyDetails = match.hasIdentifyingDetail === undefined
    ? (match.reasons.find((r) => r.startsWith("Shared details: ")) ?? "")
        .slice("Shared details: ".length).split(", ").filter(Boolean)
    : [];
  const activePickup = hasActivePickup(match, now);
  return {
    id: match.id,
    ref: shortReference(match.id),
    lost: match.lost,
    title: match.title,
    lostTitle: match.lostTitle,
    place: match.place,
    foundWhen: match.foundWhen,
    reasons: match.reasons,
    ...(match.photoDetails?.length ? { photoDetails: match.photoDetails } : {}),
    sharedCount: match.sharedCount ?? legacyDetails.length,
    hasIdentifyingDetail: match.hasIdentifyingDetail ?? identifyingDetail(legacyDetails),
    state: match.state,
    question: match.question,
    attempts: match.attempts,
    created: match.created,
    verifiedAt: match.verifiedAt,
    returnedAt: match.returnedAt,
    canClaim: match.owner === user,
    canRedeem: match.finder === user || demo,
    code: match.owner === user && activePickup ? match.code : undefined,
    ...(match.state === "verified" && match.pickupPlace ? { pickupPlace: match.pickupPlace } : {}),
    pickupExpired: match.state === "verified" && hasPickupAttemptsRemaining(match) && !activePickup,
    pickupLocked: match.state === "verified" && match.redeemTries >= maxPickupAttempts,
  };
}

function byMatchStrength(a, b) {
  return Number(b.hasIdentifyingDetail) - Number(a.hasIdentifyingDetail) ||
    b.reasons.length - a.reasons.length ||
    b.sharedCount - a.sharedCount ||
    b.created - a.created ||
    a.title.localeCompare(b.title);
}

export async function readDashboard(tx, { user, scope, demo, conditional, clock }) {
  let tag;
  if (conditional) {
    const key = demo ? scope : "campus-" + user;
    const revision = await tx.get("deskVersions", key);
    tag = conditional.tagFor(revision?.version ?? "initial");
    if (tag === conditional.previous) return { tag };
  }

  const inScope = record => record.scope === scope;
  const reports = (await tx.find("reports", "owner", user)).filter(inScope);
  const finder = demo ? "desk-" + user : user;
  const found = (await tx.find("matches", "finder", finder)).filter(inScope);
  const lost = (await tx.find("matches", "owner", user)).filter(inScope);
  const byId = new Map([...found, ...lost].map(match => [match.id, match]));
  const visible = [...byId.values()];
  const now = clock();

  // A pickup code can expire without a write. Its visibility must be rechecked.
  if (conditional && visible.some(match => hasActivePickup(match, now))) tag = undefined;
  const matches = visible.map(match => matchView(match, user, demo, now)).sort(byMatchStrength);
  reports.sort((a, b) => b.created - a.created);
  const dashboard = {
    reports: reports.map(reportView),
    matches,
    demo,
    sharedClue: Boolean(demo && reports[0]?.sharedClue),
  };
  return conditional ? { dashboard, tag } : dashboard;
}
