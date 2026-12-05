# PRD: Party Isles (working title)

A 3D party board game for 1 to 4 players. Players take turns rolling dice across a floating-island board, collect coins, buy stars and play short minigames after every round. The game draws on the *Mario Party* formula (board + minigames + stars), but all content, names and rules here are original. Every model comes from the Quaternius **Ultimate Platformer Pack** (CC0).

| | |
|---|---|
| **Status** | Draft v1.1 (2026-12-04: aligned with `TDD.md`) |
| **Platform** | Desktop web browser (Chrome, Edge, Firefox, Safari latest) |
| **Stack** | TypeScript + Vite + Three.js (see §10) |
| **Technical design** | `docs/TDD.md` holds the binding technical decisions. If a technical detail here ever disagrees with it, the TDD wins. |
| **Asset index** | `docs/asset-index.json` (the Quaternius pack index; keep it in the repo). It moves there from `public/assets/assets.json` in M0. |
| **Visual references** | `docs/concept/concept.jpeg`, `docs/concept/Preview.jpg`, `docs/concept/Preview2.jpg` |

---

## 1. Vision

> "Four friends, one couch, ten rounds of chaos." The game is quick to learn and lively to watch. A single match should run 20–30 minutes.

**Pillars**
1. **Readable at a glance.** The board, the HUD and every space type are clear from a single isometric camera view, as in the concept image.
2. **Short, varied minigames.** Each minigame lasts 30–60 s. It takes one sentence to explain and uses no more than two buttons.
3. **Luck plus skill.** Dice and events keep matches close. Minigames reward skill.
4. **Toy-like look.** Bright colours, soft shadows, bouncy animation. Every model comes from the pack, recoloured by material.

**Goals for v1**
- One complete board ("Sunny Isles") that is fully playable from title screen to results screen.
- 10 minigames covering 4 formats: Free-for-all, 1v3, 2v2 and Duel.
- Local multiplayer for 1–4 humans on keyboard and gamepads, with CPU players filling the empty seats.
- CPU players at 3 difficulty levels.

**Non-goals for v1:** online multiplayer, accounts, progression or unlocks, a second board, mobile touch controls, custom character models.

---

## 2. Target players and sessions
- Friends or family playing together on one screen, plus solo players against CPUs.
- Default match: 4 players, 10 rounds. Configurable to 5, 10, 15 or 20 rounds.
- Players must be able to start a match within 60 s of opening the page.

---

## 3. Core game loop

```
Title → Party Setup → Board Intro (fly-over) → Turn order (d10 roll-off in v1)
   └─► ROUND (repeat N times)
         ├─ Each player, in order: [Use item?] → Roll dice → Move (choose at junctions) → Resolve space
         ├─ Minigame Selection (format from space colours) → Instructions → Play → Results/coin payout
         └─ Round end (event checks, "Last 5 rounds" twist when relevant)
   └─► Bonus Stars → Final Results → Play again / Title
```

### 3.1 Turn sequence (one player)
1. **Pre-roll menu:** Roll, Use Item, View Map.
2. **Roll:** a die block spins above the character. Press to stop it. The default is a fair d6 (see §4.4 for character dice). The result comes from the match's seeded RNG at the moment of the press, not from press timing. The spin is decoration.
3. **Move:** the character hops one space per pip. A counter above its head counts down. At junctions, arrows appear and the player picks a path. Passing certain spaces triggers events (Star Tower, Shop, Key Door).
4. **Land:** resolve the space effect (§4.2).
5. **End turn:** the camera pans to the next player.

### 3.2 Round end and minigame format
Each landed space marks the player as **Blue**, **Red** or **Green**. Green players are randomly reassigned to Blue or Red.
- 4 of one colour → **Free-for-all (FFA)**
- 3 + 1 → **1v3**
- 2 + 2 → **2v2**
- **Duel** (1v1) minigames run only when an event or item triggers them.

### 3.3 Winning
After the last round, three **Bonus Stars** are awarded and revealed one at a time:
- **Minigame Star:** most coins earned from minigames
- **Coin Star:** highest coin total held at any point during the match
- **Event Star:** most "!?" and event spaces landed on

