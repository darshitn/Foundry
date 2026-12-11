const dialog = document.querySelector("#guided-demo");
const start = document.querySelector("#start-demo");
const previous = dialog.querySelector("[data-demo-prev]");
const play = dialog.querySelector("[data-demo-play]");
const next = dialog.querySelector("[data-demo-next]");
const stage = dialog.querySelector(".demo-stage");
const target = dialog.querySelector("#demo-target");
const illustration = stage.querySelector("img");
const tryCase = dialog.querySelector("[data-demo-try]");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const steps = [
  {
    role: "Recovery desk", record: "A calculator was lost after an exam.", target: "Open the matching report",
    heading: "Find a possible match",
    description: "Foundry links two lecture-hall reports. Both describe a calculator with the same chipped cover.",
  },
  {
    role: "Owner", record: "What is written inside the cover?", target: "Verify claim",
    heading: "Prove ownership privately",
    description: "The chipped cover explains the match. The inscription hidden inside the cover is the owner’s private proof.",
  },
  {
    role: "Finder", record: "The owner shows their single-use code.", target: "Confirm pickup",
    heading: "Hand the item back",
    description: "The finder enters the owner’s code at collection. Confirming pickup records the return and spends the code.",
  },
  {
    role: "Case complete", record: "Calculator returned", target: "Open the practice case",
    heading: "Try the real practice workflow",
    description: "Take the owner’s and finder’s roles yourself. The practice case uses Foundry’s matching, verification, and pickup rules.",
  },
];

let step = 0;
let playing = false;
let timer;

function positionPointer() {
  if (!dialog.open) return;
  const surface = stage.getBoundingClientRect();
  const action = target.getBoundingClientRect();
  const inset = Math.min(16, action.width / 3);
  stage.style.setProperty("--cursor-x", action.right - surface.left - inset + "px");
  stage.style.setProperty("--cursor-y", action.top - surface.top + action.height / 2 + "px");
}

const layoutObserver = new ResizeObserver(positionPointer);
layoutObserver.observe(stage);
layoutObserver.observe(target);

function paint() {
  const current = steps[step];
  dialog.querySelector("#demo-role").textContent = current.role;
  dialog.querySelector("#demo-record").textContent = current.record;
  target.textContent = current.target;
  dialog.querySelector("#demo-step").textContent = `Step ${step + 1} of ${steps.length} · Illustrated walkthrough`;
  dialog.querySelector("#demo-heading").textContent = current.heading;
  dialog.querySelector("#demo-description").textContent = current.description;
  previous.disabled = step === 0;
  next.disabled = step === steps.length - 1;
  positionPointer();
  schedule();
}

function schedule() {
  clearTimeout(timer);
  const finished = step === steps.length - 1;
  if (finished) playing = false;
  play.textContent = finished ? "Replay" : playing ? "Pause" : "Play";
  if (playing && dialog.open) timer = setTimeout(() => move(step + 1), 6000);
}

function move(index) {
  step = index;
  paint();
}

start.closest(".demo-entry").hidden = false;
start.addEventListener("click", () => {
  if (!illustration.hasAttribute("src")) illustration.src = illustration.dataset.src;
  dialog.showModal();
  playing = !reducedMotion.matches;
  move(0);
  dialog.querySelector("#guided-demo-title").focus();
});
previous.addEventListener("click", () => {
  move(step - 1);
  if (previous.disabled) play.focus();
});
next.addEventListener("click", () => {
  move(step + 1);
  if (next.disabled) tryCase.focus();
});
play.addEventListener("click", () => {
  if (step === steps.length - 1) {
    playing = !reducedMotion.matches;
    move(0);
  } else {
    playing = !playing;
    schedule();
  }
});
reducedMotion.addEventListener("change", () => {
  if (reducedMotion.matches) {
    playing = false;
    schedule();
  }
});
dialog.querySelector("[data-demo-close]").addEventListener("click", () => dialog.close());
tryCase.addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => {
  playing = false;
  clearTimeout(timer);
});
