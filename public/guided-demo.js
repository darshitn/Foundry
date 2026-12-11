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

const chapter = dialog.querySelector("#demo-chapter");
const pointer = stage.querySelector(".demo-pointer");
const steps = [
  { chapter:"Found report", role:"Finder · Lecture hall", heading:"A calculator is left behind",
    rows:[["Item found","Scientific calculator"],["Visible detail","Chip in the slide cover"]],
    target:"File report", description:"The finder reports where and when they found it. They keep the inscription private so the owner can prove it is theirs." },
  { chapter:"Discovery", role:"Owner · Found items", heading:"Find a possible lead",
    rows:[["Public category","Electronics"],["Public campus area","Lecture hall"]],
    target:"This could be mine", description:"The finder chose to list the category and campus area. The owner recognizes the place and opens a lost report." },
  { chapter:"Lost report", role:"Owner · Report intake", heading:"Describe what went missing",
    rows:[["Item lost","My scientific calculator"],["What I remember","A chipped corner on the slide cover"]],
    target:"File report", description:"The owner files their own description. A photo is optional. If one is added, the reporter can correct its suggested details before filing." },
  { chapter:"Match inbox", role:"Owner · Match inbox", heading:"Compare the two reports",
    rows:[["Lost report","Chip on the slide cover"],["Found report","Chipped corner near the keypad"]],
    target:"This could be mine", description:"The shared chip and lecture hall explain the alert. They make the calculator worth checking. The owner still needs private proof." },
  { chapter:"Private proof", role:"Owner · Private claim", heading:"Read the inscription",
    rows:[["Finder’s question","What private marking is on it?"],["Owner’s answer","orbit seven"]],
    target:"Verify claim", description:"The inscription is hidden inside the cover. If the proof fits two items, or three answers fail, the claim goes to the campus desk for review." },
  { chapter:"Pickup code", role:"Owner · Ready for pickup", heading:"Take the code to the library",
    rows:[["Verified pickup area","Library"]],
    pass:true, target:"Copy pickup code", description:"A correct answer reserves the item and removes its public listing. The owner gets a single-use code valid for 30 minutes and can renew it if it expires." },
  { chapter:"Finder handoff", role:"Finder · At collection", heading:"Now the finder takes over",
    rows:[["Verified pickup area","Library"]],
    pass:true, target:"Confirm pickup", description:"At the library the owner shows the code. The finder hands back the calculator, enters the code and confirms pickup. Five incorrect codes lock online pickup." },
  { chapter:"Return recorded", role:"Both people · Case history", heading:"Calculator returned",
    rows:[["Case history","Finder confirmed the return"],["Pickup code","Spent · cannot be used again"]],
    target:"", description:"Both people see the completed return. Now file the reports and make the same decisions yourself in a private practice run." },
];
chapter.replaceChildren(...steps.map((scene,index) => new Option((index + 1) + ". " + scene.chapter, String(index))));
let step = 0;
let playing = false;
let timer;
let cursorAnimation;
function positionPointer() {
  if (!dialog.open || target.hidden) return;
  const surface = stage.getBoundingClientRect();
  const action = target.getBoundingClientRect();
  stage.style.setProperty("--cursor-x", action.right - surface.left - Math.min(16, action.width / 3) + "px");
  stage.style.setProperty("--cursor-y", action.top - surface.top + action.height / 2 + "px");
}
const observer = new ResizeObserver(positionPointer);
observer.observe(stage);
observer.observe(target);

function move(index, animate = true) {
  const prior = !pointer.hidden && dialog.open ? pointer.getBoundingClientRect() : undefined;
  cursorAnimation?.cancel();
  step = index;
  const scene = steps[step];
  chapter.value = String(step);
  dialog.querySelector("#demo-role").textContent = scene.role;
  dialog.querySelector("#demo-record").replaceChildren(...scene.rows.flatMap(([term,value]) =>
    [["dt",term],["dd",value]].map(([tag,content]) => {
      const el = document.createElement(tag);
      el.textContent = content;
      return el;
    })));
  stage.dataset.chapter = scene.chapter;
  dialog.querySelector("#demo-pass").hidden = !scene.pass;
  target.hidden = pointer.hidden = !scene.target;
  target.textContent = scene.target;
  tryCase.hidden = step !== steps.length - 1;
  dialog.querySelector("#demo-step").textContent = "Illustrated walkthrough · " + (step + 1) + " of " + steps.length;
  dialog.querySelector("#demo-heading").textContent = scene.heading;
  dialog.querySelector("#demo-description").textContent = scene.description;
  previous.disabled = step === 0;
  next.disabled = step === steps.length - 1;
  positionPointer();
  if (animate && !reducedMotion.matches && scene.target) {
    const current = pointer.getBoundingClientRect();
    let dx = prior ? prior.left - current.left : -24;
    let dy = prior ? prior.top - current.top : -16;
    // Keep the gesture legible even when consecutive controls occupy the same spot.
    if (Math.hypot(dx,dy) < 6) { dx = -16; dy = -8; }
    cursorAnimation = pointer.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:"none"}],
      {duration:Math.min(240, 140 + Math.hypot(dx,dy)), easing:"ease-out"});
  }
  schedule();
}

function schedule() {
  clearTimeout(timer);
  const finished = step === steps.length - 1;
  if (finished) playing = false;
  play.textContent = finished ? "Replay" : playing ? "Pause" : "Play";
  if (playing && dialog.open) timer = setTimeout(() => move(step + 1), 7500);
}
function manual(index, event) {
  playing = false;
  move(index, event.detail > 0);
}
start.hidden = false;
start.addEventListener("click", () => {
  if (!illustration.hasAttribute("src")) illustration.src = illustration.dataset.src;
  dialog.showModal();
  playing = !reducedMotion.matches;
  move(0, false);
  dialog.querySelector("#guided-demo-title").focus();
});
chapter.addEventListener("change", event => manual(Number(chapter.value), event));
previous.addEventListener("click", event => {
  manual(step - 1, event);
  if (previous.disabled) play.focus();
});
next.addEventListener("click", event => {
  manual(step + 1, event);
  if (next.disabled) tryCase.focus();
});
play.addEventListener("click", () => {
  if (step === steps.length - 1) {
    playing = !reducedMotion.matches;
    move(0, false);
  } else { playing = !playing; schedule(); }
});
function stop() { playing = false; cursorAnimation?.cancel(); schedule(); }
reducedMotion.addEventListener("change", () => { if (reducedMotion.matches) stop(); });
document.addEventListener("visibilitychange", () => { if (document.hidden && dialog.open) stop(); });
dialog.addEventListener("focusin", event => {
  if (playing && event.target !== dialog.querySelector("#guided-demo-title") && !event.target.matches("[data-demo-play]")) stop();
});
dialog.querySelector("[data-demo-close]").addEventListener("click", () => dialog.close());
tryCase.addEventListener("click", () => dialog.close());
dialog.addEventListener("close", stop);
