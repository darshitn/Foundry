import { claimControls, esc, icon, reportRow } from "./views.js";

// Completion reflects the action, independently of the width of its label.
const stages = [["Lost",20], ["Found",40], ["Inbox",50], ["Proof",70], ["Pickup",100]];

function mountTour(root) {
  root.innerHTML = `<section class="tour">
    <header><strong role="status"></strong><a href="#desk">Exit demo</a></header>
    <progress class="tour-meter" aria-label="Guided demo progress" max="100" value="0"></progress>
    <ol aria-label="Recovery stages">${stages.map(()=>"<li></li>").join("")}</ol>
    <div class="tour-board">
      <figure>
        <img src="/cases/calculator-640.jpg" alt="Scientific calculator beside its chipped cover">
        <img src="/cases/handover.jpg" alt="The calculator changing hands" aria-hidden="true">
        <span class="tour-stamp"></span><figcaption></figcaption>
      </figure>
      <article></article>
    </div>
    <footer><span>Private practice · Separate from real reports</span>
      <button class="outline" data-tour-action="reset">Restart demo</button>
    </footer>
  </section>`;
  return root.querySelector(".tour");
}

function setProgress(tour, percent) {
  const meter = tour.querySelector(".tour-meter");
  if (meter.value === percent && tour.querySelector("header strong").textContent) return;
  meter.value = percent;
  tour.querySelector("header strong").textContent = "Guided demo · " + percent + "% complete";
  const current = stages.findIndex(([,end]) => percent < end);
  tour.querySelectorAll("ol li").forEach((item,i) => {
    const [label,end] = stages[i];
    item.classList.toggle("done",percent >= end);
    if (i === current) item.setAttribute("aria-current","step");
    else item.removeAttribute("aria-current");
    const text = (percent >= end ? "✓ " : "") + label;
    if (item.textContent !== text) item.textContent = text;
  });
}

// Editing a draft changes only the meter. Verification and return require server results.
export function updateTourInput(field) {
  const tour = field.closest(".tour");
  if (!tour) return;
  const base = Number(tour.dataset.progress);
  if (base !== 50 && base !== 80) return;
  const ready = field.name === "code" ? /^[0-9]{8}$/.test(field.value) : field.value.trim().length >= 4;
  const percent = base + (ready ? 10 : 0);
  setProgress(tour, percent);
}
let reviewedRun;
const go = (route, label) => `<a class="primary" href="#tour/${route}">${label} ${icon("arrow")}</a>`;
const fill = label => `<button class="outline" data-tour-fill>${label}</button>`;

function draftForm(draft) {
  const found = draft.kind === "found";
  return `<div class="tour-draft">
    <h2>${esc(draft.title)}</h2>
    <p>${esc(draft.category)} · ${esc(draft.place)} · ${esc(new Date(draft.when).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}))}</p>
    <p>${esc(draft.description)}</p>
    ${found ? "<p><strong>Private inscription</strong> · " + esc(draft.answer) + "<br>Only the question goes to the owner.</p>" : ""}
    </div><button class="primary" data-tour-action="${draft.kind}">File ${draft.kind} report ${icon("arrow")}</button>`;
}

function hasReviewedMatch(state, match, inbox) {
  // The case is shared across tabs. Remember only the last reviewed practice run.
  if (match && state.runId) {
    if (inbox || match.attempts > 0) reviewedRun = state.runId;
    try {
      if (reviewedRun === state.runId) localStorage.setItem("foundry-tour-seen", state.runId);
      else if (localStorage.getItem("foundry-tour-seen") === state.runId) reviewedRun = state.runId;
    } catch { /* In-memory progress still works when storage is blocked. */ }
  }
  return Boolean(state.runId && reviewedRun === state.runId);
}

function reportStep(lost, page, draft, drafting) {
  let role = "Owner", title, tip, body;
  if (!lost) {
    title = drafting ? "Review your lost report" : "You lost a calculator";
    tip = "You’ll play both sides, from filing to pickup. Start as the owner. Describe the chipped cover and keep the inscription private.";
    if (page === "lost") tip = "Check the visible details below. Your inscription stays out of the lost report.";
    body = page === "lost" ? draftForm(draft) : go("lost", "Report a lost item");
  } else if (page === "found") {
    role = "Finder";
    title = "Review your found report";
    tip = "You’re the finder now. Record the inscription inside the cover so Foundry can check the owner’s answer.";
    body = draftForm(draft);
  } else {
    title = "Your report is in My reports";
    tip = "Foundry checks new reports automatically. Now switch roles and report the calculator someone found after class.";
    body = reportRow(lost, "h2") + go("found", "Report a found item");
  }
  if (page === "matches") {
    title = "No matches yet";
    tip = lost ? "There’s a lost report. Now try filing the finder’s report." : "File a lost report first. Matches will appear here.";
    body = lost ? go("found","Report a found item") : go("lost","Report a lost item");
  }
  return { role, title, tip, body };
}

