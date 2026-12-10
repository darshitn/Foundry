import { identifyingDetail } from "./matching.mjs";
import { hasActivePickup, hasPickupAttempts, maxPickupAttempts } from "./pickup.mjs";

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
    canClaim: match.owner === user,
    canRedeem: match.finder === user || demo,
    code: match.owner === user && activePickup ? match.code : undefined,
    pickupExpired: match.state === "verified" && hasPickupAttempts(match) && !activePickup,
    pickupLocked: match.state === "verified" && match.redeemTries >= maxPickupAttempts,
  };
}
