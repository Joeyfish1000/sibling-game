// The slide editor. Saves by itself about a second after you stop typing.
import { h, withLogin, logout, nav, TYPE_NAMES, LETTERS } from "./common.js";

const app = document.getElementById("app");
let token, deck = [], title = "", openId = null;
let rev = null; // which saved version this tab started from

// ---------- saving ----------
const status = h("span.state", { role: "status" }, "Saved");
let timer, dirty = false, saving = false;
function changed() {
  dirty = true;
  status.className = "state"; status.textContent = "Saving…";
  clearTimeout(timer); timer = setTimeout(save, 800);
}
async function save() {
  if (saving) return; // the save in progress will go again if needed
  saving = true; dirty = false;
  try {
    const res = await api("/api/deck", { method: "PUT", body: JSON.stringify({ title, deck, rev }) });
    if (res.status === 409) { // someone saved from another tab or an update added slides
      status.className = "state bad"; status.textContent = "Slides changed elsewhere. Refresh this page.";
      saving = true; dirty = false; return; // stop saving from this tab
    }
    if (!res.ok) throw new Error();
    ({ rev } = await res.json());
    if (!dirty) status.textContent = "Saved";
  } catch {
    dirty = true;
    status.className = "state bad"; status.textContent = "Not saved, retrying…";
    clearTimeout(timer); timer = setTimeout(save, 3000);
  }
  saving = false;
  if (dirty && status.className === "state") save();
}
addEventListener("beforeunload", (e) => { if (dirty || saving) e.preventDefault(); });

async function api(path, options = {}) {
  const res = await fetch(path, { ...options, headers: { ...options.headers, "x-token": token } });
  if (res.status === 401) logout();
  return res;
}

