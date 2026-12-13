import { esc, icon } from "./views.js";

const selected = () => location.hash === "#staff/practice";
const date = new Intl.DateTimeFormat(undefined, { dateStyle:"medium", timeStyle:"short" });
let authorization;

export function clearStaffAccess() {
  authorization = undefined;
}

function signIn() {
  return `<div class="staff-columns">
    <section class="staff-panel staff-example">
      <img src="/cases/library-bags.jpg" alt="Two similar black backpacks at the library counter" width="766" height="510">
      <div><h2>Try staff demo</h2>
      <p>Review two fictional claims held because both bags fit the same private clue.</p>
      <a class="primary" href="#staff/practice">Open practice desk ${icon("arrow")}</a></div>
    </section>
    <section class="staff-panel">
      <h2>Staff sign-in</h2>
      <p>For campus staff with an operator name and access key. Anyone can try the practice desk without signing in.</p>
      <form id="staff-login">
        <label>Operator name<input name="operator" required maxlength="60" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
        <label>Staff access key<input name="key" type="password" required maxlength="64" autocomplete="current-password"></label>
        <button class="primary">Sign in</button>
      </form>
    </section>
  </div>`;
}

export function staffPage() {
  return `<section class="staff-desk">
    ${selected() ? '<a class="back-library" href="#staff">← Staff sign-in</a>' : ""}
    <header class="file-heading">
      <h1 tabindex="-1">${selected() ? "Practice review desk" : "Campus desk review"}</h1>
      <p>${selected() ? "Private practice. Check the strap repair against each bag, then record what happened."
        : "Compare both report references with the people at the desk before recording a return."}</p>
    </header>
    <p data-staff-message role="status"></p>
    <div data-staff-content>${selected() ? "<p>Opening the practice desk…</p>" : signIn()}</div>
  </section>`;
}

function reviewCard(review, practice) {
  const bag = review.title.endsWith(" A") ? "a" : "b";
  return `<article class="staff-review case">
    ${practice ? `<img src="/cases/bag-${bag}.jpg" alt="" width="350" height="472" loading="lazy">` : ""}
    <div>
      <h3>${esc(review.title)}</h3>
      <p>${esc(review.place)} · Claim ${esc(review.ref)}</p>
      <dl><div><dt>Lost report</dt><dd>${esc(review.lostTitle)} · ${esc(review.lostRef)}</dd></div>
        <div><dt>Found report</dt><dd>${esc(review.foundRef)}</dd></div></dl>
      ${practice ? `<p class="staff-evidence"><strong>In-person evidence</strong>
        ${bag === "a" ? "The owner shows a dated photo of a repair on the left strap. The repair matches Bag A, and staff handed it back."
          : "The bag has no strap repair. The owner's dated photo shows a repair on the left strap. Staff kept this bag at the desk."}</p>` : ""}
      <form data-staff-review="${esc(review.id)}">
        <label>Decision for ${esc(review.title)}<select name="decision" required><option value="">Choose a decision</option>
          <option value="returned">Record item already returned</option><option value="dismissed">Dismiss claim</option>
        </select></label><button class="primary">Record decision</button>
      </form>
    </div>
  </article>`;
}

function queue({ reviews, history }, practice) {
  return `<div class="staff-actions">
    <strong>Waiting · ${reviews.length} &nbsp; Recent decisions · ${history.length}</strong>
    <button type="button" class="outline" data-staff-action="${practice ? "reset" : "signout"}">${practice ? "Restart practice" : "Sign out"}</button>
  </div>
  <div class="staff-columns">
    <section><h2 tabindex="-1">Held claims</h2>
      ${practice ? "<p>Both bags fit the notebook clue, so Foundry held both for staff review.</p>" : ""}
      ${reviews.length ? reviews.map(review => reviewCard(review, practice)).join("") : "<p>No claims are waiting for review.</p>"}
    </section>
    <section class="staff-panel staff-history"><h2>Decision log</h2>
      <p>Recent returns and dismissed claims.</p>
      ${history.length ? `<ol>${history.map(event => `<li>
        <strong>${event.decision === "returned" ? "In-person return recorded" : "Claim dismissed"}</strong>
        <span>${esc(event.title || "Claim " + event.ref)}${event.foundRef ? " · Found report " + esc(event.foundRef) : ""}</span>
        <small>${esc(event.operator)} · <time datetime="${new Date(event.at).toISOString()}">${esc(date.format(event.at))}</time></small>
      </li>`).join("")}</ol>` : "<p>No decisions recorded yet.</p>"}
    </section>
  </div>`;
}

export async function mountStaff(root, api) {
  const content = root.querySelector("[data-staff-content]");
  const message = root.querySelector("[data-staff-message]");
  const practice = selected();
  const current = () => content.isConnected && location.hash === (practice ? "#staff/practice" : "#staff");
  let runId;
  let busy = false;

  async function update(input = {}, focus = true) {
    let data;
    if (practice) data = await api("staff/practice", input);
    else {
      const [reviews, history] = await Promise.all(["reviews", "history"].map(route =>
        api("staff/" + route, {}, undefined, authorization)));
      data = { reviews, history };
    }
    if (!current()) return;
    runId = data.runId;
    content.innerHTML = queue(data, practice);
    if (data.message) message.textContent = data.message;
    if (focus) content.querySelector("h2").focus();
  }

  async function perform(work, button) {
    if (busy) return;
    busy = true;
    if (button) button.disabled = true;
    message.textContent = "";
    try {
      await work();
    } catch (error) {
      if (!current()) return;
      message.textContent = error.message;
      if (!practice && error.status === 401) clearStaffAccess();
      if (practice && !runId) content.innerHTML = '<button class="outline" data-staff-action="retry">Try again</button>';
    } finally {
      busy = false;
      if (button) button.disabled = false;
    }
  }

  content.addEventListener("click", event => {
    const button = event.target.closest("[data-staff-action]");
    if (!button) return;
    if (button.dataset.staffAction === "signout") {
      clearStaffAccess();
      content.innerHTML = signIn();
      message.textContent = "Signed out.";
      content.querySelector("input").focus();
    } else perform(() => update(button.dataset.staffAction === "reset" ? { reset:true } : {}), button);
  });

  content.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.target;
    const fields = new FormData(form);
    const button = event.submitter;
    await perform(async () => {
      if (form.id === "staff-login") {
        authorization = "Bearer " + fields.get("operator").trim() + ":" + fields.get("key").trim();
        form.elements.key.value = "";
        await update();
        return;
      }
      const input = { matchId:form.dataset.staffReview, decision:fields.get("decision"), runId };
      if (practice) await update(input);
      else {
        const result = await api("staff/reviews/" + input.matchId, { decision:input.decision }, undefined, authorization);
        if (!current()) return;
        message.textContent = result.message;
        await update();
      }
    }, button);
  });

  if (practice) await perform(() => update({}, false));
}
