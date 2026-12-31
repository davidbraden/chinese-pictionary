import { DurableObject } from "cloudflare:workers";
import { handleGame } from "./game.js";

export class Game extends DurableObject {
  fetch(request) {
    return handleGame(this.ctx.storage, request);
  }
}

export default {
  fetch() {
    return new Response("Not found", { status: 404 });
  },
};