If players tie for a bonus star, each tied player receives it.

The winner has the most ★. Ties are broken by coins, then by a final dice roll-off.

---

## 4. Board game design

### 4.1 Player resources (HUD, as in the concept)
Each player has a HUD card in their own screen corner: portrait, coins, stars and hearts.

| Resource | Start | Max | Use |
|---|---|---|---|
| **Coins** | 10 | 999 | Buy stars and items, pay events |
| **Stars** | 0 | 99 | Win condition. Cost **20 coins** at the Star Tower |
| **Hearts** | 3 | 3 | Shield against hazards (§4.3) |
| **Items** | 0 | 3 slots | Used before rolling |

### 4.2 Space types

All spaces are flat discs placed on top of the 2×2 terrain tiles. Each has an icon decal. Icons are simple shapes drawn procedurally (canvas → texture) or built from pack models.

| Space | Colour / icon | Effect | Minigame colour |
|---|---|---|---|
| **Blue** | Blue disc | +3 coins (+6 in last 5 rounds) | Blue |
| **Red** | Red disc | −3 coins (−6 in last 5 rounds) | Red |
| **Event "!"** | Green disc, `!` | Board event (§4.5), e.g. lever flips a path, cannon launch | Green |
| **Lucky** | Green disc, clover | Spin a lucky wheel: coins, item, or swap places | Green |
| **Item** | Green disc, ⚡ (Thunder model) | Get a random item | Green |
| **Chance "!?"** | Red-white star burst | Chance roulette between 2 players (swap coins, give coins, swap stars [rare]) | Green |
| **Duel** | Green disc, ghost/+ icon | Challenge another player to a Duel minigame with a coin wager | Green |
| **Hazard** | Red disc, spikes | Spike trap fires: lose 1 heart | Red |
| **Star Tower** (passing) | Tower model | Pay 20 coins for a star. Afterwards the star moves to another tower spot | — |
| **Shop** (passing) | Chest model | Buy items | — |
| **Key Door** (passing) | Door model | With a Key you open a shortcut. Without one the door stays blocked | — |

Passing spaces do not use up a step.

### 4.3 Hearts
- Hazard spaces, Cube_Spikes on the path, cannonballs and enemy events cost **1 heart**.
- At **0 hearts** the player becomes **Dazed**: they drop half their coins, which scatter as Coin models onto the 3 nearest spaces (the next player to land there collects them). Hearts then refill to 3.
- A **Heart** item restores 1 heart.

### 4.4 Dice and items
- **Default die:** fair d6.
- **Character dice (setup option):** each bunny colour has a die profile, matching the concept's "1 3 3 3 5 6" face strip:
  - Blue: `1 2 3 4 5 6` (balanced)
  - Pink: `3 3 3 3 4 4` (safe)
  - Green: `0 0 5 5 6 7` (risky)
  - Orange: `1 1 2 6 6 6` (gambler)
- **Items** (3 slots, used before rolling):

| Item | Model | Effect | Shop price |
|---|---|---|---|
| Double Die | Numbers_2 | Roll 2 dice, sum them | 8 |
| Thunder Dash | Thunder | +3 spaces after the roll | 5 |
| Key | Key | Opens Key Doors (shortcut) | 10 |
| Heart | Heart | +1 heart | 5 |
| Gem Warp | Gem_Pink | Swap position with a random player | 12 |
| Star Compass | Star_Outline | Teleport next to the Star Tower | 20 |

### 4.5 Board events ("!" spaces and landmarks)
| Event | Pack assets | Behaviour |
|---|---|---|
| **Lever Switch** | Lever (Lever_On/Off) | Flips the direction of a one-way arrow section |
| **Cannon Launch** | Cannon, Cannonball | Fires the player to a random space in another zone |
| **Bouncer** | Bouncer (Bouncer_Bounce) | Springs the player up onto an upper plateau |
| **Pipe Tunnel** | Pipe_End | Two linked pipes: travel between them |
| **Bridge Toll** | Bridge_Small | A Crab blocks the bridge. Pay 5 coins or turn back |
| **Crusher Block** | Cube_Bricks + Enemy on top | Green horned Enemy drops a red-arrow block: −1 heart to whoever is underneath (concept shows this) |
| **Treasure Chest** | Chest (Chest_Open) | 3 chests, pick 1: 10 coins / 1 coin / Bomb (−1 heart) |

