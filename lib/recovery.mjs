import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
const deriveKey = promisify(scrypt);

export const categories = [
  "Bag",
  "Bottle",
  "Electronics",
  "Keys",
  "Book",
  "Clothing",
  "Other",
];
export const places = [
  "Library",
  "Student centre",
  "Sports complex",
  "Cafeteria",
  "Lecture hall",
  "Transit stop",
  "Other campus area",
];
export const questions = {
  contents: "What distinctive item was inside?",
  marking: "What private marking or inscription is on it?",
  attachment: "What distinctive accessory was attached?",
};
export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function check(ok, message, status = 400) {
  if (!ok) throw new Problem(status, message);
}
function field(value, min, max, name) {
  check(
    typeof value === "string" &&
      value.trim().length >= min &&
      value.trim().length <= max,
    name + " must contain " + min + "–" + max + " characters.",
  );
  return value.trim();
}
const normalized = (value) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
async function secret(value, salt) {
  return (await deriveKey(normalized(value), salt, 32)).toString("hex");
}
function same(a, b) {
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}
const identifier = (...parts) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
const short = (id) => id.replaceAll("-", "").slice(0, 6).toUpperCase();
const pickupLifetime = 30 * 60 * 1000;
function issuePickup(match, now) {
  const previous = match.code;
  do {
    match.code = String(randomInt(10000000, 100000000));
  } while (match.code === previous);
  match.codeExpires = now + pickupLifetime;
}
const aliases = {
  rucksack: "backpack",
  knapsack: "backpack",
  flask: "bottle",
  grey: "gray",
  navy: "blue",
  earphones: "headphones",
  earbuds: "headphones",
  mug: "cup",
  hoodie: "sweatshirt",
  dented: "dent",
  buckles: "buckle",
  brolly: "umbrella",
  tartan: "plaid",
  chequered: "checkered",
};
const ignore = new Set([
  "the",
  "and",
  "with",
  "lost",
  "found",
  "from",
  "some",
  "has",
  "for",
  "near",
  "outside",
  "inside",
  "was",
  "bag",
  "item",
  "backpack",
  "bottle",
]);
// Broad descriptors can support a lead without justifying an interruption.
const genericDetails = new Set([
  ...categories.map((category) => category.toLowerCase()),
  ...places.flatMap((place) => place.toLowerCase().split(" ")),
  "black", "white", "gray", "red", "orange", "yellow", "green", "blue",
  "purple", "brown", "pink", "small", "large", "missing", "personal",
  "today", "yesterday", "morning", "evening", "afternoon", "last", "night",
  "silver", "gold", "beige", "teal", "turquoise", "maroon", "violet", "colored",
  "top", "side", "front", "back", "under", "underneath", "computer",
  "cover", "covers", "case", "cases", "handle", "handles", "strap", "straps",
  "umbrella",
  "left", "picked", "looks", "around", "next", "please", "mine", "object", "returned", "this", "that", "there", "have", "had", "its",
]);
function identifyingDetail(words) {
  return words.some((word) => !genericDetails.has(word));
}
function tokens(report) {
  const fields = [report.title, report.description, ...(report.attributes ?? [])].map(normalized);
  const details = new Set(
    fields.join(" ")
      .split(" ")
      .map((w) => Object.hasOwn(aliases, w) ? aliases[w] : w)
      .filter((w) => w.length > 2 && !ignore.has(w)),
  );
  // An explicit count distinguishes a pair of handles from a generic handle.
  for (const field of fields) {
    for (const match of field.matchAll(/\b(?:two|2|pair of|double) (?:upright |short |long )?(handles?|straps?)\b/g)) {
      details.add("two " + match[1].replace(/s$/, "") + "s");
    }
  }
  return details;
}
function assessMatch(lost, found) {
  if (lost.category !== found.category) return;
  const days = (Date.parse(found.when) - Date.parse(lost.when)) / 86400000;
  if (days < -0.5 || days > 21) return;
  const a = tokens(lost),
    shared = [...tokens(found)].filter((w) => a.has(w));
  const samePlace = lost.place === found.place;
  if (!samePlace && !shared.length) return;
  if (!shared.length && Math.abs(days) > 2) return;
  const reasons = [
    "Same category",
    ...(samePlace ? ["Same campus area"] : []),
    ...(Math.abs(days) <= 2 ? ["Within two days"] : []),
    ...(shared.length
      ? ["Shared details: " + shared.slice(0, 4).join(", ")]
      : []),
  ];
  // Credit a photo detail only when the reports' text alone does not share it.
  let photoDetails;
  if (shared.length && (lost.attributes?.length || found.attributes?.length)) {
    const lostText = tokens({ ...lost, attributes: [] });
    const foundText = tokens({ ...found, attributes: [] });
    photoDetails = shared.filter((word) => !lostText.has(word) || !foundText.has(word)).slice(0, 4);
  }
  return {
    reasons,
    ...(photoDetails?.length ? { photoDetails } : {}),
    sharedCount: shared.length,
    hasIdentifyingDetail: identifyingDetail(shared),
  };
}
export function evidence(lost, found) {
  return assessMatch(lost, found)?.reasons ?? [];
}
async function newReport(owner, scope, input, vision, now) {
  check(["lost", "found"].includes(input.kind), "Choose lost or found.");
  check(
    categories.includes(input.category) && places.includes(input.place),
    "Choose a listed category and location.",
  );
  const when = Date.parse(input.when);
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
      Object.hasOwn(questions, input.question),
      "Choose a private question.",
    );
    const answer = field(input.answer, 4, 100, "Private answer");
    check(normalized(answer).length >= 4, "Use a distinctive private answer.");
    check(
      !normalized(
        [row.title, row.description, ...row.attributes].join(" "),
      ).includes(normalized(answer)),
      "Keep the private answer out of shared descriptions and visual details.",
    );
    row.question = input.question;
  }
  const analysis = typeof vision === "function" ? await vision() : vision;
  row.imageStatus = analysis?.status ?? "No photo";
  if (row.imageStatus === "No photo") row.attributes = [];
  else if (input.reviewedAttributes === undefined) row.attributes = analysis.attributes ?? [];
  if (row.kind === "found") {
    const answer = input.answer.trim();
    check(!normalized([row.title, row.description, ...row.attributes].join(" ")).includes(normalized(answer)),
      "Keep the private answer out of shared descriptions and visual details.");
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
function reportView(r) {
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
async function matchReport(tx, row) {
  const opposite = row.kind === "lost" ? "found" : "lost";
  const bucket = [row.scope, row.category, opposite].join("|");
  const time = Date.parse(row.when), day = 86400000;
  const [min, max] = row.kind === "lost" ? [-0.5, 21] : [-21, 0.5];
  const others = tx.candidates
    ? await tx.candidates(bucket, new Date(time + min * day).toISOString(), new Date(time + max * day).toISOString())
    : await tx.find("reports", "bucket", bucket);
  for (const other of others) {
    if (other.state !== "open" || other.owner === row.owner) continue;
    const [lost, found] = row.kind === "lost" ? [row, other] : [other, row];
    const evidence = assessMatch(lost, found);
    if (!evidence) continue;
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
        const visible = new Map([...found, ...lost].map((m) => [m.id, m]));
        // Active pickup codes change visibility with time even without a write.
        if (conditional && [...visible.values()].some((m) =>
          m.state === "verified" && (m.redeemTries ?? 0) < 5 && m.codeExpires > clock()))
          tag = undefined;
        const matches = [...visible.values()].map((m) => {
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
            sharedCount: m.sharedCount ?? legacyDetails.length,
            hasIdentifyingDetail: m.hasIdentifyingDetail ?? identifyingDetail(legacyDetails),
            state: m.state,
            question: m.question,
            attempts: m.attempts,
            created: m.created,
            canClaim: m.owner === user,
            canRedeem: m.finder === user || demo,
            code:
              m.owner === user &&
              m.state === "verified" &&
              (m.redeemTries ?? 0) < 5 &&
              m.codeExpires > clock()
                ? m.code
                : undefined,
            pickupExpired:
              m.state === "verified" &&
              (m.redeemTries ?? 0) < 5 &&
              !(m.codeExpires > clock()),
            pickupLocked: m.state === "verified" && m.redeemTries >= 5,
          };
        });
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
        const m = await tx.get("matches", id);
        check(m?.owner === user, "Case unavailable.", 404);
        check(
          m.state === "candidate",
          "This case is no longer awaiting verification.",
          409,
        );
        const found = await tx.get("reports", m.found),
          lost = await tx.get("reports", m.lost);
        check(
          found.state === "open" && lost.state === "open",
          "This item is already reserved.",
          409,
        );
        // Count attempts against the claimant and item even if a report is refiled.
        const limitId = identifier(user, m.found);
        const live = m.scope === "campus";
        const budget = live ? await tx.get("claimLimits", limitId) : undefined;
        const previousAttempts = Math.max(m.attempts, budget?.attempts ?? 0);
        if (previousAttempts >= 3) {
          tx.put("matches", {
            ...m,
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
          m.attempts = previousAttempts + 1;
          if (live)
            tx.put("claimLimits", { id: limitId, attempts: m.attempts });
          if (m.attempts >= 3) m.state = "review";
          tx.put("matches", m);
          return {
            message:
              m.state === "review"
                ? "Claim held for campus desk review. Bring identifying evidence."
                : "That detail did not verify ownership. Pickup remains locked.",
          };
        }
        const nearby = (await tx.find("matches", "owner", user)).filter(
          (x) =>
            x.lost === m.lost &&
            x.id !== id &&
            ["candidate", "review"].includes(x.state),
        );
        const ambiguous = [];
        for (const rival of nearby) {
          const item = await tx.get("reports", rival.found);
          if (
            item?.state === "open" &&
            item.question === found.question &&
            same(item.digest, await secret(answer, item.salt))
          ) {
            ambiguous.push(rival);
          }
        }
        if (ambiguous.length) {
          for (const candidate of [m, ...ambiguous])
            tx.put("matches", { ...candidate, state: "review" });
          return {
            message:
              "The same evidence fits more than one item. " +
              (ambiguous.length === 1 ? "Both claims" : "All matching claims") +
              " are held for campus desk review.",
          };
        }
        m.state = "verified";
        issuePickup(m, clock());
        m.redeemTries = 0;
        tx.put("matches", m);
        tx.put("reports", { ...lost, state: "reserved" });
        tx.put("reports", { ...found, state: "reserved" });
        for (const other of [
          ...(await tx.find("matches", "finder", m.finder)),
          ...nearby,
        ]) {
          if (
            other.id !== id &&
            (other.found === m.found || other.lost === m.lost) &&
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