function proofStep(match, state, verified, page) {
  let role = "Owner", title, tip, body;
  if (match.state === "review" || match.pickupLocked) {
    title = "Pickup paused";
    tip = "Too many incorrect attempts. A real claim now needs an in-person check at the campus desk.";
    body = "<p>Restart the demo to try another recovery.</p>";
  } else if (verified && match.pickupExpired) {
    title = "Get a new pickup code";
    tip = "The original code expired. Renew it before meeting the finder.";
    body = claimControls(match, false);
  } else if (verified && page === "pickup") {
    role = "Finder";
    title = "Complete the handoff";
    tip = "You’re the finder again. Enter the code the owner shows you. Confirm only when you hand back the calculator.";
    body = fill("Enter the owner’s code") + claimControls({ ...match, code: undefined, canClaim: false }, false);
  } else if (verified) {
    title = "Ownership verified";
    tip = "Meet the finder at the campus desk. Show this code in person. It works once, for 30 minutes.";
    body = `<strong class="code">${esc(match.code)}</strong>` + go("pickup", "Show code to the finder");
  } else {
    title = "Prove it’s yours";
    tip = "The chipped cover helped find a match. Only you and the finder can see the inscription inside.";
    body = `<details><summary>Why these reports matched</summary>${match.reasons.map(reason => "<p>" + esc(reason) + "</p>").join("")}</details>
      ${match.attempts ? `<p role="alert">That answer didn’t match. ${3 - match.attempts} attempts left.</p>` : ""}
      ${fill("Use your inscription · " + esc(state.hint))}${claimControls(match, false)}`;
  }
  return { role, title, tip, body };
}

function matchStep({ match, returned, inbox, verified, reviewed, lost, page, state }) {
  let role = "Owner", title, tip, body;
  if (returned) {
    role = "Case closed";
    title = "Calculator returned";
    tip = "The finder confirmed pickup. Both reports are closed and the code can’t be used again.";
    body = `<div class="tour-receipt">${icon("check")} Match ${esc(match.ref)} · Returned</div>
      <p>What if two items have the same private clue?</p>
      <a class="primary" href="#lab/backpacks/challenge">Try the two backpacks ${icon("arrow")}</a>`;
  } else if (match && !inbox) {
    title = verified ? "Ready for pickup" : "You have a match";
    tip = "Both reports are filed. Open Match inbox to review the match and prove the calculator is yours.";
    if (reviewed) tip = "You’ve reviewed the match. Return to Match inbox to verify ownership.";
    if (verified) tip = "Open Match inbox for the pickup code and handoff instructions.";
    body = reportRow(lost, "h2") + go("matches", "Open Match inbox");
  } else {
    return proofStep(match, state, verified, page);
  }
  return { role, title, tip, body };
}

function tourStep(state, page) {
  const { reports, draft, matches: [match] } = state;
  const inbox = page === "matches" || page === "pickup";
  const returned = match?.state === "recovered";
  const verified = match?.state === "verified";
  const reviewed = hasReviewedMatch(state, match, inbox);
  const lost = reports.find(r => r.kind === "lost");
  const drafting = !match && (lost ? page === "found" : page === "lost");
  const handingOver = verified && page === "pickup" && !match.pickupLocked && !match.pickupExpired;
  const percent = completion({returned,verified,handingOver,match,reviewed,lost,drafting});
  const status = drafting ? "Draft ready" : returned ? "Returned" : match?.pickupLocked || match?.state === "review" ? "On hold"
    : verified ? "Verified" : match ? "Match found" : lost ? "Lost" : "Unreported";
  const current = page === "reports" ? "My reports" : inbox ? "Match inbox" : "Recovery desk";

  const content = match
    ? matchStep({match, returned, inbox, verified, reviewed, lost, page, state})
    : reportStep(lost, page, draft, drafting);
  return {...content, status, current, percent, returned, handoff:returned || handingOver};
}

function completion({returned, verified, handingOver, match, reviewed, lost, drafting}) {
  if (returned) return 100;
  if (verified) return handingOver ? 80 : 70;
  if (match) return reviewed ? 50 : 40;
  return (lost ? 20 : 0) + (drafting ? 10 : 0);
}

export function renderGuidedDemo(root, state, page) {
  const {status, current, percent, returned, handoff, role, title, tip, body} = tourStep(state, page);
  // Keep the header, meter, photos and controls mounted across route changes.
  const tour = root.querySelector(".tour") ?? mountTour(root);
  tour.removeAttribute("aria-busy");
  tour.dataset.progress = percent;
  setProgress(tour, percent);
  const stamp = tour.querySelector(".tour-stamp");
  stamp.dataset.complete = String(returned);
  stamp.textContent = status;
  const [item, exchange] = tour.querySelectorAll("figure img");
  item.setAttribute("aria-hidden", String(handoff));
  exchange.setAttribute("aria-hidden", String(!handoff));
  tour.querySelector("figcaption").textContent = (handoff ? "Campus desk" : "Lecture hall") + " · Fictional case";
  const article = tour.querySelector("article");
  article.innerHTML = `<div class="tour-identity"><strong data-role="${role}">${icon(returned ? "check" : role === "Finder" ? "bag" : "match")} ${role}</strong><span>${current}</span></div>
    <h1 tabindex="-1">${title}</h1><p>${tip}</p>${body}`;
}
