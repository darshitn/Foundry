import { claimControls, esc, icon } from "./views.js";

export const caseCatalog = {
  calculator: {title:"The chipped calculator",place:"Lecture hall",action:"Recover a calculator using the inscription inside its cover.",alt:"Scientific calculator beside its chipped slide cover"},
  glasses: {title:"Tortoiseshell glasses",place:"Library",action:"Identify the hidden mark inside the frame.",alt:"Tortoiseshell glasses on a green felt case"},
  wallet: {title:"The leather wallet",place:"Lecture hall",action:"Prove what’s inside without sharing an ID.",alt:"Brown leather bifold with cream stitching"},
  umbrella: {title:"The teal umbrella",place:"Cafeteria",action:"Recall the little drawing under the canopy.",alt:"Folded teal umbrella with a tan wrist strap"},
  bottle: {title:"The dented steel flask",place:"Sports complex → Cafeteria",action:"Review a dent in the photo and see what changes in the shortlist.",alt:"Brushed steel flask with a dent at its base"},
  backpacks: {title:"The lookalike backpacks",place:"Library",action:"Use the same clue twice and compare two different release decisions.",alt:"Two black canvas backpacks with front zip pockets"},
  keys: {title:"Keys at the transit stop",place:"Transit stop",action:"File the finder’s report and watch a waiting owner get a match.",alt:"Brass keys on a braided blue loop"},
  earbuds: {title:"The white earbuds",place:"Student centre",action:"Test a wrong marking and see how the desk protects the handoff.",alt:"White wireless earbuds in a charging case"},
  textbook: {title:"The annotated textbook",place:"Library",action:"Join an existing found report, then test whether a used code works twice.",alt:"Worn green textbook with page tabs"},
};

function photo(id, width) {
  if (id === "backpacks") return "/cases/library-bags.jpg";
  return "/cases/" + id + "-" + width + ".jpg";
}

function galleryPhoto(id, item) {
  const featured = id === "calculator";
  const responsive = featured
    ? ` srcset="${photo(id,300)} 300w, ${photo(id,640)} 640w" sizes="(max-width:650px) calc(100vw - 32px), 640px" fetchpriority="high"`
    : ["glasses","wallet","umbrella"].includes(id) ? ' srcset="' + photo(id,640) + ' 640w" sizes="(max-width:650px) 100vw, 440px" loading="lazy"' : ' loading="lazy" decoding="async"';
  return `<img src="${photo(id,300)}"${responsive} alt="${item.alt}" width="300" height="134">`;
}

const topics = {
  calculator:"proof pickup", glasses:"proof", wallet:"proof", umbrella:"proof",
  bottle:"file proof", backpacks:"proof pickup", keys:"file", earbuds:"proof", textbook:"file pickup"
};

export function caseGallery(home = false) {
  const tag = home ? "h2" : "h1";
  return `<header class="file-heading">
    <${tag} tabindex="-1">Practice cases</${tag}><a class="partner-entry" href="#pair">Practice with a partner ${icon("arrow")}</a></header>
    <div class="case-filters" role="group" aria-label="Filter practice cases">
      <button data-filter="all" aria-pressed="true">All cases</button>
      <button data-filter="file" aria-pressed="false">Reporting</button>
      <button data-filter="proof" aria-pressed="false">Check proof</button>
      <button data-filter="pickup" aria-pressed="false">Pickup</button>
      <span role="status">9 fictional cases</span>
    </div>
    <div class="case-library">${Object.entries(caseCatalog).map(([id,item]) =>
      `<a href="#lab/${id}" data-topics="${topics[id]}" class="library-entry${id === "calculator" ? " library-feature" : ""}">${galleryPhoto(id,item)}
        <div><small>${item.place}</small><h2>${item.title}</h2><p>${id === "calculator" ? "You left your calculator after an exam. A finder just reported one with a chipped cover." : item.action}</p><span>${id === "calculator" ? "Recover the lost calculator" : "Open case"} ${icon("arrow")}</span></div></a>`).join("")}</div>`;
}

