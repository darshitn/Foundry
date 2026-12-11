const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ],
  );
const glyphs = {
  desk: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  folder: '<path d="M3 7V5h7l2 3h9v11H3z"/>',
  match: '<circle cx="9" cy="9" r="5"/><path d="m13 13 6 6M17 4h4v4"/>',
  flask: '<path d="M9 3h6m-5 0v6L4 19q-1 2 2 2h12q3 0 2-2l-6-10V3M7 15h10"/>',
  plus: '<path d="M12 5v14m-7-7h14"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  bag: '<rect x="5" y="8" width="14" height="13" rx="3"/><path d="M9 8V6a3 3 0 0 1 6 0v2m-7 7h8"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  file: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
};
function icons() {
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
  return (
    '<div class="empty"><span class="square">' +
    icon(type) +
    "</span><div><strong>" +
    esc(title) +
    "</strong><p>" +
    esc(detail) +
    "</p></div></div>"
  );
}
function reportRow(report, headingTag) {
  const headingId = (headingTag === "h3" ? "recent-report-" : "report-") + esc(report.id);
  return (
    '<article class="row" aria-labelledby="' + headingId + '"><span class="square">' +
    icon(report.category === "Bag" ? "bag" : "file") +
    '</span><div><span class="ref">' +
    esc(report.kind.toUpperCase() + " / " + report.ref) +
    "</span><" +
    headingTag +
    ' id="' + headingId + '" tabindex="-1">' +
    esc(report.title) +
    "</" +
    headingTag +
    "><p>" +
    esc(report.place + " · " + date(report.when) + " · " + report.imageStatus) +
    "</p>" +
    (report.attributes?.length
      ? "<p>Visual details: " + esc(report.attributes.join(", ")) + "</p>"
      : "") +
    '</div><span class="pill" data-state="' + esc(report.state) + '">' +
    esc(report.state) +
    "</span></article>"
  );
}
function claimControls(match, demo, transfer = false, shownCode = "") {
  let action = "";
  if (match.state === "candidate" && match.canClaim)
    action =
      '<form data-action="verify" data-id="' +
      esc(match.id) +
      '"><label for="a-' +
      esc(match.id) +
      '">' +
      esc(match.question) +
      '</label><div class="answer"><input id="a-' +
      esc(match.id) +
      '" name="answer" required maxlength="100" autocomplete="off" placeholder="Enter your private answer"><button class="primary">Verify claim</button></div></form>';
  if (match.state === "verified" && match.code)
    action +=
      '<p>Your single-use pickup code · valid for 30 minutes from issue</p><strong class="code">' +
      esc(match.code) +
      '</strong><button type="button" class="outline" data-copy-code>Copy pickup code</button>' +
      (transfer ? '<button type="button" class="outline" data-transfer-code>Show code and switch to finder</button>' : "");
  if (match.pickupExpired) {
    action += match.canClaim
      ? '<form data-action="renew" data-id="' +
        esc(match.id) +
        '"><p>Your pickup code expired.</p><button class="outline">Get a fresh pickup code</button></form>'
      : "<p>The pickup code expired. Ask the owner to generate a fresh code.</p>";
  }
  if (match.pickupLocked)
    action +=
      "<p>Pickup locked after five incorrect codes. Bring the item and identifying evidence to the campus desk.</p>";
  if (
    match.state === "verified" &&
    !match.pickupExpired &&
    !match.pickupLocked &&
    match.canRedeem
  )
    action +=
      '<form data-action="redeem" data-id="' +
      esc(match.id) +
      '"><label for="p-' +
      esc(match.id) +
      '">' +
      (demo
        ? "Practice the finder’s handoff"
        : "Enter the owner’s pickup code") +
      '</label><div class="answer"><input id="p-' +
      esc(match.id) +
      '" name="code" value="' + esc(shownCode) + '" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" required autocomplete="off"><button class="primary">Confirm pickup</button></div></form>';
  if (match.state === "review")
    action +=
      "<p>Bring additional identifying evidence to the campus desk for an in-person review. Online pickup is locked.</p>";
  if (match.state === "recovered")
    action += "<p>Pickup completed. The code has expired.</p>";
  return action;
}

function inboxStatus(match) {
  if (match.state === "candidate") return match.hasIdentifyingDetail ? "Potential match" : "Possible lead";
  if (match.state === "verified") {
    if (match.pickupLocked) return "Pickup locked";
    if (match.pickupExpired) return "Code expired";
    return "Ready for pickup";
  }
  return { review: "Desk review", recovered: "Returned", closed: "Closed" }[match.state];
}

