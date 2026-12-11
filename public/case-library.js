import { claimControls, esc, icon } from "./views.js";

export const caseCatalog = {
  calculator: {title:"The chipped calculator",place:"Lecture hall",action:"Recover a calculator using the inscription inside its cover.",alt:"Scientific calculator beside its chipped slide cover"},
  bottle: {title:"The dented steel flask",place:"Sports complex → Cafeteria",action:"Review a dent in the photo and see what changes in the shortlist.",alt:"Brushed steel flask with a dent at its base"},
  backpacks: {title:"The lookalike backpacks",place:"Library",action:"Use the same clue twice and compare two different release decisions.",alt:"Two black canvas backpacks with front zip pockets"},
  keys: {title:"Keys at the transit stop",place:"Transit stop",action:"File the finder’s report and watch a waiting owner get a match.",alt:"Brass keys on a braided blue loop"},
  earbuds: {title:"The white earbuds",place:"Student centre",action:"Test a wrong marking and see how the desk protects the handoff.",alt:"White wireless earbuds in a charging case"},
  textbook: {title:"The annotated textbook",place:"Library",action:"Join an existing found report, then test whether a used code works twice.",alt:"Worn green textbook with page tabs"},
};

function photo(id, width) {
  return "/cases/" + id + "-" + width + ".jpg";
}

function galleryPhoto(id, item) {
  const featured = id === "calculator";
  const responsive = featured
    ? ` srcset="${photo(id,300)} 300w, ${photo(id,640)} 640w" sizes="(max-width:650px) calc(100vw - 32px), 640px" fetchpriority="high"`
    : ' loading="lazy" decoding="async"';
  return `<img src="${photo(id,300)}"${responsive} alt="${item.alt}" width="300" height="134">`;
}

export function caseGallery(home = false) {
  const tag = home ? "h2" : "h1";
  return `<header class="file-heading">
    <${tag} tabindex="-1">Practice cases</${tag}></header>
    <p class="library-intro">Try a recovery using fictional campus reports.</p>
    <div class="case-library">${Object.entries(caseCatalog).map(([id,item]) =>
      `<a href="#lab/${id}" class="library-entry${id === "calculator" ? " library-feature" : ""}">${galleryPhoto(id,item)}
        <div><small>${item.place}</small><h2>${item.title}</h2><p>${id === "calculator" ? "You left your calculator after an exam. A finder just reported one with a chipped cover." : item.action}</p><span>${id === "calculator" ? "Recover the lost calculator" : "Open case"} ${icon("arrow")}</span></div></a>`).join("")}</div>`;
}

const advanceLabels = {keys:"File the finder’s report", textbook:"File the owner’s lost report", bottle:"Apply reviewed dent and file report"};
function pendingAction(state) {
  if (!state.pending) return "";
  const bottle = state.caseId === "bottle";
  const explanation = bottle ? "The draft finder’s report says “steel bottle” at the cafeteria. Compare it with the owner’s flask report before adding the photo evidence."
    : state.pending === "found" ? "The owner is waiting. A finder has arrived with three brass keys on a braided cord."
    : "The desk already has a found book. File the owner’s report describing the clothbound cover and page tabs.";
  return `<section class="trial-action"><h2>${bottle ? "Review the photo evidence" : state.pending === "found" ? "You’re the finder" : "You’re the owner"}</h2>
    <p>${explanation}</p>${bottle ? '<img src="/cases/dent-640.jpg" alt="Close-up of the dent at the base of the flask" width="320" height="143"><p>Pre-reviewed practice observation: dent. Before review: ' + (state.beforeReasons.length ? esc(state.beforeReasons.join(" · ")) : "no eligible match") + '.</p>' : ""}
    <button class="primary" data-trial-action="advance">${advanceLabels[state.caseId]}</button></section>`;
}
export function otherCases(current) {
  return `<nav class="other-cases" aria-label="Continue with another case"><h2>Try another case</h2><div>${Object.entries(caseCatalog)
    .filter(([id]) => id !== current)
    .map(([id, item]) => `<a href="#lab/${id}"><img src="${photo(id,300)}" width="80" height="40" alt="" loading="lazy" decoding="async"><span>${item.title}</span></a>`).join("")}</div></nav>`;
}

function matchEvidence(state, match) {
  const bottle = state.caseId === "bottle";
  const photoDetails = match?.photoDetails ?? [];
  const reasons = match?.reasons ?? [];
  if (bottle && state.advanced) {
    const before = state.beforeReasons.length ? state.beforeReasons.join(" · ") : "No eligible match";
    return `<section class="evidence-change" aria-labelledby="photo-comparison-title">
      <h2 id="photo-comparison-title" tabindex="-1">What the photo changed</h2>
      <div><strong>Before photo review</strong><p>${esc(before)}</p></div>
      <div><strong>After photo review</strong><p>${match ? "Match found" : "No eligible match"}${photoDetails.length ? " · " + esc(photoDetails.join(", ")) : ""}</p></div>
    </section>`;
  }
  if (!match) return "";
  const summary = state.caseId === "calculator"
    ? "Both reports describe a chipped slide cover in the lecture hall."
    : reasons.join(" · ");
  return `<p class="trial-event">${esc(summary)}</p>
    <details class="trial-reasons"><summary>See all match reasons</summary>
    <ul>${reasons.map(reason => "<li>" + esc(reason) + "</li>").join("")}</ul></details>`;
}

