const $ = (sel) => document.querySelector(sel);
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
  campus: '<path d="m2 9 10-6 10 6H2zm3 11h14M7 11v6m5-6v6m5-6v6"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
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
const caseDate = new Intl.DateTimeFormat("en-IN", { month: "short", day: "numeric" });
const date = (value) => caseDate.format(new Date(value));
let state,
  liveState,
  loadingVersion = 0;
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
function empty(title, detail, type = "folder") {
  return [
    `<div class="empty"><span class="square">${icon(type)}</span>`,
    `<div><strong>${esc(title)}</strong><p>${esc(detail)}</p></div></div>`,
  ].join("");
}

function reportRow(report, headingTag) {
  const type = report.category === "Bag" ? "bag" : "file";
  const reference = `${report.kind.toUpperCase()} / ${report.ref}`;
  const details = `${report.place} · ${date(report.when)} · ${report.imageStatus}`;
  return [
    `<article class="row"><span class="square">${icon(type)}</span>`,
    `<div><span class="ref">${esc(reference)}</span>`,
    `<${headingTag}>${esc(report.title)}</${headingTag}><p>${esc(details)}</p>`,
    report.attributes?.length ? `<p>Visual details: ${esc(report.attributes.join(", "))}</p>` : "",
    `</div><span class="pill">${esc(report.state)}</span></article>`,
  ].join("");
}

function claimControls(match, demo) {
  const id = esc(match.id);
  const controls = [];
  if (match.state === "candidate" && match.canClaim) {
    controls.push(
      `<form data-action="verify" data-id="${id}"><label for="a-${id}">${esc(match.question)}</label>`,
      `<div class="answer"><input id="a-${id}" name="answer" required maxlength="100" autocomplete="off" placeholder="Enter your private answer">`,
      '<button class="primary">Verify claim</button></div></form>',
    );
  }
  if (match.state === "verified" && match.code) {
    controls.push(
      "<p>Your single-use pickup code · valid for 30 minutes from issue</p>",
      `<strong class="code">${esc(match.code)}</strong>`,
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
  const id = esc(match.id);
  const status = match.state === "candidate" && !match.hasIdentifyingDetail ? "Possible lead" : match.state;
  const location = "Found at " + match.place + (match.foundWhen ? " · " + date(match.foundWhen) : "");
  return [
    `<article class="case" aria-labelledby="case-${id}"><div class="case-top">`,
    `<span class="ref">MATCH / ${esc(match.ref)}</span><span class="pill">${esc(status)}</span></div>`,
    `<h2 tabindex="-1" id="case-${id}">${esc(match.title)}</h2><p>${esc(match.lostTitle)}</p>`,
    `<p>${esc(location)}</p><p>${esc(match.reasons.join(" · "))}</p>`,
    match.photoDetails?.length ? `<p>Matching reviewed photo details: ${esc(match.photoDetails.join(", "))}</p>` : "",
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
      (state.matches.map(match => caseCard(match, state.demo)).join("") ||
        empty(
          "No matches yet",
          "New reports are checked automatically. Possible matches will appear here.",
          "match",
        ));
  } else {
    $("#other-view").innerHTML =
      heading(
        "The lookalike backpacks",
        "Practice case 001 · A private simulation for this browser.",
      ) +
      practiceNote(state) +
      state.matches.map(match => caseCard(match, state.demo)).join("") +
      '<div class="replay-actions"><button class="outline" data-replay="shared">Replay with identical clues</button><button class="outline" data-replay="original">Restart original case</button></div>';
  }
  icons();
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
  const option = (x) => "<option>" + esc(x) + "</option>";
  form.elements.category.innerHTML = desk.categories.map(option).join("");
  form.elements.place.innerHTML = desk.places.map(option).join("");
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
icons();
navigate();
