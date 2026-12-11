import { caseHistory, claimControls, esc, icon } from "./views.js";

import { fieldCases } from "./practice-index.js";

const actionFor = item => item.delayed === "found" ? "File the finder’s report and check the match." :
  item.delayed === "lost" ? "Report the loss and compare the evidence." : "Verify the private clue and return the item.";
export const caseCatalog = {
  calculator: {title:"The chipped calculator",place:"Lecture hall",action:"Recover a calculator using the inscription inside its cover.",alt:"Scientific calculator beside its chipped slide cover"},
  bottle: {title:"The dented steel flask",place:"Sports complex → Cafeteria",action:"Review a dent in the photo and see what changes in the shortlist.",alt:"Brushed steel flask with a dent at its base"},
  backpacks: {title:"The lookalike backpacks",place:"Library",action:"Use the same clue twice and compare two different release decisions.",alt:"Two black canvas backpacks with front zip pockets"},
  keys: {title:"Keys at the transit stop",place:"Transit stop",action:"File the finder’s report and watch a waiting owner get a match.",alt:"Brass keys on a braided blue loop"},
  earbuds: {title:"The white earbuds",place:"Student centre",action:"Test a wrong marking and see how the desk protects the handoff.",alt:"White wireless earbuds in a charging case"},
  textbook: {title:"The annotated textbook",place:"Library",action:"Join an existing found report, then test whether a used code works twice.",alt:"Worn green textbook with page tabs"},
  intake: {title:"The calculator handoff", place:"Lecture hall", action:"File both reports, match the chip, verify the inscription and collect the calculator.", alt:"Scientific calculator and slide cover", image:"calculator"},
  ...Object.fromEntries(Object.entries(fieldCases).map(([id, item]) => [id, {
    title: item.title, place: item.place, category: item.category, action: id === "timer" ? "Let a pickup code expire, then renew it." : actionFor(item),
  }])),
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
  const ids = home ? ["calculator","bottle","backpacks","keys","earbuds","textbook"] : Object.keys(caseCatalog);
  const tag = home ? "h2" : "h1";
  const categories = {calculator:"Electronics", intake:"Electronics", bottle:"Bottle", backpacks:"Bag", keys:"Keys", earbuds:"Electronics", textbook:"Book"};
  const count = Object.keys(caseCatalog).length;
  return `<header class="archive-heading"><div><${tag} tabindex="-1">Practice cases</${tag}><p>${home ? "Six starting points from the fictional campus archive." : "Choose a fictional report. Each case has its own inbox, private clue and pickup."}</p></div>
    ${home ? '<a href="#lab">Browse all ' + count + ' cases ' + icon("arrow") + '</a>' : ""}</header>
    ${home ? "" : '<div class="archive-search"><label>Search practice cases<input type="search" data-case-search placeholder="Item, campus area or category"></label><label>Practice focus<select data-case-focus><option value="">All decisions</option><option>Filing a report</option><option>Comparing evidence</option><option>Verifying ownership</option><option>Confirming pickup</option></select></label><span role="status" data-result-count>' + count + ' cases</span></div>'}
    <div class="case-library case-register">${ids.map(id => {
      const item = caseCatalog[id];
      const type = item.category ?? categories[id];
      const focus = {intake:"Filing a report", calculator:"Comparing evidence", bottle:"Comparing evidence", backpacks:"Verifying ownership", keys:"Filing a report", earbuds:"Verifying ownership", textbook:"Confirming pickup", timer:"Confirming pickup"}[id]
        ?? (fieldCases[id]?.delayed ? "Filing a report" : "Verifying ownership");
      return `<a href="#lab/${id}" class="library-entry register-entry" data-focus="${focus}" data-search="${esc([item.title,item.place,type].join(" ").toLowerCase())}">
        ${item.alt ? galleryPhoto(item.image ?? id,item) : '<span class="register-symbol" aria-hidden="true">' + icon(type === "Bag" ? "bag" : "file") + '</span>'}
        <div><small>${esc(type)} · ${esc(item.place)}</small><h${home ? 3 : 2}>${esc(item.title)}</h${home ? 3 : 2}><p>${esc(item.action)}</p></div>${icon("arrow")}</a>`;
    }).join("")}</div>
    ${home ? "" : '<p data-zero-cases hidden>No practice cases match these filters. <button type="button" class="outline" data-clear-search>Clear filters</button></p>'}`;
}

