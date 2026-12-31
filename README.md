# Chinese Pictionary

A browser-based drawing and guessing relay for 2–8 players. Create a room, share its link or eight-character code, and start when everyone has joined. Everyone writes an opening sentence and passes it to the next player to draw. On later turns, players alternate between guessing from a drawing and drawing from a guess. The room advances once everyone submits. At the end, the room reveals each opening sentence and the drawings and guesses it became.

The browser remembers your name and your seat in each room using local storage. Reopen the same room link in the same browser to resume. The server saves submitted entries. Unsubmitted sentences, drawings, and guesses are held on the current page.

## Run locally

Use Node.js 22 or later.

```sh
npm ci
npm run dev:worker
```

In a second terminal, from the same directory:

```sh
npm start
```

Open http://localhost:8788. Use a separate browser profile or private window to join as a second player because tabs in the same profile share a room seat.

## Deploy to Cloudflare Pages

Cloudflare Pages serves `public/` and runs the room API in `functions/`. The API maps each room code to a SQLite-backed `Game` Durable Object. A separate Worker defines the class and its migration. The browser polls the same-origin API for room updates.

Sign in to Wrangler and deploy the Worker first. For a new Direct Upload project, create the Pages project once. Set the production branch to the branch you plan to deploy.

```sh
npx wrangler login
npm run deploy:worker
npx wrangler pages project create chinese-pictionary --production-branch master
npm run deploy:pages -- --branch master
```

For an existing Pages project, match the project name in `wrangler.toml` and deploy to its configured production branch. For a Git-connected project, keep the repository root as the Pages root and use `public` as the build output directory. The Pages config binds `GAMES` to the Worker named `chinese-pictionary-games`.

[Cloudflare Pages Durable Object bindings](https://developers.cloudflare.com/pages/functions/bindings/#durable-objects)
