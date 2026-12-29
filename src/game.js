// GameRoom: the brain of the game. It stores the slides, tracks who is playing,
// decides who buzzed first, and scores every round.
//
// Rule that matters most: phones and the TV never receive an answer until you
// reveal it. Only the remote and the editor (both behind your PIN) can see them.
import { DurableObject } from "cloudflare:workers";
import { STARTER } from "./starter.js";
import { DRAFT } from "./draft.js";
import { QUESTIONS } from "./questions.js";

const TYPES = ["slide", "story", "vote", "choice", "text", "number", "order"];
const ANSWERED_TYPES = ["vote", "choice", "text", "number", "order"]; // everyone submits an answer
const EMOTE_COUNT = 8;        // must match EMOTES in public/common.js
const MAX_PLAYERS = 30;
const RACE_LENGTH = 5;            // questions in a speed round
const RACE_POINTS = 100;          // what the winner gets
const RACE_COUNTDOWN_MS = 4000;   // 3, 2, 1, go
const RACE_FREEZE_MS = 2000;      // time lost for a wrong answer
const TIMER_GRACE_MS = 1500;  // forgives slow wifi when the clock hits zero
const MAX_IMAGE_BYTES = 1_900_000;

// ---------- small helpers ----------

const clip = (
  value, // anything the browser sent
  max    // longest string to keep
) => String(value ?? "").slice(0, max);

const wholeNumber = (
  value,    // raw input
  min,      // smallest allowed
  max,      // largest allowed
  fallback  // used when the input isn't a number
) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

// "The Pizza!" and "pizza" should count as the same answer
const normalize = (text) =>
  String(text).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N} ]/gu, "").replace(/^(the|a|an) /, "").replace(/\s+/g, " ").trim();

const json = (
  data,        // object to send
  status = 200 // HTTP status code
) => Response.json(data, { status });

