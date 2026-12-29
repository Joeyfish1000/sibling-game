// What your siblings see on their phones.
import { h, connect, store, clock, countdown, stayAwake, EMOTES, FACES, NAMES, LETTERS } from "./common.js";

const app = document.getElementById("app");
let send;
let lastKey = "";          // skips redraws that would interrupt typing
let face = FACES[Math.floor(Math.random() * FACES.length)];
let awake = false;
let who = store.get("name") ?? "";                 // name picked or typed so far
let other = who !== "" && !NAMES.includes(who);    // true = typing a name instead of tapping one
let onTaken = () => {};                            // refreshes the name buttons
let taken = [];                                    // names already playing on another phone

let joinInfo = {}; // remembered so "Go back" can redraw the join screen

function joinScreen(info) {
  joinInfo = info;
  const { title, locked } = info;
  lastKey = "";
  const typed = h("input.field", { maxlength: 14, placeholder: "Type your name", "aria-label": "Your name", autocomplete: "given-name",
    value: other ? who : "", oninput: (e) => { who = e.target.value.trim(); refresh(); } });
  const names = h("div.names", { role: "group", "aria-label": "Who are you?" });
  const join = h("button.btn");

  const refresh = () => {
    join.textContent = who ? `Join as ${who} ${face}` : "Pick your name";
    join.disabled = !who;
  };
  // Redrawn when someone else claims a name, without touching what you've typed
  const drawNames = () => {
    if (!other && taken.includes(who.toLowerCase())) who = "";
    const button = (label, pressed, isTaken, pick) => h("button", { type: "button", disabled: isTaken, "aria-pressed": String(pressed),
      onclick: () => { pick(); typed.hidden = !other; drawNames(); if (other) typed.focus(); } }, label);
    names.replaceChildren(
      ...NAMES.map((n) => button(n, !other && who === n, taken.includes(n.toLowerCase()), () => { other = false; who = n; })),
      button("Other", other, false, () => { other = true; who = typed.value.trim(); }));
    refresh();
  };
  const faces = h("div.faces", { role: "group", "aria-label": "Pick your emoji" }, FACES.map((f) =>
    h("button", { type: "button", "aria-label": `Pick ${f}`, "aria-pressed": String(f === face), onclick: (e) => {
      face = f;
      for (const b of faces.children) b.setAttribute("aria-pressed", String(b === e.currentTarget));
      refresh();
    } }, f)));

  typed.hidden = !other;
  drawNames();
  onTaken = drawNames;
  app.replaceChildren(h("form.join", { onsubmit: (e) => {
    e.preventDefault();
    if (!who) return;
    store.set("name", who);
    send({ t: "join", name: who, emoji: face });
  } },
    h("h1", {}, title), h("h2", {}, "Who are you?"), names, typed, h("h2", {}, "Pick your emoji"), faces, join,
    h("p.error", { id: "error", role: "alert" }, locked ? "The game is locked. Use the same name to get back in." : "")));
  // Scroll the grid so the current pick is visible
  const current = faces.querySelector("[aria-pressed=true]");
  faces.scrollTop = current.offsetTop - faces.offsetTop - faces.clientHeight / 2 + current.clientHeight / 2;
}

// One question about Joey stands between them and the game
function gateScreen({ q, options, missed }) {
  app.replaceChildren(h("div.gate", {},
    h("p.hint", {}, missed ? "Nope! Try this one instead." : "Prove you know Joey to get in."),
    h("h1", {}, q),
    h("div.answers", {}, options.map((o, i) => h("button.answer", { onclick: (e) => {
      for (const b of e.currentTarget.parentElement.children) b.disabled = true;
      send({ t: "gateAnswer", q, v: i });
    } }, h("span.letter", {}, LETTERS[i]), o))),
    h("button.back", { onclick: () => joinScreen(joinInfo) }, "Go back")));
  if (missed) navigator.vibrate?.([60, 60, 60]);
}

