import { hasActivePickup, hasPickupAttemptsRemaining } from "./pickup.mjs";
import { identifyingDetail } from "./matching.mjs";

const short = (id) => id.replaceAll("-", "").slice(0, 6).toUpperCase();

export function reportView(r) {
  return {
    id: r.id,
    ref: short(r.id),
    title: r.title,
    kind: r.kind,
    category: r.category,
    place: r.place,
    when: r.when,
    created: r.created,
    state: r.state,
    description: r.description,
    attributes: r.attributes,
    imageStatus: r.imageStatus,
  };
}

export function matchView(m, user, demo, now) {
  // Older cases stored shared details only in the displayed reasons.
  const legacyDetails = m.hasIdentifyingDetail === undefined
    ? (m.reasons.find((r) => r.startsWith("Shared details: ")) ?? "")
        .slice("Shared details: ".length).split(", ").filter(Boolean)
    : [];
  return {
    id: m.id,
    ref: short(m.id),
    lost: m.lost,
    title: m.title,
    lostTitle: m.lostTitle,
    place: m.place,
    foundWhen: m.foundWhen,
    reasons: m.reasons,
    ...(m.photoDetails?.length ? { photoDetails: m.photoDetails } : {}),
    ...(m.photoImpact ? { photoImpact: m.photoImpact } : {}),
    sharedCount: m.sharedCount ?? legacyDetails.length,
    hasIdentifyingDetail: m.hasIdentifyingDetail ?? identifyingDetail(legacyDetails),
    state: m.state,
    ...(m.reviewDecision ? { reviewDecision: m.reviewDecision } : {}),
    question: m.question,
    attempts: m.attempts,
    created: m.created,
    ...(m.state === "recovered" ? { verifiedAt: m.verifiedAt, recoveredAt: m.recoveredAt } : {}),
    ...(m.scope === "campus" && m.state === "verified" && hasPickupAttemptsRemaining(m) ? {
      planRevision:m.planRevision ?? 0,
      plan:m.plan ? {at:m.plan.at, mine:m.plan.by === user, accepted:m.plan.accepted} : null,
    } : {}),
    canClaim: m.owner === user,
    canRedeem: m.finder === user || demo,
    code:
      m.owner === user &&
      hasActivePickup(m, now)
        ? m.code
        : undefined,
    pickupExpired:
      m.state === "verified" &&
      hasPickupAttemptsRemaining(m) &&
      !(m.codeExpires > now),
    pickupLocked: m.state === "verified" && !hasPickupAttemptsRemaining(m),
  };
}