### 4.6 "Last 5 rounds" twist
At the start of round N−4, the last-place player spins a wheel. Possible results: they get 10 coins; Blue/Red values double again (from ±6 to ±12 for the rest of the match); or the Star Tower price drops to 10.

### 4.7 Board layout: "Sunny Isles"
- **Size:** about 48 spaces, 3 junctions, 2 shortcut paths (Key Door, Pipe Tunnel), 1 one-way loop (Lever).
- **Zones** (concept + Preview):
  1. **Meadow Start** (grass tiles, trees, bushes, fences, signposts)
  2. **Rocky Mesa** (RockPlatforms, Rock_1/2, spike hazards, crabs)
  3. **Castle Plateau** (Tower = Star Tower spot A, Cannon, Spikes, SpikyBall decoration)
  4. **Sky Bridges** (Bridge_Small/Modular between islands, clouds below)
- **Star Tower spots:** 4 candidate spaces. The star moves to a random spot that is different from the current one.
- The board floats in the sky (as in Preview.jpg). Clouds drift below and around the islands, and terrain uses the striped-dirt tall tiles.

**Board data format** (`src/boards/sunny-isles.json`). The space graph is authored by hand. Terrain is described as islands (sets of cells) and the game picks the right tile pieces and rotations automatically. Positions use the 2-unit tile grid, and a space's `cell` is the terrain cell it sits on. The full format, coordinate rules and validation checks are in TDD §8.

```jsonc
{
  "id": "sunny-isles", "gridSize": 2,
  "islands": [ { "zone": "meadow", "top": "grass", "height": 2, "cells": ["0,0:8,6"], "dirtTop": ["2,1"] } ],
  "props":   [ { "asset": "Tree_Fruit", "pos": [3.1, 1, -2.4], "rotY": 45, "scale": 1 } ],
  "spaces": [
    { "id": "s01", "type": "blue",  "cell": [2,0,0], "next": ["s02"], "zone": "meadow" },
    { "id": "s07", "type": "event", "cell": [6,0,0], "next": ["s08","s20"], "event": "lever_a", "zone": "meadow" },
    { "id": "s15", "type": "passing:star", "cell": [12,1,4], "next": ["s16"], "zone": "castle" }
  ],
  "links": { "pipe_a": ["s19", "s33"] },
  "starSpots": ["s15","s28","s36","s44"],
  "startSpace": "s01",
  "cameraBounds": { "min": [-4,0,-4], "max": [40,12,30] }
}
```

---

## 5. Minigames

### 5.1 Common rules
- Duration 30–60 s, with a 3-2-1-GO countdown and a "FINISH!" banner.
- Inputs: **move (stick/WASD), A (jump/action), B (secondary)**. Each minigame uses at most 2 buttons.
- Before play, an **instructions screen** shows the title, a one-line goal, a controls diagram and a "Practice / Ready" toggle for each player. CPUs are always ready.
- **Payouts:** each winner gets +10 coins. FFA placements give +10/+5/+2/0. Duels move the wagered coins.
- Every minigame is a self-contained scene module implementing the `Minigame` interface (§10.4). Each one also provides a CPU policy and a headless `simulate()` used by the balance simulation (§13).

### 5.2 v1 minigame list (10)

