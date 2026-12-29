// The TV: your slideshow. Never shows an answer before you reveal it.
import { h, connect, withLogin, logout, clock, countdown, stayAwake, EMOTES, LETTERS } from "./common.js";

const app = document.getElementById("app");
// The remote shows a live copy of this page to draw on: /host?mirror
const mirror = new URLSearchParams(location.search).has("mirror");
if (mirror) document.documentElement.classList.add("mirror");
let send, state, lastSlide = "", lastBody = "", lastStep = "", lastBuzz = null, lastRaceSteps = 0, lastRaceWon = false;

// ---------- sound (made in the browser, no files needed) ----------
let audio, muted = mirror;
const hint = h("div.sound", {}, "Click anywhere for sound");
function wakeAudio() {
  audio ??= new AudioContext();
  audio.resume().then(() => { hint.hidden = true; });
}
function tone(
  freq,           // pitch in Hz
  at,             // seconds from now
  length,         // seconds
  type = "square",// wave shape: square, sawtooth, triangle, sine
  volume = 0.12   // 0 to 1
) {
  if (muted || audio?.state !== "running") return;
  const osc = audio.createOscillator(), gain = audio.createGain(), t = audio.currentTime + at;
  osc.type = type; osc.frequency.value = freq;
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(t); osc.stop(t + length);
}
const sounds = {
  buzz: () => { tone(130, 0, 0.7, "sawtooth", 0.25); tone(98, 0, 0.7, "square", 0.2); },
  reveal: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.09, 0.3, "triangle", 0.2)),
  win: () => [523, 523, 523, 698, 880, 1047].forEach((f, i) => tone(f, i * 0.14, 0.4, "triangle", 0.22)),
  pop: () => tone(700, 0, 0.08, "sine", 0.08),
};

// ---------- pen ----------
const canvas = h("canvas.ink"), paper = canvas.getContext("2d");
let ink = { key: null, strokes: [] }; // the drawing for the slide on screen
let pen = { c: "#e5484f", w: 0.006 }; // color ("erase" rubs out) and thickness, as a share of the slide's width

function paint(
  stroke,   // { c, w, p: [x, y, x, y, …] } with positions from 0 to 1
  from = 0  // first number in p that is new
) {
  const { width: W, height: H } = canvas, p = stroke.p;
  if (!p.length) return;
  paper.globalCompositeOperation = stroke.c === "erase" ? "destination-out" : "source-over";
  paper.strokeStyle = stroke.c === "erase" ? "#000" : stroke.c;
  paper.lineWidth = stroke.w * W; paper.lineCap = paper.lineJoin = "round";
  const start = Math.max(0, from - 2);
  paper.beginPath(); paper.moveTo(p[start] * W, p[start + 1] * H);
  for (let i = start; i < p.length; i += 2) paper.lineTo(p[i] * W, p[i + 1] * H);
  paper.stroke();
}
function repaint() {
  const stage = app.querySelector(".stage"); if (!stage) return;
  const scale = Math.min(2, devicePixelRatio || 1);
  canvas.width = stage.clientWidth * scale; canvas.height = stage.clientHeight * scale; // also clears it
  if (ink.key === state?.surface) for (const s of ink.strokes) paint(s);
}
function addInk(m) {
  if (m.key !== ink.key) return;
  let stroke = ink.strokes.findLast((s) => s.id === m.id);
  if (!stroke) ink.strokes.push(stroke = { id: m.id, c: m.c, w: m.w, p: [] });
  const from = stroke.p.length;
  stroke.p.push(...m.p);
  paint(stroke, from);
}
addEventListener("resize", repaint);

// Only in the remote's copy: turns finger movement into strokes
function enablePen(stage) {
  let id = null, queue = [], timer;
  const flush = (end = false) => {
    clearTimeout(timer); timer = null;
    if (id && (queue.length || end)) send({ t: "ink", key: ink.key, id, ...pen, p: queue, end });
    queue = [];
  };
  const add = (e) => {
    const box = stage.getBoundingClientRect(), p = [];
    for (const point of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e])
      p.push((point.clientX - box.left) / box.width, (point.clientY - box.top) / box.height);
    addInk({ key: ink.key, id, ...pen, p }); // shows instantly here
    queue.push(...p);
    if (queue.length > 600) flush(); else timer ??= setTimeout(flush, 40); // about 25 updates a second to the TV
  };
  stage.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || ink.key !== state?.surface) return;
    e.preventDefault(); stage.setPointerCapture(e.pointerId);
    id = crypto.randomUUID().slice(0, 12); add(e);
  });
  stage.addEventListener("pointermove", (e) => { if (id && e.isPrimary) add(e); });
  const stop = (e) => { if (id && e.isPrimary) { flush(true); id = null; } };
  stage.addEventListener("pointerup", stop);
  stage.addEventListener("pointercancel", stop);
}
if (mirror) addEventListener("message", (e) => { // the remote's color and size buttons
  if (e.origin !== location.origin) return;
  if (e.data.pen) pen = e.data.pen;
  if (e.data.t) send?.({ t: e.data.t, key: ink.key }); // undo or clear
});

