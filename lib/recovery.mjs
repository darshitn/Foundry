import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { candidateWindow, categories, matcherFor, normalized, places } from "./matching.mjs";
import { check, field } from "./validation.mjs";
import { hasActivePickup, hasPickupAttempts, issuePickup } from "./pickup.mjs";
import { matchView, reportView } from "./dashboard-views.mjs";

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
function checkPrivateAnswer(report, answer) {
  const sharedDescription = [report.title, report.description, ...report.attributes].join(" ");
  check(
    !normalized(sharedDescription).includes(normalized(answer)),
    "Keep the private answer out of shared descriptions and visual details.",
  );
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
    checkPrivateAnswer(row, answer);
    row.question = input.question;
  }
  const analysis = typeof vision === "function" ? await vision() : vision;
  row.imageStatus = analysis?.status ?? "No photo";
  if (row.imageStatus === "No photo") row.attributes = [];
  else if (input.reviewedAttributes === undefined) row.attributes = analysis.attributes ?? [];
  if (row.kind === "found") {
    const answer = input.answer.trim();
    checkPrivateAnswer(row, answer);
    row.salt = randomBytes(16).toString("hex");
    row.digest = await secret(answer, row.salt);
  }
  return row;
}
async function checkReportLimit(tx, user, now) {
  const own = await tx.find("reports", "owner", user);
  check(own.filter((r) => r.created > now - 86400000 && r.scope === "campus").length < 20,
    "Daily report limit reached.", 429);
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
      attempts: 0,
      state: "candidate",
      created: row.created,
    });
  }
  tx.put("reports", row);
}
async function findAmbiguousClaims(tx, rivals, question, answer) {
  const ambiguous = [];
  for (const rival of rivals) {
    const item = await tx.get("reports", rival.found);
    if (
      item?.state === "open" &&
      item.question === question &&
      same(item.digest, await secret(answer, item.salt))
    ) {
      ambiguous.push(rival);
    }
  }
  return ambiguous;
}

export function service(store, clock = Date.now) {
  const scopeOf = (user, demo) => (demo ? "demo-" + user : "campus");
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
        if (prior) return reportView(prior);
      }
      if (input.photo && typeof vision === "function")
        await store.run((tx) => checkReportLimit(tx, user, clock()));
      const row = await newReport(user, "campus", input, vision, clock());
      if (id) row.id = id;
      return mutate(async (tx) => {
        const prior = await tx.get("reports", row.id);
        if (prior) return reportView(prior);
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
        const own = (await tx.find("reports", "owner", user)).filter(
          (r) => r.scope === scope,
        );
        const found = (
          await tx.find("matches", "finder", demo ? "desk-" + user : user)
        ).filter((m) => m.scope === scope);
        const lost = (await tx.find("matches", "owner", user)).filter(
          (m) => m.scope === scope,
        );
        const byId = new Map([...found, ...lost].map(match => [match.id, match]));
        const visible = [...byId.values()];
        const now = clock();
        // Active pickup codes change visibility with time even without a write.
        if (conditional && visible.some(match => hasActivePickup(match, now)))
          tag = undefined;
        const matches = visible.map(match => matchView(match, user, demo, now));
        matches.sort(
          (a, b) =>
            Number(b.hasIdentifyingDetail) - Number(a.hasIdentifyingDetail) ||
            b.reasons.length - a.reasons.length ||
            b.sharedCount - a.sharedCount ||
            b.created - a.created ||
            a.title.localeCompare(b.title),
        );
        const dashboard = {
          reports: own.sort((a, b) => b.created - a.created).map(reportView),
          matches,
          demo,
          sharedClue: Boolean(demo && own[0]?.sharedClue),
        };
        return conditional ? { dashboard, tag } : dashboard;
      });
    },
    async verify(user, id, answer) {
      field(answer, 1, 100, "Answer");
      return mutate(async (tx) => {
        const match = await tx.get("matches", id);
        check(match?.owner === user, "Case unavailable.", 404);
        check(
          match.state === "candidate",
          "This case is no longer awaiting verification.",
          409,
        );
        const found = await tx.get("reports", match.found),
          lost = await tx.get("reports", match.lost);
        check(
          found.state === "open" && lost.state === "open",
          "This item is already reserved.",
          409,
        );
        // Count attempts against the claimant and item even if a report is refiled.
        const limitId = identifier(user, match.found);
        const live = match.scope === "campus";
        const budget = live ? await tx.get("claimLimits", limitId) : undefined;
        const previousAttempts = Math.max(match.attempts, budget?.attempts ?? 0);
        if (previousAttempts >= 3) {
          tx.put("matches", {
            ...match,
            attempts: previousAttempts,
            state: "review",
          });
          return {
            message:
              "Claim held for campus desk review. Bring identifying evidence.",
          };
        }
        const correct = same(found.digest, await secret(answer, found.salt));
        if (!correct) {
          match.attempts = previousAttempts + 1;
          if (live)
            tx.put("claimLimits", { id: limitId, attempts: match.attempts });
          if (match.attempts >= 3) match.state = "review";
          tx.put("matches", match);
          return {
            message:
              match.state === "review"
                ? "Claim held for campus desk review. Bring identifying evidence."
                : "That detail did not verify ownership. Pickup remains locked.",
          };
        }
        const rivals = (await tx.find("matches", "owner", user)).filter(
          (candidate) =>
            candidate.lost === match.lost &&
            candidate.id !== id &&
            ["candidate", "review"].includes(candidate.state),
        );
        const ambiguous = await findAmbiguousClaims(tx, rivals, found.question, answer);
        if (ambiguous.length) {
          for (const candidate of [match, ...ambiguous])
            tx.put("matches", { ...candidate, state: "review" });
          return {
            message:
              "The same evidence fits more than one item. " +
              (ambiguous.length === 1 ? "Both claims" : "All matching claims") +
              " are held for campus desk review.",
          };
        }
        match.state = "verified";
        issuePickup(match, clock());
        match.redeemTries = 0;
        tx.put("matches", match);
        tx.put("reports", { ...lost, state: "reserved" });
        tx.put("reports", { ...found, state: "reserved" });
        for (const other of [
          ...(await tx.find("matches", "finder", match.finder)),
          ...rivals,
        ]) {
          if (
            other.id !== id &&
            (other.found === match.found || other.lost === match.lost) &&
            ["candidate", "review"].includes(other.state)
          )
            tx.put("matches", { ...other, state: "closed" });
        }
        return {
          message: "Ownership detail verified. Your pickup code is ready.",
        };
      });
    },
    async renew(user, id) {
      return mutate(async (tx) => {
        const m = await tx.get("matches", id);
        check(m?.owner === user, "Case unavailable.", 404);
        check(m.state === "verified", "This case has no pending pickup.", 409);
        check(
          hasPickupAttempts(m),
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
          hasPickupAttempts(m),
          "Pickup locked. Contact the campus desk.",
          429,
        );
        if (code !== m.code) {
          tx.put("matches", { ...m, redeemTries: (m.redeemTries ?? 0) + 1 });
          return {
            message: "Pickup code did not match. Item remains reserved.",
          };
        }
        for (const key of ["lost", "found"]) {
          const r = await tx.get("reports", m[key]);
          tx.put("reports", { ...r, state: "recovered" });
        }
        delete m.code;
        m.state = "recovered";
        tx.put("matches", m);
        return { message: "Handoff recorded. Item recovered." };
      });
    },
  };
}
