// First draft of the year-in-review deck, exported from the PDF.
// Loaded into the game once (see loadDraft in game.js). After that, change slides at /edit, not here.
import p01 from "./draft/p01.webp";
import p02 from "./draft/p02.webp";
import p04 from "./draft/p04.webp";
import p05 from "./draft/p05.webp";
import p06 from "./draft/p06.webp";
import p07 from "./draft/p07.webp";
import p08 from "./draft/p08.webp";
import p09 from "./draft/p09.webp";
import p10 from "./draft/p10.webp";
import p11 from "./draft/p11.webp";
import p12 from "./draft/p12.webp";
import p13 from "./draft/p13.webp";

// type "slide" = just a picture. type "story" = the BS buzzer is live.
export const DRAFT = [
  { type: "slide", title: "Joseph Kaneski", image: p01 },
  { type: "slide", title: "Rules", image: p02 },
  { type: "slide", title: "Closing 2025", image: p04 },
  { type: "story", title: "October: Haunted House", image: p05 },
  { type: "story", title: "October: Unfamily Feud", image: p06 },
  { type: "slide", title: "Photos", image: p07 },
  { type: "story", title: "December: State Champion", image: p08 },
  { type: "slide", title: "Our Team (template)", image: p09 },
  { type: "slide", title: "Portfolio (template)", image: p10 },
  { type: "slide", title: "Our Performance (template)", image: p11 },
  { type: "slide", title: "What's Next (template)", image: p12 },
  { type: "slide", title: "Closing slide (template)", image: p13 },
];