// ---------- slides ----------
const img = (id, cls = "") => h("img", { src: `/img/${id}`, alt: "", class: cls });

function qr(text) {
  const code = qrcode(0, "M"); // 0 = smallest size that fits, M = medium error correction
  code.addData(text); code.make();
  const holder = h("div");
  holder.innerHTML = code.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); // generated by us, safe
  return holder;
}

const lobby = (s) => h("div.lobby", {}, qr(location.origin),
  h("div", {}, h("h1", {}, s.title), h("div.url", {}, location.host),
    h("p", {}, s.players.length ? `${s.players.length} in. Waiting for the host to start.` : "Scan the code to join.")));

const board = (s, heading) => {
  let rank = 0, previous = null;
  return h("div.board", { class: s.players.length > 6 ? "many" : "" }, h("h1", {}, heading),
    h("ol", {}, s.players.map((p, i) => {
      if (p.score !== previous) { rank = i + 1; previous = p.score; } // ties share a rank
      return h("li", { class: rank === 1 ? "first" : "" }, `${rank}.`, h("span", {}, p.emoji), p.name, h("b", {}, String(p.score)));
    })));
};

const names = (s) => Object.fromEntries(s.players.map((p) => [p.id, p]));

function revealParts(s) {
  const { slide, reveal, answers } = s, who = names(s);
  const parts = [];
  if (slide.type === "story" || slide.type === "vote") parts.push(h("div.stamp", { class: reveal.lie ? "bs" : "" }, reveal.lie ? "BS!" : "TRUE"));
  if (slide.type === "story") {
    const caller = s.buzz && who[s.buzz.id];
    parts.push(h("p", {}, h("strong", {}, !s.buzz ? "Nobody caught it." :
      `${s.buzz.name} called it${reveal.lie ? " and got it right" : " and got it wrong"}: ${caller?.result ? (caller.result.delta >= 0 ? "+" : "−") + Math.abs(caller.result.delta) : ""}`)));
    if (s.joins.length) parts.push(h("div.guesses", {}, s.joins.filter((id) => who[id]).map((id) => {
      const d = who[id].result?.delta ?? 0;
      return h("span.guess", { class: d > 0 ? "ok" : "" }, `${who[id].emoji} ${who[id].name} joined in: ${d < 0 ? "−" : "+"}${Math.abs(d)}`);
    })));
  }
  if (slide.type === "text" || slide.type === "number") parts.push(h("div.answerbig", {}, reveal.answer));
  if (slide.type === "order") parts.push(h("ol.ordered", {}, reveal.items.map((item, i) => h("li", {}, h("b", {}, String(i + 1)), item))));
  if (reveal.text) parts.push(h("p", {}, reveal.text));
  if (["vote", "text", "number"].includes(slide.type)) {
    const list = [...answers];
    if (slide.type === "number") list.sort((a, b) => Math.abs(a.v - Number(reveal.answer)) - Math.abs(b.v - Number(reveal.answer)));
    parts.push(h("div.guesses", {}, list.map((a) => h("span.guess", { class: a.result?.ok ? "ok" : "" }, `${who[a.id]?.emoji ?? ""} ${who[a.id]?.name ?? ""}: ${a.text}`))));
  }
  return parts;
}

function options(s) {
  const who = names(s);
  return h("div.opts", {}, s.slide.options.map((o, i) =>
    h("div.opt", { class: s.reveal ? (i === s.reveal.correct ? "right" : "wrong") : "" },
      h("span.letter", {}, LETTERS[i]), o,
      s.reveal ? h("span.who", {}, s.answers.filter((a) => a.v === i).map((a) => who[a.id]?.emoji)) : null)));
}

