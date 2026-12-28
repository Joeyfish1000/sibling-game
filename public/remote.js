// Your private remote. Shows answers and notes, so keep it on your own phone.
import { h, connect, withLogin, logout, nav, stayAwake, TYPE_NAMES } from "./common.js";

const app = document.getElementById("app");
let send;
let jumpOpen = false; // keeps the "jump to" list open across updates

function draw(s) {
  const answersById = Object.fromEntries(s.answers.map((a) => [a.id, a]));
  const canMark = s.status === "revealed" && s.slide?.type === "text";

  app.replaceChildren(nav("remote"),
    h("section.panel", {},
      s.phase === "lobby" ? [h("h2", {}, "Lobby"), h("p", {}, "Press Start when everyone has joined.")] :
      s.phase === "end" ? [h("h2", {}, "Game over"), h("p", {}, "Final scores are on the TV.")] : [
        h("p.soft", {}, `${s.number} of ${s.total} · ${TYPE_NAMES[s.slide.type]}`),
        h("h2", {}, s.slide.title || "Picture slide"),
        s.secret.answer ? h("p.secret", {}, h("strong", {}, `Answer: ${s.secret.answer}`), s.secret.reveal ? `\n${s.secret.reveal}` : "") : null,
        s.secret.notes ? h("p.secret", {}, s.secret.notes) : null,
        s.buzz ? h("p", {}, h("strong", {}, `${s.buzz.name} called BS`)) : null,
      ],
      s.upNext && s.phase !== "end" ? h("p.soft", {}, `Up next: ${s.upNext.title || TYPE_NAMES[s.upNext.type]}`) : null),

    h("div.tools", {},
      h("button.btn.ghost", { onclick: () => send({ t: "scores" }) }, s.showScores ? "Hide scores" : "Show scores"),
      s.phase === "live" ? h("button.btn.ghost", { onclick: () => send({ t: "redo" }) }, "Redo this one") : null,
      h("button.btn.ghost", { onclick: () => send({ t: "emotes" }) }, s.emotes ? "Emotes: on" : "Emotes: off"),
      h("button.btn.ghost", { onclick: () => send({ t: "lock" }) }, s.locked ? "Joining: locked" : "Joining: open"),
      h("button.btn.ghost", { onclick: () => confirm("Go back to the lobby and clear all points?") && send({ t: "restart" }) }, "Restart game")),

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

    h("div.steps", {},
      h("button.btn.ghost", { "aria-label": "Back", onclick: () => send({ t: "prev", step: s.step }) }, "◀"),
      h("button.btn", { disabled: s.phase === "end", onclick: () => send({ t: "next", step: s.step }) },
        s.phase === "lobby" ? "Start" : s.phase === "end" ? "Done" : s.willReveal ? "Reveal" : "Next ▶")));
}

withLogin((token) => {
  stayAwake();
  send = connect(() => ({ role: "remote", token }), (m) => {
    if (m.t === "denied") logout();
    if (m.t === "state") draw(m);
  });
});