// Shrinks a photo before upload so phones and the TV load it fast
async function upload(file) {
  let picture;
  try { picture = await createImageBitmap(file); } catch { throw new Error(`${file.name}: this browser can't open that. Save it as a JPG first.`); }
  let blob;
  for (const [maxSide, quality] of [[1920, 0.85], [1600, 0.75], [1200, 0.65]]) { // tries smaller until it fits
    const scale = Math.min(1, maxSide / Math.max(picture.width, picture.height));
    const canvas = h("canvas", { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#fff"; pen.fillRect(0, 0, canvas.width, canvas.height); // JPG has no transparency
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (blob.size < 1_800_000) break;
  }
  const res = await api("/api/image", { method: "POST", body: blob, headers: { "content-type": "image/jpeg" } });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data.id;
}

// ---------- adding slides ----------
const HELP = {
  story: "They can call BS any time", vote: "Everyone picks one", choice: "2 to 6 options", text: "You list what counts",
  number: "Good for years", order: "Build a timeline", slide: "Words or a photo",
};
const blank = (type) => ({
  id: crypto.randomUUID(), type, title: "", text: "", photo: "", full: false, reveal: "", revealPhoto: "", notes: "", points: type === "story" ? 50 : 100, penalty: type === "story" ? 50 : 0, joinIn: true,
  seconds: { choice: 20, vote: 20, text: 30, number: 30, order: 45 }[type] ?? 0,
  ...(type === "story" || type === "vote" ? { lie: false } : {}),
  ...(type === "choice" ? { options: ["", "", "", ""], correct: 0 } : {}),
  ...(type === "text" ? { accept: [] } : {}), ...(type === "number" ? { number: 0 } : {}),
  ...(type === "order" ? { items: ["", "", ""] } : {}),
});
function insert(slides) { // goes after the open slide, or at the end
  const at = deck.findIndex((s) => s.id === openId);
  deck.splice(at < 0 ? deck.length : at + 1, 0, ...slides);
  openId = slides.at(-1).id;
  changed(); draw(true);
}

// Switches a slide to another kind of question, keeping its picture, title and notes
function changeType(s, type) {
  const fresh = blank(type);
  for (const [key, value] of Object.entries(fresh)) if (s[key] === undefined) s[key] = value;
  if (type === "choice" && s.options.length < 2) s.options = fresh.options;
  if (type === "order" && s.items.length < 2) s.items = fresh.items;
  Object.assign(s, { type, points: fresh.points, penalty: fresh.penalty, seconds: fresh.seconds });
  changed(); draw();
}

// Turns pasted lines into questions. See the examples in the box.
export function parseQuick(text) {
  const slides = [], bad = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const vote = line.match(/^(true|truth|bs)\s*:\s*(.+)$/i);
    if (vote) {
      const [statement, reveal = ""] = vote[2].split("|").map((p) => p.trim());
      slides.push({ ...blank("vote"), title: statement, reveal, lie: vote[1].toLowerCase() === "bs" });
      continue;
    }
    const [question, ...answers] = line.split("|").map((p) => p.trim()).filter(Boolean);
    if (!answers.length || answers.length > 6) { bad.push(line); continue; }
    if (answers.length === 1) {
      const plain = answers[0].replace(/^\*/, ""), n = Number(plain.replace(/[$,]/g, ""));
      slides.push(Number.isFinite(n) ? { ...blank("number"), title: question, number: n }
        : { ...blank("text"), title: question, accept: plain.split("/").map((a) => a.trim()).filter(Boolean) });
      continue;
    }
    const correct = answers.findIndex((a) => a.startsWith("*"));
    if (correct < 0) { bad.push(line); continue; }
    slides.push({ ...blank("choice"), title: question, options: answers.map((a) => a.replace(/^\*\s*/, "")), correct });
  }
  return { slides, bad };
}

function quickAdd() {
  const note = h("p.soft", { role: "status" });
  const box = h("textarea.field", { rows: 6, "aria-label": "Questions, one per line", placeholder:
    "What did I name my car? | *Betsy | Rhonda | Steve\nWhat city did I visit? | Boston\nHow many jobs did I have? | 2\nBS: I met a celebrity | It was a cardboard cutout\nTRUE: I got locked out twice" });
  return h("details.panel", {}, h("summary", {}, h("strong", {}, "Paste a bunch of questions")),
    h("p.soft", {}, "One per line. Put * before the right choice. One answer makes it type-in, or closest number if it's a number. Start with TRUE: or BS: for a vote."),
    box, h("button.btn", { onclick: () => {
      const { slides, bad } = parseQuick(box.value);
      box.value = bad.join("\n"); // leaves only the lines that need fixing
      if (slides.length) insert(slides);
      note.textContent = `Added ${slides.length}.${bad.length ? ` ${bad.length} left in the box: mark the right choice with *.` : ""}`;
    } }, "Add them"), note);
}

// Questions for the join screen and speed rounds, one per line
function questionBank() {
  const note = h("p.soft", { role: "status" }, "");
  const box = h("textarea.field", { rows: 14, "aria-label": "Questions about you, one per line", oninput: () => { note.textContent = "Not saved yet."; } });
  const toLine = (b) => (b.speedOnly ? "! " : "") + [b.q, ...b.options.map((o, i) => (i === b.correct ? "*" : "") + o)].join(" | ");
  let loaded = false;
  const load = async () => {
    if (loaded) return;
    note.textContent = "Loading…";
    try {
      const { bank } = await (await api("/api/bank")).json();
      box.value = bank.map(toLine).join("\n"); loaded = true;
      note.textContent = `${bank.length} questions.`;
    } catch { note.textContent = "Couldn't load them. Close this and open it again."; }
  };
  const saveBank = async () => {
    if (!loaded) return;
    const bank = [], bad = [];
    box.value.split("\n").map((l) => l.trim()).filter(Boolean).forEach((line) => {
      const speedOnly = line.startsWith("!");
      const [q, ...options] = line.replace(/^!\s*/, "").split("|").map((p) => p.trim()).filter(Boolean);
      const correct = options.findIndex((o) => o.startsWith("*"));
      if (options.length < 2 || options.length > 6 || correct < 0) bad.push(q || line);
      else bank.push({ q, options: options.map((o) => o.replace(/^\*\s*/, "")), correct, speedOnly });
    });
    if (bad.length) { note.textContent = `Not saved. Fix this one: "${bad[0]}". It needs 2 to 6 answers, with * before the right one.`; return; }
    try {
      const res = await api("/api/bank", { method: "PUT", body: JSON.stringify({ bank }) });
      if (!res.ok) throw new Error();
      note.textContent = `Saved ${bank.length} questions.`;
    } catch { note.textContent = "Couldn't save. Try again."; }
  };
  return h("details.panel.bank", { ontoggle: (e) => { if (e.target.open) load(); } }, h("summary", {}, h("strong", {}, "Questions about Joey")),
    h("p.soft", {}, "Used for the join question and speed rounds. One per line, with * before the right answer. Start a line with ! to keep it out of the join question."),
    box, h("button.btn", { onclick: saveBank }, "Save questions"), note);
}

function powerpoint() {
  const note = h("p.soft", { role: "status" });
  return h("details.panel", {}, h("summary", {}, h("strong", {}, "Bring in PowerPoint slides")),
    h("p.soft", {}, "In PowerPoint: File, Export, Change File Type, JPEG, then All Slides. Choose all those pictures here and each becomes a full-screen slide. Animations won't carry over."),
    h("input", { type: "file", accept: "image/*", multiple: true, "aria-label": "PowerPoint slide pictures", onchange: async (e) => {
      // "Slide2" should come before "Slide10"
      const files = [...e.target.files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      const added = [], problems = [];
      for (const [i, file] of files.entries()) {
        note.textContent = `Uploading ${i + 1} of ${files.length}…`;
        try { added.push({ ...blank("slide"), photo: await upload(file), full: true, title: `Picture: ${file.name.replace(/\.\w+$/, "")}` }); }
        catch (err) { problems.push(err.message || `${file.name} failed`); }
      }
      if (added.length) insert(added);
      e.target.value = "";
      note.textContent = `Added ${added.length}. ${problems.join(" ")}`;
    } }), note);
}

// ---------- the form for one slide ----------
const input = (
  s,             // slide being edited
  key,           // which field, e.g. "title"
  label,         // text above the box
  { big = false, help = "", type = "text", after = null } = {} // big = multi-line; after = runs on each change
) => h("label", {}, label, h(big ? "textarea.field" : "input.field", {
  value: s[key] ?? "", ...(big ? { rows: 3 } : { type, step: type === "number" ? "any" : null }),
  oninput: (e) => { s[key] = type === "number" ? Number(e.target.value) : e.target.value; after?.(); changed(); },
}), help ? h("span.help", {}, help) : null);

function photoField(s, key, label) {
  const holder = h("fieldset");
  const redraw = (message = "") => holder.replaceChildren(h("legend", {}, label),
    s[key] ? h("img.thumb", { src: `/img/${s[key]}`, alt: "" }) : "",
    h("input", { type: "file", accept: "image/*", "aria-label": label, onchange: async (e) => {
      const file = e.target.files[0]; if (!file) return;
      redraw("Uploading…");
      try { s[key] = await upload(file); changed(); redraw(); } catch (err) { redraw(err.message || "Upload failed. Try again."); }
    } }),
    s[key] ? h("button.mini.danger", { onclick: () => { s[key] = ""; changed(); redraw(); } }, "Remove photo") : "",
    message ? h("span.help", { role: "status" }, message) : "");
  redraw();
  return holder;
}

function truthField(s) {
  const seg = h("div.seg");
  const redraw = () => seg.replaceChildren(...[[false, "It's true"], [true, "It's BS"]].map(([v, text]) =>
    h("button.mini", { class: s.lie === v ? "on" : "", "aria-pressed": String(s.lie === v), onclick: () => { s.lie = v; changed(); redraw(); } }, text)));
  redraw();
  return h("fieldset", {}, h("legend", {}, "Is this true?"), seg);
}

function listField(
  s,       // slide being edited
  key,     // "options" or "items"
  label,   // heading
  max,     // most lines allowed
  radio    // true = show the "right answer" dots
) {
  const holder = h("fieldset");
  const redraw = () => holder.replaceChildren(h("legend", {}, label), ...s[key].map((value, i) => h("div.line", {},
    radio ? h("input", { type: "radio", name: `right-${s.id}`, checked: s.correct === i, "aria-label": `Option ${LETTERS[i]} is right`, onchange: () => { s.correct = i; changed(); } }) : h("span", {}, `${i + 1}.`),
    h("input.field", { value, "aria-label": `${label} ${i + 1}`, oninput: (e) => { s[key][i] = e.target.value; changed(); } }),
    s[key].length > 2 ? h("button.mini", { "aria-label": `Remove line ${i + 1}`, onclick: () => {
      s[key].splice(i, 1);
      if (radio && s.correct >= i && s.correct > 0) s.correct -= s.correct === i ? s.correct : 1;
      changed(); redraw();
    } }, "✕") : null)),
    s[key].length < max ? h("button.mini", { onclick: () => { s[key].push(""); changed(); redraw(); } }, "+ Add line") : "");
  redraw();
  if (!radio) return holder;
  return h("div", {}, holder, h("label.line", {}, h("input", { type: "radio", name: `right-${s.id}`, checked: s.correct === -1, onchange: () => { s.correct = -1; changed(); } }), "I'll pick the right one live, on the remote"));
}

// A row of buttons for a yes/no setting
function toggle(s, key, label, on, off) {
  const seg = h("div.seg");
  const redraw = () => seg.replaceChildren(...[[false, off], [true, on]].map(([v, text]) =>
    h("button.mini", { class: !!s[key] === v ? "on" : "", "aria-pressed": String(!!s[key] === v), onclick: () => { s[key] = v; changed(); redraw(); } }, text)));
  redraw();
  return h("fieldset", {}, h("legend", {}, label), seg);
}

function form(s, refreshTitle) {
  const asks = s.type !== "slide";
  return h("div.form", {},
    h("label", {}, "What happens on this slide?", h("select.field.kind", { onchange: (e) => changeType(s, e.target.value) },
      Object.keys(HELP).map((type) => h("option", { value: type, selected: s.type === type }, `${TYPE_NAMES[type]}: ${HELP[type].toLowerCase()}`)))),
    input(s, "title", s.type === "vote" ? "Statement" : s.type === "slide" || s.type === "story" ? "Title" : "Question", { after: refreshTitle }),
    input(s, "text", "Extra text on the slide", { big: true, help: "Only shows on the TV when the photo isn't filling the screen." }),
    s.type === "story" || s.type === "vote" ? truthField(s) : null,
    s.type === "choice" ? listField(s, "options", "Options (mark the right one)", 6, true) : null,
    s.type === "order" ? listField(s, "items", "Items, in the correct order", 8, false) : null,
    s.type === "text" ? h("label", {}, "Accepted answers", h("textarea.field", { rows: 3, value: s.accept.join("\n"), oninput: (e) => { s.accept = e.target.value.split("\n").filter((a) => a.trim()); changed(); } }),
      h("span.help", {}, "One per line. The first is shown on the TV. Capitals and punctuation don't matter.")) : null,
    s.type === "number" ? input(s, "number", "Correct number", { type: "number" }) : null,
    photoField(s, "photo", "Photo"),
    s.photo ? toggle(s, "full", "How the photo shows", "Fills the screen", "Beside the text") : null,
    s.photo && s.full && asks ? h("span.help", {}, "The TV shows only the picture until the reveal. Phones show the question and the answers.") : null,
    asks ? input(s, "reveal", "Shown at the reveal", { big: true, help: "What really happened, or the story behind it." }) : null,
    asks ? photoField(s, "revealPhoto", "Proof photo, shown at the reveal") : null,
    asks ? h("div.pair", {},
      input(s, "points", "Points for right", { type: "number" }),
      input(s, "penalty", "Points lost for wrong", { type: "number", help: "0 for no penalty" }),
      s.type !== "story" ? input(s, "seconds", "Timer in seconds", { type: "number", help: "0 for no timer" }) : null) : null,
    s.type === "story" ? toggle(s, "joinIn", "When someone calls BS, others can", "Join in for half", "Only watch") : null,
    input(s, "notes", "Private notes", { big: true, help: "Only shows on your remote." }),
    h("button.mini.again", { onclick: () => {
      const { photo, full } = s;
      openId = s.id; insert([{ ...blank("choice"), photo, full }]); // same picture, new question right after
    } }, s.photo ? "+ Ask another question on this picture" : "+ Add a question after this"));
}

// ---------- the page ----------
function draw(scroll = false /* true = scroll to the open slide */) {
  const move = (i, by) => { const [s] = deck.splice(i, 1); deck.splice(i + by, 0, s); changed(); draw(); };
  list.replaceChildren(...deck.map((s, i) => {
    const name = h("span", {}, s.title || "Untitled");
    const isOpen = s.id === openId;
    return h("article.item", { id: `s-${s.id}` }, h("header", {},
      h("button.open", { "aria-expanded": String(isOpen), onclick: () => { openId = isOpen ? null : s.id; draw(); } }, `${i + 1}. `, name, h("small", {}, TYPE_NAMES[s.type])),
      h("button.mini", { disabled: i === 0, "aria-label": "Move up", onclick: () => move(i, -1) }, "↑"),
      h("button.mini", { disabled: i === deck.length - 1, "aria-label": "Move down", onclick: () => move(i, 1) }, "↓"),
      h("button.mini.danger", { "aria-label": "Delete", onclick: () => { if (confirm(`Delete "${s.title || "Untitled"}"?`)) { deck.splice(i, 1); changed(); draw(); } } }, "✕")),
      isOpen ? form(s, () => { name.textContent = s.title || "Untitled"; }) : null);
  }));
  if (scroll) document.getElementById(`s-${openId}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
}
const list = h("div");

withLogin(async (t) => {
  token = t;
  app.replaceChildren(h("p", {}, "Loading…"));
  try { ({ deck, title, rev } = await (await api("/api/deck")).json()); }
  catch { app.replaceChildren(h("p.error", {}, "Couldn't load your slides. Refresh to try again.")); return; }
  app.replaceChildren(nav("edit", status),
    h("section.panel", {}, h("label", {}, h("strong", {}, "Game title"), h("input.field", { value: title, maxlength: 60, oninput: (e) => { title = e.target.value; changed(); } }))),
    list,
    h("section.panel", {}, h("h2", {}, "Add a slide"), h("p.soft", {}, "Goes after the slide you have open, or at the end."),
      h("div.adders", {}, Object.keys(HELP).map((type) => h("button", { onclick: () => insert([blank(type)]) }, TYPE_NAMES[type], h("small", {}, HELP[type]))))),
    questionBank(), quickAdd(), powerpoint());
  draw();
});
