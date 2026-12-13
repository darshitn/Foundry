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
export const normalized = (value) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const DAY_MS = 86_400_000;
const EARLY_DAYS = 0.5;
const LATE_DAYS = 21;

// Reverse the interval when a found report searches for earlier lost reports.
export function candidateWindow(report) {
  const observed = Date.parse(report.when);
  const [first, last] = report.kind === "lost"
    ? [-EARLY_DAYS, LATE_DAYS]
    : [-LATE_DAYS, EARLY_DAYS];
  return [first, last].map((days) => new Date(observed + days * DAY_MS).toISOString());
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
const ignoredWords = new Set([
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
  "canvas", "steel", "calculator",
  "left", "picked", "looks", "around", "next", "please", "mine", "object", "returned", "this", "that", "there", "have", "had", "its",
]);
export function identifyingDetail(words) {
  return words.some((word) => !genericDetails.has(word));
}
function reportTokens(report) {
  const fields = [report.title, report.description, ...(report.attributes ?? [])].map(normalized);
  const details = new Set(
    fields.join(" ")
      .split(" ")
      .map(word => Object.hasOwn(aliases, word) ? aliases[word] : word)
      .filter(word => word.length > 2 && !ignoredWords.has(word)),
  );
  // An explicit count distinguishes a pair of handles from a generic handle.
  for (const field of fields) {
    for (const match of field.matchAll(/\b(?:two|2|pair of|double) (?:upright |short |long )?(handles?|straps?)\b/g)) {
      details.add("two " + match[1].replace(/s$/, "") + "s");
    }
  }
  return details;
}
function detailSets(report) {
  const all = reportTokens(report);
  let text = report.attributes?.length ? undefined : all;
  return { all, textOnly: () => text ??= reportTokens({ ...report, attributes: [] }) };
}

function compare(lost, found, days, lostDetails, foundDetails) {
  const shared = [...foundDetails.all].filter((word) => lostDetails.all.has(word));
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
    const lostText = lostDetails.textOnly();
    const foundText = foundDetails.textOnly();
    photoDetails = shared.filter((word) => !lostText.has(word) || !foundText.has(word)).slice(0, 4);
  }
  return {
    reasons,
    ...(photoDetails?.length ? { photoDetails } : {}),
    sharedCount: shared.length,
    hasIdentifyingDetail: identifyingDetail(shared),
  };
}

// Retain the incoming report's details for this filing only. Candidates are read once.
export function matcherFor(report, kind = report.kind) {
  const reportTime = Date.parse(report.when);
  let reportDetails;
  return (candidate) => {
    if (candidate.category !== report.category) return;
    const elapsed = (Date.parse(candidate.when) - reportTime) / DAY_MS;
    const days = kind === "lost" ? elapsed : -elapsed;
    if (days < -EARLY_DAYS || days > LATE_DAYS) return;
    reportDetails ??= detailSets(report);
    const otherDetails = detailSets(candidate);
    return kind === "lost"
      ? compare(report, candidate, days, reportDetails, otherDetails)
      : compare(candidate, report, days, otherDetails, reportDetails);
  };
}

export function assessMatch(lost, found) {
  return matcherFor(lost, "lost")(found);
}
export function evidence(lost, found) {
  return assessMatch(lost, found)?.reasons ?? [];
}
