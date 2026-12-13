import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { candidateWindow, categories, matcherFor, normalized, places } from "./matching.mjs";
import { check, field } from "./validation.mjs";
import { matchView, reportView } from "./dashboard-views.mjs";
import { photoFingerprint } from "./photo-reviews.mjs";

export { Problem } from "./validation.mjs";
export { categories, evidence, places } from "./matching.mjs";

const deriveKey = promisify(scrypt);

export const questions = {
  contents: "What distinctive item was inside?",
  marking: "What private marking or inscription is on it?",
  attachment: "What distinctive accessory was attached?",
};
async function secret(value, salt) {
  return (await deriveKey(normalized(value), salt, 32)).toString("hex");
}
function same(a, b) {
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}
const identifier = (...parts) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
const claimAttemptLimit = 3;
const pickupLifetime = 30 * 60 * 1000;
function issuePickup(match, now) {
  const previous = match.code;
  do {
    match.code = String(randomInt(10000000, 100000000));
  } while (match.code === previous);
  match.codeExpires = now + pickupLifetime;
}
function checkPrivateAnswer(report, answer) {
  const visible = [report.title, report.description, ...report.attributes].join(" ");
  check(!normalized(visible).includes(normalized(answer)),
    "Keep the private answer out of shared descriptions and visual details.");
}

async function newReport(owner, scope, input, vision, now) {
  check(["lost", "found"].includes(input.kind), "Choose lost or found.");
  check(
    categories.includes(input.category) && places.includes(input.place),
    "Choose a listed category and location.",
  );
  const when = typeof input.when === "string" ? Date.parse(input.when) : NaN;
  check(
    Number.isFinite(when) &&
      when <= now + 3600000 &&
      when >= now - 366 * 86400000,
    "Use a time within the past year.",
  );
  const row = {
    id: randomUUID(),
    owner,
    scope,
    kind: input.kind,
    category: input.category,
    place: input.place,
    title: field(input.title, 3, 80, "Title"),
    description: field(input.description, 3, 400, "Description"),
    when: new Date(when).toISOString(),
    created: now,
    state: "open",
    attributes: [],
    imageStatus: "No photo",
    bucket: [scope, input.category, input.kind].join("|"),
  };
  if (
    input.reviewedAttributes !== undefined &&
    (typeof vision === "function" || (vision?.status && vision.status !== "No photo"))
  ) {
    check(
      Array.isArray(input.reviewedAttributes) &&
        input.reviewedAttributes.length <= 6,
      "Use up to six visual details.",
    );
    row.attributes = input.reviewedAttributes.map((a) =>
      field(a, 1, 35, "Visual detail"),
    );
  }
  if (row.kind === "found") {
    check(
      typeof input.question === "string" && Object.hasOwn(questions, input.question),
      "Choose a private question.",
    );
    const answer = field(input.answer, 4, 100, "Private answer");
    check(normalized(answer).length >= 4, "Use a distinctive private answer.");
    // Reject disclosed clues before spending provider quota.
    checkPrivateAnswer(row, answer);
    row.question = input.question;
  }
  const analysis = typeof vision === "function" ? await vision() : vision;
  row.imageStatus = analysis?.status ?? "No photo";
  if (analysis?.photoDigest && input.requestId)
    row.rawFilingFingerprint = filingFingerprint(input, analysis.photoDigest);
  if (row.imageStatus === "No photo") row.attributes = [];
  else if (input.reviewedAttributes === undefined) row.attributes = analysis.attributes ?? [];
  if (row.kind === "found") {
    const answer = input.answer.trim();
    // The provider may have added new public attributes.
    if (input.reviewedAttributes === undefined) checkPrivateAnswer(row, answer);
    row.salt = randomBytes(16).toString("hex");
    row.digest = await secret(answer, row.salt);
  }
  return row;
}
// Keep private answers out of the fast request fingerprint. They already have
// a salted verifier on found reports.
function filingFingerprint(input, photo = input.photoReceipt ?? photoFingerprint(input.photo)) {
  return identifier(input.kind, input.category, input.place, input.when, input.title,
    input.description, input.question, input.reviewedAttributes, photo);
}

