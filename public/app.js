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
const date = (value) =>
  new Intl.DateTimeFormat("en-IN", { month: "short", day: "numeric" }).format(
    new Date(value),
  );
let state,
  liveState,
  loadingVersion = 0;
const form = $("#report-form"),
  dialog = $("#report-dialog");
async function api(url, data) {
  const res = await fetch(
    "/api/" + url,
    data === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  const result = await res.json();
  if (!res.ok) throw new Error(result.error ?? "Request failed. Try again.");
  return result;
}
function say(message) {
  $("#notice").textContent = message;
}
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
function reportRow(r) {
  return (
    '<article class="row"><span class="square">' +
    icon(r.category === "Bag" ? "bag" : "file") +
    '</span><div><span class="ref">' +
    esc(r.kind.toUpperCase() + " / " + r.ref) +
    "</span><h3>" +
    esc(r.title) +
    "</h3><p>" +
    esc(r.place + " · " + date(r.when) + " · " + r.imageStatus) +
    "</p>" +
    (r.attributes?.length
      ? "<p>Visual details: " + esc(r.attributes.join(", ")) + "</p>"
      : "") +
    '</div><span class="pill">' +
    esc(r.state) +
    "</span></article>"
  );
}
function caseCard(m) {
  let action = "";
  if (m.state === "candidate" && m.canClaim)
    action =
      '<form data-action="verify" data-id="' +
      esc(m.id) +
      '"><label for="a-' +
      esc(m.id) +
      '">' +
      esc(m.question) +
      '</label><div class="answer"><input id="a-' +
      esc(m.id) +
      '" name="answer" required maxlength="100" autocomplete="off" placeholder="Enter your private answer"><button class="primary">Verify claim</button></div></form>';
  if (m.state === "verified" && m.code)
    action +=
      '<p>Your single-use pickup code</p><strong class="code">' +
      esc(m.code) +
      "</strong>";
  if (m.state === "verified" && m.canRedeem)
    action +=
      '<form data-action="redeem" data-id="' +
      esc(m.id) +
      '"><label for="p-' +
      esc(m.id) +
      '">' +
      (state.demo
        ? "Practice the finder’s handoff"
        : "Enter the owner’s pickup code") +
      '</label><div class="answer"><input id="p-' +
      esc(m.id) +
      '" name="code" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" required autocomplete="off"><button class="primary">Confirm pickup</button></div></form>';
  if (m.state === "review")
    action +=
      "<p>Bring additional identifying evidence to the campus desk for an in-person review. Online pickup is locked.</p>";
  if (m.state === "recovered")
    action += "<p>Pickup completed. The code has expired.</p>";
  return (
    '<article class="case"><div class="case-top"><span class="ref">MATCH / ' +
    esc(m.ref) +
    '</span><span class="pill">' +
    esc(m.state) +
    "</span></div><h3>" +
    esc(m.title) +
    "</h3><p>" +
    esc(m.lostTitle + " · " + m.place) +
    "</p><p>" +
    esc(m.reasons.join(" · ")) +
    "</p>" +
    action +
    "</article>"
  );
}
function heading(title, detail, button = "") {
  return (
    '<div class="heading"><div><h1>' +
    esc(title) +
    "</h1><p>" +
    esc(detail) +
    "</p></div>" +
    button +
    "</div>"
  );
}
function render() {
  const page = view(),
    real = liveState ?? state;
  $("#crumb").textContent = titles[page];
  document.title = titles[page] + " · Foundry";
  for (const link of document.querySelectorAll("[data-nav]")) {
    if (link.dataset.nav === page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const candidates = real.matches.filter(
    (m) => m.state === "candidate" && m.canClaim,
  ).length;
  $("#nav-count").textContent = candidates || "";
  $("#desk-view").hidden = page !== "desk";
  $("#other-view").hidden = page === "desk";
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
          '<div class="stat"><span>' +
          name +
          "</span>" +
          icon(i) +
          "<strong>" +
          n +
          "</strong></div>",
      )
      .join("");
    $("#recent").innerHTML =
      real.reports.slice(0, 3).map(reportRow).join("") ||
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
      (state.reports.map(reportRow).join("") ||
        empty("No reports yet", "File a report to open a case."));
  } else if (page === "matches") {
    $("#other-view").innerHTML =
      heading(
        titles[page],
        "Automatic notifications for possible matches and pickups.",
      ) +
      (state.matches.map(caseCard).join("") ||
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
      '<details class="instructions" open><summary>Owner’s case note</summary><p>You lost a black backpack outside the library. You remember a <strong>violet notebook</strong> in its front pocket. ' +
      (state.sharedClue
        ? "In this replay both bags contain one. Submit the clue and check whether either bag is released."
        : "Try a generic clue, then use the detail you remember to claim bag A.") +
      "</p></details>" +
      state.matches.map(caseCard).join("") +
      '<div class="replay-actions"><button class="outline" data-replay="shared">Replay with identical clues</button><button class="outline" data-replay="original">Restart original case</button></div>';
  }
  icons();
}
async function load({ silent = false } = {}) {
  const current = ++loadingVersion,
    page = view();
  try {
    const real = await api("desk");
    if (current !== loadingVersion) return;
    let next = real;
    if (page === "lab") {
      next = await api("desk?demo=1");
      if (!next.matches.length) {
        await api("demo", {});
        next = await api("desk?demo=1");
      }
    }
    if (current !== loadingVersion || page !== view()) return;
    const changed =
      JSON.stringify(next) !== JSON.stringify(state) ||
      JSON.stringify(real) !== JSON.stringify(liveState);
    if (silent && document.activeElement?.matches(".case input")) return;
    if (silent && liveState && real.matches.length > liveState.matches.length)
      say("New match notification. Open your match inbox for details.");
    liveState = real;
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
function openReport(kind) {
  if (!liveState) {
    say("The desk is still connecting. Please try again.");
    return;
  }
  const option = (x) => "<option>" + esc(x) + "</option>";
  if (!form.elements.category.length) {
    form.elements.category.innerHTML = liveState.categories
      .map(option)
      .join("");
    form.elements.place.innerHTML = liveState.places.map(option).join("");
    form.elements.question.innerHTML = Object.entries(liveState.questions)
      .map(([k, v]) => '<option value="' + esc(k) + '">' + esc(v) + "</option>")
      .join("");
  }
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
}
const swatches = {
  black: [35, 35, 35],
  white: [238, 238, 238],
  gray: [142, 142, 142],
  red: [185, 44, 39],
  orange: [222, 126, 52],
  yellow: [210, 190, 60],
  green: [65, 130, 68],
  blue: [57, 92, 157],
  purple: [130, 74, 152],
  brown: [112, 75, 48],
  pink: [210, 136, 159],
};
async function photoInput(file) {
  if (!file?.size) return {};
  if (
    !["image/jpeg", "image/png"].includes(file.type) ||
    file.size > 8 * 1024 * 1024
  )
    throw new Error("Use a JPEG or PNG smaller than 8 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height)),
      canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const counts = {};
    const w = canvas.width,
      h = canvas.height;
    const pixels = ctx.getImageData(0, 0, w, h).data;
    for (
      let y = Math.floor(h * 0.25);
      y < h * 0.75;
      y += Math.max(1, Math.floor(h / 20))
    )
      for (
        let x = Math.floor(w * 0.25);
        x < w * 0.75;
        x += Math.max(1, Math.floor(w / 20))
      ) {
        const p = (y * w + x) * 4;
        const nearest = Object.keys(swatches).reduce((best, k) => {
          const diff = (c) =>
            swatches[c].reduce(
              (sum, v, i) => sum + (v - pixels[p + i]) ** 2,
              0,
            );
          return diff(k) < diff(best) ? k : best;
        }, "gray");
        counts[nearest] = (counts[nearest] ?? 0) + 1;
      }
    return {
      photo: canvas.toDataURL("image/jpeg", 0.75),
      palette: Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0],
    };
  } finally {
    bitmap.close();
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
    } catch (err) {
      say(err.message);
    } finally {
      reset.disabled = false;
    }
  }
});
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
    submit.disabled = false;
    return;
  }
  submit.disabled = true;
  $("#photo-status").textContent = "Reading photo…";
  try {
    const payload = await photoInput(file);
    const info = await api("photos/analyze", payload);
    if (version !== photoVersion) return;
    selectedPhoto = payload;
    form.elements.visualDetails.value = info.attributes.join(", ");
    $("#photo-status").textContent =
      info.status + ". Correct visible details before filing.";
  } catch (err) {
    if (version !== photoVersion) return;
    form.elements.photo.value = "";
    $("#photo-review").hidden = true;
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
    delete form.dataset.requestId;
    dialog.close();
    history.replaceState(null, "", "#reports");
    say("Report " + result.ref + " filed. Matching is active.");
    await load();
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
    $("#notice").scrollIntoView({ block: "nearest" });
  } catch (err) {
    say(err.message);
    button.disabled = false;
  }
});
window.addEventListener("hashchange", () => {
  say("");
  load();
  $("#main").focus({ preventScroll: true });
});
setInterval(() => {
  if (!document.hidden && !dialog.open) load({ silent: true });
}, 30000);
$("#today").textContent = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
}).format(new Date());
icons();
load();
