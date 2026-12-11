import { caseCard, inboxGuidance, empty, esc, heading, icon, icons, practiceDesk, reportRow } from "./views.js";
import { caseCatalog, caseGallery, itemDesk, otherCases } from "./case-library.js";

const $ = (sel) => document.querySelector(sel);
const titles = {
  desk: "Recovery desk",
  reports: "My reports",
  matches: "Match inbox",
  lab: "Practice cases",
  board: "Found items",
};
const view = () => {
  const page = location.hash.slice(1).split("/")[0];
  return Object.hasOwn(titles, page) ? page : "desk";
};
const selectedCase = () => location.hash.slice(1).split("/")[1] || "";
let claimingRun;
let finderRun;
try { finderRun = sessionStorage.getItem("foundry.practice.finder"); }
catch { /* The active tab can still complete the handoff without storage. */ }
let state,
  liveState,
  loadingVersion = 0;
const form = $("#report-form"),
  dialog = $("#report-dialog");
const dashboardTags = new WeakMap();
let archiveQuery = "";
let archiveFocus = "";
function filterCases(query) {
  archiveQuery = query;
  const archive = $("#other-view");
  const search = archive.querySelector("[data-case-search]");
  if (!search) return;
  search.value = query;
  archive.querySelector("[data-case-focus]").value = archiveFocus;
  const words = query.toLowerCase().trim().split(/\s+/);
  let count = 0;
  for (const row of archive.querySelectorAll("[data-search]")) {
    row.hidden = (archiveFocus && row.dataset.focus !== archiveFocus) || !words.every(word => row.dataset.search.includes(word));
    if (!row.hidden) count++;
  }
  archive.querySelector("[data-result-count]").textContent = count + (count === 1 ? " case" : " cases");
  archive.querySelector("[data-zero-cases]").hidden = count !== 0;
}
document.addEventListener("input", event => {
  if (event.target.matches("[data-case-search]")) filterCases(event.target.value);
});
document.addEventListener("change", (event) => {
  if (event.target.matches("[data-case-focus]")) { archiveFocus = event.target.value; filterCases(archiveQuery); return; }
  if (!event.target.matches(".photo-pins input")) return;
  for (const detail of document.querySelectorAll("[data-inspection]"))
    detail.hidden = detail.dataset.inspection !== event.target.value;
});
async function api(url, data, previous) {
  const tag = previous && dashboardTags.get(previous);
  const res = await fetch(
    "/api/" + url,
    data === undefined
      ? { cache: "no-store", headers: tag ? { "If-None-Match": tag } : {}, signal: AbortSignal.timeout(12000) }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
          ...(url === "reports" ? { signal: AbortSignal.timeout(20000) } : {}),
        },
  );
  if (tag && res.status === 304) return previous;
  const result = await res.json();
  if (!res.ok)
    throw Object.assign(
      new Error(result.error ?? "Request failed. Try again."),
      { status: res.status },
    );
  const nextTag = res.headers.get("ETag");
  if (nextTag) dashboardTags.set(result, nextTag);
  return result;
}
function say(message) {
  $("#notice").textContent = message;
  $("#notice-link").hidden = true;
}

