# Progress: Party Isles

Durable checkpoint for the M0 → M10 build (TDD §17). Updated after each milestone.

## Status

| Milestone | State | Notes |
|---|---|---|
| M0 Setup + asset pipeline | ✅ | 109 models, 6.28 MB → 1.89 MB GLB (meshopt). Asset viewer at `/debug/assets.html`. |
| M1 Character + input | ✅ | Sandbox at `/debug/sandbox.html` (4 bunnies, kb0/kb1/pads). |
| M2 Board rendering | ✅ | Board preview at `/debug/board.html`. Main pass **174 draw calls** (budget 200), ~192k–243k triangles. ACES kept (closer to the concept than Neutral). |
| M3 Pure board rules | ✅ | 55 tests; coverage lines 98.6 %, branches 88.4 %. 200 sims in 0.36 s. |
| M4 Turn flow + HUD | ✅ | Title → Setup (join flow) → intro fly-over → turn order → turns → minigame (stub) → bonus stars → podium. Autoplay 3 rounds in 41 s, no console errors. |
| M5 Minigame framework + 2 games | ✅ | Coin Shower (117 draw calls) + Spike Floor Frenzy (~250 draw calls, 36 skinned traps). Memory stable over 10 board↔minigame round trips: 101 geometries / 95 textures / 15 programs (after fixing light-rig shadow maps and skeleton bone textures). |
| M6 Complete loop | ✅ | Bonus stars, podium, Play Again, pause (Esc/Start, visibilitychange in minigames), `?autoplay=1&seed=N&fast=1`. Twist wheel: SVG wheel whose segments are sized by the real odds, spins to the rules' outcome. Options all wired: volumes, shake, text speed (banners ×0.6), CPU fast-forward, performance mode (pixel ratio 1, 1024 shadow maps, no blob shadows). |
| M7 Remaining 8 minigames | ✅ | All 10 games registered with logic test, CPU policy, simulate(). Determinism test runs every game twice per seed. CPU balance measured headless (see below). Browser smoke (autoplay, every declared format incl. Bounce Brawl duel): no page errors; draw calls 58–141 (Spike Floor ~250). |
| M8 Board event presentations | ✅ | Director beats for lever, cannon/pipe/bouncer arcs, toll crab, crusher drop + shake, chests, Key Door, dazed (now with a pooled coin burst). F2 console: coins, stars, item, dice, tp, round, flag, mg, fast. |
| M9 AI + balance | ✅ | 1,000 Normal matches: stars/player 1.57, minigame coins/player/round 5.40, comeback 0.17 (3 seed ranges × 2,000: 0.169–0.172). Lint clean. |
| M10 Polish | ✅ (stretch skipped) | Spike Floor 250 → 178 draw calls (trap plates don't cast shadows). Clouds bright (emissive cloud material). Title: bunny beside the menu, clouds pushed back. Podium framed under the stats panel. `npm run build` OK; production preview plays a match to Final Results with no errors. Stretch goals (attract mode, board editor, turn-order minigame) not done. |

## PRD §12 acceptance checklist

| Criterion | State | Evidence |
|---|---|---|
| 4-player 10-round match, Title → Final Results, no console errors | ✅ | `/?autoplay=1&seed=7&fast=1`: 198 s, 0 errors; renderer memory plateaus at 167–168 geometries / 99 textures. |
| Every space type and event reachable and working (debug teleport / force roll) | ✅ rules, 👀 visuals | Rules covered by `tests/board/*`; F2 `tp` + `dice` reach each space. Visual beats need a human pass. |
| All 10 minigames in every declared format, 0–4 humans, CPUs can win each | ✅ CPU, 👀 humans | Every game/format ran in the browser via `?mgtest=`; CPU win rates above. Human play needs a manual check. |
| Same seed + same inputs ⇒ same result | ✅ | Board determinism test + `tests/minigames/determinism.test.ts` (all 10 games). |
| 60 fps on the reference machine | 👀 | Needs the reference laptop. Board 174 calls, minigames 58–178 calls. |
| Keyboard (2 players) + 4 gamepads at once | 👀 | Needs hardware. |
| Board rules ≥ 90 % coverage | ✅ | Lines 98.6 %, branches 88.6 %, functions 99.4 % (`npm run coverage`). |

✅ = verified here · 👀 = needs a human (see below)

## Measurements

- Asset build: 109 GLBs, 1.89 MB total.
- Board: 174 draw calls main pass (shadow pass extra), 192k triangles near start, 243k overview.
- Sim before M9: comeback 0.12 ❌. Sim after M9 (1,000 matches, Normal AI): stars/player 1.57 ✅, minigame coins/player/round 5.40 ✅, last-place comeback 0.17 ✅. Easy AI: 1.40 stars/player; Hard AI: 1.65.
- M9 tuning (balance.ts only, plus a weights knob the rules now read): `twistCoins` 10 → 25 and `twistWeights` coins 3 : double Blue/Red 1 : star discount 1 (was uniform). Blue/Red ±3 and payouts 10/5/2/0 stay at the PRD values.
- Sim fix: the comeback metric now takes "last place" from the twist event itself; before, it read the state after the twist had paid out, so a larger twist bonus could hide its own effect.

## Minigame CPU balance (headless, runCpus)

| Game | Measurement |
|---|---|
| Saw Hop | rounds ~27 s with Normal CPUs |
| Cannon Crossfire (1v3) | solo wins: Easy 0/20, Normal 6/20, Hard 8/20 |
| Key Keeper (1v3) | solo wins: Easy 13/20, Normal 10/20, Hard 3/20 |
| Crab Stampede (2v2) | survivors/game: Easy 0, Normal 0.9, Hard 1.6; avg life Easy 10 s, Normal 32 s |
| Bridge Builders (2v2) | Normal vs Normal 5/10, ~28 s; Hard pair beats Easy pair 10/10 |
| Bounce Brawl | Normal duel 60/59 over 120 seeds, FFA ~20 s |

## Deviations from the TDD

- No git (user decision): no `git init`, no `.gitignore`.
- Game states live in `src/core/states/` (TDD names them; it doesn't fix a folder). `BoardPlayState` covers BoardIntro / TurnOrder / BoardTurn / RoundEnd as sub-phases; `MinigameState` covers Select / Intro / Play / Result; `ResultsState` covers BonusStars / FinalResults. `store.stateName` reports the TDD state name.
- Music is a procedural WebAudio loop (PLACEHOLDER), not streamed files.
- Minigames without a playable module fall back to the skill-model result (all 10 are playable now; the fallback stays as a guard).
- `skillSimulate` fixed to index scores by slot (duels passed a subset of players).
- Key Keeper: chasers who bump into each other are dazed 0.5 s (added so 3 coordinated chasers don't always win; PRD only specifies the 20% speed bonus).
- Bridge Builders: the unfinished bridge edge and deck sides act as a rail (no falling); no jump in this game, A = grab / pass / place.
- Bounce Brawl: each hit taken adds knockback (+1.5 per hit); punches resolve simultaneously so trades hit both. A = punch, B = jump.
- Digit Recall: CPU memory errors come from a hash of (slot, round, index), not from rng, so delayed CPU views stay deterministic.
- Dev server ignores `coverage/`, `sim-report.json` and `.playwright-mcp/` (writing coverage HTML inside the project made Vite reload open pages).
- Twist wheel: last place gets 25 coins (PRD says 10) and the wheel favours the coin outcome 3:1:1, to reach the PRD §13 comeback target.
- Each minigame's `simulate()` still uses the shared skill model (fast, for `npm run sim`); the logic + CPU runs are covered by tests.

## Needs manual check (human only)

- Game feel, readability of the camera at 1080p, 60 fps on the reference laptop.
- 4 physical gamepads + 2 keyboard players at once; key ghosting on the target keyboard.
- Audio levels / placeholder SFX taste.
- Minigame feel with humans: Bounce Brawl knockback, Key Keeper chase balance, Bridge Builders pass/place reach, Saw Hop jump window.
- Every board event beat viewed once with F2 `tp`/`dice` (lever, cannon, bouncer, pipe, toll, crusher, chests, door).
- Twist wheel labels on the lower wedges render upside down at rest (readable while spinning); decide if that bothers you.
- Easy CPUs die early in Crab Stampede (~10 s average); fine for Easy, worth a look with real players.

## Update 2026-12-05: player feedback round (12 requests)

| Request | Done | Notes |
|---|---|---|
| Die roll: player jumps, hits the die, jump + hit sounds | ✅ | Director `roll` beat: jump clip + `jump` SFX, rise 0.17 s, `dieHit` + `bonk` + light shake, die bumps up, `land` SFX. Seen in the browser (CPU roll). |
| Language pt-BR | ✅ | Portuguese only: menus, setup, HUD, board banners/toasts, items, minigame titles/instructions/controls/scores, results, options, loading, `<html lang="pt-BR">`, title "Ilhas da Festa". Debug tools (F1/F2, `/debug/*`) stay English. Format labels in `src/config/text.ts` use real team sizes ("3 contra 5"). |
| Grab button in every minigame | ✅ | Button C: E (WASD layout), Right Ctrl / Numpad0 (arrows layout), pad X or Y. `src/minigames/kit/grab.ts`; held players can't move, mashing frees them sooner, C again throws. Used in all games with bodies; no effect in Cannon Crossfire (runners are one team, gunners have no body). CPUs grab too. |
| Key Keeper: bigger map, more obstacles, keeper 1.25× | ✅ | Radius 9.5, 10×10 floor minus corners, 8 obstacles, keeper speed `PHYS.speed × 1.25`. With 5+ players there are 2–3 keepers; grabbing a keeper counts as a tag. 1v3 Normal: keepers 7/16. |
| New "last one standing, floor falls every second" game | ✅ | `tile-drop` ("Chão Desabando"): a tile shakes and falls every 1 s (two per second after 20 s), 6×6 or 8×8 grid. FFA, teams, few-vs-many. 5 logic tests + determinism. |
| Human takes > 10 s to hit the die → auto hit | ✅ | `BALANCE.autoHitSec` 10. Browser: hint disappeared after 10.0 s with no input. |
| Crab Stampede ends with one player left | ✅ | Also ends when a whole team is out. |
| 8 players | ✅ | Setup row "Jogadores" 4–8, 4 new characters (Uva, Sol, Rubi, Menta), max 6 humans. Everyone plays every minigame; arenas grow above 4 players; even teams 4v4/3v3, few-vs-many 2v4 / 3v5. HUD in two columns, podium for 8, FFA payout 10/7/5/3/2/1/0/0 above 4 players. `?players=N` URL flag, `npm run sim -- --players 8`. |
| Last 2 minigames list on the board | ✅ | "Últimos minigames" panel, left (bottom-left with 5+ players), title + winner pills. |
| Bounce Brawl for all players | ✅ | FFA, duel, teams (2v2/4v4) and few-vs-many. The smaller side takes less knockback, punches harder and can't be grabbed. Teams end when one side is out. |
| No repeats until every minigame was played | ✅ | `pickFresh` cycles through every eligible game; no back-to-back repeat at a cycle boundary. Test covers it. |
| Cannon Crossfire fire rate 80% | ✅ | Cooldown 30 → 38 ticks (≈ 80% shots per second). |

### Measurements (this update)

- Tests: 22 files, 122 tests pass (new: grab kit, Tile Drop, 8-player determinism for every game). `tsc`, lint, `validate:board` clean.
- Few-vs-many CPU balance (headless, 16 seeds, Normal): Bounce Brawl 1v3 solo 5/16; Key Keeper 1v3 keepers 7/16; Cannon 1v3 solo 5/16, 1v7 10/16 (Hard 0/16).
- 8 Normal CPUs: every game finishes (Spike 6–20 s, Saw 18–35 s, Tile Drop ~26 s, Bridge 4v4 ~11 s); Crab 4v4 3/6, Key Keeper 3v5 keepers 4/6.
- Browser, 8 players: all 11 games in their formats ran with 0 errors; minigame draw calls 202–274 (Spike Floor highest). Full autoplay match (2 rounds) to the podium, 0 errors.
- `npm run sim` 4 players (400 matches): stars/player 1.56, minigame coins 5.41, comeback 0.19, all PASS. 8 players (200 matches): stars/player 1.08, minigame coins 5.58, comeback 0.05. The PRD §13 bands are for 4 players; with 8 players one Star is shared by twice as many people, so fewer stars each and a lower chance for any single last-place player is expected. Not tuned.

### Deviations (this update)

- Format ids unchanged (`'2v2'` = even teams, `'1v3'` = few-vs-many with `teams[0]` the smaller side) so saved data, tests and rules keep working.
- Spike Floor stays 6×6 with 8 players (draw calls); spawn radius widened instead.
- Bounce Brawl big arena: the mesa grows wider but keeps its 4-player height.
- Character names Sprout/Ember became Broto/Brasa (Bloo and Pip kept).

### Needs manual check (this update)

- Grab feel with humans (reach 1.15, hold 1.6 s, mash cut 0.12 s) and the C key placement on both keyboard layouts.
- 8-player readability at 1080p: board crowding on shared spaces, HUD columns over the board edges, minigame score bar.
- 60 fps with 8 players on the reference laptop (draw calls up to 274 in minigames).
- Portuguese wording review by a native speaker (item names, minigame names).
- Session length with 8 players and 10 rounds (each round has 8 turns).

## Update 2026-12-05: playable people (Biel)

- New character roster (`src/config/characters.ts`): `bunny` (the eight coloured bunnies) and `biel`. Each setup slot picks a character and a colour separately; the colour still names the player and recolours the outfit (`Main` = Biel's T-shirt). Several players may pick Biel.
- People are generated, not hand-modelled: `scripts/people/kit.ts` edits the bunny glTF with gltf-transform (removes/splits/deforms triangles, grows shells, adds three.js geometry skinned to a joint) and `scripts/people/biel.ts` is the recipe from `people/biel/*.jpeg`. `npm run assets` writes `public/models/Biel.glb` with the bunny's skeleton and all 18 clips, plus a manifest entry. 4,340 triangles (bunny 2,908).
- Biel: black flat-top grown from the skull (top cut flat, front lifted, spiky front row), skin fade on sides and back, human ears, thick straight eyebrows, narrower eyes, moustache + chin stubble, silver hoop with a cross on his left ear, T-shirt in the slot colour with short sleeves, dark jeans, white sneakers.
- Setup: "◀ Coelho/Biel ▶" on every card (click, or A on your own card); ←/→ still change colour (humans) or difficulty (CPU). Portraits are baked for every character × colour at boot (16).
- `/debug/people.html`: every character side by side; `?cam=full|head|side|back|top&clip=Run&color=red&pause=1`.

### Needs manual check (this update)

- Biel likeness, read by the people who know him; colours are in `C` at the top of `scripts/people/biel.ts`.

## Update 2026-12-05: player feedback round 2 (11 requests)

- **Hearts removed.** No `hearts` on players, no Heart item in the shop or item table. A hit (hazard, Boo trap, item) now costs `BALANCE.hitCoinLoss` = 5 coins, scattered onto the 3 nearest spaces, and the player plays the dazed animation.
- **Twist wheel removed** (the last-5-rounds spin). Blue/red spaces still pay double in the last round.
- **Die is a plain 1–6 die** for everyone (character dice off; `MatchConfig.characterDice` is kept but ignored). The roll strip highlights 1→6 in order, and the cube shows the rolled face on top.
- **Setup:** a "◀ Voltar" button next to "Começar a festa!" (also Esc / B on the bottom rows) returns to the title. Each player card has a name field (click it, or C on the keyboard); an empty name falls back to the character name.
- **Key rebinding:** "Controles" in the title menu and the pause menu. Both keyboard layouts, 8 actions each, "Restaurar padrão". Saved under storage key `keys`; a key bound to a new action is removed from its old one. Pads stay fixed.
- **Minigames:** an arrow + name marks each human player (it clamps to the screen edge when you leave the view). A key panel during play lists each human's keys and what they do; the intro shows the same list.
- **Fogo cruzado:** a knocked-out player plays the faint once (no more looping shake), then shrinks away in a puff after 3 s.
- **Guardião da Chave:** a wide 30×19 field with a river in the middle (wading is slow), two plank bridges you can jump onto, crates and crate steps you can climb (`hopOver` in `kit/common.ts` lets the CPUs jump them), and a fence. Keepers start beside the river, chasers on the far bank. Keepers run 35% faster (was 25%), round 20 s (was 30 s).
- **Chão Desabando**, rebuilt in the Fall Guys style: 5 floors of separate tiles with gaps you must jump. A tile falls 2 s after someone touches it. Falling through lands you on the floor below (odd floors are shifted half a tile, and you can steer in the air). Falling off the bottom floor knocks you out. The camera follows the top floor that still has a human (else the leader); floors and players above it are hidden. Arrows at the screen edges point to players off-screen or on other floors (`edgeArrows`, `markerHint`).

### Measurements (this update)

- `npm test`: 127/127. `tsc`, `eslint`: clean.
- Key Keeper, Normal CPUs, 16 seeds each: keepers win 2/16 (4 players), 4/16 (6 players), 8/16 (8 players); average game 14–16 s.
- Chão Desabando, Normal CPUs: games last 6–14 s and reach floors 3–5. Humans who wait for the right moment last longer than the CPUs do.
- Browser (8 players, autoplay): both reworked games render with 0 console errors.

### Deviations (this update)

- Hearts were in the PRD; removed by user request. A hit costs coins instead.
- Character dice were in the PRD; removed by user request (plain 1–6 for all).
- Key Keeper with 4 players favours the chasers (2/16 keeper wins with Normal CPUs). Faster keepers or a longer round tip it the other way for 8 players.

### Needs manual check (this update)

- Chão Desabando with humans: jump timing over the gaps, steering while falling, and whether the floor-follow camera reads well.
- Key Keeper with humans: crate and bridge jumps, and whether 20 s is a good round length.
- Key rebinding on both keyboard layouts, including rebinding Pause.

## Update 2026-12-05: minigame mode

- Title menu has **Minijogos**: party setup (rounds and bonus stars hidden), then a two-column list of every minigame. Games with more than one format ask for the format (the hint names the teams). Play, see places (no coins), and return to the list with the last game selected. "Voltar à tela inicial" or Pause → quit leaves.
- Runs on a `BoardSession` with `MatchSetup.freePlay` (`BoardPlayState.freePlay()`). The board stays as a backdrop, with no HUD or player tags (`store.freePlay`). Teams come from `freeTeams()`, which mgtest now uses too. Humans come first, so they get the duel and the small side of few-vs-many. Each play salts the minigame RNG, so replays differ.
- Menus can set `columns` (grid; left/right jumps a column).

### Needs manual check (this update)

- Minigame mode with gamepads and two keyboard players: the picker answers to any device.

## Update 2026-12-05: player feedback round 3 (6 requests)

- **Chão de Espinhos:** each spike plate has its own material; during the warning the whole square (plate plus a full-tile overlay) goes solid red and pulses faster in the last half second. Fired tiles stay dark red.
- **Chão Desabando:** camera pitch 58° → 30° (you see the floor you're on and part of the ones below). Floors are plain rounded blocks in strong colours (yellow, green, cyan, blue, purple; red is kept for "about to fall"). Floor gap 8 → 14 and falls capped at 12 units/s, so a drop between floors takes about 1.3 s. Fuse 2 s → 1 s.
- **Grab:** `GRAB.holdSec` 1.6 → 0.2 s.
- **Memória de Frutas** (`fruit-match`) replaces Memória de Números (`digit-recall`, deleted). A 5×5 grid (6×6 above 4 players) of tiles with procedural fruits (`fruit-match/fruits.ts`). You memorise for 10 / 7 / 5 s. Then the tiles flip face down and the fruit appears on three screens. You have 5.5 / 5 / 4.5 s to reach a tile with that fruit. The tiles flip back, the wrong ones drop and players on them fall into pink goo. Safe tiles per round: 4/3/2 (6/5/3 above 4 players). Three rounds, last ones standing win. The CPU's recall comes from a hash (easy 55%, normal 72%, hard 88%, −8% per round).
- **Pista Maluca** (`obstacle-dash`, FFA): a new original obstacle race up the screen, about 30–40 s for CPUs. Sections: spinning logs over a slime pit (you can wade up a ramp at the end), knee-high spinner bars and two pendulum balls, three sliding-wall rows (the total gap stays the same and moves between the middle and the ends) and doors that keep closing, then a slippery slope (low grip, slides you back) with rolling balls. Landing from a jump costs 0.22 s of speed. Ends when everyone finishes or 15 s after the first finisher (110 s max). Players who don't finish are placed by the furthest point they reached.
- **Pula-Serra:** players were sometimes out on the first tick because the arm started at a random angle on top of them. The arm now starts in the middle of the widest gap between players, waits 1 s and then spins up over 2 s. The spawn ring is wider for more than 4 players. A test covers 2–8 players with 40 seeds each.

### Needs manual check (this update)

- Pista Maluca with humans: the camera follows the middle of the running humans, so players far apart get edge arrows. Check difficulty: log drift, wall gap widths, door timing, ball rate.
- Memória de Frutas: is 0.2 s grab plus crowding on 2 safe tiles fun or too chaotic? Are the fruits readable at 8 players (6×6)?
- Grab at 0.2 s: throwing (C again while holding) now has a very short window.

## Update 2026-12-05: online play

- Title → **Jogar online**: "Criar sala: festa / minijogos" or "Entrar numa sala" (5-character code; links `?room=CODE` join directly). Each computer can bring several players (both keyboard layouts and pads), up to 8 slots in total. Code in `src/net/`; protocol notes at the top of `src/net/protocol.ts`.
- **Host-authoritative, followers re-simulate.** Guests send their raw devices to the host. There each guest device is a `remote` `DeviceRef`, so join, menus, the die and minigame play all go through `input.get(slot)` as for local players. Guests get every board `Command` (plus a `hashState`) and re-apply it. In minigames the host sends each step's final inputs for every participant, CPUs included, and guests step the same logic with them. Every 60 steps a guest sends a hash; if it differs, the host sends its state and the guest overwrites its own (`net/stateSync.ts`). Results always come from the host. Data-only UI signals are mirrored (setup, menu, hint, map mode, minigame screen without scores/timer/loading). Guests compute the HUD, banners and Director beats themselves.
- Guests: `LobbyState` (the setup screen, mirrored). A joins, ↑↓ changes your character, ←→ your colour, C types your name. Only the host moves the shared cursor and starts. The minigame picker and results menu belong to the host. Online, Esc / Start never pauses: it asks "Sair da sala?". A guest who leaves becomes a CPU at once, mid-turn and mid-minigame included. When the host leaves, the room closes.
- While online, the loop keeps running when the tab is hidden (worker timer, `Loop.setKeepAlive`), so a host who minimises the browser doesn't freeze everyone.
- Transports: `LocalTransport` (`?net=local`, BroadcastChannel between tabs: dev and tests) and `PeerTransport` (WebRTC through the `peerjs` package and its free public signalling server, 0.peerjs.com).
- Test flags: `?net=local&host=CODE` creates a room with that code. With `autoplay=1&guests=N` the host waits for N guests before starting. `?net=local&room=CODE` joins it.

### Measurements (this update)

- `tests/net/` (35 tests): input packing, remote taps shorter than a network hop, handshake / leave / busy / taken on the local transport, a whole 6-player match replayed from host commands (hash equal after every command), and all 12 minigames at 4 and 8 players stepped from JSON-round-tripped host inputs (hash equal every 60 steps).
- Browser (two Chromium tabs, `net=local`): an all-CPU 2-round party with a following guest gave identical final boards (coins, stars, spaces, rng). A guest playing as a human joined with its keyboard, rolled, readied, played a minigame and reached the podium in sync. The same human-guest party over real WebRTC (`PeerTransport`, public signalling server, two tabs) ended with identical boards, about 2 ms ping. "Montar a festa" sent the guest back to the lobby. A guest leaving on its own turn menu became a CPU and the host carried on.

### Deviations (this update)

- New dependency `peerjs` (1.5.x) for `PeerTransport`. A hand-written client for the PeerJS server protocol was tried first; the public server did not relay its OFFER messages.
- No AFK timeout for remote humans yet.
- Published on Netlify: https://ilhas-da-festa.netlify.app (site `ilhas-da-festa`, team protection turned off so anyone with the link can open it). Checked live: a room was created, a guest tab joined and took a slot, and the board loaded with no console errors.

### Needs manual check (this update)

- Real internet play on two computers (different networks): NAT traversal (a TURN server may be needed: `VITE_TURN_URL/USER/CRED`), and lag in the fast minigames.
- Cross-browser (Chrome host + Firefox guest): watch the console for `[net] … out of sync` warnings (Math.sin/cos can differ between engines).