async function existingFiling(prior, input) {
  const unchanged = prior.filingFingerprint
    ? prior.filingFingerprint === filingFingerprint(input) ||
      (input.photo && !input.photoReceipt && prior.rawFilingFingerprint === filingFingerprint(input))
    : ["kind", "category", "place", "title", "description", "question"].every(
        key => prior[key] === input[key]) && Date.parse(prior.when) === Date.parse(input.when)
        && !input.photo && !input.photoReceipt && !input.reviewedAttributes?.length;
  check(unchanged && (prior.kind !== "found" ||
    same(prior.digest, await secret(field(input.answer, 4, 100, "Private answer"), prior.salt))),
    "An earlier version was already filed. Your changes are still here. Check My reports before filing a separate report.", 409);
  return reportView(prior);
}

async function checkReportLimit(tx, user, now) {
  const cutoff = now - 86400000;
  const count = tx.recentReportCount ? await tx.recentReportCount(user, cutoff) :
    (await tx.find("reports", "owner", user)).filter(r => r.created > cutoff && r.scope === "campus").length;
  check(count < 20,
    "Daily report limit reached.", 429);
}

async function readReports(tx, ids) {
  if (!ids.length) return [];
  if (tx.getMany) return tx.getMany("reports", ids);
  return Promise.all(ids.map(id => tx.get("reports", id)));
}

// A rejected answer must commit the attempt even if the same item is claimed under a new report.
async function checkClaimAnswer(tx, match, found, answer) {
  const live = match.scope === "campus";
  const limitId = identifier(match.owner, match.found);
  const budget = live ? await tx.get("claimLimits", limitId) : undefined;
  let attempts = Math.max(match.attempts, budget?.attempts ?? 0);
  if (attempts < claimAttemptLimit) {
    if (same(found.digest, await secret(answer, found.salt))) return null;
    attempts++;
    if (live) tx.put("claimLimits", { id: limitId, attempts });
  }
  const held = attempts >= claimAttemptLimit;
  tx.put("matches", { ...match, attempts, state: held ? "review" : "candidate" });
  return { message: held
    ? "Claim held for campus desk review. Bring identifying evidence."
    : "That detail did not verify ownership. Pickup remains locked." };
}

async function matchingRivals(tx, match, related, found, answer) {
  const rivals = related.filter(other => other.id !== match.id && isPending(other));
  const reports = await readReports(tx, rivals.map(other => other.found));
  const ambiguous = [];
  for (const [index, other] of rivals.entries()) {
    const item = reports[index];
    if (item?.state !== "open" || item.question !== found.question) continue;
    if (same(item.digest, await secret(answer, item.salt))) ambiguous.push(other);
  }
  return ambiguous;
}

const isPending = match => match.state === "candidate" || match.state === "review";

async function closeRivals(tx, match, forLost) {
  const related = [
    ...(tx.matchesForFound ? await tx.matchesForFound(match.found) : await tx.find("matches", "finder", match.finder)),
    ...(forLost ?? await matchesForLost(tx, match)),
  ];
  for (const other of related) {
    if (other.id !== match.id && (other.lost === match.lost || other.found === match.found) &&
        isPending(other))
      tx.put("matches", { ...other, state: "closed" });
  }
}

