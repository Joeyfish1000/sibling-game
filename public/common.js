// Shared by every page: building HTML, the live connection, and the host login.

// Order matters: phones send the position number. Keep 8, or change EMOTE_COUNT in src/game.js
export const EMOTES = ["😂", "🤯", "💀", "🧢", "👏", "❤️", "😭", "🤥"];
// Names offered on the join screen. An "Other" button is added automatically.
export const NAMES = ["Cai", "Jess", "Kayla", "Hailey", "Riley", "Seth", "Lauren"];

// Emoji a player can pick as their icon. Add or remove any you like.
export const FACES = [
  "😎", "🤠", "🥳", "🤓", "😈", "🤡", "😴", "🥶", "🤑", "😇", "🤪", "🫠", "😤",
  "🥸", "🤖", "👽", "👾", "👻", "💀", "🎃", "👑", "🥷", "🧙", "🧛", "🧟", "🧜",
  "🧚", "🦸", "🐶", "🐱", "🐭", "🐹", "🐰", "🦊", "🐻", "🐼", "🐨", "🐯", "🦁",
  "🐮", "🐷", "🐸", "🐵", "🐔", "🐧", "🦆", "🦉", "🦇", "🐺", "🐴", "🦄", "🐝",
  "🦋", "🐌", "🐞", "🐢", "🐍", "🦖", "🦕", "🐙", "🦑", "🦀", "🐡", "🐬", "🐳",
  "🦈", "🐊", "🦥", "🦦", "🦔", "🍕", "🍔", "🌮", "🍟", "🌭", "🍩", "🍪", "🍦",
  "🍉", "🍓", "🍌", "🥑", "🌶", "🥨", "🧋", "⚽", "🏀", "🏈", "🎮", "🎸", "🎧",
  "🎨", "🚀", "🛸", "🚗", "🔥", "⚡", "🌈", "🌙", "🌻", "🌵", "💎", "💩", "🧠",
];
export const LETTERS = "ABCDEF";
export const TYPE_NAMES = {
  slide: "Plain slide", story: "Story + BS buzzer", vote: "Truth or BS vote", choice: "Multiple choice",
  text: "Type the answer", number: "Closest number", order: "Put in order",
};

// Builds an element. Text is always inserted as plain text, never as HTML.
export function h(
  tag,         // e.g. "div" or "button.btn.ghost" (dots add classes)
  props = {},  // attributes; onclick-style functions become event listeners
  ...children  // text, elements, arrays, or null to skip
) {
  const [name, ...classes] = tag.split(".");
  const el = document.createElement(name);
  if (classes.length) el.className = classes.join(" ");
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className += " " + v;
    else if (k === "value" || k === "checked") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const store = {
  get: (key) => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key, value) => { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch {} },
};

// Live connection that reconnects by itself
export function connect(
  hello,     // function returning the first message to send, e.g. { role: "tv", token }
  onMessage  // called with each message from the game
) {
  let ws, delay = 500, lastHeard = Date.now();
  const banner = h("div.offline", { hidden: true, role: "status" }, "Reconnecting…");
  document.body.append(banner);

  const open = () => {
    ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    ws.onopen = () => {
      delay = 500; lastHeard = Date.now(); banner.hidden = true;
      ws.send(JSON.stringify({ t: "hello", ...hello() }));
    };
    ws.onmessage = (e) => { lastHeard = Date.now(); if (e.data !== "pong") onMessage(JSON.parse(e.data)); };
    ws.onclose = () => { banner.hidden = false; setTimeout(open, delay); delay = Math.min(delay * 1.7, 5000); };
  };
  open();
  setInterval(() => {
    if (ws.readyState !== 1) return;
    if (Date.now() - lastHeard > 45_000) ws.close(); // dead wifi: start over
    else ws.send("ping");
  }, 15_000);
  // Phones pause sockets when locked, so check right away on return
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && ws.readyState === 1) ws.send("ping");
  });
  return (message /* { t: "type", ... } */) => ws.readyState === 1 && ws.send(JSON.stringify(message));
}

// Shows the PIN screen if needed, then calls start(token)
export function withLogin(start) {
  const token = store.get("hostToken");
  if (token) return start(token);
  const error = h("p.error", { role: "alert" });
  const pin = h("input.field", { type: "password", autocomplete: "current-password", placeholder: "Host PIN", "aria-label": "Host PIN" });
  const submit = async (e) => {
    e.preventDefault();
    error.textContent = "";
    try {
      const res = await fetch("/api/login", { method: "POST", body: JSON.stringify({ pin: pin.value }) });
      const data = await res.json();
      if (!res.ok) { error.textContent = data.error; return; }
      store.set("hostToken", data.token);
      start(data.token);
    } catch { error.textContent = "Couldn't reach the game. Check your connection."; }
  };
  document.getElementById("app").replaceChildren(
    h("form.login", { onsubmit: submit }, h("h1", {}, "Host login"), pin, h("button.btn", {}, "Log in"), error));
  pin.focus();
}
export function logout() { store.set("hostToken", null); location.reload(); }

export const nav = (current /* "edit" or "remote" */, ...extra) =>
  h("nav.nav", {},
    h("a", { href: "/edit", "aria-current": current === "edit" ? "page" : null }, "Slides"),
    h("a", { href: "/remote", "aria-current": current === "remote" ? "page" : null }, "Remote"),
    h("a", { href: "/host", target: "_blank" }, "TV ↗"), extra);

// Countdown bar. Returns null when the slide has no timer.
export function clock(
  tag,       // element to build, e.g. "div.clock"
  msLeft,    // time remaining when this state arrived
  onDone     // optional: called once at zero
) {
  if (msLeft === null || msLeft === undefined) return null;
  const bar = h("i");
  bar.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: Math.max(1, msLeft), fill: "forwards" });
  const el = h(tag, {}, bar);
  if (onDone) setTimeout(() => el.isConnected && onDone(), msLeft);
  return el;
}

// Keeps the screen from going to sleep mid-game (ignored where unsupported)
export function stayAwake() {
  const ask = () => { if (!document.hidden) navigator.wakeLock?.request("screen").catch(() => {}); };
  ask();
  document.addEventListener("visibilitychange", ask);
}

// Counts down in whole seconds: calls tick(3), tick(2), tick(1), then tick(0)
export function countdown(
  ms,    // time left
  tick,  // called with each number
  el     // stops by itself once this element leaves the page
) {
  const end = Date.now() + ms;
  let shown = null;
  const timer = setInterval(() => {
    if (shown !== null && !el.isConnected) return clearInterval(timer);
    const n = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    if (n !== shown && n <= 3) { shown = n; tick(n); }
    if (n === 0) clearInterval(timer);
  }, 50);
}