const shuffled = (length) => {
  const order = [...Array(length).keys()];
  for (let i = length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  // Never hand out the list already solved
  return length > 1 && order.every((v, i) => v === i) ? order.reverse() : order;
};

// Keeps only known fields, at sane sizes
function cleanSlide(raw /* one slide from the editor */) {
  const s = {
    id: /^[\w-]{1,40}$/.test(raw.id ?? "") ? raw.id : crypto.randomUUID(),
    type: TYPES.includes(raw.type) ? raw.type : "slide",
    title: clip(raw.title, 200),
    text: clip(raw.text, 1500),
    photo: clip(raw.photo, 60),
    full: !!raw.full, // true = photo fills the TV (used for PowerPoint slides)
    reveal: clip(raw.reveal, 600),
    revealPhoto: clip(raw.revealPhoto, 60),
    notes: clip(raw.notes, 1500),
    points: wholeNumber(raw.points, 0, 10000, raw.type === "story" ? 50 : 100), // BS buzzer stories default to 50
    seconds: wholeNumber(raw.seconds, 0, 600, 0), // 0 = no timer
  };
  if (s.type === "story" || s.type === "vote") s.lie = !!raw.lie;
  if (s.type === "choice") {
    s.options = (raw.options ?? []).slice(0, 6).map((o) => clip(o, 120));
    s.correct = wholeNumber(raw.correct, 0, Math.max(0, s.options.length - 1), 0);
  }
  if (s.type === "text") s.accept = (raw.accept ?? []).slice(0, 20).map((a) => clip(a, 120)).filter(Boolean);
  if (s.type === "number") s.number = Number.isFinite(Number(raw.number)) ? Number(raw.number) : 0;
  if (s.type === "order") s.items = (raw.items ?? []).slice(0, 8).map((i) => clip(i, 120));
  return s;
}

const newGame = () => ({
  phase: "lobby",     // lobby → live → end
  slideId: null,      // slide on screen
  showScores: false,  // scoreboard overlay on the TV
  emotes: true,       // can phones send emotes?
  locked: false,      // true = no new players
  players: {},        // playerId → { name, emoji, key, adjust }
  rounds: {},         // slideId → { status, answers, buzz, results, shuffle, deadline }
});

export class GameRoom extends DurableObject {
  constructor(
    ctx, // Durable Object state: storage and sockets
    env  // holds the HOST_PIN secret
  ) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, type TEXT, data BLOB, at INTEGER)");
    this.deck = this.read("deck") ?? STARTER.map(cleanSlide);
    if (!this.read("deck")) this.write("deck", this.deck); // keeps slide ids stable
    if (!this.read("storyPoints50")) { // one time only: stories saved at the old default of 100 become 50
      for (const s of this.deck) if (s.type === "story" && s.points === 100) s.points = 50;
      this.write("deck", this.deck);
      this.write("storyPoints50", true);
    }
    this.title = this.read("title") ?? "Call My BS";
    this.game = this.read("game") ?? newGame();
    if (!this.read("draft1")) this.loadDraft();
    this.bank = this.read("bank") ?? QUESTIONS;
    this.emoteTimes = new Map(); // playerId → recent emote times, for rate limiting
    // Answers keep-alive pings without waking the room (saves free-plan usage)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  read(key) {
    const row = this.sql.exec("SELECT v FROM kv WHERE k = ?", key).toArray()[0];
    return row ? JSON.parse(row.v) : null;
  }
  write(key, value) {
    this.sql.exec("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)", key, JSON.stringify(value));
  }

  // Runs once: puts the first-draft slides at the front and clears out untouched examples.
  // Slides you made yourself are kept, after the draft.
  loadDraft() {
    const print = (s) => JSON.stringify({ ...cleanSlide(s), id: "" }); // compares slides, ignoring ids
    const examples = new Set(STARTER.map(print));
    const draft = DRAFT.map(({ image, ...slide }) => {
      const id = crypto.randomUUID(); // unguessable, so photos can't be browsed
      this.sql.exec("INSERT INTO images (id, type, data, at) VALUES (?, ?, ?, ?)", id, "image/webp", image, Date.now());
      return cleanSlide({ ...slide, photo: id, full: true });
    });
    this.deck = [...draft, ...this.deck.filter((s) => !examples.has(print(s)))];
    if (this.game.phase === "live" && !this.slide()) this.game.phase = "lobby";
    this.write("deck", this.deck);
    this.write("game", this.game);
    this.write("deckRev", crypto.randomUUID());
    this.write("draft1", true);
  }

  // ---------- web requests ----------

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/ws") {
      if (request.headers.get("Upgrade") !== "websocket") return json({ error: "Expected a websocket" }, 426);
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ role: "none" }); // becomes player, tv or remote after "hello"
      return new Response(null, { status: 101, webSocket: client });
    }

    if (path.startsWith("/img/")) {
      const row = this.sql.exec("SELECT type, data FROM images WHERE id = ?", path.slice(5)).toArray()[0];
      if (!row) return json({ error: "No such photo" }, 404);
      return new Response(row.data, {
        headers: { "content-type": row.type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
      });
    }

    if (path === "/api/login" && request.method === "POST") return this.login(request);

    // Everything below needs the token you get from logging in
    if (!this.validToken(request.headers.get("x-token"))) return json({ error: "Please log in again" }, 401);

    if (path === "/api/deck" && request.method === "GET") return json({ title: this.title, deck: this.deck, rev: this.read("deckRev") });

    if (path === "/api/bank" && request.method === "GET") return json({ bank: this.bank });

    if (path === "/api/bank" && request.method === "PUT") {
      const body = await request.json().catch(() => null);
      if (!Array.isArray(body?.bank)) return json({ error: "Bad question data" }, 400);
      this.bank = body.bank.slice(0, 500).map((b) => {
        const options = (b.options ?? []).slice(0, 6).map((o) => clip(o, 120));
        return { q: clip(b.q, 200), options, correct: wholeNumber(b.correct, 0, options.length - 1, 0), speedOnly: !!b.speedOnly };
      }).filter((b) => b.q && b.options.length >= 2);
      this.write("bank", this.bank);
      this.sync();
      return json({ ok: true, count: this.bank.length });
    }

    if (path === "/api/deck" && request.method === "PUT") {
      const body = await request.json().catch(() => null);
      if (!Array.isArray(body?.deck)) return json({ error: "Bad slide data" }, 400);
      // An old editor tab must not overwrite newer slides
      if (body.rev !== this.read("deckRev")) return json({ error: "Slides changed somewhere else" }, 409);
      const rev = crypto.randomUUID();
      this.write("deckRev", rev);
      this.deck = body.deck.slice(0, 200).map(cleanSlide);
      this.title = clip(body.title, 60) || "Call My BS";
      this.write("deck", this.deck);
      this.write("title", this.title);
      // If the slide on screen was deleted, fall back to the first one
      if (this.game.phase === "live" && !this.slide()) {
        if (this.deck.length) this.show(this.deck[0].id);
        else this.game.phase = "lobby";
      }
      this.sweepImages();
      this.sync();
      return json({ ok: true, rev });
    }

    if (path === "/api/image" && request.method === "POST") {
      const type = request.headers.get("content-type");
      if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return json({ error: "Use a JPG, PNG or WebP" }, 415);
      const data = await request.arrayBuffer();
      if (data.byteLength > MAX_IMAGE_BYTES) return json({ error: "That photo is too big" }, 413);
      const id = crypto.randomUUID();
      this.sql.exec("INSERT INTO images (id, type, data, at) VALUES (?, ?, ?, ?)", id, type, data, Date.now());
      return json({ id });
    }
    return json({ error: "Not found" }, 404);
  }

  // Deletes photos no slide has used for a day
  sweepImages() {
    const used = new Set(this.deck.flatMap((s) => [s.photo, s.revealPhoto]));
    for (const { id } of this.sql.exec("SELECT id FROM images WHERE at < ?", Date.now() - 86_400_000).toArray())
      if (!used.has(id)) this.sql.exec("DELETE FROM images WHERE id = ?", id);
  }

  async login(request) {
    if (!this.env.HOST_PIN) return json({ error: "No PIN set yet. In Cloudflare: sibling-game, Settings, Variables and Secrets, add a Secret named HOST_PIN." }, 503);
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    const now = Date.now();
    // 10 wrong tries per 10 minutes. Devices already logged in are not affected.
    const fails = (this.read("fails") ?? []).filter((f) => now - f.at < 600_000);
    if (fails.filter((f) => f.ip === ip).length >= 10) return json({ error: "Too many tries. Wait 10 minutes." }, 429);
    const { pin } = await request.json().catch(() => ({}));
    const hash = (text) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text ?? "")));
    if (!crypto.subtle.timingSafeEqual(await hash(pin), await hash(this.env.HOST_PIN))) {
      this.write("fails", [...fails, { ip, at: now }].slice(-500));
      return json({ error: "Wrong PIN" }, 401);
    }
    const token = crypto.randomUUID();
    this.write("tokens", [...(this.read("tokens") ?? []), token].slice(-20)); // remembers 20 logins
    return json({ token });
  }
  validToken(token) {
    return !!token && (this.read("tokens") ?? []).includes(token);
  }

  // ---------- live messages ----------

  async webSocketMessage(
    ws, // the phone, TV or remote that sent it
    raw // JSON text, always { t: "messageType", ... }
  ) {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== "object") return;
    const who = ws.deserializeAttachment();

    if (m.t === "hello") return this.hello(ws, m);
    if (m.t === "join") return this.join(ws, m);
    if (m.t === "gateAnswer") return this.answerGate(ws, m);
    if (who.role === "player") return this.fromPlayer(who.pid, m);
    if (who.role === "tv" || who.role === "remote") return this.fromHost(m);
  }
  webSocketClose(ws) {
    try { ws.close(); } catch {}
    this.sync(ws);
  }
  webSocketError(ws) {
    this.sync(ws);
  }

  hello(ws, m) {
    if (m.role === "tv" || m.role === "remote") {
      if (!this.validToken(m.token)) return this.send(ws, { t: "denied" });
      ws.serializeAttachment({ role: m.role });
    } else {
      // A returning phone proves who it is with the private key from when it joined
      const player = Object.hasOwn(this.game.players, m.pid ?? "") ? this.game.players[m.pid] : null;
      if (!player || player.key !== m.key) {
        this.send(ws, { t: "needJoin", title: this.title, locked: this.game.locked });
        const online = this.online();
        return this.send(ws, { t: "taken", names: Object.keys(this.game.players).filter((id) => online.has(id)).map((id) => this.game.players[id].name.toLowerCase()) });
      }
      ws.serializeAttachment({ role: "player", pid: m.pid });
    }
    this.sync();
  }

  join(ws, m, passed = false /* true = already answered the join question */) {
    if (ws.deserializeAttachment().role !== "none") return;
    const { players, locked } = this.game;
    const refuse = (error) => this.send(ws, { t: "joinError", error });
    const name = clip(m.name, 14).trim();
    if (!name) return refuse("Type a name first");

    const twin = Object.keys(players).find((id) => players[id].name.toLowerCase() === name.toLowerCase());
    if (twin && this.online().has(twin)) return refuse("That name is taken");
    if (!twin && locked) return refuse("The host has locked the game");
    if (!twin && Object.keys(players).length >= MAX_PLAYERS) return refuse("The game is full");

    const player = { name, emoji: clip(m.emoji, 8) || "🙂" };
    if (passed) return this.admit(ws, player, twin);
    this.askGate(ws, player, false);
  }

  // Sends one random question the newcomer has to get right
  askGate(
    ws,      // their connection
    player,  // { name, emoji } waiting to get in
    missed,  // true = they just got one wrong
    last     // text of the previous question, so it isn't repeated
  ) {
    const pool = this.bank.filter((b) => !b.speedOnly && b.q !== last);
    if (!pool.length) return this.join(ws, { ...player }, true); // no questions saved: let them in
    const asked = this.prepare(pool[Math.floor(Math.random() * pool.length)]);
    // Remembered on the connection. The right answer never goes to the phone.
    ws.serializeAttachment({ role: "none", player, q: asked.q, correct: asked.correct });
    this.send(ws, { t: "gate", q: asked.q, options: asked.options, missed });
  }
  answerGate(ws, m) {
    const { role, player, q, correct } = ws.deserializeAttachment();
    if (role !== "none" || !player || m.q !== q) return;
    if (m.v !== correct) return this.askGate(ws, player, true, q);
    this.join(ws, player, true); // checks the name again, in case someone took it meanwhile
  }

  // Shuffles one question's options and works out where the right one landed
  prepare(b) {
    const order = b.options.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const k = Math.floor(Math.random() * (i + 1));
      [order[i], order[k]] = [order[k], order[i]];
    }
    return { q: b.q, options: order.map((i) => b.options[i]), correct: order.indexOf(b.correct) };
  }

  admit(ws, { name, emoji }, twin /* id of the disconnected player with this name, if any */) {
    const { players } = this.game;
    const pid = twin ?? crypto.randomUUID().slice(0, 8); // same name after a disconnect = same score
    const key = crypto.randomUUID();
    players[pid] = { name, emoji, key, adjust: players[pid]?.adjust ?? 0 };
    ws.serializeAttachment({ role: "player", pid });
    this.send(ws, { t: "you", pid, key });
    this.sync();
  }

  // ---------- speed rounds: two players, five questions, first to finish wins ----------

  startRace(wanted /* player ids you chose; empty spots are filled at random */) {
    const g = this.game, online = this.online();
    if (g.race && !g.race.winner) return;
    const slide = this.slide();
    if (g.phase === "live" && ANSWERED_TYPES.includes(slide?.type) && this.round()?.status === "open") return; // finish that question first
    const racers = [...new Set(Array.isArray(wanted) ? wanted : [])].filter((id) => online.has(id)).slice(0, 2);
    g.raceCounts ??= {};
    while (racers.length < 2) {
      // Random, but people who have raced least go first
      const others = [...online].filter((id) => g.players[id] && !racers.includes(id));
      if (!others.length) return;
      const fewest = Math.min(...others.map((id) => g.raceCounts[id] ?? 0));
      const pool = others.filter((id) => (g.raceCounts[id] ?? 0) === fewest);
      racers.push(pool[Math.floor(Math.random() * pool.length)]);
    }
    // Five questions that haven't come up in an earlier race, until they run out
    let fresh = this.bank.filter((b) => !(g.usedQuestions ?? []).includes(b.q));
    if (fresh.length < RACE_LENGTH) { fresh = this.bank; g.usedQuestions = []; }
    if (fresh.length < RACE_LENGTH) return;
    const picks = shuffled(fresh.length).slice(0, RACE_LENGTH).map((i) => this.prepare(fresh[i]));
    g.usedQuestions = [...(g.usedQuestions ?? []), ...picks.map((p) => p.q)];
    for (const id of racers) g.raceCounts[id] = (g.raceCounts[id] ?? 0) + 1;
    g.showScores = false;
    g.race = {
      id: crypto.randomUUID().slice(0, 8),
      racers, questions: picks,
      startAt: Date.now() + RACE_COUNTDOWN_MS,
      lanes: Object.fromEntries(racers.map((id) => [id, { at: 0, wrong: [], frozenUntil: 0 }])), // at = questions finished
      winner: null, seconds: 0,
    };
  }

  raceAnswer(pid, m) {
    const race = this.game.race, lane = race?.lanes[pid], now = Date.now();
    if (!lane || race.winner || now < race.startAt || now < lane.frozenUntil || m.race !== race.id || m.at !== lane.at) return;
    const question = race.questions[lane.at];
    if (!Number.isInteger(m.v) || m.v < 0 || m.v >= question.options.length || lane.wrong.includes(m.v)) return;
    if (m.v !== question.correct) {
      lane.wrong.push(m.v);
      lane.frozenUntil = now + RACE_FREEZE_MS;
    } else {
      lane.at++; lane.wrong = [];
      if (lane.at === race.questions.length) {
        race.winner = pid;
        race.seconds = Math.round((now - race.startAt) / 100) / 10;
        this.game.players[pid].adjust += RACE_POINTS;
      }
    }
    this.sync();
  }

  // The question a racer is on right now
  myRace(pid) {
    const race = this.game.race, lane = race?.lanes[pid];
    if (!lane || race.winner) return null;
    const { q, options } = race.questions[lane.at];
    return { at: lane.at, q, options, wrong: lane.wrong, frozen: Math.max(0, lane.frozenUntil - Date.now()) };
  }

  // What the TV and phones may know about the race. No right answers in here.
  raceView() {
    const { race, players } = this.game;
    if (!race) return null;
    return {
      id: race.id, total: race.questions.length, points: RACE_POINTS, winner: race.winner, seconds: race.seconds,
      startsIn: Math.max(0, race.startAt - Date.now()),
      racers: race.racers.map((id) => ({ id, name: players[id]?.name, emoji: players[id]?.emoji, at: race.lanes[id].at, misses: race.lanes[id].wrong.length, q: race.questions[race.lanes[id].at]?.q ?? null })),
    };
  }

  fromPlayer(pid, m) {
    const g = this.game;
    if (!g.players[pid]) return;

    if (m.t === "emote") {
      const now = Date.now();
      const recent = (this.emoteTimes.get(pid) ?? []).filter((at) => now - at < 3000);
      if (!g.emotes || recent.length >= 6 || !Number.isInteger(m.e) || m.e < 0 || m.e >= EMOTE_COUNT) return;
      this.emoteTimes.set(pid, [...recent, now]);
      for (const ws of this.ctx.getWebSockets())
        if (ws.deserializeAttachment().role === "tv") this.send(ws, { t: "emote", e: m.e, name: g.players[pid].name });
      return;
    }

    if (m.t === "raceAnswer") return this.raceAnswer(pid, m);
    if (g.race) return; // slides are paused during a speed round

    const slide = this.slide();
    // m.slide guards against a tap that arrives just after the slide changed
    if (g.phase !== "live" || !slide || m.slide !== slide.id) return;
    const round = this.round();
    if (round.status === "revealed") return;

    if (m.t === "buzz" && slide.type === "story" && !round.buzz) {
      round.buzz = pid; // messages are handled one at a time, so the first one in truly wins
      return this.sync();
    }
    // Once someone calls BS, everyone else can back them up for smaller stakes
    if (m.t === "joinCall" && slide.type === "story" && round.buzz && round.buzz !== pid) {
      round.joins = { ...round.joins, [pid]: true };
      return this.sync();
    }
    if (m.t === "answer" && ANSWERED_TYPES.includes(slide.type)) {
      if (round.deadline && Date.now() > round.deadline + TIMER_GRACE_MS) return;
      const value = this.checkAnswer(slide, m.v);
      if (value === null) return;
      round.answers[pid] = value;
      this.sync();
    }
  }

  // Returns a safe version of a player's answer, or null if it makes no sense
  checkAnswer(slide, v) {
    switch (slide.type) {
      case "vote": return v === "truth" || v === "bs" ? v : null;
      case "choice": return Number.isInteger(v) && v >= 0 && v < slide.options.length ? v : null;
      case "text": return typeof v === "string" && v.trim() ? clip(v, 80).trim() : null;
      case "number": return typeof v === "number" && Number.isFinite(v) ? v : null;
      case "order": {
        const n = slide.items.length;
        const ok = Array.isArray(v) && v.length === n && new Set(v).size === n && v.every((i) => Number.isInteger(i) && i >= 0 && i < n);
        return ok ? v : null;
      }
    }
    return null;
  }

  fromHost(m) {
    const g = this.game;
    // Stops a double-tap, or TV and remote pressed together, from skipping a slide
    if (["next", "skip", "prev"].includes(m.t) && m.step !== this.step()) return;
    if (g.race && ["next", "skip", "prev", "goto", "redo", "verdict", "scores"].includes(m.t)) {
      // Next closes a finished speed round and goes back to the slides
      if (m.t !== "next" || !g.race.winner) return;
      g.race = null;
      return this.sync();
    }

    switch (m.t) {
      case "next": this.next(); break;
      case "skip": this.next(true); break; // move on without revealing or scoring
      case "prev": {
        const i = this.index();
        if (g.phase === "end") g.phase = "live";
        else if (g.phase === "live" && i > 0) this.show(this.deck[i - 1].id);
        break;
      }
      case "goto":
        if (this.deck.some((s) => s.id === m.id)) { g.phase = "live"; this.show(m.id); }
        break;
      case "redo": // wipe this round, including its points, and play it again
        if (g.phase !== "live" || !g.slideId) return;
        delete g.rounds[g.slideId];
        this.show(g.slideId);
        break;
      case "verdict": { // you rule TRUE or BS from the remote; works again after the reveal to fix a mis-tap
        const round = this.round(), slide = this.slide();
        if (g.phase !== "live" || !round || m.slide !== slide.id || !["story", "vote"].includes(slide.type)) return;
        round.lie = !!m.lie;
        this.reveal();
        break;
      }
      case "race": this.startRace(m.pids); break;
      case "raceStop": g.race = null; break;
      case "scores": g.showScores = !g.showScores; break;
      case "emotes": g.emotes = !g.emotes; break;
      case "lock": g.locked = !g.locked; break;
      case "adjust": // hand out or remove points by hand
        if (g.players[m.pid]) g.players[m.pid].adjust += wholeNumber(m.by, -10000, 10000, 0);
        break;
      case "mark": { // overrule the automatic scoring for one answer
        const round = g.rounds[g.slideId], slide = this.slide();
        if (round?.status === "revealed" && slide && Object.hasOwn(round.answers, m.pid ?? ""))
          round.results[m.pid] = { ok: !!m.ok, delta: m.ok ? slide.points : 0 };
        break;
      }
      case "kick":
        if (g.race?.racers.includes(m.pid)) g.race = null;
        delete g.players[m.pid];
        for (const round of Object.values(g.rounds)) {
          delete round.answers[m.pid];
          delete round.results[m.pid];
          if (round.joins) delete round.joins[m.pid];
          if (round.buzz === m.pid && round.status === "open") { round.buzz = null; round.joins = {}; }
        }
        for (const ws of this.ctx.getWebSockets()) {
          if (ws.deserializeAttachment().pid !== m.pid) continue;
          ws.serializeAttachment({ role: "none" });
          this.send(ws, { t: "needJoin", title: this.title, locked: g.locked });
        }
        break;
      case "restart": { // back to the lobby with zero points, everyone stays joined
        const { players, emotes } = g;
        for (const p of Object.values(players)) p.adjust = 0;
        this.game = { ...newGame(), players, emotes };
        break;
      }
      default: return;
    }
    this.sync();
  }

  // ---------- game flow ----------

  slide() { return this.deck.find((s) => s.id === this.game.slideId); }
  index() { return this.deck.findIndex((s) => s.id === this.game.slideId); }
  round() { return this.game.rounds[this.game.slideId]; }
  // A plain first slide doubles as the waiting screen
  cover() { return this.game.phase === "lobby" && this.deck[0]?.type === "slide" ? this.deck[0] : null; }
  step() { return `${this.game.phase}:${this.game.slideId}:${this.round()?.status}${this.game.race ? `:race${this.game.race.id}${this.game.race.winner ? "done" : ""}` : ""}`; }

  show(slideId) {
    const g = this.game;
    g.slideId = slideId;
    g.showScores = false;
    const slide = this.slide();
    // Going back to a finished slide shows its result instead of replaying it
    g.rounds[slideId] ??= {
      status: "open",  // open → revealed
      answers: {},     // playerId → answer
      buzz: null,      // playerId of whoever called BS first
      joins: {},       // playerId → true for everyone who backed up the call
      lie: null,       // your ruling from the remote; null = use what the editor says
      results: {},     // playerId → { ok, delta }
      shuffle: slide.type === "order" ? shuffled(slide.items.length) : null,
      deadline: slide.seconds && ANSWERED_TYPES.includes(slide.type) ? Date.now() + slide.seconds * 1000 : 0,
    };
  }

  // Was it BS? Your live ruling beats what was set in the editor
  isLie(slide, round) { return round?.lie ?? !!slide.lie; }

  // Will the next press reveal something, or move on?
  needsReveal() {
    const slide = this.slide(), round = this.round();
    if (!slide || !round || round.status === "revealed") return false;
    // A story nobody challenged just moves on; use the remote's ruling buttons to reveal it anyway
    return ANSWERED_TYPES.includes(slide.type) || (slide.type === "story" && !!round.buzz);
  }

  next(skip = false /* true = leave this slide without revealing it */) {
    const g = this.game;
    if (g.phase === "end") return;
    if (g.phase === "lobby") {
      if (!this.deck.length) return;
      // A plain first slide was already on screen while people joined, so move past it
      const first = this.deck[this.cover() ? 1 : 0];
      if (!first) { g.phase = "end"; return; }
      g.phase = "live";
      return this.show(first.id);
    }
    if (!skip && this.needsReveal()) return this.reveal();
    const following = this.deck[this.index() + 1];
    if (following) this.show(following.id);
    else { g.phase = "end"; g.showScores = false; }
  }

  reveal() {
    const slide = this.slide(), round = this.round(), pts = slide.points;
    const give = (pid, ok, delta) => { round.results[pid] = { ok, delta }; };
    const entries = Object.entries(round.answers);
    const lie = this.isLie(slide, round);
    round.results = {}; // start clean, so changing a ruling re-scores properly

    if (slide.type === "story" && round.buzz) {
      give(round.buzz, lie, lie ? pts : -pts); // caller: win or lose the full points
      for (const pid of Object.keys(round.joins ?? {}))
        give(pid, lie, (lie ? 1 : -1) * Math.round(pts / 2)); // joined in: win or lose half
    }

    if (slide.type === "vote")
      for (const [pid, v] of entries) { const ok = v === (lie ? "bs" : "truth"); give(pid, ok, ok ? pts : 0); }

    if (slide.type === "choice")
      for (const [pid, v] of entries) give(pid, v === slide.correct, v === slide.correct ? pts : 0);

    if (slide.type === "text") {
      const accepted = slide.accept.map(normalize);
      for (const [pid, v] of entries) { const ok = accepted.includes(normalize(v)); give(pid, ok, ok ? pts : 0); }
    }
    if (slide.type === "number") {
      const best = Math.min(...entries.map(([, v]) => Math.abs(v - slide.number)));
      for (const [pid, v] of entries) {
        const off = Math.abs(v - slide.number), ok = off === best;
        give(pid, ok, ok ? (off === 0 ? Math.round(pts * 1.5) : pts) : 0); // spot on earns 50% extra
      }
    }
    if (slide.type === "order")
      for (const [pid, v] of entries) { // partial credit for each item in the right spot
        const hits = v.filter((shown, spot) => round.shuffle[shown] === spot).length;
        give(pid, hits === v.length, Math.round((pts * hits) / v.length));
      }
    round.status = "revealed";
  }

  score(pid) {
    let total = this.game.players[pid].adjust;
    for (const round of Object.values(this.game.rounds)) total += round.results[pid]?.delta ?? 0;
    return total;
  }

  // ---------- what each screen gets to see ----------

  online(except /* a socket that is closing right now */) {
    const ids = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      const { pid } = ws.deserializeAttachment();
      if (ws !== except && ws.readyState === 1 && pid) ids.add(pid);
    }
    return ids;
  }

  // The answer written out in words
  answerText(slide, round) {
    switch (slide.type) {
      case "story": case "vote": return this.isLie(slide, round) ? "BS!" : "TRUE";
      case "choice": return slide.options[slide.correct] ?? "";
      case "text": return slide.accept[0] ?? "";
      case "number": return String(slide.number);
      case "order": return slide.items.join(" → ");
    }
    return "";
  }

  // One player's answer written out in words
  playerAnswerText(slide, round, v) {
    if (v === undefined) return "";
    if (slide.type === "vote") return v === "bs" ? "BS" : "Truth";
    if (slide.type === "choice") return slide.options[v] ?? "";
    if (slide.type === "order") return v.map((shown) => slide.items[round.shuffle[shown]]).join(" → ");
    return String(v);
  }

  sync(except /* a socket that is closing right now */) {
    this.write("game", this.game);
    const g = this.game, slide = this.slide(), round = this.round();
    const live = g.phase === "live" && slide && round;
    const online = this.online(except);
    const revealed = live && round.status === "revealed";

    const players = Object.entries(g.players)
      .map(([id, p]) => ({
        id, name: p.name, emoji: p.emoji, score: this.score(id), online: online.has(id),
        answered: !!live && (Object.hasOwn(round.answers, id) || round.buzz === id || !!round.joins?.[id]),
        result: revealed ? round.results[id] ?? null : null,
      }))
      .sort((a, b) => b.score - a.score);

    // Safe for everyone: no answers in here
    const common = {
      t: "state", title: this.title, phase: g.phase, emotes: g.emotes, step: this.step(),
      number: this.index() + 1, total: this.deck.length,
      msLeft: live && round.deadline && !revealed ? Math.max(0, round.deadline - Date.now()) : null,
      status: live ? round.status : null,
      buzz: live && round.buzz ? { id: round.buzz, name: g.players[round.buzz]?.name ?? "Someone", emoji: g.players[round.buzz]?.emoji ?? "🙂" } : null,
      race: this.raceView(),
      joins: live ? Object.keys(round.joins ?? {}) : [], // ids of everyone who backed up the call
      slide: live ? {
        id: slide.id, type: slide.type, title: slide.title, text: slide.text, photo: slide.photo, full: slide.full, points: slide.points,
        options: slide.options,
        items: slide.type === "order" ? round.shuffle.map((i) => slide.items[i]).filter((x) => x !== undefined) : undefined,
      } : null,
      reveal: revealed ? {
        answer: this.answerText(slide, round), text: slide.reveal, photo: slide.revealPhoto,
        lie: this.isLie(slide, round), correct: slide.correct, items: slide.items,
      } : null,
    };
    const answerList = () => live ? Object.entries(round.answers).map(([id, v]) => ({
      id, v, text: this.playerAnswerText(slide, round, v), result: round.results[id] ?? null,
    })) : [];

    const cover = this.cover();
    const tv = { ...common, cover: cover && { id: cover.id, type: "slide", title: cover.title, text: cover.text, photo: cover.photo, full: cover.full }, players, showScores: g.showScores, locked: g.locked, willReveal: this.needsReveal(), answers: revealed ? answerList() : [] };
    const following = g.phase === "lobby" ? this.deck[cover ? 1 : 0] : this.deck[this.index() + 1];
    const remote = {
      ...tv, answers: answerList(),
      secret: live ? { answer: this.answerText(slide, round), reveal: slide.reveal, notes: slide.notes, lie: this.isLie(slide, round) } : null,
      bankSize: this.bank.length, raceLength: RACE_LENGTH,
      upNext: following ? { title: following.title, type: following.type } : null,
      deck: this.deck.map((s) => ({ id: s.id, title: s.title, type: s.type, done: g.rounds[s.id]?.status === "revealed" })),
    };

    // Phones still on the join screen only learn which names are in use
    const taken = { t: "taken", names: players.filter((p) => p.online).map((p) => p.name.toLowerCase()) };
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const { role, pid } = ws.deserializeAttachment();
      if (role === "none") this.send(ws, taken);
      if (role === "tv") this.send(ws, tv);
      if (role === "remote") this.send(ws, remote);
      if (role === "player" && g.players[pid]) {
        const me = players.find((p) => p.id === pid);
        this.send(ws, {
          ...common,
          me: { ...me, rank: 1 + players.filter((p) => p.score > me.score).length, of: players.length },
          myAnswer: live ? round.answers[pid] ?? null : null,
          myRace: this.myRace(pid),
        });
      }
    }
  }

  send(ws, data) {
    try { ws.send(JSON.stringify(data)); } catch {} // phone vanished mid-send; it will reconnect
  }
}