// Speed round: racers get questions, everyone else watches
function raceScreen(s) {
  const { race, myRace } = s;
  const racing = race.racers.some((r) => r.id === s.me.id);
  if (race.winner) {
    const winner = race.racers.find((r) => r.id === race.winner);
    return h("div.mid", {}, h("h1.verdict", { class: winner.id === s.me.id ? "good" : "" }, winner.id === s.me.id ? "You won!" : `${winner.name} won`),
      h("p.hint", {}, racing && winner.id !== s.me.id ? "So close." : `${race.seconds} seconds. +${race.points}`));
  }
  if (!racing) return h("div.mid", {}, h("h1", {}, race.racers.map((r) => r.name).join(" vs ")), h("p.hint", {}, "Speed round! Watch the TV and cheer them on."));
  if (race.startsIn > 0) {
    const count = h("h1.verdict.good", {}, "Get ready");
    countdown(race.startsIn, (n) => { if (n) count.textContent = n; else { lastKey = ""; draw({ ...s, race: { ...race, startsIn: 0 } }); } }, count);
    return h("div.mid", {}, h("h1", {}, "Speed round!"), count, h("p.hint", {}, `First to get ${race.total} right wins. A wrong answer freezes you for 2 seconds.`));
  }
  const drawnAt = Date.now();
  const buttons = myRace.options.map((o, i) => h("button.answer", { disabled: myRace.wrong.includes(i) || myRace.frozen > 0, class: myRace.wrong.includes(i) ? "struck" : "", onclick: () => {
    if (Date.now() - drawnAt < 250) return; // ignores a double-tap carried over from the last question
    send({ t: "raceAnswer", race: race.id, at: myRace.at, v: i });
  } }, h("span.letter", {}, LETTERS[i]), o));
  const note = h("p.sent", {}, myRace.frozen > 0 ? "Wrong! Frozen…" : "");
  if (myRace.frozen > 0) {
    navigator.vibrate?.(200);
    setTimeout(() => { note.textContent = ""; buttons.forEach((b, i) => { b.disabled = myRace.wrong.includes(i); }); }, myRace.frozen + 60);
  }
  return [h("p.hint.lanes"), h("h1", {}, myRace.q), h("div.answers", {}, buttons), note];
}

// ---------- one function per kind of slide ----------

function buzzerScreen(s) {
  if (s.buzz?.id === s.me.id) return h("div.mid", {}, h("h1", {}, "You called BS!"), h("p.hint", {}, "Let's see if you're right."));
  if (s.buzz && s.joins.includes(s.me.id)) return h("div.mid", {}, h("h1", {}, `You're in with ${s.buzz.name}`), h("p.hint", {}, "Look at the TV."));
  if (s.buzz && !s.slide.joinIn) return h("div.mid", {}, h("h1", {}, `${s.buzz.name} called BS!`), h("p.hint", {}, "Look at the TV."));
  if (s.buzz) return h("div.mid", {},
    h("h1", {}, `${s.buzz.name} called BS!`),
    h("p.hint", {}, "Think so too? Join in for smaller stakes, or sit this one out."),
    h("button.buzzer.small", { onclick: () => { navigator.vibrate?.(50); send({ t: "joinCall", slide: s.slide.id }); } }, "I'm in"),
    h("p.hint", {}, `Right: +${Math.round(s.slide.points / 2)}. Wrong: −${Math.round(s.slide.penalty / 2)}.`));
  return h("div.mid", {},
    h("button.buzzer", { "aria-label": "Call BS", onclick: () => { navigator.vibrate?.(80); send({ t: "buzz", slide: s.slide.id }); } }, "BS!"),
    h("p.hint", {}, `Right: +${s.slide.points}. Wrong: −${s.slide.penalty}.`));
}

function answerScreen(s) {
  const { slide, myAnswer } = s;
  const answer = (v) => { navigator.vibrate?.(30); send({ t: "answer", slide: slide.id, v }); };
  const picked = myAnswer !== null;
  const sent = picked ? h("p.sent", {}, "Locked in. You can still change it.") : null;
  let finish = null; // sends whatever is typed when time runs out
  let body;

  if (slide.type === "vote")
    body = h("div.two", { class: picked ? "picked" : "" },
      h("button", { "aria-pressed": String(myAnswer === "truth"), onclick: () => answer("truth") }, "Truth"),
      h("button.bs", { "aria-pressed": String(myAnswer === "bs"), onclick: () => answer("bs") }, "BS"));

  if (slide.type === "choice")
    body = slide.options.map((o, i) => h("button.answer", { "aria-pressed": String(myAnswer === i), onclick: () => answer(i) },
      h("span.letter", {}, LETTERS[i]), o));

  if (slide.type === "text" || slide.type === "number") {
    const isNumber = slide.type === "number";
    const input = h("input.field", { value: myAnswer ?? "", maxlength: 80, inputmode: isNumber ? "decimal" : "text", placeholder: isNumber ? "Your number" : "Your answer", "aria-label": "Your answer", autocomplete: "off" });
    const problem = h("p.error", { role: "alert" });
    const submit = (e) => {
      e?.preventDefault();
      const raw = input.value.trim();
      const v = isNumber ? Number(raw.replace(/[$,\s]/g, "")) : raw;
      if (!raw || (isNumber && !Number.isFinite(v))) { if (e) problem.textContent = isNumber ? "Enter a number" : "Type an answer"; return; }
      input.blur();
      answer(v);
    };
    finish = () => submit();
    body = h("form.answers", { onsubmit: submit }, input, h("button.btn", {}, picked ? "Change answer" : "Lock it in"), problem);
  }

  if (slide.type === "order") {
    let order = myAnswer ? [...myAnswer] : []; // item numbers in the order they were tapped
    const list = h("div.answers");
    const draw = () => list.replaceChildren(...slide.items.map((item, i) => {
      const place = order.indexOf(i);
      return h("button.answer", { "aria-pressed": String(place >= 0), onclick: () => {
        order = place >= 0 ? order.filter((x) => x !== i) : [...order, i];
        draw();
        if (order.length === slide.items.length) answer(order);
      } }, h("span.letter", {}, place >= 0 ? String(place + 1) : "·"), item);
    }));
    draw();
    body = [h("p.hint", {}, "Tap them in order, first to last. Tap again to undo."), list];
  }

  const inputs = h("div.answers", {}, body);
  const timer = clock("div.clock", s.msLeft, () => {
    finish?.();
    for (const el of inputs.querySelectorAll("button, input")) el.disabled = true;
    (sentLine.textContent = "Time's up!");
  });
  const sentLine = sent ?? h("p.sent");
  return [timer, h("h1", {}, slide.title), inputs, sentLine];
}

