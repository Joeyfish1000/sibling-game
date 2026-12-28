// Placeholder slides shown the first time you open the editor.
// Edit or delete them at /edit. You never need to touch this file.
export const STARTER = [
  { type: "slide", title: "My Year", text: "Some of this is true. Some of it is BS.\nHit the buzzer when you catch me lying." },
  { type: "story", title: "EXAMPLE: a true story", text: "Tell a real story here. The BS buzzer is live on every phone the whole time.", lie: false, reveal: "It really happened.", notes: "Only you see this, on the remote." },
  { type: "story", title: "EXAMPLE: a story with a lie", text: "Slip in a wrong year or a made-up detail and see who catches it.", lie: true, reveal: "Write what really happened here.", notes: "The lie is the year. Keep a straight face." },
  { type: "vote", title: "EXAMPLE: everybody votes Truth or BS", lie: true, reveal: "Explain it here.", seconds: 20 },
  { type: "choice", title: "EXAMPLE: multiple choice", options: ["Wrong answer", "Right answer", "Another wrong one", "A silly one"], correct: 1, seconds: 20 },
  { type: "text", title: "EXAMPLE: type the answer", accept: ["pizza", "a pizza"], reveal: "Spelling variations go in the accepted answers.", seconds: 30 },
  { type: "number", title: "EXAMPLE: closest number wins", number: 2026, reveal: "Good for years, prices and how many times.", seconds: 30 },
  { type: "order", title: "EXAMPLE: put these in order", items: ["Happened first", "Happened second", "Happened third"], seconds: 40 },
];