function announceMatches(before, after) {
  const previous = new Map(before.map((m) => [m.id, m.state]));
  const arrivals = after.filter((m) => alertCandidate(m) && !previous.has(m.id));
  const notices = [];
  const cases = [...arrivals];
  if (arrivals.length) {
    notices.push(arrivals.length === 1
      ? "New match in your inbox: " + arrivals[0].title + "."
      : arrivals.length + " new matches in your inbox.");
  }
  for (const match of after) {
    if (previous.get(match.id) === match.state) continue;
    if (match.canRedeem && match.state === "verified") {
      notices.push("Ready for pickup: " + match.title + ".");
    } else if (match.canClaim && match.state === "recovered") {
      notices.push("Pickup confirmed: " + match.title + ".");
    } else continue;
    cases.push(match);
  }
  if (!notices.length) return;
  say(notices.join(" "));
  const target = cases.length === 1 ? cases[0] : undefined;
  const link = $("#notice-link");
  link.textContent = target ? "Open match for " + target.title : "Open match inbox";
  link.dataset.caseId = target?.id ?? "";
  link.hash = target ? "#matches/" + target.id : "#matches";
  link.hidden = false;
}
function alertCandidate(match) {
  return match.canClaim && match.state === "candidate" && match.hasIdentifyingDetail;
}
function updateInbox(matches) {
  const count = matches.filter(alertCandidate).length;
  $("#nav-count").textContent = count || "";
  $('[data-nav="matches"]').setAttribute("aria-label",
    count ? `Match inbox, ${count} potential ${count === 1 ? "match" : "matches"}` : "Match inbox");
  return count;
}
function showPage(page) {
  document.title = titles[page] + " · Foundry";
  for (const link of document.querySelectorAll("[data-nav]")) {
    if (link.dataset.nav === page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  $("#desk-view").hidden = page !== "desk";
  $("#other-view").hidden = page === "desk" || page === "board";
  $("#board-view").hidden = page !== "board";
}
let boardListings;
let boardRequest = 0;
function showListings() {
  if (!boardListings) return;
  const category = $("#board-category").value;
  const place = $("#board-place").value;
  const rows = boardListings.filter(row => (!category || row.category === category) && (!place || row.place === place));
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  $("#board-status").textContent = total ? total + (total === 1 ? " open listing" : " open listings") :
    "No open listings here. You can still file a lost report for future matches.";
  $("#board-results").innerHTML = rows.map(row =>
    '<article class="board-row"><div><h2>' + esc(row.category) + ' · ' + esc(row.place) + '</h2><p>' +
    row.count + (row.count === 1 ? ' item reported found' : ' items reported found') +
    '</p></div><button class="outline" data-report="lost" data-category="' + esc(row.category) +
    '" aria-label="This could be mine: ' + esc(row.category + " at " + row.place) + '">This could be mine</button></article>').join("");
}
async function refreshBoard() {
  const request = ++boardRequest;
  boardListings = undefined;
  $("#board-status").textContent = "Checking open listings…";
  $("#board-results").replaceChildren();
  try {
    const rows = await api("found-board");
    if (request !== boardRequest) return;
    boardListings = rows;
    showListings();
  } catch {
    if (request === boardRequest) $("#board-status").textContent = "Listings could not load. Use Refresh listings to try again.";
  }
}
$("#board-refresh").addEventListener("click", refreshBoard);
$("#board-category").addEventListener("change", showListings);
$("#board-place").addEventListener("change", showListings);
function renderNextStep(desk) {
  const panel = $("#desk-next");
  const current = desk.matches.find(m => m.state === "verified") ??
    desk.matches.find(alertCandidate) ?? desk.matches.find(m => m.state === "review");
  const waiting = desk.reports.find(r => r.state === "open");
  panel.hidden = !current && !waiting;
  if (panel.hidden) return;
  const title = current?.title ?? waiting.title;
  let detail = "Your report is open. New reports are checked automatically.";
  if (current) {
    detail = current.pickupLocked || current.state === "review" ? "Bring identifying evidence to the campus desk." :
      current.pickupExpired ? (current.canClaim ? "Your pickup code expired. Open the match to renew it." : "Ask the owner for a fresh pickup code.") :
      inboxGuidance(current);
  } else if (waiting.kind === "found") detail = "Keep the item safe. Your inbox will update when an owner verifies a claim.";
  const route = current ? "#matches/" + current.id : "#reports/" + waiting.id;
  const action = current ? "Open match" : "View report";
  panel.innerHTML = '<h2 id="desk-next-title">' + esc(title) + '</h2><p>' + detail +
    '</p><a href="' + esc(route) + '" aria-label="' + esc(action + " for " + title) + '">' + action + '</a>';
}
function render() {
  const page = view();
  const real = liveState ?? state;
  showPage(page);
  if (page === "desk") renderNextStep(real);
  const gallery = $("#desk-cases");
  if (page === "desk") gallery.querySelector(".load-recovery")?.remove();
  if (page === "desk" && !gallery.querySelector(".case-library")) gallery.innerHTML = caseGallery(true);
  if (page !== "desk" && gallery.firstChild) gallery.replaceChildren();
  const candidates = updateInbox(real.matches);
  const newReport =
    '<button class="primary" data-report="lost">' +
    icon("plus") +
    "New report</button>";
  if (page === "desk") {
    const stats = [
      [
        "Open reports",
        real.reports.filter((r) => r.state === "open").length,
        "folder",
      ],
      ["Potential matches", candidates, "match"],
      [
        "Recovered items",
        real.matches.filter((m) => m.state === "recovered").length,
        "check",
      ],
    ];
    $("#stats").innerHTML = stats
      .map(
        ([name, n, i]) =>
          '<div class="stat"><dt>' + icon(i) +
          name +
          "</dt><dd>" +
          n +
          "</dd></div>",
      )
      .join("");
    $("#recent").innerHTML =
      real.reports.slice(0, 3).map(report => reportRow(report, "h3")).join("") ||
      empty(
        "Your casebook is empty",
        "File a lost or found report to start tracking an item.",
      );
  } else if (page === "board") {
    $("#board-view .load-recovery")?.remove();
    for (const [selector, values] of [["#board-category", real.categories], ["#board-place", real.places]]) {
      const select = $(selector);
      if (select.options.length === 1) for (const value of values) select.add(new Option(value, value));
    }
  } else if (page === "reports") {
    $("#other-view").innerHTML =
      heading(
        titles[page],
        "Lost and found reports filed from this browser.",
        newReport,
      ) +
      (state.reports.map(report => reportRow(report, "h2")).join("") ||
        empty("No reports yet", "File a report to open a case."));
  } else if (page === "matches") {
    $("#other-view").innerHTML =
      heading(
        titles[page],
        "Shared item details trigger match alerts. Possible leads are also listed for review.",
      ) +
      (state.matches.map(caseCard).join("") ||
        empty(
          "No matches yet",
          "New reports are checked automatically. Possible matches will appear here.",
          "match",
        ));
  } else if (!Object.hasOwn(caseCatalog, selectedCase())) {
    $("#other-view").innerHTML = caseGallery();
    filterCases(archiveQuery);
  } else if (selectedCase() !== "backpacks") {
    $("#other-view").innerHTML = itemDesk(state, finderRun === state.runId, claimingRun === state.runId) + otherCases(selectedCase());
  } else {
    const practiceResults = recordBackpackOutcome(state);
    $("#other-view").innerHTML = '<a class="back-library" href="#lab">← All practice cases</a>' + practiceDesk(state, practiceResults) + otherCases("backpacks");
    $("#backpack-inspection").append($("#backpack-photograph").content.cloneNode(true));
  }
  icons();
}
let pendingFirstDesk;
const backpackHistory = new Map();

function recordBackpackOutcome(desk) {
  const report = desk.reports.find(item => item.kind === "lost");
  if (!desk.demo || !report) return new Set();
  const key = "foundry-backpack-results:" + report.id;
  if (!backpackHistory.has(key)) {
    let stored = [];
    try { stored = (sessionStorage.getItem(key) ?? "").split(","); }
    catch { /* Comparison still works without browser storage. */ }
    backpackHistory.set(key, new Set(stored.filter(result => result === "returned" || result === "held")));
  }
  const results = backpackHistory.get(key);
  const previousCount = results.size;
  if (desk.matches.length === 2) {
    if (!desk.sharedClue && desk.matches.some(match => match.state === "recovered"))
      results.add("returned");
    if (desk.sharedClue && desk.matches.every(match => match.state === "review") &&
        desk.matches.some(match => match.attempts < 3))
      results.add("held");
  }
  if (results.size !== previousCount) {
    // Persist only outcome labels in this tab, tied to the server's practice report.
    try { sessionStorage.setItem(key, [...results].join(",")); }
    catch { /* The in-memory comparison remains available. */ }
  }
  return results;
}
function readLiveDesk() {
  if (liveState) return api("desk", undefined, liveState);
  // The first response establishes the browser session. Share it with an early form open.
  return pendingFirstDesk ??= api("desk").finally(() => { pendingFirstDesk = undefined; });
}
let pendingNavigation;
async function load({ silent = false, navigation = false, practiceResult } = {}) {
  const current = ++loadingVersion,
    page = view();
  try {
    const real = page === "lab" && liveState && !silent
      ? liveState
      : await readLiveDesk();
    if (current !== loadingVersion) return;
    let next = real;
    const caseId = selectedCase();
    if (page === "lab" && caseId === "backpacks") {
      next = await api("desk?demo=1", undefined, state?.demo && !state.caseId ? state : undefined);
      if (!next.matches.length) {
        await api("demo", {});
        next = await api("desk?demo=1");
      }
    } else if (page === "lab" && Object.hasOwn(caseCatalog, caseId)) {
      if (practiceResult?.caseId === caseId) {
        const {message, ...snapshot} = practiceResult;
        next = snapshot;
      } else next = await api("practice/" + caseId);
      if (!next.opened) next = await api("practice/" + caseId + "/open", {});
      if (silent && state?.caseId === caseId && JSON.stringify(next) === JSON.stringify(state)) next = state;
    }
    if (current !== loadingVersion || page !== view()) return;
    const changed = next !== state || real !== liveState;
    if (silent && liveState) announceMatches(liveState.matches, real.matches);
    liveState = real;
    if (
      silent &&
      (document.activeElement?.closest(".case form") ||
        [...document.querySelectorAll(".case input")].some(
          (input) => input.value.length > 0,
        ))
    ) {
      updateInbox(real.matches);
      return;
    }
    state = next;
    if (changed || !silent) render();
  } catch (e) {
    if (current !== loadingVersion || silent) return;
    if (navigation) {
      const name = page === "lab" ? "Practice cases" : titles[page];
      const panel = page === "desk" ? $("#desk-cases") : page === "board" ? $("#board-view") : $("#other-view");
      panel.querySelector(".load-recovery")?.remove();
      const recovery = `<section class="load-recovery" aria-labelledby="load-title">
        <h2 id="load-title" tabindex="-1">Couldn’t load ${esc(name.toLowerCase())}</h2>
        <p>Check your connection and try again.</p>
        <button type="button" class="primary" data-retry-view>Try again</button>
        ${page === "lab" && selectedCase() ? '<a href="#lab">All practice cases</a>' : ""}
      </section>`;
      if (page === "desk" || page === "board") panel.insertAdjacentHTML("afterbegin", recovery);
      else panel.innerHTML = recovery;
      $("#load-title").focus();
    } else say(e.name === "TimeoutError" ? "The desk took too long to respond. Try again." : e.message);
  }
}
function switchKind() {
  const found = form.elements.kind.value === "found";
  $("#clue-fields").hidden = !found;
  form.elements.answer.required = found;
  form.elements.answer.disabled = !found;
  form.elements.question.disabled = !found;
  form.elements.pickupPlace.disabled = !found;
  form.elements.listOnBoard.disabled = !found;
  if (!found) clearFieldError(form.elements.answer);
}
// Native validation supplies localized messages. Keep them available after
// the browser's temporary validation bubble disappears.
function clearFieldError(field) {
  const error = document.getElementById("error-" + field.name);
  if (!error) return;
  const descriptions = (field.getAttribute("aria-describedby") ?? "")
    .split(" ").filter(id => id && id !== error.id);
  if (descriptions.length) field.setAttribute("aria-describedby", descriptions.join(" "));
  else field.removeAttribute("aria-describedby");
  field.removeAttribute("aria-invalid");
  error.remove();
}
function showFieldError(field) {
  clearFieldError(field);
  const error = document.createElement("small");
  error.id = "error-" + field.name;
  error.className = "field-error";
  error.textContent = field.validationMessage;
  field.closest("label").after(error);
  field.setAttribute("aria-invalid", "true");
  field.setAttribute("aria-describedby", [field.getAttribute("aria-describedby"), error.id].filter(Boolean).join(" "));
}
form.addEventListener("invalid", event => showFieldError(event.target), true);
form.addEventListener("input", ({ target }) => {
  if (!target.hasAttribute("aria-invalid")) return;
  if (target.validity.valid) clearFieldError(target);
  else showFieldError(target);
});
form.addEventListener("reset", () => {
  for (const field of form.querySelectorAll("[aria-invalid]")) clearFieldError(field);
});
function fillReportOptions(desk) {
  if (form.elements.category.length) return;
  const option = (x) => "<option>" + esc(x) + "</option>";
  form.elements.category.innerHTML = desk.categories.map(option).join("");
  form.elements.place.innerHTML = desk.places.map(option).join("");
  form.elements.pickupPlace.insertAdjacentHTML("beforeend", desk.places.map(option).join(""));
  form.elements.question.innerHTML = Object.entries(desk.questions)
      .map(([k, v]) => '<option value="' + esc(k) + '">' + esc(v) + "</option>")
      .join("");
}
async function openReport(kind) {
  form.elements.kind.value = kind;
  if (!form.elements.when.value) {
    const d = new Date();
    form.elements.when.value = new Date(d - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  }
  switchKind();
  $("#form-error").textContent = "";
  dialog.showModal();
  if (liveState) return fillReportOptions(liveState);
  const submit = form.querySelector("[type=submit]");
  submit.disabled = form.elements.photo.disabled = true;
  $("#form-status").textContent = "Loading report options…";
  try {
    fillReportOptions(await readLiveDesk());
    $("#form-error").textContent = "";
  } catch {
    $("#form-error").textContent = "Could not load report options. Reopen the form to retry.";
  } finally {
    $("#form-status").textContent = "";
    submit.disabled = form.elements.photo.disabled = false;
  }
}
document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-clear-search]")) { archiveFocus = ""; filterCases(""); $("[data-case-search]").focus(); return; }
  const retry = e.target.closest("[data-retry-view]");
  if (retry) {
    retry.disabled = true;
    await navigateWithFocus();
    return;
  }
  const transfer = e.target.closest("[data-transfer-code]");
  if (transfer) {
    if (!state?.runId || state.caseId !== selectedCase()) return;
    finderRun = state.runId;
    try { sessionStorage.setItem("foundry.practice.finder", finderRun); }
    catch { /* Keep using the in-memory handoff when storage is unavailable. */ }
    render();
    $(".guided-claim input[name=code]")?.focus();
    say("You’re the finder. Confirm pickup after handing back the item.");
    return;
  }
  if (e.target.closest("[data-start-claim]")) {
    claimingRun = state?.runId;
    const invitation = e.target.closest(".claim-invitation");
    if (invitation) invitation.hidden = true;
    const clue = document.querySelector(".trial-hint");
    if (clue) { clue.closest("article").hidden = false; clue.open = true; }
    const answer = $(".guided-claim input[name=answer]");
    if (answer && clue) answer.setAttribute("aria-describedby", "owner-rehearsal-clue");
    answer?.focus();
    return;
  }
  if (e.target.closest("[data-show-trials]")) {
    document.querySelector(".case-experiment")?.focus();
    return;
  }
  const inspect = e.target.closest("[data-inspect-bag]");
  if (e.target.closest("[data-handoff]")) {
    document.querySelector(".exhibit [data-copy-code]")?.focus();
    return;
  }
  if (inspect) {
    document.querySelector('[data-bag="' + inspect.dataset.inspectBag + '"] h2')?.focus();
    return;
  }
  if (e.target.closest("[data-use-clue]") && view() === "lab" && state?.demo) {
    const bag = state.matches.find(match => match.title === "Black canvas backpack A");
    const answer = document.getElementById("a-" + bag?.id);
    if (answer) {
      answer.value = "violet notebook";
      answer.focus();
      say("Practice clue filled for bag A. Select Verify claim to check it.");
    }
    return;
  }
  const copy = e.target.closest("[data-copy-code]");
  if (copy) {
    const code = copy.closest("article").querySelector(".code");
    try {
      await navigator.clipboard.writeText(code.textContent);
      say("Pickup code copied.");
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      say("Pickup code selected. Use your device’s Copy command.");
    }
    return;
  }
  if (e.target.closest(".skip")) {
    e.preventDefault();
    $("#main").focus();
    return;
  }
  if (e.target.closest("[data-close]")) dialog.close();
  const report = e.target.closest("[data-report]");
  if (report) {
    await openReport(report.dataset.report);
    if (report.dataset.category) form.elements.category.value = report.dataset.category;
  }

  const trialAction = e.target.closest("[data-trial-action]");
  if (trialAction && state?.caseId === selectedCase()) {
    const destination = location.hash;
    const priorState = state;
    const reset = trialAction.dataset.trialAction === "reset";
    trialAction.disabled = true;
    try {
      const practiceResult = await api("practice/" + state.caseId + "/" + trialAction.dataset.trialAction, {runId:state.runId});
      if (destination !== location.hash) return;
      await load({ practiceResult: state === priorState ? practiceResult : undefined });
      if (destination !== location.hash) return;
      say(reset ? "Practice case restarted." : trialAction.dataset.trialAction === "wait" ? "31 practice minutes elapsed. Renew your pickup code." : "Report filed. Your practice inbox has updated.");
      const result = reset ? null : $("#practice-intake, #photo-comparison-title, #new-practice-match, .claim-invitation button, .guided-claim h2");
      (result ?? $("#other-view h1"))?.focus();
    } catch (error) {
      if (destination === location.hash) say(error.message);
    } finally { trialAction.disabled = false; }
    return;
  }
  const reset = e.target.closest("[data-replay]");
  if (reset) {
    reset.disabled = true;
    try {
      await api("demo/replay", {
        sharedClue: reset.dataset.replay === "shared",
      });
      say("Practice case restarted.");
      await load();
      if (view() === "lab") document.querySelector(".case input")?.focus();
    } catch (err) {
      say(err.message);
    } finally {
      reset.disabled = false;
    }
  }
});
function photoStatusMessage(info) {
  if (info.status === "Gemini image analysis")
    return "Gemini image analysis. Gemini suggested these visible details. Edit them before filing.";
  if (info.status === "Gemini unavailable · local color")
    return "Gemini unavailable · local color. Local color analysis only — add missing visible details before filing.";
  if (info.status === "Local color analysis")
    return "Local color analysis only. Add missing visible details before filing.";
  return info.status + ". Edit visible details before filing.";
}
let selectedPhoto,
  photoVersion = 0;