function revealScreen(s) {
  const r = s.me.result;
  const headline = !r ? (s.slide.type === "story" ? (s.reveal.lie ? "That was BS" : "It was true") : "No answer") : r.ok ? "Got it!" : r.delta > 0 ? "Partly right" : "Nope";
  return h("div.mid", {},
    h("h1.verdict", { class: r?.ok ? "good" : "" }, headline),
    r && r.delta !== 0 ? h("h1", {}, `${r.delta > 0 ? "+" : "−"}${Math.abs(r.delta)}`) : null,
    s.slide.type !== "story" ? h("p.hint", {}, `Answer: ${s.reveal.answer}`) : null);
}

function content(s) {
  if (s.race) return raceScreen(s);
  if (s.phase === "lobby") return h("div.mid", {}, h("h1", {}, "You're in!"), h("p.hint", {}, "Try an emote while you wait."));
  if (s.phase === "end") return h("div.mid", {}, h("h1.verdict.good", {}, s.me.rank === 1 ? "You won!" : `#${s.me.rank} of ${s.me.of}`), h("p.hint", {}, `${s.me.score} points`));
  if (s.reveal) return s.slide.type === "slide" ? null : revealScreen(s);
  if (s.slide.type === "story") return buzzerScreen(s);
  if (s.slide.type === "slide") return h("div.mid", {}, h("h1", {}, s.slide.title), h("p.hint", {}, "Look at the TV."));
  return answerScreen(s);
}

function draw(s) {
  if (!awake) { awake = true; stayAwake(); }
  // Redraw the middle only when something changed for *this* player
  const key = JSON.stringify([s.step, s.myRace?.at, s.myRace?.wrong, s.race && !s.race.startsIn, s.myAnswer, s.buzz?.id, s.joins.includes(s.me.id), s.me.result, s.reveal, s.phase === "end" && [s.me.rank, s.me.of, s.me.score], s.slide]);
  let play = app.querySelector(".play");
  if (!play) {
    app.replaceChildren(h("div.me"), play = h("main.play"), h("div.emotes", {}, EMOTES.map((e, i) =>
      h("button", { "aria-label": `Send ${e}`, onclick: () => send({ t: "emote", e: i }) }, e))));
    lastKey = "";
  }
  app.querySelector(".me").replaceChildren(h("span.avatar", {}, s.me.emoji), h("span", {}, s.me.name), h("span.pts", {}, String(s.me.score)));
  app.querySelector(".emotes").hidden = !s.emotes;
  if (key !== lastKey) { lastKey = key; play.replaceChildren(...[content(s)].flat(9).filter(Boolean)); }
  // Updated separately, so your rival's progress never redraws your buttons
  const lanes = play.querySelector(".lanes");
  if (lanes && s.race) lanes.textContent = s.race.racers.map((r) => `${r.id === s.me.id ? "You" : r.name} ${r.at}/${s.race.total}`).join("  ·  ");
}

send = connect(
  () => ({ role: "player", pid: store.get("pid"), key: store.get("key") }),
  (m) => {
    if (m.t === "taken") { taken = m.names; if (app.querySelector(".join")) onTaken(); }
    if (m.t === "needJoin") joinScreen(m);
    if (m.t === "you") { store.set("pid", m.pid); store.set("key", m.key); }
    if (m.t === "gate") gateScreen(m);
    if (m.t === "joinError") { if (app.querySelector(".gate")) joinScreen(joinInfo); const el = document.getElementById("error"); if (el) el.textContent = m.error; }
    if (m.t === "state") draw(m);
  });
