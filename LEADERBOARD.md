# Glow Trail leaderboard preview

From the Glow Trail checkout, run `docker compose up --build -d --wait app`.
Open [Glow Trail](http://localhost:4187/) or use this computer's Wi-Fi address on port 4187. New games start on the leaderboard by default. Enter a public name once when a ranked board is available. Turn off **Always play leaderboard games first** in **Settings** to start in Standard. The trophy still opens **Game modes** for a one-off choice.

## What runs locally

- The app and Worker pin the same [Queens leaderboard package](https://github.com/chrisawad/Queens/tree/82aec5c8240d3872f0d31de8b3ae8fd65a8d23a9/src/leaderboard) by full Git SHA and subdirectory. Both Docker targets build without a sibling checkout. No Queens service is required.
- The web app uses `VITE_LEADERBOARD_API=/api/leaderboard` in Compose. nginx forwards these requests to the internal Glow Trail Worker. With this variable unset, a standalone build keeps the existing single-player flow.
- The Worker runs with `cf dev`. It applies the local D1 migrations to the project's own `scores` volume. Keep that volume to retain the preview's scores. The database ID in the Dockerfile belongs to the local simulator only.
- The four starter boards are Firefly Run, two generated puzzles and Violet Vale. Finish First Light or Clover Bend in Standard to try promoting a new board. Only an eligible first solve by the board's original publisher can add an opening time.
- Glow Trail's Worker validates the submitted string puzzle ID and the complete 49-cell path with the game engine. It records ranked time from the server's start and finish timestamps. Opening times come from the player's browser. Path validation cannot establish that a human played unaided.

## Saves and links

The browser keeps Standard trails and personal bests in the existing puzzle book. Ranked attempts use a separate `glow-trail.leaderboard.attempt` record. A pending queue request has a stable identifier so a retry can recover the original clock.

The public name, identity and saves are specific to the browser profile and origin. Use the Wi-Fi URL on both devices for challenge links that friends can open. A challenge shows that board's standings. The toolbar Share control still shares the playable puzzle. Use localhost for service worker and offline testing on the host. An ordinary HTTP Wi-Fi address lacks the secure context needed for a service worker.

## Tests

Use a separate Compose project for tests that add real local scores. In PowerShell on the Windows host, run

```powershell
pnpm.cmd install --frozen-lockfile
$env:CHROMIUM_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$env:GLOW_TRAIL_PORT = '4197'
docker compose -p glow-trail-check up --build -d --wait app
node --experimental-strip-types --test tests/leaderboard.preview.mjs
docker compose -p glow-trail-check down
Remove-Item Env:GLOW_TRAIL_PORT
```

The Worker image runs its type check, isolated SQLite tests and build. The browser suite exercises real Docker HTTP requests, including losing responses after the Worker has already recorded a start or a finish.

For the existing single-player and PWA test suite, use `docker compose --profile test run --build --rm browser-test`. The host equivalent is a build with `VITE_BASE_PATH=/Glow-Trail/` and no leaderboard URL, followed by `pnpm test` with `CHROMIUM_PATH` set.

## Dependency and release notes

To update the shared package, change the GitHub commit in both manifests and update both lockfiles. The package exports TypeScript source. Vite bundles it directly, and the Node tests use `scripts/leaderboard-types.mjs` to load just that dependency.

Production uses the `glow-trail-leaderboard` Worker and the `glow-trail-scores` D1 database. Docker keeps its own local scores. For a Worker release, run the project’s cf CLI in `leaderboard/` with `GLOW_TRAIL_D1_ID` set to the production database UUID and `GLOW_TRAIL_GAME_ORIGINS` set to `https://chrisawad.github.io,https://glowtrail.chrisawad.com`. Check the target database and any pending migrations before applying them. Check both bindings with `cf deploy --dry-run --no-provision` before `cf deploy --no-provision`.

The Pages workflow tests the offline build, then rebuilds with the public Worker URL from the GitHub repository variable `GLOW_TRAIL_LEADERBOARD_API`. The final browser check uses the real Pages artifact and a simulated standings response. It verifies the public challenge link without submitting a score. A Pages push does not deploy the Worker.