| # | Name | Format | Goal | Key assets | Mechanic |
|---|---|---|---|---|---|
| 1 | **Coin Shower** | FFA | Collect the most coins in 30 s | Coin, Bomb, Cube_Grass tiles | Coins and bombs fall. A bomb stuns for 1.5 s |
| 2 | **Spike Floor Frenzy** | FFA | Survive the longest | Hazard_SpikeTrap grid | Tiles telegraph (flash red), then fire SpikeTrap_Activate. Pattern speeds up |
| 3 | **Saw Hop** | FFA | Last one standing | Hazard_Saw, round platform | Saw blade sweeps at a rising speed. Jump over it |
| 4 | **Block Bop** | FFA | Hit the most ? blocks | Cube_Question, Cube_Exclamation, Cube_Crate | Jump under blocks. "!" is worth 3, crates are decoys |
| 5 | **Digit Recall** | FFA | Memory | Numbers_0…9 | Digits flash in sequence. Stand on the matching floor tiles in order |
| 6 | **Cannon Crossfire** | 1v3 | Solo player aims 2 cannons; the team of 3 survives 30 s | Cannon, Cannonball | Team wins if anyone survives |
| 7 | **Key Keeper** | 1v3 | Solo player holds the Key for 30 s; the 3 try to tag them | Key, Bushes, Rocks | Solo player moves 20% faster |
| 8 | **Bridge Builders** | 2v2 | First team across | Bridge_Modular(_Center), Cube_Crate | One player carries crates, the other places them as planks |
| 9 | **Crab Stampede** | 2v2 | Team with the most survivors after 40 s | Crab (Walk), Fence pieces | Waves of crabs sweep across lanes |
| 10 | **Bounce Brawl** | Duel / FFA | Knock rivals off the mesa | RockPlatforms_Medium, Bouncer | Punch (Punch clip). Bouncers launch players |

### 5.3 Minigame selection
Pick randomly from the eligible pool for the format. Do not repeat any of the last 3 games played. A debug menu allows forcing a specific minigame.

---

## 6. Characters

- **Playable:** 4 bunnies, all using `Character.gltf` with **material recolours** (one colour per player slot). In the model, `Main` is the body, head, ears and arms, `Main2` is the belly patch, and `Main_Light` is the face, hands and feet. **Faces, hands and feet stay tan (`Main_Light` unchanged) on every bunny**, as in the concept. Each bunny also wears an accessory so players can be told apart without relying on colour:

| Slot | Name | Main (body) | Main2 (belly) | Accessory |
|---|---|---|---|---|
| P1 | Bloo | #3FA9F5 | #8FD3FF | none |
| P2 | Pip | #FF7EB6 | #FFC2DA | Star badge on the chest |
| P3 | Sprout | #6CCB4A | #B6EE9A | Fruit on the head |
| P4 | Ember | #FF9A2E | #FFD08A | Heart on the head |

- Clone the model with `SkeletonUtils.clone()`. Clone only the materials being recoloured (`Main`, `Main2`), so players never share a recoloured material instance. Unchanged materials stay shared.
- **Animation mapping:**

| Game state | Clip |
|---|---|
| Idle on board | `Idle` |
| Hopping between spaces | `Jump` (short) or `Walk` blend |
| Running in minigames | `Run` |
| Waiting for input | `Idle` |
| Gained coins / star | `Yes`, `Wave` |
| Lost coins / heart | `No`, `HitReact` |
| Dazed | `Death` → `Idle` |
| Duck / guard | `Duck` |
| Attack (Bounce Brawl) | `Punch` |
| Jump arc | `Jump` → `Jump_Idle` → `Jump_Land` |
| Results 1st place | `Wave` loop; others `Idle`/`No` |

- **NPCs and enemies** (not playable): Bee (flies above Castle Plateau, announces events), Crab (Bridge Toll, Crab Stampede), Enemy (Crusher Block, Key Keeper decoration), Skull (Dazed effect, decoration). Enemy clip names use the pack's spelling **`HitRecieve`**.
- **Portraits:** render each bunny once at boot, behind the loading screen, and use the result as a HUD image. HUD icons (coin, star, heart and so on) are baked the same way from the pack models. This avoids extra image assets (method in TDD §14.3).

---

## 7. Camera, presentation and art direction