function inboxGuidance(match) {
  if (match.state === "candidate") return match.canClaim
    ? "If this looks like your item, answer the finder’s private question to verify ownership."
    : "Keep the item safe while the owner verifies their claim.";
  if (match.state === "verified" && !match.pickupExpired && !match.pickupLocked)
    return match.canClaim
      ? "Show your pickup code to the finder when you collect the item."
      : "At collection, ask for the owner’s code. Confirm pickup once you hand the item back.";
  if (match.state === "closed") return "A competing claim was verified. This match is closed.";
  return "";
}

function caseHistory(match) {
  const events = [["Reports matched", match.created]];
  if (["verified", "recovered"].includes(match.state)) events.push(["Owner verified the private detail", match.verifiedAt]);
  if (match.state === "recovered") events.push(["Finder confirmed the return", match.returnedAt]);
  if (match.state === "review") events.push(["Claim held for campus desk review"]);
  if (match.state === "closed") events.push(["Closed after a competing claim was verified"]);
  if (match.pickupLocked) events.push(["Pickup locked for desk review"]);
  else if (match.pickupExpired) events.push(["Pickup code expired"]);
  return '<details class="case-history"><summary>Case history</summary><ol>' + events.map(([label, at]) =>
    '<li>' + label + (at ? ' <time datetime="' + new Date(at).toISOString() + '">' + date(at) + '</time>' : '') + '</li>').join("") + '</ol></details>';
}

function caseCard(match) {
  const guidance = inboxGuidance(match);
  return (
    '<article class="case" aria-labelledby="case-' +
    esc(match.id) +
    '"><div class="case-top"><span class="ref">MATCH / ' +
    esc(match.ref) +
    '</span><span class="pill" data-state="' + esc(match.state) + '">' +
    esc(inboxStatus(match)) +
    '</span></div><h2 tabindex="-1" id="case-' +
    esc(match.id) +
    '">' +
    esc(match.title) +
    "</h2><p>Lost report: " +
    esc(match.lostTitle) + "</p><p>" +
    esc("Found at " + match.place + (match.foundWhen ? " · " + date(match.foundWhen) : "")) +
    '</p><h3>Why these reports matched</h3><ul class="evidence" aria-label="Reasons for this match">' +
    match.reasons.map(reason => "<li>" + esc(reason) + "</li>").join("") +
    "</ul>" +
    (match.photoDetails?.length ? "<p>Matching reviewed photo details: " + esc(match.photoDetails.join(", ")) + "</p>" : "") +
    (guidance ? '<p class="inbox-guidance">' + esc(guidance) + "</p>" : "") +
    (match.pickupPlace && !match.pickupLocked ? "<p><strong>Finder’s pickup area</strong> · " + esc(match.pickupPlace) + "</p>" : "") +
    claimControls(match, false) + caseHistory(match) +
    "</article>"
  );
}
function practiceProgress(matches) {
  const verified = matches.find(match => match.state === "verified");
  const recovered = matches.some(match => match.state === "recovered");
  const held = verified?.pickupLocked || (matches.length > 0 && matches.every(match => match.state === "review"));
  const steps = ["Reports matched", "Verify ownership", "Confirm pickup"];
  const current = recovered || verified || held ? 2 : 1;
  if (held) {
    steps[1] = "Clue checked";
    steps[2] = "Desk review";
  }
  if (recovered) steps[2] = "Item returned";
  return '<ol class="journey" aria-label="Practice case progress">' +
    steps.map((step, index) => {
      const completed = recovered || index < current;
      const marker = completed ? icon("check") : String(index + 1);
      return '<li' + (current === index ? ' aria-current="step"' : '') +
        '><span class="journey-marker" aria-hidden="true">' + marker + '</span>' +
        (completed ? '<span class="visually-hidden">Completed: </span>' : '') + step + '</li>';
    }).join("") + "</ol>";
}
const bagName = match => match.title.replace("Black canvas backpack ", "Bag ");
function practiceOutcome(state, matches) {
  const winner = matches.find(m => ["verified", "recovered"].includes(m.state));
  const closed = matches.find(m => m.state === "closed");
  let title, body, kind;
  if (winner) {
    const bag = bagName(winner);
    kind = winner.state;
    if (kind === "recovered") {
      title = "Pickup complete";
      body = bag + " has been returned. Its single-use code is spent.";
    } else if (winner.pickupLocked || winner.pickupExpired) {
      title = winner.pickupLocked ? "Pickup locked" : "Code expired";
      body = "See the handoff instructions for " + bag + ".";
    } else {
      title = bag + " is ready for handoff";
      body = "The private clue verified ownership. Enter the pickup code at " + bag + " to complete the return.";
    }
    if (closed) body += " The competing claim on " + bagName(closed) + " is closed.";
  } else if (matches.length && matches.every(m => m.state === "review") && state.sharedClue && matches.some(m => m.attempts < 3)) {
    title = "Both claims held";
    body = "The owner remembered a violet notebook. Both finders recorded that detail, so it cannot distinguish Bag A from Bag B. No pickup code was issued. Bring another private detail to the campus desk.";
    kind = "review";
  } else if (matches.some(m => m.state === "review")) {
    title = "Claim under review";
    body = "Check each bag’s status. A held claim needs an in-person review.";
    kind = "review";
  } else return "";
  const dispositions = matches.map(match => '<div><dt>' + esc(bagName(match)) +
    '</dt><dd>' + esc(match.state) + '</dd></div>').join("");
  return '<section class="decision" data-decision="' + kind + '"><div>' + icon(kind === "review" ? "folder" : "check") +
    '<h2 tabindex="-1">' + esc(title) + '</h2></div><p>' + esc(body) + '</p>' +
    '<dl class="dispositions" aria-label="Decision for each item">' + dispositions + '</dl>' +
    (winner?.code ? '<button class="outline" data-handoff>Go to ' + esc(bagName(winner)) + ' pickup</button>' : '') + '<a class="decision-exit" href="#lab">Choose another case</a></section>';
}

