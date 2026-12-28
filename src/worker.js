// Entry point. Web pages come straight from /public; anything live
// (sockets, saving slides, photos) is passed to the single GameRoom.
import { GameRoom } from "./game.js";
export { GameRoom };

export default {
  async fetch(
    request, // the incoming browser request
    env      // bindings from wrangler.jsonc: GAME, ASSETS, and the HOST_PIN secret
  ) {
    const { pathname } = new URL(request.url);
    if (pathname === "/ws" || pathname.startsWith("/api/") || pathname.startsWith("/img/")) {
      const id = env.GAME.idFromName("family"); // one fixed room, so everyone lands together
      return env.GAME.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