- **Board camera:** perspective, FOV 35°, pitch about 50°, follows the active player with damping. Pressing "View Map" switches to a free pan/zoom over the whole board. Intro: a 6 s spline fly-over ending on the Star Tower.
- **Minigame cameras:** fixed per game, framing the arena so all players are visible.
- **Look** (match the concept): soft hemisphere and directional light, 2048 shadow map with soft PCF shadows (`PCFShadowMap`; `PCFSoftShadowMap` is deprecated in three.js), ACES tone mapping (compared against Neutral tone mapping in M2), a slight saturation lift, and a sky gradient (blue at the top, warm white at the horizon). There are no textures in the pack, so all surfaces use colour factors. Keep `MeshStandardMaterial`, roughness about 0.8.
- **Juice:** squash-and-stretch on landing, coin bursts (instanced Coin models), floating "+3" text, screen shake on hazards, and a star-purchase cutscene in which the Star model spins up and the player plays the Wave clip.
- **Audio:** the pack has no audio. Use placeholder SFX and music from CC0 sources (e.g. Kenney audio packs) or generate simple tones with WebAudio for v1. Route all audio through an `AudioBus` with master, music and SFX volumes.

---

## 8. UI and screens

| Screen | Contents |
|---|---|
| **Title** | Logo text, "Play", "Options", animated bunny on a grass tile, clouds |
| **Party Setup** | 4 slots: Human/CPU toggle, colour, controller binding ("Press A to join"), CPU difficulty, rounds (5/10/15/20), character dice on/off, bonus stars on/off |
| **Board HUD** | 4 corner cards (portrait, coins, stars, hearts, items), top-centre "ROUND x / N", bottom-centre turn banner and die-face strip for the active player |
| **Junction prompt** | Arrow buttons on the board in world space |
| **Shop / Star prompt** | Modal with item list and coin cost, Yes/No |
| **Minigame intro** | Title, format badge (FFA/1v3/2v2/Duel), instructions, controls, Ready per player |
| **Minigame result** | Placement, coin payout animation |
| **Final results** | Bonus star reveal, podium (tile stack heights 3/2/1), stats, "Play Again" |
| **Pause** | Resume, Options, Quit to title |
| **Options** | Volumes, camera shake toggle, text speed, rebind keys |

UI is an **HTML/CSS overlay** above the canvas, built with **Preact + @preact/signals**, using the rounded, bold "Fredoka" font, bundled locally (`@fontsource/fredoka`). Panels are dark translucent rounded cards (as in the concept) with white text and gold numbers.

---

## 9. Input and controls

| Action | Keyboard P1 | Keyboard P2 | Gamepad |
|---|---|---|---|
| Move / select | WASD | Arrow keys | Left stick / D-pad |
| A (confirm / jump / hit die) | Space | Enter | A / Cross |
| B (back / secondary) | Left Shift | Right Shift | B / Circle |
| Pause | Esc | — | Start |

- Supports up to 4 gamepads through the Gamepad API.
- An `InputManager` turns devices into abstract `PlayerInput { move: Vec2, a: ButtonState, b: ButtonState }` per slot. CPUs produce the same struct, so game code never checks whether a player is human or CPU.

---

## 10. Technical design

