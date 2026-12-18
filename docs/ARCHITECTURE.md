# Chalkline Rails — Architecture

## Product goals
- Play a full crayon-rails game on a phone, in the browser, installable (PWA), fully offline.
- Hot-seat for 2–6 humans, any mix with AI opponents.
- Asynchronous "play by link" with friends on other phones: the game travels inside a link.
- All data stays on the device (IndexedDB). No server, no accounts, no analytics.

## Stack — zero third-party dependencies (hard rule)
- **Runtime: no dependencies at all.** Plain TypeScript + DOM APIs; no React/UI framework.
- **Dev: only `typescript`.** No bundler: `tsc` emits ES modules to `dist/`, browsers load them natively.
- Tests: Node's built-in runner (`node --test`, runs `.ts` directly via type stripping) +
  `node:assert/strict`. Types for those come from `src/types/node-shims.d.ts` (no @types/node).
- Persistence: raw IndexedDB API (small promise wrapper in `src/storage`).
- PWA: hand-written `public/manifest.webmanifest` + `src/sw.ts` (compiled with `tsconfig.sw.json`;
  `scripts/build.ts` injects the precache list and version hash).
- Map rendered on a single `<canvas>`; UI chrome is plain DOM built by small TS view functions.

### Code conventions (required by the toolchain)
- Relative imports use the `.ts` extension: `import { x } from './map.ts'` (tsc rewrites to `.js`).
- `erasableSyntaxOnly`: no `enum`, no `namespace`, no constructor parameter properties.
- Type-only imports use `import type`.
- Generator/dev scripts are `.ts` run by `node file.ts`.
- Commands: `npm test`, `npm run typecheck`, `npm run build`, `npm run dev` (http://localhost:5173).

## Layers (dependency direction: ui → ai → engine ← content)
```
src/
  engine/    pure, deterministic rules. No DOM, no React, no Date.now/Math.random.
    types.ts       the contract (read this first)
    rng.ts         mulberry32 seeded RNG operating on state.rng
    clone.ts       fast GameState copy used by the reducer (log capped at LOG_LIMIT=200 entries)
    map.ts         lattice geometry, neighbours, edge keys, terrain lookup, coastal set
    build.ts       build cost + legality, ferries, capital-exit + city-limit rules
    move.ts        movement, fees, ferries, reachable(), findPath()
    cards.ts       deck, drawing, events resolution
    index.ts       createGame, applyAction, public helpers
    *.test.ts
  content/   original game data (content packs, goods, contracts, events, config)
    registry.ts    contentPacks, defaultContentId ('south-america'), getContent(id), contentPackList
    south-america/ default pack (generated map + contracts, goods, events, atlas); see CONTENT.md
    config.ts      RulesConfig
    map.ts         MapDef for Meridia
    goods.ts       GoodDef[]
    contracts.ts   generated deterministically from map distances + good scarcity
    events.ts      EventCard[]
    index.ts       exports `meridia: GameContent`
  ai/        heuristic bot; runs in a Web Worker
    planner.ts     choose target demands (profit / estimated turns), plan build + move
    bot.ts         `chooseActions(content, state, player): Action[]` for a whole turn
    worker.ts      Web Worker wrapper
  link/      play by link (pure, no DOM; runs under node --test)
    codec.ts       payload encode/decode, compact action strings, replay, state hash, log merging
    session.ts     LinkInfo (stored with the save), which seats this phone plays, AI "baton"
  storage/   IndexedDB: saved games list, autosave after every action, settings
  ui/        DOM screens (plain TS) and the canvas map renderer
    screens/       Home, NewGame, Game, HandOff (hot-seat privacy), GameOver, Rules
    map/           MapCanvas (pan/pinch-zoom, hit-testing), draw layers
    panels/        Hand (contracts), Train/Loads, Build controls, Log
```

## Key decisions
1. **Reducer + action log.** `applyAction(content, state, action)` returns a new state or an error.
   The UI validates by calling the engine; it never duplicates rule logic. Saves store the
   full state (small: tens of KB) after every action, so killing the browser tab never loses a game.
2. **Determinism.** Seeded RNG in state → bug reports are reproducible from (seed, actions).
3. **Content as data.** Map is ASCII grids + lists; every rule number lives in `RulesConfig`.
   Tests use a tiny fixture map, not Meridia, so content can change without breaking tests.
4. **Hot-seat privacy.** Between human turns a "Pass to <name>" screen hides contracts.
   Contracts are hidden information; everything else is public.
5. **AI off the main thread.** The bot runs in a Worker and returns a list of actions, which
   the UI replays with short animations. The AI uses only the public engine helpers + its own hand.
6. **Mobile UX.** Portrait-first. One-thumb bottom sheet for contracts/train/actions; map takes
   the rest. Build mode: tap a start milepost, then tap a destination; the engine's cheapest
   build path is previewed with its cost; confirm to commit. Route "Draw" (setting `buildRoute`):
   drag a finger from your track / a capital along the dots to build exactly that line, with a live
   per-segment verdict from the engine (`ui/map/draw-route.ts`, pure + tested). Move mode: tap destination,
   preview path + fees, confirm. Large hit targets (snap to nearest milepost within ~24px).

## Play by link (asynchronous multiplayer, no server)
Friends play one game on their own phones by sending each other a link (Signal, SMS, any chat).
The game data travels **only inside the link's fragment** (`#play=…`), which browsers never send
to the web server (GitHub Pages sees a plain request for the app).

**Payload.** Setup + the complete action log, not the state:
```
{ v: 1, appVersion, gameId, contentId, mv?, seed, createdAt, winCash,
  seats: [[name, colour, 'human'|'ai'], …], sender: [seat ids the sending phone plays],
  actions: "<compact action string>", stateHash }
→ JSON → UTF-8 → deflate-raw (CompressionStream) → base64url
link = <app URL without fragment>#play=<payload>      (works under /empire-builder-web/)
```
Actions are compact strings joined by `;`: `<code><player><args>`, e.g. `b21234abcf` = player 2
builds from milepost 1234 along lattice directions a, b, c, f; `m0801ab,955` = player 0 moves
801 → two steps → ferry hop to 955 (a non-adjacent hop starts a new absolute segment); `k1coffee`
(pickup), `d317.2` (deliver card 17 demand 2), `e0` (end turn). Table in `link/codec.ts`. `stateHash` = first
128 bits (hex) of SHA-256 (`crypto.subtle`) over the canonical JSON (sorted keys) of the state after
replaying every action.

Measured with the bot playing all four seats to the end (`node --test` + a measuring script):

| Game (4 seats, finished) | actions | naive JSON | compact actions | whole link |
|---|---|---|---|---|
| South America ƒ350M, ~200 turns | 730–780 | ~41 KB | ~6.8 KB | **~3.8 KB** |
| Europe ƒ350M, 186–274 turns | 715–861 | 39–47 KB | 6.5–7.6 KB | **3.8–4.1 KB** |
| Europe ƒ450M, 270 turns | 1030 | 58 KB | 9.7 KB | **5.2 KB** |

Opening a finished game's link (inflate + replay + hash) takes 40–90 ms in Node. Links stay far below
the ~32 KB comfort limit, so there is no "share as file" path.

**Saving.** A link game's save record gets an additive `link: LinkInfo` field
(`{ setup, actions, mySeats, creator, sentAt? }`); `SaveMeta` gains `turnPlayer`, `mySeats`, `sent`
for the Home list. No DB version bump; ordinary games are unchanged (no action log is kept for them).
`GameStore.dispatch` appends every applied action (human, AI, quiz bonus) to `link.actions` in the
same tick it replaces the state, so the saved log always replays to the saved state.

**Board versions.** A content pack whose board is redesigned so that mileposts move bumps
`MapDef.version` (absent = 1; North America, South America and Europe are 2 since they were
cropped; Meridia is still 1). New saves store the
version in `SaveMeta.mapVersion` (kept, never re-stamped, on later saves) and links carry it as
`mv` (omitted at version 1, so links of other maps are unchanged). A save or link from an older
board (missing = 1) is refused with a friendly message instead of replaying actions on the wrong
lattice; the save can be deleted (Load lists it as "Older map version", Home skips it).
`storage/compat.ts` and `isOutdatedMap` in `content/registry.ts` hold the rule; it is unit-tested.

**Sending.** When the seat to play is a human this phone does not control, the game screen shows
"Bram plays next" with **Send turn** (`navigator.share({ title, text, url })`; falls back to the
clipboard) and **Copy link**. The link is built ahead of the tap because share sheets need a direct
user gesture. Map interaction is disabled for remote turns. Home lists link games with
"Your turn" / "Waiting for Bram" / "send the link".

**Receiving** (`ui/app.ts`, on load and on `hashchange`; the fragment is stripped with
`history.replaceState` straight away):
1. inflate + validate → unknown map: "this app does not have that map, update it";
   newer `v`: "update the app"; garbage/truncated: "incomplete or damaged, ask again or paste it";
   older board version (`mv`, see below): "played on an older version of the map and can't be
   continued" (with *Delete this game* if the phone has a copy).
2. `createGame(setup)` then `applyAction` for every action; an illegal action or a hash mismatch
   rejects the link ("probably edited, or the phones run different versions; update the app:
   open it once while online").
3. Unknown `gameId` → **Join game** screen: pick the seat(s) this phone plays (default: the seat to
   play if the sender does not play it, else the first such human seat).
   Known `gameId` → `compareLogs(local, incoming)`: local is a strict prefix → accept; equal →
   "Already up to date"; incoming shorter (old link) or diverging → keep the local game and explain.
4. **Paste game link** (Home) accepts a whole pasted message, for share targets that drop the
   fragment or when the link opened in another browser.

**Seats and AI.** New game offers Human / AI / **Friend** per seat. `mySeats` lists the seats this
phone plays (several = hot-seat on that phone; the pass-the-phone cover only counts local humans).
AI seats are played by the phone holding the *baton*: the owner of the most recent human action in
the log (the creating phone before any human has acted). Their actions go into the log like any
other, so the AI itself need not be deterministic across phones, and two phones never both play the
same AI turn.

**Trust model.** Friends only. The link contains the whole game, including the RNG state and the
shuffled deck, so a modified app could peek at upcoming cards or other players' contracts. Replay +
hash only guarantee that every move followed the rules and that both phones agree on the position;
it is not cheat-proof and not secret. Every link is self-contained, so a lost link can be re-sent
("Send again" / "Copy game link" in the menu).

**Known limitations.** iOS keeps an installed home-screen app's storage separate from Safari: a
link tapped in Messages opens in Safari, so iPhone players who installed the app should use *Paste
game link* inside the app (or play in Safari). On Android, Chrome may open the link in a browser tab
rather than the installed app; both share the same origin storage, so the game is the same.
`APP_VERSION` (in `link/codec.ts`, test-checked against package.json) is informational; real
compatibility is enforced by the replay + hash check.

## Milestones
- **M1 Engine + content** — rules complete with unit tests; Meridia map playable in tests.
- **M2 Playable hot-seat UI** — new game, map, build, move, deliver, save/resume, PWA install.
- **M3 AI opponent** — heuristic bot completes full games vs itself in tests (no stalls).
- **M4 Polish** — events visuals, rules screen, animations, accessibility, balancing pass
  (AI-vs-AI simulations to tune payouts and game length).