function commonMatchReasons(matches) {
  if (matches.length < 2) return [];
  return matches[0].reasons.filter(reason => matches.every(match => match.reasons.includes(reason)));
}

function evidenceBrief(reasons) {
  if (!reasons.length) return "";
  return `<section class="evidence-brief"><h2>Why both bags were shortlisted</h2>
    <ul>${reasons.map(reason => "<li>" + esc(reason) + "</li>").join("")}</ul>
    <p>These details explain the shortlist. Only the private ownership check can authorize pickup.</p></section>`;
}

function matchRecord(match, report) {
  if (!report || report.id !== match.lost) return "";
  const foundAt = Date.parse(match.foundWhen);
  const lostAt = Date.parse(report.when);
  const formatTime = timestamp => new Date(timestamp).toLocaleString("en-IN", {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
  const facts = [["Campus area", report.place, match.place]];
  if (Number.isFinite(lostAt) && Number.isFinite(foundAt))
    facts.push(["Reported item time", formatTime(lostAt), formatTime(foundAt)]);
  return `<details class="match-record"><summary>Inspect match record</summary>
    <table><caption>Lost report ${esc(report.ref)} · Match ${esc(match.ref)}</caption>
    <thead><tr><th scope="col">Evidence</th><th scope="col">Lost report</th><th scope="col">Found item</th></tr></thead>
    <tbody>${facts.map(([label, lost, found]) => `<tr><th scope="row">${label}</th><td>${esc(lost)}</td><td>${esc(found)}</td></tr>`).join("")}</tbody></table>
    <p>${esc(match.reasons.find(reason => reason.startsWith("Shared details:")) || "No shared description details recorded.")}</p></details>`;
}

function practiceBag(match, shared, report, bothHeld) {
  const letter = match.title.endsWith(" B") ? "B" : "A";
  const name = "Bag " + letter;
  const otherReasons = match.reasons.filter(reason => !shared.includes(reason));
  const photoNote = letter === "A" ? "Foreground · paper tag on handle" : "Background · front zip pocket";
  return `<article class="case exhibit" aria-label="${esc(match.title)}" data-bag="${letter}">
    <header><h2 id="case-${esc(match.id)}" tabindex="-1">${name}</h2>
      <span class="pill" data-state="${esc(match.state)}">${esc(match.state)}</span></header>
    <details class="sample-lens"><summary aria-label="Toggle close-up of ${name}"><span class="case-photo bag-${letter.toLowerCase()}" aria-hidden="true"></span><span class="lens-action"><span class="lens-open">Inspect close-up</span><span class="lens-close">Close inspection</span></span></summary>
      <p>${photoNote}. The pocket contents are hidden.</p></details>
    <section class="observations"><h3>${esc(match.title)}</h3>
      <p>${esc(match.place)} · ${esc(date(match.foundWhen || match.created))}</p>
      ${otherReasons.length ? "<ul>" + otherReasons.map(reason => "<li>" + esc(reason) + "</li>").join("") + "</ul>" : ""}
      ${matchRecord(match, report)}</section>
    <div class="claim-zone">${(bothHeld ? "" : claimControls(match, true)) || (match.state === "closed" ? "<p>This competing claim is closed.</p>" : "")}</div>
    </article>`;
}

function experimentResults(results, sharedClue) {
  const trials = [
    ["Original case", "Only one bag contains the owner’s clue.", "returned", "One returned · competing claim closed"],
    ["Identical clues", "Both bags contain the same private clue.", "held", "Both held · no pickup authorized"],
  ];
  const cards = trials.map(([title, condition, key, result], index) => {
    const observed = results.has(key);
    const status = observed ? result : index === Number(sharedClue) ? "Trial in progress" : "Awaiting trial";
    return `<div class="trial" data-observed="${observed}"><h3>${title}</h3><p>${condition}</p>
      <strong>${observed ? icon("check") : ""}${status}</strong></div>`;
  }).join("");
  return `<section class="case-experiment" tabindex="-1" aria-label="Practice experiment results"><header>
    <h2>One clue, two outcomes</h2><span>${results.size} of 2 observed this visit</span></header>
    <p>Keep the public reports the same. Change what is inside the second bag and test the claim again.</p>
    <div class="trial-pair">${cards}</div>
    <div class="replay-actions"><button class="outline" data-replay="shared">Replay with identical clues</button><button class="outline" data-replay="original">Restart original case</button></div></section>`;
}

function practiceDesk(state, results) {
  const report = state.reports.find(r => r.kind === "lost");
  const matches = [...state.matches].sort((a,b) => a.title.localeCompare(b.title));
  const outcome = practiceOutcome(state, matches);
  const shared = commonMatchReasons(matches);
  return `<div class="investigation"><header class="file-heading"><p>Practice case 001 · Private to this browser</p>
    <div class="practice-title"><h1 tabindex="-1">The lookalike backpacks</h1>
    <button type="button" class="outline" data-show-trials>Compare trial results</button></div></header>
    ${practiceProgress(matches)}
    ${outcome}
    <div class="plate-picker" role="group" aria-label="Inspect evidence">${matches.map(match => {
      const letter = match.title.endsWith(" B") ? "B" : "A";
      return `<button type="button" data-inspect-bag="${letter}"><span>Inspect bag ${letter}</span></button>`;
    }).join("")}</div>
    ${evidenceBrief(shared)}
    <details id="backpack-inspection"><summary>Compare the original photograph</summary></details>
    <div class="bench"><section class="owner-file"><h2>Owner’s statement</h2>
      ${report ? `<p class="file-place">${esc(report.place)} · ${esc(date(report.when))}</p>
        <p>${esc(report.description)}</p>
        <details class="demo-report"><summary>Read the original lost report</summary><p><strong>${esc(report.title)}</strong><br>Lost report · ${esc(report.ref)}</p></details>` : ""}
      <h3>Remembered clue</h3><blockquote>“A violet notebook in the front pocket.”</blockquote>
      ${state.sharedClue ? "<p>Identical-clue trial. Check whether this detail identifies a single bag.</p>" : ""}
      ${matches.some(m=>bagName(m)==="Bag A" && m.state==="candidate" && m.canClaim) ? '<button class="outline" data-use-clue>Use the owner’s clue for bag A</button>' : ""}
    </section><div class="samples">
      <div class="practice-cases">${matches.map(match => practiceBag(match, shared, report, matches.every(item => item.state === "review"))).join("")}</div></div></div>
    ${experimentResults(results, state.sharedClue)}</div>`;
}
function heading(title, detail, button = "") {
  return (
    '<div class="heading"><div><h1 tabindex="-1">' +
    esc(title) +
    "</h1><p>" +
    esc(detail) +
    "</p></div>" +
    button +
    "</div>"
  );
}

export { caseCard, caseHistory, inboxGuidance, claimControls, empty, esc, heading, icon, icons, practiceDesk, reportRow };