const advanceLabels = {keys:"File the finder’s report", textbook:"File the owner’s lost report", bottle:"Apply reviewed dent and file report"};
function pendingAction(state) {
  if (!state.pending) return "";
  const bottle = state.caseId === "bottle";
  const explanation = bottle ? "The draft finder’s report says “steel bottle” at the cafeteria. Compare it with the owner’s flask report before adding the photo evidence."
    : state.pending === "found" ? "The owner is waiting. A finder has arrived with three brass keys on a braided cord."
    : "The desk already has a found book. File the owner’s report describing the clothbound cover and page tabs.";
  return `<section class="trial-action"><h2>${bottle ? "Review the photo evidence" : "Introduce the second report"}</h2>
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
      <div><strong>Before photo review</strong><p>${esc(before)}</p>
        <p>Sports complex and cafeteria reports shared no detail.</p></div>
      <div data-photo-impact><strong>After photo review</strong><p>${match ? "Match found" : "No eligible match"}${photoDetails.length ? " · " + esc(photoDetails.join(", ")) : ""}</p>
        <img src="/cases/dent-640.jpg" alt="Visible dent at the base of the flask" width="320" height="143"></div>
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

function ownershipDesk(state, match) {
  if (!match) return `<h2>Practice inbox</h2><p>No potential matches yet.</p>${pendingAction(state)}`;
  const heading = {
    candidate: "You’re the owner",
    verified: "Now play the finder",
    review: "Claim needs desk review",
    recovered: "Item returned",
  }[match.state];
  const guidance = {
    candidate: "Use a private detail only the owner would know. The visible match gets you to this step.",
    verified: "At collection, the owner shows this code to the finder. Show the code, then confirm the handoff as the finder.",
    review: "Take identifying evidence to the campus desk.",
  }[match.state];
  return `<article class="case guided-claim" aria-labelledby="case-${esc(match.id)}">
    <h2 id="case-${esc(match.id)}" tabindex="-1">${heading}</h2>
    ${guidance ? "<p>" + guidance + "</p>" : ""}
    ${match.state === "candidate" ? `<details class="trial-hint"><summary>Read the owner’s rehearsal clue</summary><p id="owner-rehearsal-clue">${esc(state.hint)}</p></details>` : ""}
    ${state.caseId === "textbook" && match.code ? "<p>Keep your practice code to try a second pickup after the return.</p>" : ""}
    ${claimControls(match, true, Boolean(match.code && match.canRedeem))}
    ${match.attempts > 0 ? `<p>Unsuccessful ownership checks: ${esc(match.attempts)} of 3.</p>` : ""}
  </article>`;
}

export function itemDesk(state) {
  const item = caseCatalog[state.caseId];
  const match = state.matches[0];
  const next = { calculator:["bottle","Try the bottle’s photo evidence"], bottle:["backpacks","Try the two lookalike backpacks"] }[state.caseId];
  return `<a class="back-library" href="#lab">← All practice cases</a>
    <header class="file-heading"><p>${item.place} · Fictional practice case</p><h1 tabindex="-1">${item.title}</h1></header>
    ${state.caseId === "calculator" && match?.state === "candidate" ? '<section class="claim-invitation" aria-label="Your role"><p>You left your calculator in the lecture hall. A finder reported one with the same chipped cover. Can you prove it’s yours?</p><button class="primary" data-start-claim>Claim this calculator</button></section>' : ""}
    <div class="item-bench"><div><img class="specimen" src="${photo(state.caseId,640)}" width="640" height="285" alt="${item.alt}">
    <details class="case-records"><summary>Compare the filed reports (${state.reports.length})</summary>${state.reports.map(r=>`<article><small>${esc(r.kind)} · ${esc(r.ref)}</small><h3>${esc(r.title)}</h3><p>${esc(r.description)}</p><p>${esc(r.place)}</p></article>`).join("")}</details></div>
    <div class="item-workflow">
    ${state.caseId === "keys" && match ? '<h2 id="new-practice-match" tabindex="-1">New match after the finder filed</h2>' : ""}
    ${matchEvidence(state, match)}
    ${ownershipDesk(state, match)}
    ${next && (match?.state === "recovered" || (state.caseId === "bottle" && match)) ? `<a class="primary next-case" href="#lab/${next[0]}">${next[1]} ${icon("arrow")}</a>` : ""}
    ${match?.state === "recovered" && state.caseId === "textbook" ? `<form class="trial-action" data-action="redeem" data-id="${esc(match.id)}"><label for="spent-code">Re-enter the used pickup code</label><input id="spent-code" name="code" inputmode="numeric" pattern="[0-9]{8}" required maxlength="8"><button class="outline">Try pickup again</button></form>` : ""}
    <div class="trial-footer"><button class="outline" data-trial-action="reset">Restart this case</button><a href="#lab">Choose another case</a></div></div></div>`;
}
