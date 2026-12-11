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
    role: "Owner · Match inbox", heading: "Find a possible match",
    rows: [["Lost report", "Chip on the slide cover"], ["Found report", "Chipped corner near the keypad"]],
    target: "This could be mine",
    description: "The owner spots the same chipped cover in both reports. That’s a reason to open a claim.",
  },
  {
    role: "Owner · Private claim", heading: "Prove it’s yours",
    rows: [["Inscription inside the cover", "orbit seven"]],
    target: "Verify claim",
    description: "The owner enters “orbit seven,” the inscription hidden inside the cover. A correct answer unlocks a single-use pickup code.",
  },
  {
    role: "Finder · At collection", heading: "Now the finder takes over",
    rows: [["Code shown by the owner", "4182 7603"]],
    target: "Confirm pickup",
    description: "The owner shows the code in person. The finder hands back the calculator, enters that code and confirms the return.",
  },
  {
    role: "Recovery desk · Closed case", heading: "Calculator returned",
    rows: [["Handoff", "Confirmed by finder"], ["Pickup code", "Used · cannot be redeemed again"]],
    target: "",
    description: "The return is recorded for both people. Try the calculator case yourself, first as the owner and then as the finder.",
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
  stage.style.setProperty("--cursor-x", action.right - surface.left - inset + stage.scrollLeft + "px");
  stage.style.setProperty("--cursor-y", action.top - surface.top + action.height / 2 + stage.scrollTop + "px");
}

const layoutObserver = new ResizeObserver(positionPointer);
layoutObserver.observe(stage);
layoutObserver.observe(target);

function paint() {
  const current = steps[step];
  dialog.querySelector("#demo-role").textContent = current.role;
  dialog.querySelector("#demo-record").replaceChildren(...current.rows.flatMap(([label, value]) =>
    [["dt", label], ["dd", value]].map(([tag, text]) => {
      const el = document.createElement(tag);
      el.textContent = text;
      return el;
    })));
  stage.dataset.scene = step;
  target.hidden = !current.target;
  tryCase.hidden = step !== steps.length - 1;
  target.textContent = current.target;
  dialog.querySelector("#demo-step").textContent = `Illustrated playback · ${step + 1} of ${steps.length}`;
  dialog.querySelector("#demo-heading").textContent = current.heading;
  dialog.querySelector("#demo-description").textContent = current.description;
  previous.disabled = step === 0;
  next.disabled = step === steps.length - 1;
  positionPointer();
  const pointer = stage.querySelector(".demo-pointer");
  if (current.target && !reducedMotion.matches) {
    pointer.getAnimations().forEach(animation => animation.cancel());
    pointer.animate([{ transform: "translate(-35px,-26px)" }, { transform: "translate(0,0)" }], { duration: 650, easing: "ease-out" });
  }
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

start.hidden = false;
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