### 10.1 Stack
- **TypeScript** (strict), **Vite**, **Three.js** (`WebGLRenderer`), `GLTFLoader`, `SkeletonUtils`. Exact versions are pinned in TDD §3.1 (TypeScript stays on 6.0.x because the lint tooling doesn't support 7.x yet).
- **Physics:** custom kinematic movement plus simple AABB/sphere/cylinder collisions for all minigames. No Rapier in v1. `@dimforge/rapier3d-compat` remains a fallback if Bounce Brawl or Bridge Builders feel wrong after M7.
- **UI:** Preact + `@preact/signals` for the HTML overlay (§8)
- **Tweening:** a small in-house tween helper (`src/core/tween.ts`)
- **Tests:** Vitest for all pure game logic
- **Lint/format:** ESLint + Prettier
- Static files are served from `public/`. The raw asset kit moves to `assets-src/platformer-game-kit/` in M0 (only glTF is needed at runtime, and Vite copies all of `public/` into every build). An asset build step writes one `.glb` per model to `public/models/` (TDD §9.1).

### 10.2 Project structure
The full layout is in TDD §4. Top level:
```
/assets-src/platformer-game-kit/   ← raw Quaternius kit (moved out of public/ in M0)
/docs                              ← PRD.md, TDD.md, PROGRESS.md, asset-index.json, concept/
/public/models/                    ← generated .glb files (npm run assets)
/scripts                           ← asset build, board validation, headless simulation
/src
  core/        ← Game state machine, loop, input, audio, rng, events
  assets/      ← AssetRegistry, generated manifest, recolour, placement, baking, procedural meshes
  board/       ← pure rules (no Three.js)
  board-view/  ← Three.js board rendering, auto-tiling, Director, camera
  players/     ← PlayerState, CharacterView, BoardAI
  minigames/   ← framework, shared kit, one folder per minigame
  ui/          ← HTML overlay components
  debug/       ← overlay, commands, asset viewer
  boards/sunny-isles.json
/tests                             ← Vitest specs
```

### 10.3 Game state machine
```
Boot → Title → Setup → BoardIntro → TurnOrder
TurnOrder → Turn(i) → … → MinigameSelect → MinigameIntro → MinigamePlay → MinigameResult
MinigameResult → RoundEnd → (Turn(0) | BonusStars) → FinalResults → Title
```
- **Logic and rendering are separate.** `BoardState` and the rules are pure, serialisable TypeScript, unit-testable with no WebGL. Scenes subscribe to state events (`coinsChanged`, `playerMoved`, `starBought`…) and animate them.
- All randomness goes through `rng.ts`, seeded per match, so a match can be replayed and tested.

### 10.4 Minigame interface
The authoritative interface is in TDD §15.2. In summary, each minigame defines:
- metadata: `id`, `title`, `formats` (`'ffa' | '1v3' | '2v2' | 'duel'`), one-line `instructions`, `controls`, `durationSec`
- `assets`: typed asset ids (checked at compile time against the generated manifest), preloaded during the intro screen
- `create(ctx)` → an instance with `start()`, `update(dt)` (fixed 60 Hz logic), `render(dt, alpha)` (visuals at display rate), `isFinished()`, `getResult()` (placements and winners as slot indices) and `dispose()`
- `cpuPolicy(...)` → the CPU's `PlayerInput` for a tick
- `simulate(...)` → a result without rendering, for the headless balance simulation

Each game's code is split into `logic.ts` (pure, testable), `view.ts` (Three.js), `cpu.ts` and `index.ts`.

### 10.5 Asset handling
Full details are in TDD §9 and §10.4.
- **Build step:** `npm run assets` reads `docs/asset-index.json` and writes one compressed `.glb` per model to `public/models/<id>.glb`, plus a generated TypeScript manifest (asset ids, URLs, bounds, pivots and clip names). The runtime reads the manifest, never the index. This also removes the spaces in the kit's folder names from URLs and the one external `.bin` file (`Cube_Dirt_Center_Tall`).
- `AssetRegistry` preloads board assets on the setup screen and each minigame's `assets` during its intro screen.
- **Cache one GLTF per id.** Always copy models with `SkeletonUtils.clone` (four "static" props, Bouncer, Chest, Lever and Hazard_SpikeTrap, are skinned). Materials are cached by name *and* colour, because the same material name has different colours in different files.
- **Batching:** static board geometry is merged by material per zone. Repeated moving objects (coins, clouds, grass tufts, space discs) use `InstancedMesh`.
- **Pivots** (from the index `bounds.pivot`):
  - `tile-center`: tile at cell (x,y,z) → world `(x*2, y*2, z*2)`. The top surface is at `+1`.
  - `bottom`: place at the top surface of the tile below (`tileY*2 + 1`).
  - `bottom-sunk`: same as bottom. The model already sinks into the ground.
  - `above-origin` (Grass_1/2/3): place at the tile **centre**. The model already sits on top.
  - `center`: lift by `−bounds.min.y` to stand on the ground, or add a hover height for floating pickups.
  - `*-offcenter`: use `bounds.min/max` to centre the model if needed.
- **Known pack quirks:**
  - `Cube_*_Single` and `Cube_*_Single_Platform` are duplicates. Use the `Cubes/` versions (the build step skips the duplicates).
  - The `Stairs` asset is actually a ladder.
  - `Character_Gun` has an off-centre pivot. It is not used in v1.
  - Animations play in place. The game moves characters between spaces in code.
- **Procedural assets:** space discs, the die block and path lines are not in the pack. Discs are cylinders with a canvas-texture icon. The die block is a cube with digits drawn on a canvas texture.

### 10.6 CPU AI
| Difficulty | Board decisions | Minigame play |
|---|---|---|
| Easy | Random junctions, buys stars when it can afford them | Reaction delay 450 ms, 30% input noise |
| Normal | Picks the path toward the star when it has ≥20 coins, otherwise toward blue spaces | 250 ms delay, 15% noise |
| Hard | Weighs the path by expected value (star distance, hazards, shop); uses items smartly | 120 ms delay, 5% noise |

Each minigame provides a `cpuPolicy(state, playerSlot, difficulty) → PlayerInput`. Reaction delay and input noise are applied by a shared CPU driver, so each policy is written once (exact definition in TDD §16.2).

### 10.7 Performance budgets
- 60 fps at 1080p on a 2020 integrated-GPU laptop. Board scene: under 200 draw calls in the main pass (merging and instancing; the shadow pass is reported separately on the debug overlay), under 300k triangles.
- First interactive load under 5 s on broadband. The full pack is about 6.3 MB of glTF; lazy-load minigame assets.
- No GC spikes during play: pool coins, cannonballs, particles and floating text.

### 10.8 Save and settings
- Settings (volumes, bindings) are stored in `localStorage` (wrap access in try/catch).
- v1 has no mid-match save. An "auto-resume last match" option is a stretch goal; it is easy because `BoardState` is serialisable.

---

## 11. Milestones (build order for Claude Code)

Each milestone ends with a playable build and passing tests.

| # | Milestone | Done when… |
|---|---|---|
| **M0** | Project setup | Vite + TS + Three.js runs; files moved to `assets-src/` and `docs/`; `npm run assets` builds the `.glb` files and manifest; `AssetRegistry` loads any asset by id; an asset-viewer debug page shows every model in the index with animations selectable |
| **M1** | Character and input | Recoloured bunny walks and jumps with keyboard and gamepad; clip mapping works; 4 colours visible at once |
| **M2** | Board rendering | `sunny-isles.json` renders terrain, props and spaces; board camera; intro fly-over |
| **M3** | Board rules (pure) | Dice, movement, junctions, all space effects, coins, hearts, stars, items; unit tests cover each rule |
| **M4** | Turn flow + HUD | Full round with 4 players (CPU Easy) on the board, HUD updates, junction and shop prompts |
| **M5** | Minigame framework | Intro/play/result flow, format selection, payouts; **Coin Shower** and **Spike Floor Frenzy** playable |
| **M6** | Complete loop | Rounds → minigames → bonus stars → final results; "Last 5 rounds" twist |
| **M7** | Remaining minigames | All 10 minigames with CPU policies |
| **M8** | Board events | Lever, Cannon, Bouncer, Pipe Tunnel, Bridge Toll, Crusher Block, Chests, Key Door |
| **M9** | AI and balance | Normal/Hard AI; balancing pass (§13) |
| **M10** | Polish | Juice, audio, options, pause, performance pass, bug bash |

---

## 12. Acceptance criteria (v1)
- [ ] A 4-player, 10-round match completes from Title to Final Results with no errors in the console.
- [ ] Every space type and event can be reached and works as specified (verified with debug "teleport to space" and "force roll" commands).
- [ ] All 10 minigames run in every format they declare, with 0–4 humans, and the CPUs can win each one.
- [ ] The same seed plus the same inputs produce the same match result (determinism test).
- [ ] Holds 60 fps on the reference machine on the board and in every minigame.
- [ ] Keyboard (2 players) and 4 gamepads work at the same time.
- [ ] Board rules have ≥ 90% unit-test coverage.

---

## 13. Balancing targets (tunable via `src/config/balance.ts`)
- Average stars per player in a 10-round match: 1.5–2.5.
- Average coins earned from minigames per round: 5–8.
- The last-place player should win a match in at least 15% of CPU-vs-CPU simulations. Run a **headless simulation** script: 1,000 matches with Normal AI, using `BoardState` only.
- Star Tower should be 12–20 spaces from start, so it is reachable in about 4 turns.

---

## 14. Debug tools (needed from M2)
- Toggle overlay (`F1`): FPS, draw calls, current state, RNG seed
- Commands: give coins/stars/items, set dice result, teleport player, skip to round N, start minigame X with format Y
- Asset viewer page (`/debug/assets`)
- Board editor helper (stretch): click tiles to log JSON cells

---

## 15. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Only one playable character model | Material recolouring plus a hat/accessory prop per colour (e.g. Fruit on head, Star badge) to tell players apart |
| No audio or texture assets | Procedural icons and placeholder CC0 audio; tag all placeholders for replacement |
| Minigame scope creep | Strict 2-button rule; ship M5 with 2 games before adding more |
| Board authoring by hand is slow | Build the JSON format first; add the editor helper only if needed |
| IP closeness to the reference game | Use original names, rules and icons. Do not use the reference game's characters, music, logos or iconic items (for example, the concept's mushroom icon is not used; item spaces use the Thunder icon) |