const advanceLabels = {keys:"File the finder’s report", textbook:"File the owner’s lost report", bottle:"Apply reviewed dent and file report"};
function pendingAction(state) {
  if (!state.pending) return "";
  const bottle = state.caseId === "bottle";
  const explanation = bottle ? "The draft finder’s report says “steel bottle” at the cafeteria. Compare it with the owner’s flask report before adding the photo evidence."
    : fieldCases[state.caseId] ? fieldCases[state.caseId][state.pending][1]
    : state.pending === "found" ? "The owner is waiting. A finder has arrived with three brass keys on a braided cord."
    : "The desk already has a found book. File the owner’s report describing the clothbound cover and page tabs.";
  return `<section class="trial-action"><h2>${bottle ? "Review the photo evidence" : state.pending === "found" ? "You’re the finder" : "You’re the owner"}</h2>
    <p>${explanation}</p>${bottle ? '<img src="/cases/dent-640.jpg" alt="Close-up of the dent at the base of the flask" width="320" height="143"><p>Pre-reviewed practice observation: dent. Before review: ' + (state.beforeReasons.length ? esc(state.beforeReasons.join(" · ")) : "no eligible match") + '.</p>' : ""}
    <button class="primary" data-trial-action="advance">${advanceLabels[state.caseId] ?? (state.pending === "found" ? "File the finder’s report" : "File the owner’s lost report")}</button></section>`;
}
export function otherCases(current) {
  const related = (current === "intake" || current === "calculator" ? ["bottle","backpacks","timer"] : ["intake","bottle","backpacks","earbuds"]).filter(id => id !== current).slice(0,3);
  return `<nav class="other-cases" aria-label="Continue with another case"><h2>Try another decision</h2><div>${related.map(id => {
    const item = caseCatalog[id];
    const label = {intake:"File both reports", bottle:"Compare photo evidence", backpacks:"Resolve competing claims", timer:"Renew an expired code", earbuds:"Test a wrong answer"}[id];
    return `<a href="#lab/${id}">${item.alt ? `<img src="${photo(item.image ?? id,300)}" width="80" height="40" alt="" loading="lazy" decoding="async">` : ""}<span>${label}</span></a>`;
  }).join("")}</div><a href="#lab">Browse all ${Object.keys(caseCatalog).length} cases</a></nav>`;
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
  if (state.pendingIntake) {
    const found = state.pendingIntake === "found";
    return `<section class="trial-action intake-draft"><h2 tabindex="-1" id="practice-intake">${found ? "You’re the finder" : "Now you’re the owner"}</h2>
      <p>${found ? "You picked up a calculator after an exam. Review this fictional report before filing it." : "You spot an electronics listing from your lecture hall. File your own description so the desk can compare the reports."}</p>
      ${!found && state.listings.length ? '<div class="practice-listing"><strong>Practice found-items board</strong><p>' + esc(state.listings[0].category) + ' · ' + esc(state.listings[0].place) + ' · ' + state.listings[0].count + ' open listing</p></div>' : ""}
      <dl class="intake-details"><dt>Item</dt><dd>${esc(state.draft[0])}</dd><dt>Description</dt><dd>${esc(state.draft[1])}</dd>
      ${found ? "<dt>Public listing</dt><dd>Electronics · Lecture hall</dd><dt>Finder’s private answer</dt><dd>orbit seven</dd><dt>Pickup area after verification</dt><dd>Library</dd>" : ""}</dl>
      <button class="primary" data-trial-action="${found ? "filefound" : "filelost"}">${found ? "File the found report" : "File my lost report"}</button></section>`;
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
    ${match.pickupPlace && !match.pickupLocked ? "<p>Meet at the " + esc(match.pickupPlace.toLowerCase()) + " for pickup.</p>" : ""}
    ${match.code && !match.pickupLocked && !match.pickupExpired
      ? finder
        ? claimControls({...match, code:undefined}, true, false, match.code)
        : claimControls({...match, canRedeem:false}, true, true)
      : claimControls(match, true)}
    ${state.caseId === "timer" && match.code && !state.waited && !finder ? '<button class="outline" data-trial-action="wait">Advance practice clock by 31 minutes</button>' : ""}
    ${match.state === "recovered" ? caseHistory(match) : ""}
    ${match.attempts > 0 ? `<p>${match.state === "candidate" ? "Attempts remaining: " + (3 - match.attempts) : "Unsuccessful ownership checks: " + esc(match.attempts)}.</p>` : ""}
  </article>`;
}

export function itemDesk(state, finder = false, claiming = false) {
  const item = caseCatalog[state.caseId];
  const match = state.matches[0];
  const showInvitation = !claiming && ["calculator","intake"].includes(state.caseId) && match?.state === "candidate" && !match.attempts;
  const next = { intake:["bottle","Try the bottle’s photo evidence"], calculator:["bottle","Try the bottle’s photo evidence"], bottle:["backpacks","Try the two lookalike backpacks"] }[state.caseId];
  return `<a class="back-library" href="#lab">← All practice cases</a>
    <header class="file-heading"><p>${item.place} · Fictional practice case</p><h1 tabindex="-1">${item.title}</h1></header>
    ${showInvitation ? '<section class="claim-invitation" aria-label="Your role"><p><strong>You’re the owner</strong> You left a calculator after an exam.</p><dl class="report-pair"><div><dt>Your lost report</dt><dd>Chip on the slide cover</dd></div><div><dt>Finder’s report</dt><dd>Chipped corner near the keypad</dd></div></dl><button class="primary" data-start-claim>This could be mine</button></section>' : ""}
    <div class="item-bench"><div>${item.alt ? `<img class="specimen" src="${photo(item.image ?? state.caseId,640)}" width="640" height="285" alt="${esc(item.alt)}">` : ""}
    <details class="case-records" ${item.alt ? "" : "open"}><summary>Compare the filed reports (${state.reports.length})</summary>${state.reports.map(r=>`<article><small>${esc(r.kind)} · ${esc(r.ref)}</small><h3>${esc(r.title)}</h3><p>${esc(r.description)}</p><p>${esc(r.place)}</p></article>`).join("")}</details></div>
    <div class="item-workflow">
    ${state.caseId === "keys" && match ? '<h2 id="new-practice-match" tabindex="-1">New match after the finder filed</h2>' : ""}
    ${matchEvidence(state, match)}
    ${ownershipDesk(state, match, finder, showInvitation)}
    ${next && (match?.state === "recovered" || (state.caseId === "bottle" && match)) ? `<a class="primary next-case" href="#lab/${next[0]}">${next[1]} ${icon("arrow")}</a>` : ""}
    ${match?.state === "recovered" && state.caseId === "textbook" ? `<form class="trial-action" data-action="redeem" data-id="${esc(match.id)}"><label for="spent-code">Re-enter the used pickup code</label><input id="spent-code" name="code" inputmode="numeric" pattern="[0-9]{8}" required maxlength="8"><button class="outline">Try pickup again</button></form>` : ""}
    <div class="trial-footer"><button class="outline" data-trial-action="reset">Restart this case</button><a href="#lab">Choose another case</a></div></div></div>`;
}
