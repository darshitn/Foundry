import { esc, icon, icons, reportRow, returnTimeline } from "./views.js";

const $ = selector => document.querySelector(selector);
const examples = [
  ["wallet", "Leather wallet", "Lost report", "09:10"],
  ["glasses", "Tortoiseshell glasses", "Found report", "09:35"],
  ["calculator", "Scientific calculator", "Returned", "10:20"],
];
const eventNames = { lost: "Lost report", found: "Found report", returned: "Returned" };
const categoryPictures = { Bag: "library-bags", Electronics: "earbuds-300", Book: "textbook-300", Keys: "keys-300", Bottle: "bottle-300" };
let activity, requestId = 0;

function activityList(data) {
  const samples = !data.recent.length;
  const rows = samples ? examples.map(([id, title, status, time]) =>
    `<li><a href="#lab/${id}"><img src="/cases/${id}-300.jpg" width="80" height="54" alt="">
      <span><strong>${title}</strong><small>${status} · ${time}</small></span>${icon("arrow")}</a></li>`
  ) : data.recent.map(({category, event, hour}) => {
    const stamp = new Date(hour);
    const date = stamp.toLocaleString([], {day:"numeric", month:"short", hour:"numeric", minute:"2-digit"});
    const picture = categoryPictures[category];
    const thumbnail = picture
      ? '<img src="/cases/' + picture + '.jpg" width="64" height="48" alt="">'
      : '<span class="square">' + icon("folder") + '</span>';
    return `<li><div>${thumbnail}
      <span><strong>${esc(category === "Other" ? "Other item" : category)}</strong>
      <small><time datetime="${stamp.toISOString()}">${esc(date)}</time></small></span>
      <b class="event-${event}">${eventNames[event]}</b></div></li>`;
  });
  return `<h2>${samples ? "Sample activity" : "Campus activity"}</h2>
    <p>${samples ? "Fictional examples. Choose an item to practice." : "Illustrative photos · Approximate times"}</p>
    <ul class="activity-list">${rows.join("")}</ul>`;
}

function paintCampus() {
  const feed = $("#campus-feed");
  const stats = $("#stats");
  if (!activity) {
    stats.hidden = true;
    feed.innerHTML = '<h2>Campus activity</h2><p>Activity is unavailable. Your reports are still separate.</p><button class="outline" data-refresh-campus>Retry activity</button>';
    return;
  }
  const hasRecords = activity.open || activity.recovered || activity.recent.length;
  stats.hidden = !hasRecords;
  const values = [activity.open, Number($("#personal-count").dataset.count), activity.recovered];
  stats.querySelectorAll("dd").forEach((field, i) => {
    const next = values[i].toLocaleString();
    if (field.textContent === next) return;
    const changed = field.textContent !== "";
    field.textContent = next;
    if (changed && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      field.animate([{transform:"translateY(5px)"},{transform:"translateY(0)"}],{duration:240});
  });
  feed.innerHTML = activityList(activity);
  icons();
}

export async function refreshCampus(api) {
  const id = ++requestId;
  let next;
  try { next = await api("activity"); }
  catch { next = null; }
  if (id !== requestId || $("#desk-view").hidden) return;
  if (next && JSON.stringify(next) === JSON.stringify(activity)) return;
  activity = next;
  paintCampus();
}

export function personalDesk(real, candidates) {
  const personal = $("#recent");
  const field = $("#personal-count");
  field.dataset.count = candidates;
  if (activity && field.textContent !== candidates.toLocaleString()) paintCampus();
  if (!real.reports.length) {
    if (personal.querySelector(".first-report")) return;
    personal.innerHTML = `<div class="first-report">
      <h2>Start your first report</h2>
      <p>Choose what happened. We’ll check for matches. Return to this browser to track your reports.</p>
      <div><button class="primary" data-report="lost">${icon("match")} I lost something</button>
      <button class="outline" data-report="found">${icon("bag")} I found something</button></div>
      <a href="#tour">See how a pickup works ${icon("arrow")}</a>
    </div>`;
    return;
  }
  const latest = real.latest ?? real.matches.filter(m => m.state === "recovered" && m.recoveredAt)
    .sort((a,b) => b.recoveredAt - a.recoveredAt)[0];
  personal.innerHTML = `<div class="personal-head"><h2>Your reports</h2>
    <a href="#reports" aria-label="View all reports">View all ${icon("arrow")}</a></div>
    <a class="personal-inbox" href="#matches">${candidates ? candidates + (candidates === 1 ? " potential match" : " potential matches") : "Check your match inbox"} ${icon("arrow")}</a>
    ${real.reports.slice(0,3).map(report => reportRow(report,"h3")).join("")}
    ${latest ? '<h3 class="last-return">Latest return · ' + esc(latest.title) + '</h3>' + returnTimeline(latest) : ""}`;
}