function slideView(s) {
  const { slide, reveal } = s;
  const photo = (reveal && reveal.photo) || slide.photo;
  if (slide.full && photo && !reveal) return img(photo, "full");
  const copy = [
    h("h1", {}, slide.title),
    slide.text && !reveal ? h("p", {}, slide.text) : null,
    reveal ? revealParts(s) : null,
    slide.type === "order" && !reveal ? h("div.opts", {}, slide.items.map((i) => h("div.opt", {}, i))) : null,
    slide.type === "choice" ? options(s) : null,
  ];
  const long = slide.title.length > 70 ? "long" : "";
  if (photo) return h("div.slide.pic", { class: long }, h("div.copy", {}, copy), img(photo));
  return h("div.slide", { class: `${long} ${["slide", "story", "vote", "text", "number"].includes(slide.type) ? "center" : ""}` }, copy);
}

// Speed round: two lanes racing across the TV
function raceView(s) {
  const { race } = s, winner = race.racers.find((r) => r.id === race.winner);
  let heading = h("h1", {}, winner ? `${winner.emoji} ${winner.name} wins!` : "Speed round!");
  if (!winner && race.startsIn > 0) {
    const count = h("span", {}, "Speed round!");
    heading = h("h1", {}, count);
    countdown(race.startsIn, (n) => { count.textContent = n || "GO!"; tone(n ? 440 : 880, 0, n ? 0.15 : 0.5, "triangle", 0.25); }, count);
  }
  return h("div.race", {}, heading,
    race.racers.map((r) => h("div.lane", { class: r.id === race.winner ? "won" : "" },
      h("div.runner", {}, h("span.face", {}, r.emoji), h("strong", {}, r.name), r.misses ? h("span.miss", {}, "Wrong!") : null),
      h("div.pips", {}, [...Array(race.total)].map((_, i) => h("i", { class: i < r.at ? "on" : "" }))),
      h("p", {}, winner ? "" : race.startsIn > 0 ? "Ready…" : r.q ?? ""))),
    h("p", {}, winner ? `${race.seconds} seconds. +${race.points} points.` : `First to ${race.total} right wins ${race.points} points.`));
}

function draw(s) {
  state = s;
  if (!app.querySelector(".stage")) app.replaceChildren(h("div.top"), h("main.stage"), h("div.bar"),
    h("aside.scan", {}, qr(location.origin), h("span", {}, "Scan to join")));
  const [top, stage, bar] = app.children;
  if (mirror && !stage.dataset.pen) { stage.dataset.pen = "on"; enablePen(stage); }

  const waiting = s.phase === "live" && s.status === "open" && !["slide", "story"].includes(s.slide.type);
  top.replaceChildren(
    h("span", {}, s.phase === "lobby" && !s.cover ? "" : ["Join at ", h("b", {}, location.host)]),
    h("span", {}, waiting ? `${s.players.filter((p) => p.answered).length} of ${s.players.filter((p) => p.online).length} answered` : s.phase === "live" ? `${s.number} / ${s.total}` : ""));

  // Redraw the card only when its content changes, so animations don't restart
  const body = JSON.stringify([s.step, s.slide, s.reveal, s.answers, s.buzz, s.showScores, s.title, s.cover, s.board, s.race && [s.race.racers, s.race.winner], ((s.phase !== "live" && !s.cover) || s.showScores) && s.players]);
  if (body !== lastBody) {
    lastBody = body;
    let view;
    if (s.board) view = [h("div.whiteboard")];
    else if (s.race) view = [raceView(s)];
    else if (s.phase === "lobby") view = [s.cover ? slideView({ slide: s.cover, reveal: null }) : lobby(s)];
    else if (s.phase === "end") view = [board(s, s.players[0] ? "Final scores" : "The end")];
    else view = [
      slideView(s),
      s.buzz && s.status === "open" ? h("div.called", {}, h("div.face", {}, s.buzz.emoji), h("h1", {}, `${s.buzz.name} calls BS!`), h("p", {}, "Join in on your phone, or stay out of it."), h("div.joiners")) : null,
      s.status === "open" ? clock("div.bigclock", s.msLeft) : null,
      s.showScores ? board(s, "Scores") : null,
    ];
    canvas.hidden = !s.board && (s.showScores || (!!s.buzz && s.status === "open")); // ink stays under pop-ups
    stage.replaceChildren(...view.filter(Boolean), canvas);
    const current = s.cover ?? s.slide;
    stage.classList.toggle("bare", !!(!s.race && !s.board && current?.full && current.photo && !s.reveal && s.phase !== "end")); // picture slides get no card behind them
    app.classList.toggle("noscan", s.phase === "lobby" && !s.cover && !s.race); // the big QR code is already showing
    const slideKey = s.board ? "board" : s.race ? s.race.id : `${s.phase}${current?.id}`;
    if (slideKey !== lastSlide) { lastSlide = slideKey; stage.classList.remove("enter"); void stage.offsetWidth; stage.classList.add("enter"); }
    repaint();
  }

  // Names pop in one by one without replaying the "calls BS" animation
  const joiners = stage.querySelector(".joiners"), who = names(s);
  if (joiners) for (const id of s.joins) if (who[id] && !joiners.querySelector(`[data-id="${id}"]`)) {
    joiners.append(h("span", { "data-id": id }, `${who[id].emoji} ${who[id].name}`));
    sounds.pop();
  }

  bar.replaceChildren(...s.players.map((p) => h("span.chip", {
    class: [!p.online && "off", p.result ? (p.result.delta > 0 ? "up" : p.result.delta < 0 ? "down" : "") : p.answered && "in"].filter(Boolean).join(" "),
  }, p.emoji, p.name, h("b", {}, String(p.score)))));

  const steps = s.race ? s.race.racers.reduce((sum, r) => sum + r.at, 0) : 0;
  if (steps > lastRaceSteps && !s.race.winner) sounds.pop();
  if (s.race?.winner && !lastRaceWon) sounds.win();
  lastRaceSteps = steps; lastRaceWon = !!s.race?.winner;

  if (s.buzz && s.status === "open" && s.buzz.id !== lastBuzz) sounds.buzz();
  if (lastStep && s.step !== lastStep && !s.race && !lastStep.includes(":race")) { if (s.phase === "end") sounds.win(); else if (s.reveal && s.slide.type !== "slide") sounds.reveal(); }
  lastBuzz = s.status === "open" ? s.buzz?.id ?? null : null;
  lastStep = s.step;
  go.textContent = s.board ? "Close whiteboard" : s.race ? (s.race.winner ? "Back to slides" : "Racing…") : s.phase === "lobby" ? "Start" : s.willReveal ? "Reveal" : "Next ▶";
}