function ownershipDesk(state, match, finder, showInvitation) {
  if (!match) return `<h2>Practice inbox</h2><p>No potential matches yet.</p>${pendingAction(state)}`;
  const heading = {
    candidate: "You’re the owner",
    verified: match.pickupLocked ? "Pickup locked" : match.pickupExpired ? "Code expired" : finder ? "You’re the finder" : "Ready for pickup",
    review: "Claim needs desk review",
    recovered: "Item returned",
  }[match.state];
  const guidance = {
    candidate: "Use a private detail only the owner would know. The visible match gets you to this step.",
    verified: match.pickupLocked || match.pickupExpired ? "" : finder ? "The owner has shown you the code. Hand the item back, then confirm pickup below." : "You’re still the owner. At collection, show the finder your single-use code. The item is still awaiting return.",
    review: "Take identifying evidence to the campus desk.",
  }[match.state];
  return `<article class="case guided-claim" data-role="${finder && match.code ? "finder" : "owner"}" ${showInvitation ? "hidden" : ""} aria-labelledby="case-${esc(match.id)}">
    <h2 id="case-${esc(match.id)}" tabindex="-1">${heading}</h2>
    ${guidance ? "<p>" + guidance + "</p>" : ""}
    ${match.state === "candidate" ? `<details class="trial-hint"><summary>Read the owner’s rehearsal clue</summary><p id="owner-rehearsal-clue">${esc(state.hint)}</p></details>` : ""}
    ${state.caseId === "textbook" && match.code ? "<p>Keep your practice code to try a second pickup after the return.</p>" : ""}
    ${match.code && !match.pickupLocked && !match.pickupExpired
      ? finder
        ? claimControls({...match, code:undefined}, true, false, match.code)
        : claimControls({...match, canRedeem:false}, true, true)
      : claimControls(match, true)}
    ${match.attempts > 0 ? `<p>${match.state === "candidate" ? "Attempts remaining: " + (3 - match.attempts) : "Unsuccessful ownership checks: " + esc(match.attempts)}.</p>` : ""}
  </article>`;
}

export function itemDesk(state, finder = false, claiming = false) {
  const item = caseCatalog[state.caseId];
  const match = state.matches[0];
  const showInvitation = !claiming && state.caseId === "calculator" && match?.state === "candidate" && !match.attempts;
  const next = { calculator:["bottle","Try the bottle’s photo evidence"], bottle:["backpacks","Try the two lookalike backpacks"] }[state.caseId];
  return `<a class="back-library" href="#lab">← All practice cases</a>
    <header class="file-heading"><p>${item.place} · Fictional practice case</p><h1 tabindex="-1">${item.title}</h1></header>
    ${showInvitation ? '<section class="claim-invitation" aria-label="Your role"><p><strong>You’re the owner</strong> You left a calculator after an exam.</p><dl class="report-pair"><div><dt>Your lost report</dt><dd>Chip on the slide cover</dd></div><div><dt>Finder’s report</dt><dd>Chipped corner near the keypad</dd></div></dl><button class="primary" data-start-claim>This could be mine</button></section>' : ""}
    <div class="item-bench"><div><img class="specimen" src="${photo(state.caseId,640)}" width="640" height="285" alt="${item.alt}">
    <details class="case-records"><summary>Compare the filed reports (${state.reports.length})</summary>${state.reports.map(r=>`<article><small>${esc(r.kind)} · ${esc(r.ref)}</small><h3>${esc(r.title)}</h3><p>${esc(r.description)}</p><p>${esc(r.place)}</p></article>`).join("")}</details></div>
    <div class="item-workflow">
    ${state.caseId === "keys" && match ? '<h2 id="new-practice-match" tabindex="-1">New match after the finder filed</h2>' : ""}
    ${matchEvidence(state, match)}
    ${ownershipDesk(state, match, finder, showInvitation)}
    ${next && (match?.state === "recovered" || (state.caseId === "bottle" && match)) ? `<a class="primary next-case" href="#lab/${next[0]}">${next[1]} ${icon("arrow")}</a>` : ""}
    ${match?.state === "recovered" && state.caseId === "textbook" ? `<form class="trial-action" data-action="redeem" data-id="${esc(match.id)}"><label for="spent-code">Re-enter the used pickup code</label><input id="spent-code" name="code" inputmode="numeric" pattern="[0-9]{8}" required maxlength="8"><button class="outline">Try pickup again</button></form>` : ""}
    <div class="trial-footer"><button class="outline" data-trial-action="reset">Restart this case</button><a href="#lab">Choose another case</a></div></div></div>`;
}
