import { createApi, uncertainResponse } from "./api.js";
import { clearStaffAccess, mountStaff, staffPage } from "./staff.js";
import { personalDesk, refreshCampus } from "./activity.js";
import { renderGuidedDemo, updateTourInput } from "./guided-demo.js";
import { backpackChallenge, caseCard, empty, esc, heading, icon, icons, pairedDesk, practiceDesk, reportRow } from "./views.js";
import { caseCatalog, caseGallery, itemDesk, otherCases } from "./case-library.js";

const $ = (sel) => document.querySelector(sel);
const titles = {
  desk: "Recovery desk",
  tour: "Guided demo",
  reports: "My reports",
  matches: "Match inbox",
  lab: "Practice cases",
  pair: "Two-person pickup",
  staff: "Campus desk review",
};
const view = () => {
  const page = location.hash.slice(1).split("/")[0];
  return Object.hasOwn(titles, page) ? page : "desk";
};
const selectedCase = () => location.hash.slice(1).split("/")[1] || "";
let state,
  liveState,
  loadingVersion = 0;
const form = $("#report-form"),
  dialog = $("#report-dialog");
const pageSize = 40;
const listPages = { reports: 0, matches: 0 };
function listPage(kind, records, row, fallback) {
  if (!records.length) return fallback;
  const total = state.totals?.[kind] ?? records.length;
  const last = Math.ceil(total / pageSize) - 1;
  const page = listPages[kind] = Math.min(listPages[kind], last);
  const start = page * pageSize;
  return (state.page ? records : records.slice(start, start + pageSize)).map(row).join("") +
    (last ? `<nav class="list-pages" aria-label="List pages">
      <button type="button" class="outline" data-list-page="${page - 1}" ${page === 0 ? "disabled" : ""}>Previous page</button>
      <span tabindex="-1">${start + 1}–${Math.min(start + pageSize, total)} of ${total}</span>
      <button type="button" class="outline" data-list-page="${page + 1}" ${page === last ? "disabled" : ""}>Next page</button>
    </nav>` : "");
}
document.addEventListener("change", (event) => {
  if (!event.target.matches(".photo-pins input")) return;
  for (const detail of document.querySelectorAll("[data-inspection]"))
    detail.hidden = detail.dataset.inspection !== event.target.value;
});
const api = createApi(() => {
  const page = view();
  const kind = page === "matches" ? "matches" : "reports";
  return kind + ":" + (page === kind ? listPages[kind] : 0);
});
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
    if (previous.get(match.id) === match.state) {
      if (match.planRevision != null && before.find(item=>item.id===match.id)?.planRevision !== match.planRevision) {
        notices.push("Pickup plan updated for " + match.title + ".");
        cases.push(match);
      }
      continue;
    }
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
  link.hidden = false;
}
function alertCandidate(match) {
  return match.canClaim && match.state === "candidate" && match.hasIdentifyingDetail;
}
function updateInbox(desk) {
  const count = desk.totals?.alerts ?? desk.matches.filter(alertCandidate).length;
  $("#nav-count").textContent = count || "";
  $('[data-nav="matches"]').setAttribute("aria-label",
    count ? `Match inbox, ${count} potential ${count === 1 ? "match" : "matches"}` : "Match inbox");
  return count;
}
function showPage(page) {
  if (page !== "staff" || selectedCase()) clearStaffAccess();
  document.title = titles[page] + " · Foundry";
  for (const link of document.querySelectorAll("[data-nav]")) {
    const destination = link.dataset.nav;
    const guided = page === "tour" && destination !== "lab";
    const tourTab = ["matches", "pickup"].includes(selectedCase()) ? "matches"
      : selectedCase() === "reports" ? "reports" : "desk";
    link.href = guided ? "#tour/" + destination : "#" + destination;
    if (destination === (guided ? tourTab : page)) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  $("#desk-view").hidden = page !== "desk";
  $("#other-view").hidden = page === "desk";
}
function render() {
  const page = view();
  const real = liveState ?? state;
  showPage(page);
  const gallery = $("#desk-cases");
  if (page === "desk") gallery.querySelector(".load-recovery")?.remove();
  if (page === "desk" && !gallery.querySelector(".case-library")) gallery.innerHTML = caseGallery(true);
  if (page !== "desk" && gallery.firstChild) gallery.replaceChildren();
  const candidates = updateInbox(real);
  const newReport =
    '<button class="primary" data-report="lost">' +
    icon("plus") +
    "New report</button>";
  if (page === "tour") {
    renderGuidedDemo($("#other-view"), state, selectedCase());
    $("#nav-count").textContent = state.matches[0]?.state === "candidate" ? "1" : "";
    $('[data-nav="matches"]').setAttribute("aria-label", "Match inbox");
  } else if (page === "desk") {
    if (real.reports.length && $("#activity-board").previousElementSibling !== $(".intake-head"))
      $(".intake-head").after($("#activity-board"));
    personalDesk(real, candidates);
  } else if (page === "reports") {
    $("#other-view").innerHTML =
      heading(
        titles[page],
        "Use a recovery key to keep access if you change browsers.",
        newReport,
      ) +
      '<button class="outline access-open" type="button">Manage report access</button>' +
      listPage("reports", state.reports, report => reportRow(report, "h2"),
        empty("No reports yet", "File a report to open a case."));
  } else if (page === "matches") {
    $("#other-view").innerHTML =
      heading(
        titles[page],
        "Check possible matches here. Only a verified claim can unlock pickup.",
      ) +
      (!state.reports.length ? '<a class="outline inbox-start" href="#desk">Go to Recovery desk to file a report</a>' : "") +
      listPage("matches", state.matches, caseCard,
        empty(
          "No matches yet",
          "New reports are checked automatically. Possible matches will appear here.",
          "match",
        ));
  } else if (page === "staff") {
    $("#other-view").innerHTML = staffPage();
    void mountStaff($("#other-view"), api);
  } else if (page === "pair") {
    $("#other-view").innerHTML = pairedDesk(state?.role ? state : null);
  } else if (!Object.hasOwn(caseCatalog, selectedCase())) {
    $("#other-view").innerHTML = caseGallery();
  } else if (selectedCase() !== "backpacks") {
    $("#other-view").innerHTML = itemDesk(state) + otherCases(selectedCase());
  } else if (location.hash === "#lab/backpacks/challenge") {
    $("#other-view").innerHTML = backpackChallenge(state, recordBackpackOutcome(state));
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
async function openPractice(id) {
  const path = "practice/" + id;
  const run = await api(path);
  return run.opened ? run : api(path + "/open", {});
}

async function readBackpacks() {
  const previous = state?.demo && !state.caseId ? state : undefined;
  const desk = await api("desk?demo=1", undefined, previous);
  if (desk.matches.length) return desk;
  await api("demo", {});
  return api("desk?demo=1");
}

async function pageSnapshot(page, id, real) {
  if (page === "tour") return openPractice("tour");
  if (page === "pair" && id) {
    const path = "rooms/" + encodeURIComponent(id);
    return location.hash.endsWith("/join") ? api(path + "/join", {}) : api(path);
  }
  if (page !== "lab") return real;
  if (id === "backpacks") return readBackpacks();
  return Object.hasOwn(caseCatalog,id) ? openPractice(id) : real;
}

function editingClaim() {
  if (document.activeElement?.closest(".case form")) return true;
  return [...document.querySelectorAll(".case input")].some(input => input.value.length > 0);
}

const inboxPage = desk => desk.page?.kind === "matches" ? desk.page.number : 0;
function announceRefresh(page, real, next) {
  if (liveState && inboxPage(liveState) === inboxPage(real))
    announceMatches(liveState.matches, real.matches);
  if (page !== "pair" || !state?.role || state.role !== next.role) return;
  const status = next.matches[0]?.state;
  if (state.matches[0]?.state === status) return;
  if (status === "verified") say("Ownership verified. The finder can now accept the owner’s code.");
  if (status === "recovered") say("Pickup confirmed. The calculator was returned.");
}

function refreshSnapshot(page, next, real, silent) {
  if (silent) announceRefresh(page, real, next);
  if (real.page) listPages[real.page.kind] = real.page.number;
  const liveChanged = real !== liveState;
  liveState = real;
  if (silent && editingClaim()) {
    updateInbox(real);
    return;
  }
  // Practice endpoints have no ETag. Avoid replacing active controls on an unchanged poll.
  if (silent && !liveChanged && (next === state ||
      (next !== real && JSON.stringify(next) === JSON.stringify(state)))) return;
  state = next;
  render();
}

let pendingNavigation;
async function load({ silent = false, navigation = false } = {}) {
  const current = ++loadingVersion,
    page = view();
  try {
    const practice = page === "tour" || page === "pair" || (page === "lab" && !silent);
    const real = practice && liveState ? liveState : await readLiveDesk();
    if (current !== loadingVersion || page !== view()) return;
    const id = selectedCase();
    const next = await pageSnapshot(page, id, real);
    if (current !== loadingVersion || page !== view()) return;
    if (page === "pair" && id && location.hash.endsWith("/join"))
      history.replaceState(null, "", "#pair/" + id);
    refreshSnapshot(page, next, real, silent);
    // Campus activity can change even when this visitor’s desk returns 304.
    if (page === "desk") refreshCampus(api);
  } catch (e) {
    if (current !== loadingVersion || silent) return;
    if (navigation) {
      const name = page === "lab" ? "Practice cases" : titles[page];
      const panel = page === "desk" ? $("#desk-cases") : $("#other-view");
      panel.querySelector(".load-recovery")?.remove();
      const recovery = `<section class="load-recovery" aria-labelledby="load-title">
        <h2 id="load-title" tabindex="-1">Couldn’t load ${esc(name.toLowerCase())}</h2>
        <p>Check your connection and try again.</p>
        <button type="button" class="primary" data-retry-view>Try again</button>
        ${page === "lab" && selectedCase() ? '<a href="#lab">All practice cases</a>' : ""}
      </section>`;
      if (page === "desk") panel.insertAdjacentHTML("afterbegin", recovery);
      else panel.innerHTML = recovery;
      $("#load-title").focus();
    } else say(e.name === "TimeoutError" ? "The desk took too long to respond. Try again." : e.message);
  }
}
const accessDialog = $("#access-dialog");
const accessMessage = $("#access-message");
$("#access-close").onclick = () => accessDialog.close();
accessDialog.addEventListener("close", () => {
  $("#key-value").value = "";
  $("#restore-access").reset();
  $("#issued-key").hidden = true;
  $("#make-key").hidden = false;
  accessMessage.textContent = "";
});
async function accessAction(button, work) {
  button.disabled = true;
  accessMessage.textContent = "Please wait…";
  try { await work(); }
  catch (error) { accessMessage.textContent = error.message; }
  finally { button.disabled = false; }
}
$("#make-key").onclick = () => accessAction($("#make-key"),async () => {
  const result = await api("access/key",{});
  if (!accessDialog.open) return;
  $("#key-value").value = result.key;
  $("#issued-key").hidden = false;
  $("#make-key").hidden = true;
  $("#key-value").select();
  accessMessage.textContent = "Expires " + new Date(result.until).toLocaleDateString() + ".";
});
$("#copy-key").onclick = async () => {
  const field = $("#key-value");
  field.select();
  try { await navigator.clipboard.writeText(field.value); accessMessage.textContent = "Key copied. Store it privately."; }
  catch { accessMessage.textContent = "Key selected. Use your device’s Copy command."; }
};
$("#restore-access").onsubmit = event => {
  event.preventDefault();
  const key = event.target.elements.key.value.trim();
  accessAction($("#restore-access button"),async () => {
    await api("access/restore",{key});
    location.reload();
  });
};
function switchKind() {
  const found = form.elements.kind.value === "found";
  $("#report-instructions").textContent = found
    ? "Describe the item, then add a private clue for the owner."
    : "Describe visible details. Save hidden clues for verification.";
  $("#clue-fields").hidden = !found;
  form.elements.answer.required = found;
  form.elements.answer.disabled = !found;
  form.elements.question.disabled = !found;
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
  const names = {contents:"Contents",marking:"Hidden mark",attachment:"Accessory"};
  form.elements.question.innerHTML = Object.entries(desk.questions)
      .map(([k, v]) => '<option value="' + esc(k) + '">' + esc(names[k] ?? v) + "</option>")
      .join("");
  const describe = () => $("#question-copy").textContent = desk.questions[form.elements.question.value];
  form.elements.question.onchange = describe;
  form.addEventListener("reset",()=>queueMicrotask(describe));
  describe();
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
  dialog.scrollTop = 0;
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
// One delegated listener also handles controls created by later renders.
const clickActions = {
  "[data-preview]"(preview) {
    const photo = preview.closest(".preview-photo");
    for (const button of photo.querySelectorAll("button")) button.setAttribute("aria-pressed",button === preview);
    photo.querySelector("p").textContent = preview.dataset.preview === "A"
      ? "Bag A · Paper tag on the handle" : "Bag B · Front pocket zipped shut";
  },
  "[data-filter]"(filter) {
    const filters = filter.parentElement;
    for (const button of filters.querySelectorAll("button")) button.setAttribute("aria-pressed",button === filter);
    let count = 0;
    for (const link of filters.nextElementSibling.querySelectorAll("[data-topics]")) {
      link.hidden = filter.dataset.filter !== "all" && !link.dataset.topics.split(" ").includes(filter.dataset.filter);
      if (!link.hidden) count++;
    }
    filters.querySelector("span").textContent = count + " fictional cases";
  },
  async "[data-tour-action]"(action) {
    if (view() !== "tour") return;
    const destination = location.hash;
    const kind = action.dataset.tourAction;
    action.disabled = true;
    try {
      await api("practice/tour/" + (kind === "reset" ? "reset" : "advance"), { runId: state.runId, kind });
      if (destination !== location.hash) return;
      const route = kind === "reset" ? "#tour" : "#tour/reports";
      if (route === location.hash) await navigateWithFocus();
      else location.hash = route;
    } catch (error) {
      if (destination === location.hash) {
        await load();
        say(error.message);
      }
    } finally { action.disabled = false; }
  },
  "[data-tour-fill]"() {
    if (view() !== "tour") return;
    const field = $(".tour input");
    field.value = field.name === "answer" ? state.hint : state.matches[0].code;
    updateTourInput(field);
    field.focus();
  },
  ".access-open"() {
    $("#save-access").hidden = !liveState?.reports.length;
    $("#restore-access").hidden = Boolean(liveState?.reports.length);
    $("#access-dialog").showModal();
  },
  "[data-refresh-campus]"() {
    return refreshCampus(api);
  },
  async "[data-list-page]"(listButton) {
    const kind = view();
    const prior = listPages[kind];
    listPages[kind] = Number(listButton.dataset.listPage);
    if (state.page) {
      listButton.disabled = true;
      await load();
      if (kind !== view()) return;
      if (listButton.isConnected) {
        listPages[kind] = prior;
        listButton.disabled = false;
        return;
      }
    } else render();
    const range = $("#other-view .list-pages span");
    if (range) say(range.textContent);
    $("#other-view h1").focus();
  },
  async "[data-copy-invite]"() {
    const link = $("[data-invite]");
    const status = $("[data-copy-status]");
    try {
      await navigator.clipboard.writeText(link.href);
      status.textContent = "Invitation copied. Paste it in another browser.";
    } catch {
      status.textContent = "Copy this link manually: " + link.href;
    }
  },
  async "[data-room]"(room) {
    room.disabled = true;
    try {
      if (room.dataset.room === "create") {
        const created = await api("rooms", {});
        if (location.hash === "#pair") location.hash = "pair/" + created.id;
      } else {
        await load();
        $("#other-view h1")?.focus();
      }
    } catch (error) {
      say(error.message);
    } finally {
      room.disabled = false;
    }
  },
  async "[data-retry-view]"(retry) {
    retry.disabled = true;
    await navigateWithFocus();
  },
  "[data-transfer-code]"(transfer) {
    const claim = transfer.closest(".guided-claim");
    const code = claim.querySelector(".code");
    const field = claim.querySelector("input[name=code]");
    if (code && field) {
      field.value = code.textContent.trim();
      field.focus();
      say("The finder received the code. Confirm pickup to record the return.");
    }
  },
  "[data-start-claim]"() {
    const clue = document.querySelector(".trial-hint");
    if (clue) clue.open = true;
    const answer = $(".guided-claim input[name=answer]");
    if (answer && clue) answer.setAttribute("aria-describedby", "owner-rehearsal-clue");
    answer?.focus();
  },
  "[data-show-trials]"() {
    document.querySelector(".case-experiment")?.focus();
  },
  "[data-handoff]"() {
    document.querySelector(".exhibit [data-copy-code]")?.focus();
  },
  "[data-inspect-bag]"(inspect) {
    document.querySelector('[data-bag="' + inspect.dataset.inspectBag + '"] h2')?.focus();
  },
  "[data-use-clue]"() {
    if (view() !== "lab" || !state?.demo) return;
    const bag = state.matches.find(match => match.title === "Black canvas backpack A");
    const answer = document.getElementById("a-" + bag?.id);
    if (answer) {
      answer.value = "violet notebook";
      answer.focus();
      say("Practice clue filled for bag A. Select Verify claim to check it.");
    }
  },
  "[data-invite]"(link, e) {
    e.preventDefault();
    $("[data-copy-status]").textContent = "Use Copy invitation and paste the link into a private window to play the finder.";
  },
  async "[data-copy-code]"(copy) {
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
  },
  ".skip"(link, e) {
    e.preventDefault();
    $("#main").focus();
  },
  "[data-close]"() {
    dialog.close();
  },
  "[data-report]"(button) {
    return openReport(button.dataset.report);
  },
  async "[data-trial-action]"(trialAction) {
    if (state?.caseId !== selectedCase()) return;
    const destination = location.hash;
    const reset = trialAction.dataset.trialAction === "reset";
    trialAction.disabled = true;
    try {
      await api("practice/" + state.caseId + "/" + trialAction.dataset.trialAction, {runId:state.runId});
      if (destination !== location.hash) return;
      await load();
      if (destination !== location.hash) return;
      say(reset ? "Practice case restarted." : "Report filed. Your practice inbox has updated.");
      const result = reset ? null : $("#photo-comparison-title, #new-practice-match, .guided-claim h2");
      (result ?? $("#other-view h1"))?.focus();
    } catch (error) {
      if (destination === location.hash) say(error.message);
    } finally { trialAction.disabled = false; }
  },
  async "[data-replay]"(reset) {
    const destination = location.hash;
    reset.disabled = true;
    try {
      await api("demo/replay", {
        sharedClue: reset.dataset.replay === "shared",
      });
      if (destination !== location.hash) return;
      say("Practice case restarted.");
      await load();
      if (view() === "lab") document.querySelector(".challenge h1, .case input")?.focus();
    } catch (err) {
      if (destination === location.hash) say(err.message);
    } finally {
      reset.disabled = false;
    }
  },
};
const actionSelectors = Object.keys(clickActions);
const actionSelector = actionSelectors.join(",");
document.addEventListener("click", event => {
  const control = event.target.closest(actionSelector);
  if (!control || control.disabled) return;
  const selector = actionSelectors.find(key => control.matches(key));
  return clickActions[selector](control, event);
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
$("#separate-report").addEventListener("click", () => {
  delete form.dataset.requestId;
  $("#separate-report").hidden = true;
  $("#form-error").textContent = "";
  $("#form-status").textContent = "Draft preserved. Select File report to create a separate report.";
  form.elements.title.focus();
});
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = form.querySelector("[type=submit]");
  const status = $("#form-status");
  if (button.disabled) return;
  button.disabled = true;
  status.textContent = "Filing your report…";
  $("#separate-report").hidden = true;
  $("#form-error").textContent = "";
  try {
    const data = Object.fromEntries(new FormData(form));
    const image = selectedPhoto ?? {};
    delete data.photo;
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
    listPages.reports = 0;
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
      link.hidden = false;
    }
  } catch (err) {
    const uncertain = uncertainResponse(err);
    $("#separate-report").hidden = err.status !== 409;
    $("#form-error").textContent = uncertain
      ? "Couldn’t confirm that your report was saved. Your details are still here. Select File report to retry."
      : err.message;
    if (dialog.open) $("#form-error").focus();
  } finally {
    status.textContent = "";
    button.disabled = false;
  }
});
$("#other-view").addEventListener("input", event => {
  if (event.target.matches(".tour input")) updateTourInput(event.target);
});
function submitClaim({action, id}, fields) {
  const page = view();
  if (page === "pair" && state?.role)
    return api("rooms/" + state.id + "/" + action, {...fields, runId:state.runId, matchId:id});
  if ((page === "lab" || page === "tour") && state?.caseId)
    return api("practice/" + state.caseId + "/" + action, {...fields, runId:state.runId, matchId:id});
  return api("matches/" + id + "/" + action, fields);
}

// After a successful claim the old form no longer exists.
function focusClaimResult({action, id}) {
  if (view() === "tour") return $("#other-view h1")?.focus();
  const decision = view() === "lab" && $(".decision h2, .challenge h1");
  if (decision) return decision.focus();
  const heading = document.getElementById("case-" + id);
  const article = heading?.closest("article");
  if (!article) return;
  if (action === "schedule") return article.querySelector(".pickup-plan h3")?.focus();
  if (heading.closest(".guided-claim")) {
    const field = action === "verify" ? "answer" : "code";
    if (!article.querySelector("input[name=" + field + "]")) return heading.focus();
  }
  (article.querySelector("input:not([name=at])") ?? heading).focus();
}

async function recoverClaim(error, id, fields, destination) {
  if (!uncertainResponse(error)) {
    say(error.message);
    if (error.status === 409 || error.status === 429) await load();
    return;
  }
  say("The response was interrupted. Check the current claim status before trying again.");
  await load();
  if (destination !== location.hash) return;
  const article = document.getElementById("case-" + id)?.closest("article");
  const field = article?.querySelector("input:not([type=hidden])");
  if (field && Object.hasOwn(fields,field.name) && field.name !== "at") field.value = fields[field.name];
  (field ?? article?.querySelector("h2") ?? $("#other-view h1"))?.focus();
}

$("#other-view").addEventListener("submit", async (e) => {
  const target = e.target.closest("form[data-action]");
  if (!target) return;
  e.preventDefault();
  if (target.querySelector("button:disabled")) return;
  const fields = Object.fromEntries(new FormData(target, e.submitter));
  if (target.dataset.action === "schedule") {
    fields.revision = Number(target.dataset.revision);
    if (fields.at) fields.at = new Date(fields.at).getTime();
  }
  const buttons = target.querySelectorAll("button");
  const destination = location.hash;
  for (const button of buttons) button.disabled = true;
  try {
    const result = await submitClaim(target.dataset, fields);
    if (destination !== location.hash) return;
    const expected = target.dataset.action === "redeem" ? "recovered" : "verified";
    const tourAdvanced = view() === "tour" && result.matches?.[0]?.state === expected;
    say(tourAdvanced ? "" : result.message);
    await load();
    if (destination !== location.hash) return;
    focusClaimResult(target.dataset);
  } catch (error) {
    if (destination === location.hash) await recoverClaim(error, target.dataset.id, fields, destination);
  } finally {
    for (const button of buttons) button.disabled = false;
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
  if (view() !== "matches") history.pushState(null, "", "#matches");
  state = liveState;
  const index = state.matches.findIndex(match => match.id === id);
  listPages.matches = state.page?.kind === "matches" ? state.page.number : index < 0 ? 0 : Math.floor(index / pageSize);
  render();
  for (const [inputId, value] of drafts) {
    const input = document.getElementById(inputId);
    if (input) input.value = value;
  }
  say("");
  (document.getElementById("case-" + id) ?? $("#other-view h1")).focus();
});
async function navigateWithFocus() {
  const destination = location.hash;
  say("");
  const navigation = navigate();
  pendingNavigation = navigation;
  await navigation;
  if (pendingNavigation === navigation) pendingNavigation = undefined;
  if ((destination === location.hash || destination === location.hash + "/join") && !$("#load-title")) {
    const heading = view() === "desk" ? $("#desk-view h1") : $("#other-view h1");
    (heading ?? $("#main")).focus();
  }
}
window.addEventListener("hashchange", navigateWithFocus);
function navigate() {
  const page = view();
  const tour = page === "tour" && $("#other-view:not([hidden]) .tour");
  if (tour) {
    // Keep the previous step visible while the next server snapshot is pending.
    tour.setAttribute("aria-busy", "true");
    for (const control of tour.querySelectorAll("article :is(a, button, form)")) control.inert = true;
    return load({ navigation: true });
  }
  if (liveState?.page) {
    const {kind,number} = liveState.page;
    if (number && page !== kind) listPages[kind] = 0;
    if (number && page !== kind) {
      showPage(page);
      return load({ navigation: true });
    }
  }
  if (liveState && page !== "tour" && page !== "lab" && page !== "pair") {
    state = liveState;
    render();
    if (page !== "staff") load({ silent: true });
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
let lastDeskPoll = Date.now();
function refreshVisibleDesk(force = false) {
  if (view() === "tour" || pendingNavigation || document.hidden || dialog.open || accessDialog.open || view() === "staff" ||
      $("#other-view form button:disabled")) return;
  const activeRoom = view() === "pair" && state?.role &&
    state.matches.some(match => match.state !== "recovered");
  const activeHandoff = liveState?.matches.some(match =>
    match.state === "verified" || (match.canRedeem && match.state === "candidate"));
  const interval = activeRoom ? 2000 : activeHandoff || view() === "matches" ? 8000 : 30000;
  if (!force && Date.now() - lastDeskPoll < interval) return;
  lastDeskPoll = Date.now();
  refreshDeskInBackground();
}
let refreshingDesk = false;
async function refreshDeskInBackground() {
  if (refreshingDesk) return;
  refreshingDesk = true;
  try { await load({ silent: true }); }
  finally { refreshingDesk = false; }
}
setInterval(refreshVisibleDesk, 1000);
document.addEventListener("visibilitychange", () => refreshVisibleDesk(true));
window.addEventListener("focus", () => refreshVisibleDesk(true));
icons();
pendingNavigation = navigate();
const initialNavigation = pendingNavigation;
initialNavigation?.finally(() => {
  if (pendingNavigation === initialNavigation) pendingNavigation = undefined;
});
