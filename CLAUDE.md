# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

"Party Isles" (shown in-game as "Ilhas da Festa"): a 4–8 player (up to 6 humans) 3D party board game in the browser. All player-facing text is Brazilian Portuguese (pt-BR, user decision); shared format labels in `src/config/text.ts`. Spec: `docs/PRD.md` (what) and `docs/TDD.md` (how; the TDD wins on technical details). Build progress, measurements and deviations: `docs/PROGRESS.md` (update it after each milestone). Git repo (default branch `master`); `.gitignore` excludes build output, coverage, `sim-report.json`, Playwright captures and local Claude Code logs.

Stack: TypeScript 6.0 (pinned), Vite 8, three.js 0.187, Preact + @preact/signals (UI overlay), Vitest 5. Node 26.

## Commands

- `npm run dev`: dev server (http://localhost:5173). Debug pages: `/debug/assets.html`, `/debug/sandbox.html`, `/debug/board.html`, `/debug/people.html` (characters side by side).
- `npm run build`: assets + typecheck + production build.
- `npm run assets`: rebuild `public/models/*.glb` and `src/assets/manifest.gen.ts` from `assets-src/` (generated files; don't edit by hand), plus people built by `scripts/people/` on the bunny rig.
- `npm test`: all Vitest tests. Single test: `npm run test:one -- "<test name>"` or `npx vitest run tests/board/movement.test.ts`.
- `npm run coverage`: coverage for `src/board/**` + `src/core/rng.ts` (thresholds enforced).
- `npx tsc --noEmit` (or `npm run typecheck`), `npm run lint`, `npm run format`.
- Publish: `npm run build`, then `npx netlify-cli deploy --prod --dir dist --no-build` (this folder is linked to the Netlify site `ilhas-da-festa`, https://ilhas-da-festa.netlify.app; `netlify.toml`).
- `npm run validate:board`: checks `src/boards/sunny-isles.json` (TDD §8.4).
- `npm run sim`: 1,000 headless CPU matches, prints balance metrics vs PRD §13 and writes `sim-report.json` (`-- --players 8` for 8 players; PRD targets are for 4).
- URL flags: `?seed=N`, `?autoplay=1` (all CPU, skip intros), `&fast=1`, `&rounds=N`, `&mg=<minigame-id>`, `?mgtest=<id>&format=ffa|1v3|2v2|duel` (loop one minigame; with `autoplay=1` for a CPU smoke test), `&players=4..8`, `?debug=1` (F1 overlay, F2 console, F3 fast-forward; always on in dev). Online: `?room=CODE` joins a room; tests use `?net=local` (tabs of one browser) with `&host=CODE` (create; with `autoplay=1&guests=N` waits for N guests) or `&room=CODE`.

## Architecture

Layers, dependencies point down only (TDD §5.1):

- **Rules (pure TS, no three/preact/Math.random/Date.now; ESLint-enforced):** `src/board/` (types, `BoardRules.apply(g, state, cmd) → GameEvent[]`, Pathing, Items, Events, Scoring, validate), `src/players/ai/BoardAI.ts`, `src/minigames/**/logic.ts`. All randomness via `src/core/rng.ts` streams; the board RNG state lives in `BoardState.rngState`.
- **Game flow:** `src/core/Game.ts` state machine (`goto`, pause, options, menu routing) with states in `src/core/states/` (Title, Setup, BoardPlay, Minigame, Results). `BoardPlayState` runs an async driver: ask the active slot's controller (human menu or BoardAI) for a Command, `apply` it, await the Director.
- **Presentation (three.js):** `src/board-view/` (Autotile, BoardBuilder merges terrain/props per zone×material, BoardScene, BoardCamera, Director plays GameEvents as async beats), `src/players/` (CharacterView/AnimatedView, clip map), `src/assets/` (AssetRegistry with meshopt GLBs, canonical materials, placement, bake.ts portraits/icons, procedural discs/ribbon/die).
- **UI:** `src/ui/store.ts` signals written by the game; `src/ui/App.tsx` reads them and calls `uiActions` for mouse input. World-space HTML prompts in `src/ui/world/WorldPrompt.ts` (direct DOM transforms, not signals).
- **Platform:** `core/Loop.ts` (fixed 60 Hz logic + interpolated rendering), `core/InputManager.ts` (2 keyboard layouts + 4 pads → `PlayerInput` per slot; CPUs inject the same struct), `core/AudioBus.ts` (synth placeholders), `core/tween.ts`, `core/storage.ts`.
- **Minigames:** contract in `src/minigames/Minigame.ts`, registry in `registry.ts`, registrations imported by `src/minigames/all.ts`. Each game folder: `logic.ts` (pure), `cpu.ts`, `index.ts` (view + def). `kit/CpuDriver.ts` adds reaction delay + noise per difficulty. Each def also has `simulate()` used by `src/sim/headless.ts`. 12 games (incl. `tile-drop`, `fruit-match`, which replaced the number-sequence game, and the `obstacle-dash` race).
- **8 players:** every minigame takes all players (arenas grow above 4). Format names stay: `'2v2'` = even teams (4v4, 3v3), `'1v3'` = few-vs-many with `teams[0]` the smaller side. Score arrays are length 8; `MAX_SLOTS` in `InputManager.ts`.
- **Grab (button C: E / Right Ctrl or Numpad0 / pad X or Y):** `src/minigames/kit/grab.ts`. In each logic step: `grabUpdate` → per body `grabMove` → `stepBody` → `separateBodies` → `grabPin`. Views call `grabSounds` and pass `isHeld` to `BodyView.render`. CPUs use `cpuGrab`.
- **Characters:** `src/config/characters.ts` lists the playable characters (bunny + people); a slot has a character and a colour (colour recolours `Main`/`Main2`). People are generated from photos in `people/<name>/` by a recipe in `scripts/people/<name>.ts` (registered in `scripts/people/index.ts`) using `scripts/people/kit.ts`, which edits the bunny glTF so the skeleton and every clip are shared. Add the asset to `SCALES` (0.42) and to `CHARACTERS`.
- **Minigame mode:** title → "Minijogos" → Setup (`mode 'minigames'`) → `BoardPlayState.freePlay()` menu loop (no board turns; `store.freePlay` hides HUD/coins). Teams via `freeTeams()` (shared with `?mgtest`).
- **Online play (`src/net/`):** host-authoritative star. Guests' devices are `remote` `DeviceRef`s on the host (`InputManager.remote`). Followers re-apply the host's board Commands (`BoardPlayState.follow()`, `MatchSetup.follower`) and step minigames from the host's per-step inputs (`MinigameArgs.follow`, no CpuDrivers on guests). Data-only UI signals are mirrored by `net/online.ts`; guest copies of host menus have `remote: true` (picks go to the host). Anything that changes rules state or consumes a logic rng must happen identically on followers (e.g. the minigame pick: `mgEnter.picked`). Guest states: `LobbyState`. Transports: `LocalTransport` (`?net=local`), `PeerTransport` (WebRTC via `peerjs` and its public signalling server).
- **Minigame picks:** `pickFresh` in `src/board/Scoring.ts` plays every eligible game once before any repeat (`recentMinigames` is the current cycle).

Conventions: board cell (x,y,z) → world (2x, 2y, 2z), top surface at 2y+1; models face +Z; `PlayerInput.move.y` = screen up = world −Z. Always `SkeletonUtils.clone` via `AssetRegistry.instance()`; dispose only what you created. Tunables live in `src/config/balance.ts`.
