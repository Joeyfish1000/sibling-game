// Your private remote. Shows answers and notes, so keep it on your own phone.
import { h, connect, withLogin, logout, nav, stayAwake, TYPE_NAMES, LETTERS } from "./common.js";

const app = document.getElementById("app");
let send;
let last = null; // latest news from the game
let picked = []; // players chosen for the next speed round
let jumpOpen = false; // keeps the "jump to" list open across updates

function draw(s) {
  last = s;
  const answersById = Object.fromEntries(s.answers.map((a) => [a.id, a]));
  // Stories, votes and multiple choice: you decide what was right, live
  const judged = s.phase === "live" && ["story", "vote", "choice"].includes(s.slide.type);
  const isChoice = s.slide?.type === "choice";
  const rule = (v /* true = it was BS; or an option number for multiple choice */) =>
    send({ t: "verdict", slide: s.slide.id, ...(isChoice ? { v } : { lie: v }) });
  const chosen = isChoice ? s.secret?.correct : s.secret?.lie;
  const rulings = !judged ? [] : isChoice ? s.slide.options.map((o, i) => [i, `${LETTERS[i]}. ${o}`]) : [[false, "It was TRUE"], [true, "It was BS"]];
  const ruling = ([v, label]) => h("button.btn", { class: v === true ? "bs" : "true", "data-planned": chosen === v, onclick: () => rule(v) },
    h("span", {}, label), h("small", {}, chosen === v ? "your plan" : ""));
  const canMark = s.status === "revealed" && s.slide?.type === "text";

  refreshPad();

  // ---------- speed round panel ----------
  const here = s.players.filter((p) => p.online).sort((a, b) => a.name.localeCompare(b.name));
  picked = picked.filter((id) => here.some((p) => p.id === id));
  const nameOf = (id) => here.find((p) => p.id === id)?.name ?? "random";
  const racing = s.race && !s.race.winner;
  const questionOpen = s.phase === "live" && s.status === "open" && ["vote", "choice", "text", "number", "order"].includes(s.slide.type);
  const problem = here.length < 2 ? "Needs two players in the game." : s.bankSize < s.raceLength ? `Needs at least ${s.raceLength} questions. Add some under Slides.` : questionOpen ? "Finish the question on screen first." : "";
  const racePanel = h("section.panel.racing", {}, h("h2", {}, "Speed round"),
    s.race ? [
      s.race.racers.map((r) => h("p", {}, h("strong", {}, `${r.emoji} ${r.name}`), ` ${r.at}/${s.race.total}${r.id === s.race.winner ? " · won!" : ""}`)),
      racing ? h("button.mini.danger", { onclick: () => confirm("Stop this speed round? Nobody gets points.") && send({ t: "raceStop" }) }, "Stop the race") : null,
    ] : null,
    racing ? null : [
      h("p.soft", {}, "Tap up to two players. Empty spots are picked at random."),
      h("div.chips", {}, here.map((p) => h("button.mini", { class: picked.includes(p.id) ? "on" : "", "aria-pressed": String(picked.includes(p.id)), onclick: () => {
        picked = picked.includes(p.id) ? picked.filter((id) => id !== p.id) : [...picked, p.id].slice(-2);
        draw(s);
      } }, `${p.emoji} ${p.name}`))),
      h("button.btn.startrace", { disabled: !!problem, onclick: () => { send({ t: "race", pids: picked }); picked = []; } }, `Start: ${nameOf(picked[0])} vs ${nameOf(picked[1])}`),
      problem ? h("p.soft", {}, problem) : null,
    ]);

  app.replaceChildren(nav("remote"),
    h("section.panel", {},
      s.phase === "lobby" ? [h("h2", {}, "Lobby"), h("p", {}, s.cover ? "Your first slide is on the TV with the QR code. Press Start when everyone has joined to go to slide 2." : "Press Start when everyone has joined.")] :
      s.phase === "end" ? [h("h2", {}, "Game over"), h("p", {}, "Final scores are on the TV.")] : [
        h("p.soft", {}, `${s.number} of ${s.total} · ${TYPE_NAMES[s.slide.type]}`),
        h("h2", {}, s.slide.title || "Picture slide"),
        s.secret.answer ? h("p.secret", {}, h("strong", {}, `${judged && s.status === "open" ? "Planned" : "Answer"}: ${s.secret.answer}`), s.secret.reveal ? `\n${s.secret.reveal}` : "") : null,
        s.secret.notes ? h("p.secret", {}, s.secret.notes) : null,
        s.buzz ? h("p", {}, h("strong", {}, `${s.buzz.name} called BS`), s.joins.length ? `, ${s.joins.length} joined in` : "") : null,
        judged && s.status === "revealed" ? h("div.chips", {}, rulings.filter(([v]) => v !== chosen).map(([v]) =>
          h("button.mini", { onclick: () => rule(v) }, `Change to ${isChoice ? LETTERS[v] : v ? "BS" : "TRUE"}`))) : null,
      ],
      s.upNext && s.phase !== "end" ? h("p.soft", {}, `Up next: ${s.upNext.title || TYPE_NAMES[s.upNext.type]}`) : null),

    h("div.tools", {},
      h("button.btn.pen", { onclick: () => openPad() }, "✏️ Draw"),
      h("button.btn", { onclick: () => { if (!s.board) openPad(); send({ t: "board" }); } }, s.board ? "Close whiteboard" : "Whiteboard"),
      h("button.btn.ghost", { onclick: () => send({ t: "scores" }) }, s.showScores ? "Hide scores" : "Show scores"),
      s.phase === "live" ? h("button.btn.ghost", { onclick: () => send({ t: "redo" }) }, "Redo this one") : null,
      h("button.btn.ghost", { onclick: () => send({ t: "emotes" }) }, s.emotes ? "Emotes: on" : "Emotes: off"),
      h("button.btn.ghost", { onclick: () => send({ t: "lock" }) }, s.locked ? "Joining: locked" : "Joining: open"),
      h("button.btn.ghost", { onclick: () => confirm("Go back to the lobby and clear all points?") && send({ t: "restart" }) }, "Restart game")),

    racePanel,

    h("section.panel", {}, h("h2", {}, "Players"),
      s.players.length ? s.players.map((p) => {
        const a = answersById[p.id];
        return h("div.row", {},
          h("div.grow", {}, h("strong", {}, `${p.emoji} ${p.name} · ${p.score}`), p.online ? "" : " (away)", a ? h("div.soft", {}, a.text) : null),
          canMark && a ? h("button.mini", { class: a.result?.ok ? "on" : "", onclick: () => send({ t: "mark", pid: p.id, ok: !a.result?.ok }) }, a.result?.ok ? "Right ✓" : "Mark right") : null,
          h("button.mini", { "aria-label": `Take 50 from ${p.name}`, onclick: () => send({ t: "adjust", pid: p.id, by: -50 }) }, "−50"),
          h("button.mini", { "aria-label": `Give 50 to ${p.name}`, onclick: () => send({ t: "adjust", pid: p.id, by: 50 }) }, "+50"),
          h("button.mini.danger", { "aria-label": `Remove ${p.name}`, onclick: () => confirm(`Remove ${p.name}?`) && send({ t: "kick", pid: p.id }) }, "✕"));
      }) : h("p.soft", {}, "Nobody has joined yet.")),

    h("details.panel", { open: jumpOpen, ontoggle: (e) => { jumpOpen = e.target.open; } }, h("summary", {}, h("strong", {}, "Jump to a slide")),
      s.deck.map((d, i) => h("button.jump", { class: d.id === s.slide?.id ? "now" : "", onclick: () => { jumpOpen = false; send({ t: "goto", id: d.id }); } },
        `${i + 1}. ${d.title || TYPE_NAMES[d.type]}${d.done ? " ✓" : ""}`))),

    // During a speed round the bottom bar only goes back to the slides
    s.race ? h("div.steps", {}, h("button.btn.go.wide", { disabled: racing, onclick: () => send({ t: "next", step: s.step }) }, racing ? "Racing…" : "Back to slides ▶")) :
    h("div.steps", {},
      judged && s.status === "open" ? h("div.rulings", { class: isChoice ? "many" : "" }, rulings.map(ruling)) : null,
      h("button.btn.ghost", { "aria-label": "Back", onclick: () => send({ t: "prev", step: s.step }) }, "◀"),
      // The ruling buttons do the revealing, so this one becomes "Skip" when there is something to reveal
      judged && s.willReveal ? h("button.btn.ghost.skip", { onclick: () => send({ t: "skip", step: s.step }) }, "Skip, no points ▶") : h("button.btn.go", { disabled: s.phase === "end", onclick: () => send({ t: "next", step: s.step }) },
        s.phase === "lobby" ? "Start" : s.phase === "end" ? "Done" : s.willReveal ? "Reveal" : "Next ▶")));
}