async function matchesForLost(tx, match) {
  if (tx.matchesForLost) return tx.matchesForLost(match.lost);
  return (await tx.find("matches", "owner", match.owner)).filter(other => other.lost === match.lost);
}
async function matchReport(tx, row) {
  const opposite = row.kind === "lost" ? "found" : "lost";
  const bucket = [row.scope, row.category, opposite].join("|");
  const others = tx.candidates
    ? await tx.candidates(bucket, ...candidateWindow(row))
    : await tx.find("reports", "bucket", bucket);
  const match = matcherFor(row);
  for (const other of others) {
    if (other.state !== "open" || other.owner === row.owner) continue;
    const evidence = match(other);
    if (!evidence) continue;
    const [lost, found] = row.kind === "lost" ? [row, other] : [other, row];
    let photoImpact;
    if (evidence.photoDetails?.length) {
      const textMatch = matcherFor({ ...lost, attributes: [] })({ ...found, attributes: [] });
      photoImpact = !textMatch ? "eligible" :
        !textMatch.hasIdentifyingDetail && evidence.hasIdentifyingDetail ? "alert" : "additional";
    }
    const id = identifier(lost.id, found.id);
    // The caller has already established that the incoming report is new.
    tx.put("matches", {
      id,
      owner: lost.owner,
      finder: found.owner,
      scope: row.scope,
      lost: lost.id,
      found: found.id,
      title: found.title,
      lostTitle: lost.title,
      place: found.place,
      foundWhen: found.when,
      question: questions[found.question],
      ...evidence,
      ...(photoImpact ? { photoImpact } : {}),
      attempts: 0,
      state: "candidate",
      created: row.created,
    });
  }
  tx.put("reports", row);
}
export function service(store, clock = Date.now) {
  const scopeOf = (user, demo) => (demo ? "demo-" + user : "campus");
  let activityCache;
  // Invalidate both participants in the same transaction as the case change.
  function mutate(work) {
    return store.run(async (tx) => {
      const viewers = new Set();
      const result = await work({
        ...tx,
        put(collection, row) {
          tx.put(collection, row);
          if (collection !== "matches" && collection !== "reports") return;
          if (row.scope !== "campus") viewers.add(row.scope);
          else {
            if (collection === "reports") viewers.add("activity");
            viewers.add("campus-" + row.owner);
            if (row.finder) viewers.add("campus-" + row.finder);
          }
        },
      });
      for (const id of viewers) tx.put("deskVersions", { id, version: randomUUID() });
      return result;
    });
  }
  return {
    async campusActivity() {
      return store.run(async tx => {
        const revision = (await tx.get("deskVersions","activity"))?.version ?? "initial";
        if (activityCache?.revision === revision) return structuredClone(activityCache.value);
        let summary;
        if (tx.campusActivity) summary = await tx.campusActivity();
        else {
          const reports = await tx.find("reports", "scope", "campus");
          const returned = r => r.state === "recovered" && r.kind === "found";
          const at = r => r.state === "recovered" ? r.recoveredAt : r.created;
          summary = {
            open: reports.filter(r => r.state === "open").length,
            recovered: reports.filter(returned).length,
            recent: reports.filter(r => (r.state !== "recovered" || returned(r)) && Number.isFinite(at(r)))
              .sort((a,b) => at(b) - at(a)).slice(0,3),
          };
        }
        // No report identifiers, free text, exact times, locations or owner-supplied images.
        const value = { open: summary.open, recovered: summary.recovered,
          recent: summary.recent.map(r => ({
            category: categories.includes(r.category) ? r.category : "Other",
            event: r.state === "recovered" ? "returned" : r.kind === "found" ? "found" : "lost",
            hour: Math.floor((r.state === "recovered" ? r.recoveredAt : r.created) / 3600000) * 3600000,
          })) };
        activityCache = { revision, value: structuredClone(value) };
        return value;
      });
    },
    async reviewQueue() {
      return store.run(async tx => {
        const pending = tx.reviewMatches ? await tx.reviewMatches() :
          (await tx.find("matches", "scope", "campus"))
            .filter(match => match.state === "review")
            .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id)).slice(0, 50);
        return pending.map(match => ({
          id: match.id, ref: match.id.slice(0, 6).toUpperCase(),
          title: match.title, lostTitle: match.lostTitle, place: match.place,
          foundRef: match.found.slice(0, 6).toUpperCase(), lostRef: match.lost.slice(0, 6).toUpperCase(),
          attempts: match.attempts,
        }));
      });
    },
    async reviewHistory() {
      return store.run(async tx => {
        const events = tx.recentReviewEvents ? await tx.recentReviewEvents()
          : (await tx.all("reviewEvents")).sort((a,b) => b.at - a.at || b.id.localeCompare(a.id)).slice(0,50);
        return events.map(({ id, matchId, operator, decision, at, title, foundRef, lostRef }) => ({
          id, ref:matchId.slice(0,6).toUpperCase(), operator, decision, at, title, foundRef, lostRef
        }));
      });
    },
    async resolveReview(id, decision, operator) {
      check(["returned", "dismissed"].includes(decision), "Choose a review decision.");
      return mutate(async tx => {
        const match = await tx.get("matches", id);
        check(match?.scope === "campus", "Review unavailable.", 404);
        check(match.state === "review", "This claim is no longer under review.", 409);
        if (decision === "returned") {
          const lost = await tx.get("reports", match.lost);
          const found = await tx.get("reports", match.found);
          check(lost?.state === "open" && found?.state === "open", "An item is already reserved or returned.", 409);
          await closeRivals(tx, match);
          match.recoveredAt = clock();
          tx.put("reports", { ...lost, state: "recovered", recoveredAt: match.recoveredAt });
          tx.put("reports", { ...found, state: "recovered", recoveredAt: match.recoveredAt });
        }
        tx.put("matches", { ...match, state: decision === "returned" ? "recovered" : "closed", reviewDecision: decision });
        tx.put("reviewEvents", { id: randomUUID(), matchId: id, operator, decision, at: clock(),
          title:match.title, foundRef:match.found.slice(0,6).toUpperCase(), lostRef:match.lost.slice(0,6).toUpperCase() });
        return { message: decision === "returned" ? "In-person return recorded." : "Claim dismissed." };
      });
    },
    async report(user, input, vision) {
      let id;
      if (input.requestId !== undefined) {
        check(
          typeof input.requestId === "string" &&
            /^[a-f0-9-]{36}$/i.test(input.requestId),
          "Invalid report identifier.",
        );
        id = identifier(user, input.requestId);
        const prior = await store.run((tx) => tx.get("reports", id));
        if (prior) return existingFiling(prior, input);
      }
      if (input.photo && typeof vision === "function")
        await store.run((tx) => checkReportLimit(tx, user, clock()));
      const row = await newReport(user, "campus", input, vision, clock());
      if (id) {
        row.id = id;
        row.filingFingerprint = filingFingerprint(input);
      }
      return mutate(async (tx) => {
        const prior = await tx.get("reports", row.id);
        if (prior) return existingFiling(prior, input);
        await checkReportLimit(tx, user, clock());
        await matchReport(tx, row);
        return reportView(row);
      });
    },
    async replay(user, sharedClue = false) {
      const scope = scopeOf(user, true);
      await mutate(async (tx) => {
        for (const r of await tx.find("reports", "scope", scope)) {
          if (r.kind === "found" && r.title === "Black canvas backpack B")
            r.digest = await secret(
              sharedClue ? "violet notebook" : "green pencil case",
              r.salt,
            );
          tx.put("reports", { ...r, state: "open", sharedClue });
        }
        for (const m of await tx.find("matches", "scope", scope)) {
          delete m.code;
          tx.put("matches", {
            ...m,
            state: "candidate",
            attempts: 0,
            redeemTries: 0,
          });
        }
      });
    },
    async demo(user) {
      const scope = scopeOf(user, true),
        now = clock();
      return mutate(async (tx) => {
        if ((await tx.find("reports", "scope", scope)).length) return;
        const base = {
          category: "Bag",
          place: "Library",
          when: new Date(now).toISOString(),
          description: "Black canvas backpack with a front zip pocket.",
        };
        for (const [index, answer] of [
          "violet notebook",
          "green pencil case",
        ].entries()) {
          const r = await newReport(
            "desk-" + user,
            scope,
            {
              ...base,
              kind: "found",
              title: "Black canvas backpack " + (index ? "B" : "A"),
              question: "contents",
              answer,
            },
            null,
            now,
          );
          await matchReport(tx, r);
        }
        await matchReport(
          tx,
          await newReport(
            user,
            scope,
            { ...base, kind: "lost", title: "My black campus backpack" },
            null,
            now,
          ),
        );
      });
    },
    async dashboard(user, demo, conditional) {
      const scope = scopeOf(user, demo);
      return store.run(async (tx) => {
        let tag;
        if (conditional) {
          const key = demo ? scope : "campus-" + user;
          const revision = await tx.get("deskVersions", key);
          tag = conditional.tagFor(revision?.version ?? "initial");
          if (tag === conditional.previous) return { tag };
        }
        const finder = demo ? "desk-" + user : user;
        const paging = conditional?.paging;
        let own, visible, totals, latest;
        if (paging && tx.historyPage) {
          ({ reports:own, matches:visible, totals, latest } = await tx.historyPage(user, paging));
        } else if (tx.deskHistory) {
          const history = await tx.deskHistory(user, finder, scope);
          own = history.reports;
          visible = history.matches;
        } else {
          own = (await tx.find("reports", "owner", user)).filter(r => r.scope === scope);
          const found = await tx.find("matches", "finder", finder);
          const lost = await tx.find("matches", "owner", user);
          visible = [...new Map([...found, ...lost].filter(m => m.scope === scope).map(m => [m.id, m])).values()];
        }
        const now = clock();
        // Active pickup codes change visibility with time even without a write.
        if (conditional && visible.some((m) =>
          m.state === "verified" && (m.redeemTries ?? 0) < 5 && m.codeExpires > now))
          tag = undefined;
        let matches = visible.map(m => matchView(m, user, demo, now));
        matches.sort(
          (a, b) =>
            Number(b.hasIdentifyingDetail) - Number(a.hasIdentifyingDetail) ||
            b.reasons.length - a.reasons.length ||
            b.sharedCount - a.sharedCount ||
            b.created - a.created ||
            a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
        );
        if (!totals) own.sort((a,b) => b.created - a.created || a.id.localeCompare(b.id));
        if (paging && !totals) {
          totals = { reports:own.length, matches:matches.length,
            alerts:matches.filter(m=>m.canClaim && m.state==="candidate" && m.hasIdentifyingDetail).length };
          latest = visible.filter(m=>m.state==="recovered" && m.recoveredAt)
            .sort((a,b)=>b.recoveredAt-a.recoveredAt)[0];
          const offset = Math.min(paging.number, Math.max(0, Math.ceil(totals[paging.kind]/paging.size)-1)) * paging.size;
          const start = kind => kind === paging.kind ? offset : 0;
          own = own.slice(start("reports"), start("reports")+paging.size);
          matches = matches.slice(start("matches"), start("matches")+paging.size);
        }
        const dashboard = {
          ...(paging ? { totals, page: { ...paging, number: Math.min(paging.number, Math.max(0, Math.ceil(totals[paging.kind]/paging.size)-1)) },
            latest:latest ? matchView(latest,user,false,now) : null } : {}),
          reports: own.map(reportView),
          matches,
          demo,
          sharedClue: Boolean(demo && own[0]?.sharedClue),
        };
        return conditional ? { dashboard, tag } : dashboard;
      });
    },
    async verify(user, id, answer) {
      field(answer, 1, 100, "Answer");
      return mutate(async tx => {
        const match = await tx.get("matches", id);
        check(match?.owner === user, "Case unavailable.", 404);
        check(match.state === "candidate", "This case is no longer awaiting verification.", 409);

        const [lost, found] = await readReports(tx, [match.lost, match.found]);
        check(lost?.state === "open" && found?.state === "open", "This item is already reserved.", 409);

        const rejection = await checkClaimAnswer(tx, match, found, answer);
        if (rejection) return rejection;

        // Use the same transaction snapshot to check ambiguity and close competing claims.
        const related = await matchesForLost(tx, match);
        const rivals = await matchingRivals(tx, match, related, found, answer);
        if (rivals.length) {
          for (const candidate of [match, ...rivals])
            tx.put("matches", { ...candidate, state: "review" });
          const subject = rivals.length === 1 ? "Both claims" : "All matching claims";
          return { message: "The same evidence fits more than one item. " + subject +
            " are held for campus desk review." };
        }

        match.state = "verified";
        match.verifiedAt = clock();
        issuePickup(match, match.verifiedAt);
        match.redeemTries = 0;
        tx.put("matches", match);
        tx.put("reports", { ...lost, state: "reserved" });
        tx.put("reports", { ...found, state: "reserved" });
        await closeRivals(tx, match, related);
        return { message: "Ownership detail verified. Your pickup code is ready." };
      });
    },
    async schedule(user, id, {intent, at, revision}) {
      return mutate(async tx => {
        const m = await tx.get("matches", id);
        check(m?.scope === "campus" && (m.owner === user || m.finder === user), "Case unavailable.", 404);
        check(m.state === "verified" && !(m.redeemTries >= 5), "Pickup is unavailable.", 409);
        check(revision === (m.planRevision ?? 0), "The pickup plan changed. Review the latest time.", 409);
        const now = clock();
        let message;
        if (intent === "propose") {
          check(Number.isSafeInteger(at) && at > now && at <= now + 7 * 86400000,
            "Choose a future time within seven days.");
          m.plan = { at, by:user, accepted:false };
          message = "Time proposed. Wait for the other person to agree.";
        } else if (intent === "accept") {
          check(m.plan && !m.plan.accepted && m.plan.by !== user && m.plan.at > now,
            "This proposal cannot be accepted.", 409);
          m.plan = {...m.plan, accepted:true};
          message = "Both people agreed to the pickup time.";
        } else {
          check(intent === "cancel" && m.plan, "No such pickup plan.");
          delete m.plan;
          message = "Time cancelled. Your verified claim stays open.";
        }
        m.planRevision = revision + 1;
        tx.put("matches", m);
        return {message};
      });
    },
    async renew(user, id) {
      return mutate(async (tx) => {
        const m = await tx.get("matches", id);
        check(m?.owner === user, "Case unavailable.", 404);
        check(m.state === "verified", "This case has no pending pickup.", 409);
        check(
          (m.redeemTries ?? 0) < 5,
          "Pickup locked. Contact the campus desk.",
          429,
        );
        if (!(m.codeExpires > clock())) {
          issuePickup(m, clock());
          tx.put("matches", m);
        }
        return {
          message: "Your pickup code is ready for the next 30 minutes.",
        };
      });
    },
    async redeem(user, id, code) {
      check(
        typeof code === "string" && /^\d{8}$/.test(code),
        "Enter the eight-digit pickup code.",
      );
      return mutate(async (tx) => {
        const m = await tx.get("matches", id);
        check(
          m &&
            (m.finder === user ||
              (m.scope === scopeOf(user, true) && m.owner === user)),
          "Case unavailable.",
          404,
        );
        check(
          m.state === "verified",
          "This handoff is unavailable or already completed.",
          409,
        );
        check(
          m.codeExpires > clock(),
          "Pickup code expired. Ask the owner to generate a new code.",
          409,
        );
        check(
          (m.redeemTries ?? 0) < 5,
          "Pickup locked. Contact the campus desk.",
          429,
        );
        if (code !== m.code) {
          tx.put("matches", { ...m, redeemTries: (m.redeemTries ?? 0) + 1 });
          return {
            message: "Pickup code did not match. Item remains reserved.",
          };
        }
        delete m.plan;
        m.recoveredAt = clock();
        for (const key of ["lost", "found"]) {
          const r = await tx.get("reports", m[key]);
          tx.put("reports", { ...r, state: "recovered", recoveredAt: m.recoveredAt });
        }
        delete m.code;
        m.state = "recovered";
        tx.put("matches", m);
        return { message: "Handoff recorded. Item recovered." };
      });
    },
  };
}