form.addEventListener("change", async (e) => {
  if (e.target.name === "kind") switchKind();
  if (e.target.name !== "photo") return;
  const version = ++photoVersion,
    submit = form.querySelector("[type=submit]");
  selectedPhoto = undefined;
  form.elements.visualDetails.value = "";
  $("#form-error").textContent = "";
  const file = form.elements.photo.files[0];
  $("#photo-review").hidden = !file;
  if (!file) {
    $("#photo-status").textContent = "";
    submit.disabled = false;
    return;
  }
  submit.disabled = true;
  $("#photo-status").textContent = "Reading photo…";
  try {
    const { photoInput } = await import("./photo.js");
    const payload = await photoInput(file);
    const info = await api("photos/analyze", payload);
    if (version !== photoVersion) return;
    selectedPhoto = { photoReceipt: info.receipt };
    form.elements.visualDetails.value = info.attributes.join(", ");
    $("#photo-status").textContent = photoStatusMessage(info);
  } catch (err) {
    if (version !== photoVersion) return;
    form.elements.photo.value = "";
    $("#photo-review").hidden = true;
    $("#photo-status").textContent = "";
    $("#form-error").textContent = err.message;
  } finally {
    if (version === photoVersion) submit.disabled = false;
  }
});
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = form.querySelector("[type=submit]");
  const status = $("#form-status");
  button.disabled = true;
  status.textContent = "Filing your report…";
  $("#form-error").textContent = "";
  try {
    const data = Object.fromEntries(new FormData(form));
    const image = selectedPhoto ?? {};
    delete data.photo;
    data.listOnBoard = data.kind === "found" && form.elements.listOnBoard.checked;
    const reviewedAttributes = data.visualDetails
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    delete data.visualDetails;
    data.when = new Date(data.when).toISOString();
    const result = await api("reports", {
      ...data,
      ...image,
      reviewedAttributes,
      requestId: (form.dataset.requestId ??= crypto.randomUUID()),
    });
    form.reset();
    selectedPhoto = undefined;
    $("#photo-review").hidden = true;
    $("#photo-status").textContent = "";
    delete form.dataset.requestId;
    dialog.close();
    if (view() !== "reports") history.pushState(null, "", "#reports");
    const destination = location.hash;
    const followUp = result.kind === "found"
      ? "Keep the item safe. The match inbox will show when a verified owner is ready for pickup."
      : "Foundry checks incoming reports for a match. Look in Match inbox for updates.";
    say(result.title + " filed. " + followUp);
    await load({ navigation: true });
    if (destination === location.hash && !$("#load-title")) {
      (document.getElementById("report-" + result.id) ?? $("#other-view h1"))?.focus();
      const link = $("#notice-link");
      link.textContent = "Open match inbox";
      link.dataset.caseId = "";
      link.hash = "#matches";
      link.hidden = false;
    }
  } catch (err) {
    const uncertain = err.name === "TimeoutError" || err instanceof TypeError || err.status >= 500;
    $("#form-error").textContent = uncertain
      ? "Couldn’t confirm that your report was saved. Your details are still here. Select File report to retry."
      : err.message;
    if (dialog.open) $("#form-error").focus();
  } finally {
    status.textContent = "";
    button.disabled = false;
  }
});
$("#other-view").addEventListener("submit", async (e) => {
  const target = e.target.closest("form[data-action]");
  if (!target) return;
  e.preventDefault();
  const button = target.querySelector("button");
  const destination = location.hash;
  button.disabled = true;
  try {
    const priorState = state;
    const fields = Object.fromEntries(new FormData(target));
    const result = state?.caseId && view() === "lab"
      ? await api("practice/" + state.caseId + "/" + target.dataset.action,
        { ...fields, runId:state.runId, matchId:target.dataset.id })
      : await api("matches/" + target.dataset.id + "/" + target.dataset.action, fields);
    if (destination !== location.hash) return;
    say(result.message);
    await load({ practiceResult: state === priorState ? result : undefined });
    if (destination !== location.hash) return;
    const caseId = target.dataset.id;
    // The update replaces the case card. Restore focus to the next meaningful control.
    const currentCase = document.getElementById("case-" + caseId);
    const decision = view() === "lab" && document.querySelector(".decision h2");
    if (decision) decision.focus();
    else if (currentCase?.closest(".guided-claim") && target.dataset.action === "verify" &&
        !currentCase.closest("article").querySelector("input[name=answer]")) currentCase.focus();
    else if (currentCase?.closest(".guided-claim") && target.dataset.action === "redeem" &&
        !currentCase.closest("article").querySelector("input[name=code]")) currentCase.focus();
    else if (currentCase)
      (
        currentCase.closest("article").querySelector("input") ?? currentCase
      ).focus();
  } catch (err) {
    say(err.message);
    button.disabled = false;
    if (err.status === 409 || err.status === 429) await load();
  }
});
$("#notice-link").addEventListener("click", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  const id = event.currentTarget.dataset.caseId;
  // A poll can defer a redraw while someone types a private answer.
  // Keep drafts on this page only, for cards that still accept that action.
  const drafts = [...document.querySelectorAll("#other-view form input[id]")]
    .filter((input) => input.value)
    .map((input) => [input.id, input.value]);
  const destination = event.currentTarget.hash;
  if (location.hash !== destination) history.pushState(null, "", destination);
  state = liveState;
  render();
  for (const [inputId, value] of drafts) {
    const input = document.getElementById(inputId);
    if (input) input.value = value;
  }
  say("");
  (document.getElementById("case-" + id) ?? $("#other-view h1")).focus();
});
function linkedHeading() {
  const prefix = {matches:"case-", reports:"report-"}[view()];
  return prefix && selectedCase() ? document.getElementById(prefix + selectedCase()) : null;
}
async function navigateWithFocus() {
  const destination = location.hash;
  say("");
  const navigation = navigate();
  pendingNavigation = navigation;
  await navigation;
  if (pendingNavigation === navigation) pendingNavigation = undefined;
  if (destination === location.hash && !$("#load-title")) {
    const heading = view() === "board" ? $("#board-title") : view() === "desk" ? $("#desk-view h1") : $("#other-view h1");
    (linkedHeading() ?? heading ?? $("#main")).focus();
  }
}
window.addEventListener("hashchange", navigateWithFocus);
function navigate() {
  $("#board-view .load-recovery")?.remove();
  const page = view();
  if (page === "board") refreshBoard();
  if (liveState && page !== "lab") {
    state = liveState;
    render();
    load({ silent: true });
    return;
  }
  showPage(page);
  if (page === "desk") {
    const gallery = $("#desk-cases");
    gallery.querySelector(".load-recovery")?.remove();
    if (!gallery.querySelector(".case-library")) gallery.innerHTML = caseGallery(true);
    icons();
  }
  if (page !== "desk")
    $("#other-view").innerHTML = heading(titles[page], "Loading " + titles[page].toLowerCase() + "…");
  return load({ navigation: true });
}
setInterval(() => {
  if (!pendingNavigation && !document.hidden && !dialog.open) load({ silent: true });
}, 30000);
icons();
pendingNavigation = navigate();
const initialNavigation = pendingNavigation;
initialNavigation?.finally(() => {
  if (pendingNavigation === initialNavigation) {
    pendingNavigation = undefined;
    linkedHeading()?.focus();
  }
});
