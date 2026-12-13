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
  return `<section class="empty-route">
    <div><span class="route-mark">${icon(type)}</span>
    <h2>${esc(title)}</h2><p>${esc(detail)}</p></div>
    <ol aria-label="How recovery works">
      <li>${icon("file")}<div><strong>File a report</strong><p>Describe what someone can see.</p></div></li>
      <li>${icon("match")}<div><strong>Check a match</strong><p>The owner answers a private question.</p></div></li>
      <li>${icon("check")}<div><strong>Meet at the desk</strong><p>The finder checks a one-time code.</p></div></li>
    </ol>
  </section>`;
}
function reportRow(report, headingTag) {
  const headingId = (headingTag === "h3" ? "recent-report-" : "report-") + esc(report.id);
  return (
    '<article class="row report-ticket" data-kind="' + esc(report.kind) + '" aria-labelledby="' + headingId + '"><span class="square">' +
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
function claimControls(match, demo, transfer = false) {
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
      (transfer ? '<button type="button" class="outline" data-transfer-code>Show code to the finder</button>' : "");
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
      '" name="code" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" required autocomplete="off"><button class="primary">Confirm pickup</button></div></form>';
  if (match.state === "review")
    action +=
      "<p>Bring additional identifying evidence to the campus desk for an in-person review. Online pickup is locked.</p>";
  if (match.state === "recovered" && match.reviewDecision !== "returned")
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
      ? "Meet at the campus lost-and-found desk. Show your pickup code to the finder only when you collect the item."
      : "Bring the item to the campus lost-and-found desk. Ask the owner for their code at handoff.";
  if (match.reviewDecision === "dismissed") return "The campus desk dismissed this claim after review.";
  if (match.reviewDecision === "returned") return "The campus desk recorded the in-person return.";
  if (match.state === "closed") return "This match is closed because the item is no longer available through this claim.";
  return "";
}

function photoExplanation(match) {
  if (!match.photoDetails?.length) return "";
  const impact = {
    eligible: "The text alone did not make this pair eligible. The reviewed detail created a match.",
    alert: "The text alone produced a possible lead. The reviewed detail made it eligible for an alert.",
    additional: "The reports already matched. The photo added another shared detail.",
  }[match.photoImpact];
  return '<div class="photo-impact"><p>Matching reviewed photo details: ' +
    esc(match.photoDetails.join(", ")) + '</p>' +
    (impact ? '<p>' + esc(impact) + '</p>' : '') + '</div>';
}

export function returnTimeline(match) {
  if (match.state !== "recovered" || !match.recoveredAt) return "";
  const steps = [["Matched", match.created], ["Verified", match.verifiedAt],
    [match.reviewDecision === "returned" ? "Staff return" : "Picked up", match.recoveredAt]];
  return '<ol class="return-path" aria-label="Recovery timeline">' + steps.filter(([,at]) => at != null)
    .map(([label, at]) => {
      const stamp = new Date(at);
      const when = stamp.toLocaleString([], {month:"short", day:"numeric", hour:"numeric", minute:"2-digit"});
      return '<li><strong>' + label + '</strong><time datetime="' + stamp.toISOString() + '">' + esc(when) + '</time></li>';
    }).join("") + '</ol>';
}

function pickupPlan({id,plan,planRevision}) {
  if (planRevision == null) return "";
  const form = 'data-action="schedule" data-id="'+esc(id)+'" data-revision="'+planRevision+'"';
  const past = plan && plan.at <= Date.now();
  const status = !plan ? "Arrange a pickup" : past ? "Pickup time passed" : plan.accepted
    ? "Pickup agreed" : plan.mine ? "Waiting for agreement" : "Time proposed";
  const stamp = plan && new Date(plan.at);
  return `<section class="pickup-plan">
    <h3 tabindex="-1">${status}</h3>
    <p>Campus lost-and-found desk · Check opening hours before agreeing.</p>
    ${plan ? `<time datetime="${stamp.toISOString()}">${esc(stamp.toLocaleString([],{
      weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZoneName:"short"}))}</time>
    <form ${form}>
      ${!plan.mine && !plan.accepted && !past ? '<button class="primary" name="intent" value="accept">Accept time</button>' : ""}
      <button class="outline" name="intent" value="cancel">Cancel time</button>
    </form>` : ""}
    <form ${form}>
      <label>Local time within 7 days<input type="datetime-local" name="at" required></label>
      <button class="outline" name="intent" value="propose">${plan ? "Propose another time" : "Propose time"}</button>
    </form>
    <p>Optional. Both people must agree. A new proposal replaces the old time. Refresh expired codes at the desk.</p>
  </section>`;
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
    '</p><ul class="evidence" aria-label="Reasons for this match">' +
    match.reasons.map(reason => "<li>" + esc(reason) + "</li>").join("") +
    "</ul>" +
    photoExplanation(match) +
    (guidance ? '<p class="inbox-guidance">' + esc(guidance) + "</p>" : "") +
    claimControls(match, false) + pickupPlan(match) + returnTimeline(match) +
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
  const photoNote = letter === "A" ? "Right · paper tag on handle" : "Left · front zip pocket";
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

export { caseCard, claimControls, empty, esc, heading, icon, icons, practiceDesk, reportRow };

export function pairedDesk(room) {
  const match = room?.matches[0];
  const owner = room?.role === "owner";
  const finished = match?.state === "recovered";
  const invite = room && "#pair/" + esc(room.id) + "/join";
  const title = !room ? "Two-person pickup" : owner ? "You’re the owner" : "You’re the finder";
  const status = !room ? "Two browsers · 45-minute room" : finished ? "Returned" :
    room.joined ? "Finder joined" : "Waiting for a finder";
  const image = `<figure>
    <img src="/cases/handover.jpg" alt="A finder passing the chipped calculator to its owner" width="820" height="820">
    <figcaption>${icon("file")}<span>Lecture hall<strong>The chipped calculator</strong></span></figcaption>
  </figure>`;
  const introduction = `<p>One calculator, two people. Recover it together in a private practice room.</p>
    <ol class="duet-steps">
      <li>${icon("match")}<div><h2>Owner · This browser</h2>Share the invitation, then use the private inscription to unlock a pickup code.</div></li>
      <li>${icon("check")}<div><h2>Finder · Second browser</h2>Open the link in another browser or private window. Enter the owner’s code to return the calculator.</div></li>
    </ol>
    <button class="primary" type="button" data-room="create">Start two-person practice ${icon("arrow")}</button>
    <a href="#tour">On your own? Try the guided demo</a>`;
  const invitation = owner && !room.joined && !finished ? `<div class="invite">
      <p>Send the link to a second browser or private window on this computer.</p>
      <button class="primary" data-copy-invite>Copy invitation ${icon("arrow")}</button>
      <a href="${invite}" data-invite>Finder invitation</a>
      <div role="status" data-copy-status></div>
    </div>` : "";
  const active = room ? `${invitation}
    ${owner && match.state === "candidate" ? '<p class="duet-clue">Your private inscription · <strong>' + esc(room.hint) + '</strong></p>' : ""}
    ${caseCard(match)}
    <div class="duet-actions"><button type="button" class="outline" data-room="refresh">Check for updates</button>
    <a href="#pair">New room</a></div>` : "";
  return `<section class="duet">
    <a class="back-library" href="#lab">← Practice cases</a>
    <div class="duet-board${room ? " in-room" : ""}">
      ${image}
      <div class="duet-panel">
        <strong class="duet-status">${status}</strong>
        <h1 tabindex="-1">${title}</h1>
        ${room ? active : introduction}
      </div>
    </div>
  </section>`;
}

function challengeDecision({active, held, candidate, sharedClue, restart, replay}) {
  let title, explanation, controls;
  if (active?.state === "recovered") {
    title = bagName(active) + " returned";
    explanation = "The finder confirmed pickup. The code is spent. What if both bags contained the same violet notebook?";
    controls = replay;
  } else if (active?.code) {
    title = "Release " + bagName(active);
    explanation = "Only one bag contained the notebook. Now play the finder. Confirm the owner’s one-time code as you return the bag.";
    controls = `<form data-action="redeem" data-id="${esc(active.id)}">
      <input type="hidden" name="code" value="${esc(active.code)}">
      <strong class="code">${esc(active.code)}</strong><button class="primary">Confirm pickup</button></form>`;
  } else if (active) {
    title = active.pickupLocked ? "Pickup locked" : "Code expired";
    explanation = "Open the full case to review the handoff.";
    controls = restart;
  } else if (held) {
    title = "Hold both bags";
    explanation = "Both bags contain the notebook. Neither gets a pickup code. Ask for another private detail in person.";
    controls = restart;
  } else if (candidate) {
    const rejected = candidate.attempts > 0;
    title = rejected ? "That detail didn’t verify ownership" : sharedClue ? "Does the same clue still work?" : "Which detail proves ownership?";
    explanation = rejected ? "The outside is visible to anyone. Try a detail the finder could check inside." :
      sharedClue ? "This time both bags contain a violet notebook. Test the owner’s answer again." :
      "“Mine has a front zipper and a violet notebook inside.”";
    controls = `<form data-action="verify" data-id="${esc(candidate.id)}">
      <button class="outline" name="answer" value="front zipper">Front zipper</button>
      <button class="primary" name="answer" value="violet notebook">Violet notebook</button></form>`;
  } else {
    title = "Desk review required";
    explanation = "The claim attempt limit was reached. Pickup is locked.";
    controls = restart;
  }
  return {title, explanation, controls};
}

function challengePhase(active, held, sharedClue, candidate) {
  if (held) return icon("folder") + " Desk review";
  if (active) return icon("check") + (active.state === "recovered" ? " Pickup complete" : " Finder · Handoff");
  if (!candidate) return icon("folder") + " Desk review";
  return icon("match") + (sharedClue ? " Replay · Same clue" : " Owner · Check the clue");
}

export function backpackChallenge(desk, history) {
  const bags = [...desk.matches].sort((a, b) => a.title.localeCompare(b.title));
  const active = bags.find(bag => bag.state === "verified" || bag.state === "recovered");
  const held = desk.sharedClue && bags.every(bag => bag.state === "review") &&
    bags.some(bag => bag.attempts < 3);
  const restart = '<button class="outline" data-replay="original">Restart original case</button>';
  const replay = '<button class="primary" data-replay="shared">Replay with identical clues</button>';
  const candidate = bags.find(bag => bag.state === "candidate" &&
    (desk.sharedClue || bagName(bag) === "Bag A"));
  const {title, explanation, controls} = challengeDecision({
    active, held, candidate, sharedClue:desk.sharedClue, restart, replay,
  });
  const comparison = held && history.has("returned") && history.has("held")
    ? '<div class="trial-comparison"><strong>Same answer, two decisions</strong><span>One notebook · One return</span><span>Two notebooks · Both held</span></div>' : "";
  return `<section class="challenge">
    <header><a href="#lab">Practice cases</a> / Library · Private simulation</header>
    <div class="verdict-pair">
      ${[...bags].reverse().map(bag => {
        const name = bagName(bag);
        const left = name === "Bag B";
        const label = {
          candidate: left ? "Zipped pocket" : "Paper tag",
          review: held ? "Held · Same clue" : "Held for review",
          recovered: "Returned",
          verified: bag.pickupLocked ? "Locked" : bag.pickupExpired ? "Code expired" : "Ready for pickup",
          closed: "Claim closed"
        }[bag.state];
        return `<figure data-state="${esc(bag.state)}">
          <div class="verdict-photo"><img src="/cases/library-wide.jpg" alt="${left ? "Black backpack with a zipped pocket" : "Black backpack with a paper tag"}"></div>
          <figcaption><strong>${name}</strong><span>${esc(label)}</span></figcaption>
        </figure>`;
      }).join("")}
    </div>
    <div class="challenge-call">
    <div class="case-phase">${challengePhase(active, held, desk.sharedClue, candidate)}</div>
    <h1 tabindex="-1">${esc(title)}</h1><p>${candidate && !candidate.attempts && !desk.sharedClue && !active && !held ? "<strong>Owner’s report</strong> " : ""}${esc(explanation)}</p>
    ${comparison}${held ? '<a class="primary review-next" href="#staff/practice">Try a separate staff review →</a>' : ""}${controls}</div>
    <footer><a href="#lab/backpacks">Inspect the full case</a>
      ${candidate && (candidate.attempts || desk.sharedClue || bags.some(b => b.state === "review")) ? restart : ""}
      <a href="#lab/bottle">Try the photo evidence case</a><a href="#pair">Try a two-person pickup</a>
    </footer>
  </section>`;
}