function emote({ e, name }) {
  sounds.pop();
  const el = h("div.float", { style: `left:${4 + Math.random() * 86}vw` }, EMOTES[e], h("small", {}, name));
  document.body.append(el);
  setTimeout(() => el.remove(), 3300);
}

// ---------- controls (hidden until the mouse moves) ----------
const step = (t /* "next" or "prev" */) => state && send({ t, step: state.step });
const fullscreen = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
const go = h("button.go", { onclick: () => step("next") }, "Start");
const mute = h("button", { onclick: () => { muted = !muted; mute.textContent = muted ? "Sound off" : "Sound on"; } }, "Sound on");
const controls = h("div.controls.idle", {},
  h("button", { onclick: () => step("prev"), "aria-label": "Back" }, "◀"), go,
  h("button", { onclick: () => send({ t: "scores" }) }, "Scores"), mute,
  h("button", { onclick: fullscreen }, "Full screen"), h("a", { href: "/edit" }, "Edit slides"));

let idle;
document.addEventListener("mousemove", () => { controls.classList.remove("idle"); clearTimeout(idle); idle = setTimeout(() => controls.classList.add("idle"), 2200); });
document.addEventListener("pointerdown", wakeAudio);
document.addEventListener("keydown", (e) => {
  if (mirror || !send || e.target.matches("input") || e.repeat || e.ctrlKey || e.metaKey) return;
  wakeAudio();
  const isButton = e.target.matches("button, a");
  // Same keys as PowerPoint, so a presentation clicker works too
  if (["ArrowRight", "PageDown"].includes(e.key) || (!isButton && [" ", "Enter"].includes(e.key))) { e.preventDefault(); step("next"); }
  if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); step("prev"); }
  if (e.key.toLowerCase() === "s") send({ t: "scores" });
  if (e.key.toLowerCase() === "f") fullscreen();
});

withLogin((token) => {
  if (!mirror) document.body.append(controls, hint);
  stayAwake();
  let sent = ""; // screen size last reported
  const report = () => {
    const size = `${innerWidth}x${innerHeight}`;
    if (!mirror && size !== sent) { sent = size; send({ t: "size", w: innerWidth, h: innerHeight }); }
  };
  addEventListener("resize", report);
  send = connect(() => { sent = ""; return { role: "tv", token }; }, (m) => {
    if (m.t === "ink") addInk(m);
    if (m.t === "inkAll") { ink = { key: m.key, strokes: m.strokes }; repaint(); }
    if (m.t === "denied") logout();
    if (m.t === "state") { draw(m); report(); if (mirror) parent.postMessage("drawn", location.origin); }
    if (m.t === "emote" && !mirror) emote(m);
  });
});
