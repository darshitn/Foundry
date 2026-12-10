const htmlEntities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => htmlEntities[character]);
}

const glyphs = {
  desk: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  folder: '<path d="M3 7V5h7l2 3h9v11H3z"/>',
  match: '<circle cx="9" cy="9" r="5"/><path d="m13 13 6 6M17 4h4v4"/>',
  flask: '<path d="M9 3h6m-5 0v6L4 19q-1 2 2 2h12q3 0 2-2l-6-10V3M7 15h10"/>',
  campus: '<path d="m2 9 10-6 10 6H2zm3 11h14M7 11v6m5-6v6m5-6v6"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  plus: '<path d="M12 5v14m-7-7h14"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  bag: '<rect x="5" y="8" width="14" height="13" rx="3"/><path d="M9 8V6a3 3 0 0 1 6 0v2m-7 7h8"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  file: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
};
export function renderIcons() {
  for (const element of document.querySelectorAll("i[data-icon]:empty"))
    element.innerHTML =
      '<svg aria-hidden="true" viewBox="0 0 24 24">' +
      (glyphs[element.dataset.icon] ?? glyphs.file) +
      "</svg>";
}
const icon = (name) => '<i aria-hidden="true" data-icon="' + name + '"></i>';

const caseDate = new Intl.DateTimeFormat("en-IN", { month: "short", day: "numeric" });
const date = (value) => caseDate.format(new Date(value));

function empty(title, detail, type = "folder") {
  return [
    `<div class="empty"><span class="square">${icon(type)}</span>`,
    `<div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(detail)}</p></div></div>`,
  ].join("");
}

function reportRow(report, headingTag) {
  const type = report.category === "Bag" ? "bag" : "file";
  const reference = `${report.kind.toUpperCase()} / ${report.ref}`;
  const details = `${report.place} · ${date(report.when)} · ${report.imageStatus}`;
  return [
    `<article class="row"><span class="square">${icon(type)}</span>`,
    `<div><span class="ref">${escapeHtml(reference)}</span>`,
    `<${headingTag}>${escapeHtml(report.title)}</${headingTag}><p>${escapeHtml(details)}</p>`,
    report.attributes?.length ? `<p>Visual details: ${escapeHtml(report.attributes.join(", "))}</p>` : "",
    `</div><span class="pill">${escapeHtml(report.state)}</span></article>`,
  ].join("");
}

function claimControls(match, demo) {
  const id = escapeHtml(match.id);
  const controls = [];
  if (match.state === "candidate" && match.canClaim) {
    controls.push(
      `<form data-action="verify" data-id="${id}"><label for="a-${id}">${escapeHtml(match.question)}</label>`,
      `<div class="answer"><input id="a-${id}" name="answer" required maxlength="100" autocomplete="off" placeholder="Enter your private answer">`,
      '<button class="primary">Verify claim</button></div></form>',
    );
  }
  if (match.state === "verified" && match.code) {
    controls.push(
      "<p>Your single-use pickup code · valid for 30 minutes from issue</p>",
      `<strong class="code">${escapeHtml(match.code)}</strong>`,
    );
  }
  if (match.pickupExpired) {
    controls.push(match.canClaim
      ? `<form data-action="renew" data-id="${id}"><p>Your pickup code expired.</p><button class="outline">Get a fresh pickup code</button></form>`
      : "<p>The pickup code expired. Ask the owner to generate a fresh code.</p>");
  }
  if (match.pickupLocked)
    controls.push("<p>Pickup locked after five incorrect codes. Bring the item and identifying evidence to the campus desk.</p>");
  if (match.state === "verified" && match.canRedeem && !match.pickupExpired && !match.pickupLocked) {
    const label = demo ? "Practice the finder’s handoff" : "Enter the owner’s pickup code";
    controls.push(
      `<form data-action="redeem" data-id="${id}"><label for="p-${id}">${label}</label>`,
      `<div class="answer"><input id="p-${id}" name="code" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" required autocomplete="off">`,
      '<button class="primary">Confirm pickup</button></div></form>',
    );
  }
  if (match.state === "review")
    controls.push("<p>Bring additional identifying evidence to the campus desk for an in-person review. Online pickup is locked.</p>");
  if (match.state === "recovered")
    controls.push("<p>Pickup completed. The code has expired.</p>");
  return controls.join("");
}