---

## 16. Open questions
1. Is online multiplayer planned later? If so, keep the command/event-sourced `BoardState` design (already planned) to ease networking.
2. Final game title and logo.
3. Is a second board planned? (The JSON board format already supports it.)

**Decided** (2026-12-04, see TDD §23):
- CPU-only attract mode on the title screen: a stretch goal for M10.
- Turn order: a d10 roll-off in v1. A turn-order minigame is a stretch goal.
- Accessibility: in v1, players are told apart by per-player accessories (§6) and every space type has a distinct icon (§4.2). No further colour-blind modes.
- Draw-call budget (§10.7): main pass only.
- UI framework: Preact (§8).

---

## Appendix A: Asset usage map

| Use | Asset ids |
|---|---|
| Terrain | Cube_Grass_* (Single Height, 3D Tall), Cube_Dirt_*, Cube_Grass_Single |
| Decor | Tree, Tree_Fruit, Bush, Bush_Fruit, Grass_1/2/3, Plant_Small/Large, Rock_1/2, RockPlatform*, Cloud_1/2/3, Fence_*, Arrow_Side, Arrow_Up |
| Landmarks | Tower (Star Tower), Door (Key Door), Chest (Shop/Treasure), Goal_Flag (start space) |
| Events | Lever, Cannon, Cannonball, Bouncer, Pipe_*, Bridge_Small, Bridge_Modular*, Stairs* |
| Hazards | Hazard_SpikeTrap, Spikes, Cube_Spikes, Hazard_Saw, Hazard_Cylinder, SpikyBall, Bomb |
| Pickups / HUD | Coin, Star, Star_Outline, Heart, Heart_Half, Heart_Outline, Key, Thunder, Gem_* |
| Digits | Numbers_0…9 (die results, countdown, Digit Recall, podium) |
| Characters | Character (×4 recoloured) |
| NPCs | Bee, Crab, Enemy, Skull |
| Blocks | Cube_Question, Cube_Exclamation, Cube_Crate, Cube_Bricks, Cube_Default |

## Appendix B: Notes for Claude Code
- Read this PRD, `docs/TDD.md` and `docs/asset-index.json` before starting any milestone. Implement milestones **in order** (TDD §17 notes that M2 and M3 can run in parallel).
- Keep board and game rules free of Three.js imports, so they can be tested in Vitest.
- Look up assets by `id` through `AssetRegistry`. Never hard-code file paths.
- When adding a minigame, add it to `minigames/registry.ts` and give it a CPU policy and at least one logic test.
- At the end of each milestone, update a `docs/PROGRESS.md` checklist.