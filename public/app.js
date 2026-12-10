import { deskSummary, escapeHtml, heading, recentReports, renderIcons, workspaceContent } from "./desk-views.js";

const $ = (sel) => document.querySelector(sel);
const titles = {
  desk: "Recovery desk",
  reports: "My reports",
  matches: "Match inbox",
  lab: "Practice case",
};
const view = () =>
  Object.hasOwn(titles, location.hash.slice(1))
    ? location.hash.slice(1)
    : "desk";
let state;       // Snapshot for the active page (live desk or practice case).
let liveState;   // Live inbox updates also arrive while the practice case is open.
let loadingVersion = 0;
const form = $("#report-form"),
  dialog = $("#report-dialog");
const dashboardTags = new WeakMap();
async function api(url, data, previous) {
  const tag = previous && dashboardTags.get(previous);
  const res = await fetch(
    "/api/" + url,
    data === undefined
      ? { cache: "no-store", headers: tag ? { "If-None-Match": tag } : {} }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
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
  $("#crumb").textContent = titles[page];
  document.title = titles[page] + " · Foundry";
  for (const link of document.querySelectorAll("[data-nav]")) {
    if (link.dataset.nav === page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  $("#desk-view").hidden = page !== "desk";
  $("#other-view").hidden = page === "desk";
}
function render() {
  const page = view();
  const real = liveState ?? state;
  showPage(page);
  const candidates = updateInbox(real.matches);
  if (page === "desk") {
    $("#stats").innerHTML = deskSummary(real, candidates);
    $("#recent").innerHTML = recentReports(real.reports);
  } else {
    $("#other-view").innerHTML = workspaceContent(page, titles[page], state);
  }
  renderIcons();
}
let pendingFirstDesk;
function readLiveDesk() {
  if (liveState) return api("desk", undefined, liveState);
  // The first response establishes the browser session. Share it with an early form open.
  return pendingFirstDesk ??= api("desk").finally(() => { pendingFirstDesk = undefined; });
}
async function load({ silent = false } = {}) {
  const current = ++loadingVersion,
    page = view();
  try {
    const real = page === "lab" && liveState && !silent
      ? liveState
      : await readLiveDesk();
    if (current !== loadingVersion) return;
    let next = real;
    if (page === "lab") {
      next = await api("desk?demo=1", undefined, state?.demo ? state : undefined);
      if (!next.matches.length) {
        await api("demo", {});
        next = await api("desk?demo=1");
      }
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
    if (current === loadingVersion) say(e.message);
  }
}
function switchKind() {
  const found = form.elements.kind.value === "found";
  $("#clue-fields").hidden = !found;
  form.elements.answer.required = found;
  form.elements.answer.disabled = !found;
  form.elements.question.disabled = !found;
}
function fillReportOptions(desk) {
  if (form.elements.category.length) return;
  const option = (x) => "<option>" + escapeHtml(x) + "</option>";
  form.elements.category.innerHTML = desk.categories.map(option).join("");
  form.elements.place.innerHTML = desk.places.map(option).join("");
  form.elements.question.innerHTML = Object.entries(desk.questions)
      .map(([k, v]) => '<option value="' + escapeHtml(k) + '">' + escapeHtml(v) + "</option>")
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
  $("#form-error").textContent = "Loading report options…";
  try {
    fillReportOptions(await readLiveDesk());
    $("#form-error").textContent = "";
  } catch {
    $("#form-error").textContent = "Could not load report options. Reopen the form to retry.";
  } finally {
    submit.disabled = form.elements.photo.disabled = false;
  }
}
document.addEventListener("click", async (e) => {
  if (e.target.closest(".skip")) {
    e.preventDefault();
    $("#main").focus();
    return;
  }
  if (e.target.closest("[data-close]")) dialog.close();
  const report = e.target.closest("[data-report]");
  if (report) openReport(report.dataset.report);
  if (e.target.closest("[data-lab]")) location.hash = "lab";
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
  button.disabled = true;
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
    history.replaceState(null, "", "#reports");
    say("Report " + result.ref + " filed. Matching is active.");
    await load();
    if (view() === "reports") $("#other-view h1")?.focus();
  } catch (err) {
    $("#form-error").textContent = err.message;
  } finally {
    button.disabled = false;
  }
});
$("#other-view").addEventListener("submit", async (e) => {
  const target = e.target.closest("form[data-action]");
  if (!target) return;
  e.preventDefault();
  const button = target.querySelector("button");
  button.disabled = true;
  try {
    const result = await api(
      "matches/" + target.dataset.id + "/" + target.dataset.action,
      Object.fromEntries(new FormData(target)),
    );
    say(result.message);
    await load();
    const caseId = target.dataset.id;
    // The update replaces the case card. Restore focus to the next meaningful control.
    const currentCase = document.getElementById("case-" + caseId);
    if (currentCase)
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
  if (view() !== "matches") history.pushState(null, "", "#matches");
  state = liveState;
  render();
  for (const [inputId, value] of drafts) {
    const input = document.getElementById(inputId);
    if (input) input.value = value;
  }
  say("");
  (document.getElementById("case-" + id) ?? $("#other-view h1")).focus();
});
window.addEventListener("hashchange", () => {
  say("");
  navigate();
  $("#main").focus({ preventScroll: true });
});
function navigate() {
  const page = view();
  if (liveState && page !== "lab") {
    state = liveState;
    render();
    load({ silent: true });
    return;
  }
  showPage(page);
  if (page !== "desk")
    $("#other-view").innerHTML = heading(titles[page], "Loading " + titles[page].toLowerCase() + "…");
  load();
}
setInterval(() => {
  if (!document.hidden && !dialog.open) load({ silent: true });
}, 30000);
$("#today").textContent = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
}).format(new Date());
renderIcons();
navigate();
