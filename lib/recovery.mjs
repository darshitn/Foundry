import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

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
function secret(value, salt) {
  return scryptSync(normalized(value), salt, 32).toString("hex");
}
function same(a, b) {
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}
const identifier = (...parts) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
const short = (id) => id.replaceAll("-", "").slice(0, 6).toUpperCase();
const aliases = {
  rucksack: "backpack",
  knapsack: "backpack",
  flask: "bottle",
  grey: "gray",
  navy: "blue",
  earphones: "headphones",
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
function tokens(report) {
  return new Set(
    normalized(
      [report.title, report.description, ...(report.attributes ?? [])].join(
        " ",
      ),
    )
      .split(" ")
      .map((w) => aliases[w] ?? w)
      .filter((w) => w.length > 2 && !ignore.has(w)),
  );
}
export function evidence(lost, found) {
  if (lost.category !== found.category) return [];
  const days = (Date.parse(found.when) - Date.parse(lost.when)) / 86400000;
  if (days < -0.5 || days > 21) return [];
  const a = tokens(lost),
    shared = [...tokens(found)].filter((w) => a.has(w));
  const samePlace = lost.place === found.place;
  if (!samePlace && !shared.length) return [];
  if (!shared.length && Math.abs(days) > 2) return [];
  return [
    "Same category",
    ...(samePlace ? ["Same campus area"] : []),
    ...(Math.abs(days) <= 2 ? ["Within two days"] : []),
    ...(shared.length
      ? ["Shared details: " + shared.slice(0, 4).join(", ")]
      : []),
  ];
}
function newReport(owner, scope, input, vision, now) {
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
    attributes: vision?.attributes ?? [],
    imageStatus: vision?.status ?? "No photo",
    bucket: [scope, input.category, input.kind].join("|"),
  };
  if (
    input.reviewedAttributes !== undefined &&
    vision?.status &&
    vision.status !== "No photo"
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
    row.salt = randomBytes(16).toString("hex");
    row.digest = secret(answer, row.salt);
  }
  return row;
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
  const others = await tx.find(
    "reports",
    "bucket",
    [row.scope, row.category, opposite].join("|"),
  );
  for (const other of others) {
    if (other.state !== "open" || other.owner === row.owner) continue;
    const [lost, found] = row.kind === "lost" ? [row, other] : [other, row];
    const reasons = evidence(lost, found);
    if (!reasons.length) continue;
    const id = identifier(lost.id, found.id);
    if (await tx.get("matches", id)) continue;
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
      question: questions[found.question],
      reasons,
      attempts: 0,
      state: "candidate",
      created: row.created,
    });
  }
  tx.put("reports", row);
}
export function service(store, clock = Date.now) {
  const scopeOf = (user, demo) => (demo ? "demo-" + user : "campus");
  return {
    async report(user, input, vision) {
      const row = newReport(user, "campus", input, vision, clock());
      if (input.requestId !== undefined) {
        check(
          typeof input.requestId === "string" &&
            /^[a-f0-9-]{36}$/i.test(input.requestId),
          "Invalid report identifier.",
        );
        row.id = identifier(user, input.requestId);
      }
      return store.run(async (tx) => {
        const prior = await tx.get("reports", row.id);
        if (prior) return reportView(prior);
        const own = await tx.find("reports", "owner", user);
        check(
          own.filter(
            (r) => r.created > clock() - 86400000 && r.scope === "campus",
          ).length < 20,
          "Daily report limit reached.",
          429,
        );
        await matchReport(tx, row);
        return reportView(row);
      });
    },
    async replay(user, sharedClue = false) {
      const scope = scopeOf(user, true);
      await store.run(async (tx) => {
        for (const r of await tx.find("reports", "scope", scope)) {
          if (r.kind === "found" && r.title === "Black canvas backpack B")
            r.digest = secret(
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
      return store.run(async (tx) => {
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
          const r = newReport(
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
          newReport(
            user,
            scope,
            { ...base, kind: "lost", title: "My black campus backpack" },
            null,
            now,
          ),
        );
      });
    },
    async dashboard(user, demo) {
      const scope = scopeOf(user, demo);
      return store.run(async (tx) => {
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
        const matches = [...visible.values()].map((m) => ({
          id: m.id,
          ref: short(m.id),
          lost: m.lost,
          title: m.title,
          lostTitle: m.lostTitle,
          place: m.place,
          reasons: m.reasons,
          state: m.state,
          question: m.question,
          attempts: m.attempts,
          created: m.created,
          canClaim: m.owner === user,
          canRedeem: m.finder === user || demo,
          code: m.owner === user && m.state === "verified" ? m.code : undefined,
        }));
        matches.sort(
          (a, b) =>
            b.reasons.length - a.reasons.length ||
            b.created - a.created ||
            a.title.localeCompare(b.title),
        );
        return {
          reports: own.sort((a, b) => b.created - a.created).map(reportView),
          matches,
          demo,
          sharedClue: Boolean(demo && own[0]?.sharedClue),
        };
      });
    },
    async verify(user, id, answer) {
      field(answer, 1, 100, "Answer");
      return store.run(async (tx) => {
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
        const correct = same(found.digest, secret(answer, found.salt));
        if (!correct) {
          m.attempts++;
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
        for (const rival of nearby) {
          const item = await tx.get("reports", rival.found);
          if (
            item?.state === "open" &&
            item.question === found.question &&
            same(item.digest, secret(answer, item.salt))
          ) {
            tx.put("matches", { ...m, state: "review" });
            tx.put("matches", { ...rival, state: "review" });
            return {
              message:
                "The same evidence fits more than one item. Both claims are held for campus desk review.",
            };
          }
        }
        m.state = "verified";
        m.code = String(randomInt(10000000, 100000000));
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
    async redeem(user, id, code) {
      check(
        typeof code === "string" && /^\d{8}$/.test(code),
        "Enter the eight-digit pickup code.",
      );
      return store.run(async (tx) => {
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