// ---------- drawing pad: a live copy of the TV that you draw on ----------
const INKS = ["#e5484f", "#1769d2", "#0b1f2e", "#ffffff", "#ffd23d", "#1f9d57"];
const INK_NAMES = ["Red", "Blue", "Black", "White", "Yellow", "Green"];
const SIZES = [["Thin", 0.003], ["Medium", 0.007], ["Thick", 0.016]]; // share of the slide's width
let pad = null, frame, crop, view, padBar, padTools, color = INKS[0], size = SIZES[1][1];

const tellPad = (message) => frame.contentWindow?.postMessage(message, location.origin);
const usePen = () => tellPad({ pen: { c: color, w: color === "erase" ? Math.max(size * 4, 0.03) : size } });

function openPad() {
  if (pad) return;
  frame = h("iframe", { src: "/host?mirror", title: "The TV. Draw here." });
  pad = h("div.pad", {}, padTools = h("div.padtools"), view = h("div.view", {}, crop = h("div.crop", {}, frame)), padBar = h("div.padbar"));
  document.body.append(pad);
  document.body.classList.add("padding");
  refreshPad();
}
function closePad() { pad.remove(); pad = null; document.body.classList.remove("padding"); }

function refreshPad() {
  if (!pad) return;
  const s = last, tool = (label, props, ...inside) => h("button", { "aria-label": label, title: label, ...props }, ...inside);
  const pick = (change) => { change(); usePen(); refreshPad(); };
  padTools.replaceChildren(
    ...INKS.map((c, i) => tool(INK_NAMES[i], { class: "swatch", style: `background:${c}`, "aria-pressed": String(c === color), onclick: () => pick(() => { color = c; }) })),
    ...SIZES.map(([name, w]) => tool(name, { "aria-pressed": String(w === size), onclick: () => pick(() => { size = w; }) }, h("i.dot", { style: `width:${6 + w * 900}px;height:${6 + w * 900}px` }))),
    tool("Eraser", { "aria-pressed": String(color === "erase"), onclick: () => pick(() => { color = "erase"; }) }, "Erase"),
    tool("Undo", { onclick: () => tellPad({ t: "inkUndo" }) }, "Undo"),
    tool("Clear the drawing", { onclick: () => tellPad({ t: "inkClear" }) }, "Clear"));
  // Next is off while something is waiting for your ruling, so you can't reveal it by accident
  padBar.replaceChildren(
    h("button.btn", { onclick: closePad }, "Done"),
    h("button.btn.ghost", { "aria-pressed": String(s.board), onclick: () => send({ t: "board" }) }, s.board ? "Close board" : "Whiteboard"),
    h("button.btn.ghost", { "aria-label": "Back", disabled: s.board, onclick: () => send({ t: "prev", step: last.step }) }, "◀"),
    h("button.btn.ghost", { "aria-label": "Next", disabled: s.board || s.willReveal || !!s.race || s.phase === "end", onclick: () => send({ t: "next", step: last.step }) }, "▶"));
  fitPad();
}
// Zooms the copy so the slide fills the space
function fitPad() {
  const stage = pad && frame.contentDocument?.querySelector(".stage");
  if (!pad) return;
  frame.style.width = `${last.tv.w}px`; frame.style.height = `${last.tv.h}px`; // same size as the real TV, then scaled
  if (!stage) return;
  const zoom = Math.min(view.clientWidth / stage.offsetWidth, view.clientHeight / stage.offsetHeight);
  crop.style.width = `${stage.offsetWidth * zoom}px`; crop.style.height = `${stage.offsetHeight * zoom}px`;
  frame.style.transform = `scale(${zoom}) translate(${-stage.offsetLeft}px, ${-stage.offsetTop}px)`;
}
addEventListener("resize", fitPad);
addEventListener("message", (e) => { if (pad && e.origin === location.origin && e.data === "drawn") { usePen(); fitPad(); } });

withLogin((token) => {
  stayAwake();
  send = connect(() => ({ role: "remote", token }), (m) => {
    if (m.t === "denied") logout();
    if (m.t === "state") draw(m);
  });
});