function caseCard(match, demo) {
  const id = escapeHtml(match.id);
  const status = match.state === "candidate" && !match.hasIdentifyingDetail ? "Possible lead" : match.state;
  const location = "Found at " + match.place + (match.foundWhen ? " · " + date(match.foundWhen) : "");
  return [
    `<article class="case" aria-labelledby="case-${id}"><div class="case-top">`,
    `<span class="ref">MATCH / ${escapeHtml(match.ref)}</span><span class="pill">${escapeHtml(status)}</span></div>`,
    `<h2 tabindex="-1" id="case-${id}">${escapeHtml(match.title)}</h2><p>${escapeHtml(match.lostTitle)}</p>`,
    `<p>${escapeHtml(location)}</p><p>${escapeHtml(match.reasons.join(" · "))}</p>`,
    match.photoDetails?.length ? `<p>Matching reviewed photo details: ${escapeHtml(match.photoDetails.join(", "))}</p>` : "",
    claimControls(match, demo),
    "</article>",
  ].join("");
}
function practiceNote(state) {
  const note = (title, body) =>
    '<details class="instructions" open><summary>' + title + '</summary><p>' + body + '</p></details>';
  if (state.matches.some((m) => m.state === "recovered"))
    return note("Pickup complete", "The verified bag was returned. Its pickup code has been used and the competing claim is closed. Replay with identical clues to see when the desk holds both bags.");
  const verified = state.matches.find((m) => m.state === "verified");
  if (verified) {
    if (verified.pickupLocked) return note("Pickup locked", "The pickup attempt limit was reached. Restart the practice case to try again.");
    if (verified.pickupExpired) return note("Code expired", "Generate a fresh code on the verified bag to continue the handoff.");
    return note("Ready for pickup", "You verified ownership. Now act as the finder and enter the eight-digit code on the verified bag to record the handoff.");
  }
  if (state.sharedClue && state.matches.every((m) => m.state === "review") && state.matches.length)
    return note("Both claims held", "Neither bag has a pickup code. The desk requires further evidence in person. Restart the original case to try the single-owner handoff.");
  if (state.matches.some((m) => m.state === "review"))
    return note("Claim under review", "Claims marked for review require an in-person check. Restart the original case to try again.");
  return note("Owner’s case note",
    "You lost a black backpack outside the library. You remember a <strong>violet notebook</strong> in its front pocket. " +
    (state.sharedClue
      ? "In this replay both bags contain one. Submit the clue and check whether either bag is released."
      : "Try a generic clue, then use the detail you remember to claim bag A."));
}
export function heading(title, detail, actionHtml = "") {
  return [
    `<div class="heading"><div><h1 tabindex="-1">${escapeHtml(title)}</h1>`,
    `<p>${escapeHtml(detail)}</p></div>${actionHtml}</div>`,
  ].join("");
}

export function deskSummary(desk, candidates) {
  const counts = [
    ["Open reports", desk.reports.filter(report => report.state === "open").length, "folder"],
    ["Potential matches", candidates, "match"],
    ["Recovered items", desk.matches.filter(match => match.state === "recovered").length, "check"],
  ];
  return counts.map(([label, count, glyph]) =>
    '<div class="stat"><dt>' + icon(glyph) + label + '</dt><dd>' + count + '</dd></div>'
  ).join("");
}

export function recentReports(reports) {
  return reports.slice(0, 3).map(report => reportRow(report, "h3")).join("") ||
    empty("Your casebook is empty", "File a lost or found report to start tracking an item.");
}

export function workspaceContent(page, title, desk) {
  if (page === "reports") {
    const newReport = '<button class="primary" data-report="lost">' + icon("plus") + 'New report</button>';
    const reports = desk.reports.map(report => reportRow(report, "h2")).join("");
    return heading(title, "Lost and found reports filed from this browser.", newReport) +
      (reports || empty("No reports yet", "File a report to open a case."));
  }

  const cards = desk.matches.map(match => caseCard(match, desk.demo)).join("");
  if (page === "matches") {
    return heading(title, "Shared item details trigger match alerts. Possible leads are also listed for review.") +
      (cards || empty("No matches yet", "New reports are checked automatically. Possible matches will appear here.", "match"));
  }

  return heading("The lookalike backpacks", "Practice case 001 · A private simulation for this browser.") +
    practiceNote(desk) + cards +
    '<div class="replay-actions"><button class="outline" data-replay="shared">Replay with identical clues</button><button class="outline" data-replay="original">Restart original case</button></div>';
}
