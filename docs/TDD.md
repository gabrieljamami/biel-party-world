# TDD: Party Isles (working title)

Technical design for building the game described in [`PRD.md`](./PRD.md). The PRD says **what** to build. This document says **how**: it records the technical decisions, the contracts between modules, verified facts about the assets, and the order of work that removes risk earliest.

| | |
|---|---|
| **Status** | Draft v1.0 (2026-12-04) |
| **Inputs** | `docs/PRD.md` v1.1, `public/assets/assets.json` (asset index), `public/assets/board/concept.jpeg` (mockup), the project's three.js skills (`.agents/skills/threejs-*`, written for r186) |
| **Audience** | Claude Code and anyone implementing a milestone |

**How to use it.** Read §1 (decisions) and §2 (asset facts) once. Before each milestone, read that milestone's section in §17 and the sections it links to. PRD v1.1 has been aligned with this TDD. If a conflict ever appears again, this TDD wins for technical details. Fix the PRD in the same change.

---

## Contents
1. [Decisions](#1-decisions)
2. [Verified asset facts](#2-verified-asset-facts)
3. [Stack, versions and project setup](#3-stack-versions-and-project-setup)
4. [Repository layout](#4-repository-layout)
5. [Runtime architecture](#5-runtime-architecture)
6. [Determinism](#6-determinism)
7. [Board rules engine](#7-board-rules-engine)
8. [Board data, authoring and validation](#8-board-data-authoring-and-validation)
9. [Asset pipeline and AssetRegistry](#9-asset-pipeline-and-assetregistry)
10. [Rendering and look](#10-rendering-and-look)
11. [Characters and animation](#11-characters-and-animation)
12. [Board presentation (Director and camera)](#12-board-presentation-director-and-camera)
13. [Input](#13-input)
14. [UI overlay and audio](#14-ui-overlay-and-audio)
15. [Minigame framework](#15-minigame-framework)
16. [CPU AI](#16-cpu-ai)
17. [Milestone plan](#17-milestone-plan)
18. [Testing strategy](#18-testing-strategy)
19. [Performance plan](#19-performance-plan)
20. [Debug tools](#20-debug-tools)
21. [Risk register](#21-risk-register)
22. [Three.js pitfall checklist](#22-threejs-pitfall-checklist)
23. [Decision log](#23-decision-log)

---

## 1. Decisions

### 1.1 Technical decisions

| # | Decision | Why |
|---|---|---|
| D1 | **WebGLRenderer**, not WebGPURenderer | Works in every target browser, including Safari. The project's skills and examples default to it. Nothing in the PRD needs WebGPU. |
| D2 | **Preact + @preact/signals** for the HTML UI overlay | The game has about 10 screens plus a live HUD. Declarative components with signals avoid hand-written DOM syncing bugs. The cost is about 4 KB gzip. |
| D3 | **No Rapier in v1.** All minigames use a small in-house kinematic controller with AABB/sphere/cylinder collisions (§15.4). | Keeps the build simple and deterministic, with no WASM init. Bounce Brawl knockback and Bridge Builders don't need rigid-body physics. Rapier stays a fallback if a game feels wrong after M7. |
| D4 | **Logic runs at a fixed 60 Hz. Rendering runs at display rate, with interpolation.** | Required for the PRD's determinism criterion. It also keeps 120/144 Hz displays smooth (§5.3). |
| D5 | **Rules engine = commands in, events out.** Pending decisions are part of the state. | Humans, CPUs, tests and the headless simulator all drive the board the same way. State stays serialisable (§7). |
| D6 | **Board presentation is an async "Director" that plays the rules engine's events in order** | The rules engine resolves a whole turn step instantly. The Director animates it. Nothing visual is allowed to change the outcome (§12). |
| D7 | **Terrain is auto-tiled from a cell set.** Tiles are not placed by hand with `rotY`. | There are about 400 tiles per island. Choosing the right corner/side/center piece and rotation by hand is slow and error-prone. Auto-tiling it removes most of the board-authoring time (§8.3). |
| D8 | **Static board geometry is merged by material per zone.** Repeated dynamic objects use `InstancedMesh`. | The draw-call budget is 200. All static pack meshes are indexed with POSITION + NORMAL only, so they merge without conversion (§2, §19). |
| D9 | **One asset build step produces `public/models/<id>.glb` and a typed manifest** (§9.1). The raw kit moves out of `public/`. | `public/` is copied verbatim into every build. Today it holds 87 MB, of which only 6.3 MB is glTF. The step also removes spaces from URLs and the external `.bin` file, gives compile-time-checked asset ids and clip names, and shrinks downloads. |
| D10 | **Always use `SkeletonUtils.clone()`**, for static props too | Four props (Bouncer, Chest, Lever, Hazard_SpikeTrap) are skinned. One clone path removes the risk of using `scene.clone()` on a skinned model. The extra cost on static models is negligible. |
| D11 | **Bake the HUD portraits and icons on the main canvas during the loading screen**, then copy them to `<img>` data | Output uses the same tone mapping and colour space as the game, with no second WebGL context (§14.3). |
| D12 | **Seeded RNG streams per concern** (`board`, `minigame`, `cpu`, `cosmetic`) | Particles, camera shake and other cosmetic randomness can never change the match result (§6). |
| D13 | **Bonus-star ties: every tied player receives the star** | The PRD is silent on this. This is the genre convention. Confirmed by the user (Q1 in §23). |

### 1.2 PRD reconciliations (applied to PRD v1.1 on 2026-12-04)

Each row records what PRD v1.0 said, why it changed, and the decision. The PRD now matches the right-hand column.

| PRD v1.0 said | Problem found | Decision (now in the PRD) |
|---|---|---|
| §7 "2048 shadow map with **PCFSoft** shadows" | `PCFSoftShadowMap` has been deprecated since r182. It warns on every run and falls back to `PCFShadowMap`, which is already soft. | `renderer.shadowMap.type = THREE.PCFShadowMap`, `shadow.radius = 3` |
| §6 recolours **Main, Main_Light, Main2** per player | Measured in `Character.gltf`: **Main** = body, head, ears, arms. **Main_Light** = face, fists and feet (tan). **Main2** = belly patch. Recolouring Main_Light turns the faces blue or pink. The concept keeps a tan face on every bunny. | Recolour **Main** (body colour) and **Main2** (belly, use the PRD's `Main_Light` hex) only. Keep **Main_Light** (skin) unchanged on all four. The PRD's `Main2` (darker) hex column is not used on the model. See §11.2. |
| §10.5 "`scene.clone()` for static ones" | Four "static" props are skinned (Bouncer, Chest, Lever, Hazard_SpikeTrap). | D10: always `SkeletonUtils.clone()`. |
| Header and §10.2: index at `docs/asset-index.json`, concept at `docs/concept/` | The index is at `public/assets/assets.json` and the concept at `public/assets/board/concept.jpeg`. Both would ship in the build. | M0 moves them to `docs/asset-index.json` and `docs/concept/` (PRD layout). The runtime never reads the index directly. It imports the generated manifest (§9.1). |
| §10.1 "Three.js (latest)" | Unpinned versions break builds. | Pin exact versions (§3.1). |
| §4.5 "**Thwomp** Block", "**Warp Pipe**" | Both are names from the reference game. PRD §15 asks for original names. | In-game names are **Crusher Block** and **Pipe Tunnel**. Internal ids are `crusher_block` and `pipe_tunnel`. |
| Concept image: red mushroom icon on a space | An iconic item from the reference game | Not used. Item spaces use the Thunder icon (as in PRD §4.2). |
| §10.4 `MinigameDef` has no headless path | PRD §13 needs 1,000 headless simulated matches, which requires minigame results without rendering. | Add `simulate()` to `MinigameDef` (§15.2). |
| §10.6 CPU noise percentages | "Noise" is undefined | Defined in §16.2. |
| §3.1 "Press to stop" die | If timing decided the face, results would depend on frame timing and break determinism | The face comes from `rng.board` when the Stop command is applied. The spinning die is cosmetic (§7.4). |

---

## 2. Verified asset facts

These facts come from parsing every `.gltf` in the kit (2026-12-04). Code may rely on them.

**Format and geometry**
- 111 glTF 2.0 files (109 unique, plus 2 duplicates in `Modular Platforms/Single Cube`). There are **no textures**: every material is a flat `baseColorFactor`, `metallicFactor 0`, `roughnessFactor 0.5`, and **every material is `doubleSided: true`**.
- All 258 primitives are **indexed** with float32 positions. Static meshes have exactly `POSITION + NORMAL`. Skinned meshes add `JOINTS_0/WEIGHTS_0`, and 19 of them also have `TEXCOORD_0`. Static meshes can therefore be merged with `mergeGeometries` as they are.
- There are 46 material names but 63 distinct definitions. The same name does **not** always mean the same colour: `Dirt_1` is `0.487,0.247,0.102` in some tiles and `0.39,0.198,0.082` in others. **Cache materials by name + colour**, not by name alone.
- Buffers are base64-embedded (about 33% size overhead). One exception: `Modular Platforms/3D/glTF/Cube_Dirt_Center_Tall.gltf` loads `Cube_Dirt_Center_Tall.bin`.

**Scale and orientation (Y-up, 1 unit = 1 m, glTF convention)**
- Blocks and modular tiles are **2×2×2**, with the origin at the cell centre (top surface at y = +1; grass top at 0.996, overhanging to ±1.117).
- **Modular tile orientation** (derived from bounds; confirm in the asset viewer in M0):
  - `*_Side`, `*_Side_Tall`: exposed edge faces **+Z**
  - `*_Corner`, `*_Corner_Tall`: exposed edges face **−X and +Z**
  - `Cube_Grass_1x1Center`: exposed on **±Z** (a strip piece)
  - `Cube_Grass_1x1End`: exposed on **−X and ±Z** (end of a strip)
  - `Cube_Grass_SideCenter_Tall`: a single quad at **z = +1**. `Cube_*_Center_Tall` is just a top quad. `Cube_Grass_Bottom_Tall` is just a bottom quad.
- **Character.gltf** is 3.75 units tall in bind pose, feet at y ≈ 0, **facing +Z** (eye geometry at z 0.57–0.83). It has 29 bones, including `Root`, `Body`, `Hips`, `Torso`, `Neck`, `Head`, `Fist.L/R`, `Foot.L/R` and `Ear1-3.L/R`.
- **Animations are in place.** No clip translates the character in X/Z. `Body` moves on Y only (Idle 0.105, Walk 0.149, Run 0.212, **Jump 0.688**). Exception: `Death` moves `Body` 0.7 on Z (falls over). All travel is driven by code (§11.4).
- Enemies (`Crab`, `Enemy`, `Skull`) share a monster rig with bones `Body, Mouth, Head, Head2, Head3, Eyebrow.L/R`. Their `Walk` clip moves `Body` up to 0.52 on Z and back (a waddle, still in place overall). `Bee` adds `Wing1/2.L/R` and has only `Bite_Front, Death, Flying, HitRecieve`.
- Animated props: `Bouncer` (`Bouncer_Bounce`, `Bouncer_Idle`), `Chest` (`Chest_Open`, `Chest_Close`), `Lever` (`Lever_On`, `Lever_Off`), `Hazard_SpikeTrap` (`SpikeTrap_Activate`).

**Size and weight**
- glTF total is 6.3 MB. The largest files are `Character_Gun` (1.1 MB), `Character` (1.0 MB) and `Chest` (0.5 MB, 7.9k triangles). Everything else is under 0.35 MB.
- Source formats inside `public/`: `.blend` 65 MB, `.fbx` 12 MB, `.obj/.mtl` 3.6 MB, preview `.jpg` 0.8 MB. None of these are used at runtime (D9).

---

## 3. Stack, versions and project setup

### 3.1 Pinned versions (npm registry, 2026-12-04)

| Package | Version | Note |
|---|---|---|
| `three`, `@types/three` | `0.187.0` | The skills target r186. Every API this TDD uses exists in r187. |
| `vite` | `8.4.x` | |
| `typescript` | **`6.0.3`** | **Not 7.x**: `typescript-eslint` requires `>=4.8.4 <6.1.0`. |
| `typescript-eslint`, `eslint` | latest / `10.x` | |
| `prettier` | `3.10.x` | |
| `vitest`, `@vitest/coverage-v8` | `5.1.2` | |
| `preact`, `@preact/signals`, `@preact/preset-vite` | `11.2.0`, `2.11.x`, `2.10.x` | |
| `@fontsource/fredoka` | `5.3.0` | Bundled locally (PRD §8) |
| `@gltf-transform/cli`, `/core`, `/functions`, `/extensions`, `meshoptimizer` | `4.5.1` / latest | Dev only, for the asset build (§9.1) |
| `tsx` | latest | Dev only, runs the TS scripts in `scripts/` |
| Node | 26.x (installed: 26.14.0) | |

### 3.2 Setup (M0)

```bash
npm create vite@latest . -- --template vanilla-ts   # then delete the demo files
npm i three@0.187.0 preact @preact/signals @fontsource/fredoka
npm i -D @types/three@0.187.0 typescript@6.0.3 vite @preact/preset-vite vitest @vitest/coverage-v8 \
        eslint typescript-eslint prettier tsx \
        @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer
```

**`package.json` scripts**

| Script | Command | Purpose |
|---|---|---|
| `dev` | `vite` | Dev server |
| `build` | `npm run assets && tsc --noEmit && vite build` | Production build |
| `assets` | `tsx scripts/build-assets.ts` | Regenerate `public/models/` and `src/assets/manifest.gen.ts` (§9.1) |
| `assets:raw` | `tsx scripts/build-assets.ts --passthrough` | Same, but copies `.gltf` files unchanged (fallback if the optimiser causes trouble) |
| `validate:board` | `tsx scripts/validate-board.ts src/boards/sunny-isles.json` | §8.4 |
| `test` | `vitest run` | Unit tests |
| `test:one` | `vitest run -t` | e.g. `npm run test:one -- "star purchase"` runs one test by name. `npx vitest run tests/board/movement.test.ts` runs one file. |
| `coverage` | `vitest run --coverage` | Coverage gate (§18) |
| `sim` | `tsx scripts/simulate.ts --matches 1000 --ai normal` | Balance simulation (PRD §13) |
| `lint` / `format` | `eslint .` / `prettier -w .` | |

**`tsconfig.json` essentials:** `"strict": true`, `"noUncheckedIndexedAccess": true`, `"exactOptionalPropertyTypes": false`, `"jsx": "react-jsx"`, `"jsxImportSource": "preact"`, `"resolveJsonModule": true`, `"moduleResolution": "bundler"`, `"types": ["vite/client"]`.

**`vite.config.ts`**
```ts
import { defineConfig } from 'vitest/config';   // vite config plus the typed `test` block
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [preact()],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',                       // rules tests never touch the DOM or WebGL
    coverage: { provider: 'v8', include: ['src/board/**', 'src/core/rng.ts'],
                thresholds: { lines: 90, branches: 90, functions: 90 } },
  },
});
```

**ESLint guard rails** (these enforce §6 and PRD Appendix B):
```js
// eslint.config.js (excerpt)
{ files: ['src/board/**', 'src/players/ai/**', 'src/minigames/**/logic.ts'],
  rules: {
    'no-restricted-imports': ['error', { patterns: ['three', 'three/*', 'preact*', '../ui/*'] }],
    'no-restricted-properties': ['error',
      { object: 'Math', property: 'random', message: 'Use an Rng stream (src/core/rng.ts).' },
      { object: 'Date', property: 'now', message: 'Logic must not read wall-clock time.' },
      { object: 'performance', property: 'now', message: 'Logic must not read wall-clock time.' }],
  } },
{ files: ['src/**'], rules: { 'no-restricted-properties': ['error',
      { object: 'Math', property: 'random', message: 'Use rng.cosmetic for visual randomness.' }] } },
```

---

## 4. Repository layout

This is PRD §10.2 with the additions marked ★.

```
/assets-src/platformer-game-kit/   ★ the raw Quaternius kit, moved out of public/ (D9)
/docs
  PRD.md  TDD.md  PROGRESS.md
  asset-index.json                 ← moved from public/assets/assets.json
  concept/concept.jpeg  Preview.jpg  Preview2.jpg
/public
  models/<AssetId>.glb             ★ generated by `npm run assets`, git-ignored
  audio/                           ★ placeholder CC0 SFX/music (tagged in audio/CREDITS.md)
/scripts                           ★
  build-assets.ts                  ← asset index → GLBs + manifest.gen.ts
  validate-board.ts                ← board JSON checks (§8.4)
  simulate.ts                      ← headless N-match simulation (§18.3)
/src
  main.ts                          ← boot: renderer, loop, Game
  config/
    balance.ts                     ← every tunable number in PRD §4 and §13
    scales.ts                      ★ per-asset world scale (§9.5)
    palette.ts                     ★ player colours, UI colours
  core/
    Game.ts  SceneManager.ts  Loop.ts★  InputManager.ts  AudioBus.ts
    rng.ts  events.ts  storage.ts★  pool.ts★  tween.ts★
  assets/
    manifest.gen.ts                ★ generated: AssetId union, urls, bounds, pivots, clip names
    AssetRegistry.ts  materials.ts★  recolor.ts  placement.ts  bake.ts★ (portraits/icons)
    procedural/  spaceDisc.ts★  pathRibbon.ts★  dieBlock.ts★  iconCanvas.ts★
  board/                           ← pure TS, no three.js (lint-enforced)
    types.ts★  BoardState.ts  BoardRules.ts  Pathing.ts  Items.ts★  Events.ts★  Scoring.ts★  validate.ts★
  board-view/                      ★ the three.js side of the board
    BoardScene.ts  BoardBuilder.ts (was BoardLoader)  Autotile.ts  Director.ts  BoardCamera.ts
  players/
    PlayerState.ts  CharacterView.ts  clipMap.ts★
    ai/BoardAI.ts
  minigames/
    Minigame.ts  registry.ts  kit/★ (KinematicBody, collide, Arena, Countdown, spawners)
    coin-shower/{index.ts, logic.ts, view.ts, cpu.ts}   …one folder per game, same split
  ui/                              ← Preact components
    App.tsx  screens/*.tsx  hud/*.tsx  world/WorldPrompt.tsx★  store.ts★ (signals)
  debug/                           ★ DebugOverlay.ts, commands.ts, AssetViewer.ts (/debug/assets)
  boards/sunny-isles.json
/tests                             ← mirrors src/: board/, core/, minigames/, sim/
```

Add `public/models/` and `src/assets/manifest.gen.ts` to `.gitignore`. Both are regenerated by `npm run assets`, which `build` runs first. **If git is not initialised yet, M0 runs `git init`.**

---

## 5. Runtime architecture

### 5.1 Layers

```
┌───────────── UI (Preact, HTML overlay) ─────────────┐  reads signals, sends Commands
├──────── Presentation (three.js) ────────────────────┤
│  SceneManager · BoardScene + Director · Minigame views │  consumes GameEvents, never mutates rules state
├──────── Game flow (core/Game.ts state machine) ─────┤  owns phase transitions, routes Commands
├──────── Rules (pure TS) ────────────────────────────┤
│  BoardState/BoardRules · Minigame logic.ts · AI      │  deterministic, serialisable, unit-tested
└──────── Platform ───────────────────────────────────┘
   InputManager · AudioBus · storage · rng · Loop
```

Dependencies only point **down**. Rules never import presentation, UI or three.js. Presentation reads rules state and plays events. UI reads signals and sends commands through `Game`.

### 5.2 Game state machine (`core/Game.ts`)

PRD §10.3, made explicit. Each state is a class with `enter(ctx)`, `update(dt)`, `exit()`. Transitions happen only through `game.goto(next)`.

```
Boot ─► Title ─► Setup ─► BoardIntro ─► TurnOrder ─► BoardTurn ⟲ (per player)
                                                        │ all players done
                                                        ▼
            MinigameSelect ─► MinigameIntro ─► MinigamePlay ─► MinigameResult ─► RoundEnd
                                                                                 │
                       BoardTurn ◄── more rounds ─────────────────────────────────┤
                       BonusStars ◄── last round ─────────────────────────────────┘
                       BonusStars ─► FinalResults ─► Title | Setup
Pause is an overlay flag, not a state: it freezes Loop ticks and Director playback.
```

`TurnOrder` is a simple "everyone rolls a d10" event in v1. The PRD's "turn-order minigame" is a stretch goal.

### 5.3 Main loop (`core/Loop.ts`)

```ts
const STEP = 1 / 60;
const timer = new THREE.Timer(); timer.connect(document);   // Clock is deprecated (r183)
let acc = 0;
renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.25);              // clamp after tab switches / breakpoints
  if (!paused) {
    acc += dt;
    while (acc >= STEP) { input.sample(tick); game.fixedUpdate(STEP, tick); tick++; acc -= STEP; }
  }
  const alpha = acc / STEP;                                  // interpolation factor for views
  game.frameUpdate(dt, alpha);                               // mixers, Director, tweens, camera
  renderer.render(sceneManager.scene, sceneManager.camera);
  debug.frame(renderer.info);
});
```

- **`fixedUpdate`** runs rules-adjacent work: minigame logic, CPU policies and input edge detection. Its only inputs are `STEP`, `tick`, sampled input and RNG streams.
- **`frameUpdate`** runs everything visual: `AnimationMixer.update(dt)`, the Director, tweens, particles and camera damping. It may use real `dt` and `rng.cosmetic`.
- Minigame views interpolate between `prev` and `curr` logic positions with `alpha`. This is about 10 lines in `kit/Interp.ts` and prevents stutter on 120/144 Hz displays.
- Pause also triggers on `visibilitychange` / `blur` during a minigame.

### 5.4 Event bus (`core/events.ts`)

A typed emitter: `on<K extends keyof GameEventMap>(k, fn)`, `emit(k, payload)`. The rules engine **returns** events and does not emit them. `Game` forwards them to the Director and UI store. Logic never depends on listeners, which keeps the rules testable without the bus.

---

## 6. Determinism

The acceptance criterion is: *same seed + same inputs ⇒ same match result*.

1. **RNG** (`core/rng.ts`): `mulberry32`. Each stream is derived from the match seed: `stream = mulberry32(hash32(seed + ':' + name))`.
   - `rng.board`: dice, green reassignment, chance/lucky wheels, star relocation, minigame selection, event outcomes
   - `rng.minigame`: re-seeded per minigame from `hash32(seed:round:gameId)`, so one game never shifts the next
   - `rng.cpu`: AI choices and minigame CPU noise, per player slot (`cpu:slot`)
   - `rng.cosmetic`: particles, idle variations, camera shake. **Never read by logic** (lint plus review).

   API: `next(): number` in [0,1), `int(lo, hi)`, `pick(arr)`, `weighted(entries)`, `shuffle(arr)` (Fisher–Yates on a copy), `fork(label)`, plus `getState()` / `setState()` for save/replay.
2. **Inputs.** The only non-deterministic input is the per-tick `PlayerInput` of human slots. `InputManager` can record `{tick, slot, input}` and replay it (`?replay=` debug flag).
3. **Time.** Logic uses `tick` and `STEP` only. Lint bans `Date.now`, `performance.now` and `Math.random` there.
4. **Float math.** Minigame logic uses plain JS numbers. Avoid `Math.sin/cos` in logic where tables work (they're consistent within one browser, which is enough for v1). Never let logic read `Object3D` world matrices, because those come from the view.
5. **Iteration order.** Iterate players by slot index. Never iterate an unordered `Set` of physics contacts. Sort pairs by `(slotA, slotB)` before resolving them.
6. **Determinism test** (§18.2): run a seeded 10-round CPU-only match twice headless and assert the same `hashState(finalState)`. Run a recorded-input minigame twice and assert the same result.

---

## 7. Board rules engine

Code: `src/board/`. There is no three.js and no DOM here. Everything is serialisable to JSON.

### 7.1 Core types (`board/types.ts`)

```ts
export type SpaceType =
  | 'blue' | 'red' | 'event' | 'lucky' | 'item' | 'chance' | 'duel' | 'hazard'   // landing spaces
  | 'passing:star' | 'passing:shop' | 'passing:door';                             // cost no step

export interface SpaceDef {
  id: string; type: SpaceType;
  cell: [number, number, number];      // terrain cell the space sits ON (§8.2)
  next: string[];                      // directed edges
  event?: EventId;                     // for 'event' spaces
  edgeFlags?: Record<string, string>;  // next id → board flag that must be true to use that edge (lever, door)
  zone: ZoneId;
}

export interface PlayerState {
  slot: 0 | 1 | 2 | 3; name: string; color: ColorId; control: 'human' | 'cpu'; difficulty: 'easy' | 'normal' | 'hard';
  dieProfile: number[];                // 6 faces (PRD §4.4); [1..6] when character dice are off
  space: string; coins: number; stars: number; hearts: number; items: ItemId[];  // items.length ≤ 3
  colorMark: 'blue' | 'red' | 'green' | null;                                     // this round's landing colour
  stats: { minigameCoins: number; maxCoins: number; eventLandings: number; spacesMoved: number };
  status: { dazedThisTurn: boolean; thunderBonus: number; doubleDie: boolean };
}

export interface BoardState {
  version: 1; seed: number; rngState: RngState;
  round: number; totalRounds: number; turnIndex: number; order: number[]; // order of slots
  players: PlayerState[];
  starSpace: string; starPrice: number; blueRedMultiplier: 1 | 2 | 4;
  flags: Record<string, boolean>;      // lever_a, door_key_open, …
  coinPiles: Record<string, number>;   // space id → scattered coins (Dazed, PRD §4.3)
  phase: Phase;                        // §7.2
  recentMinigames: string[];           // last 3 ids
  log: GameEvent[];                    // optional, trimmed. Kept for replays and debugging
}
```

### 7.2 Phases, commands and decisions

The engine is a step machine. **Every place a player must choose is an explicit `Decision` stored in `phase`.** Human UI and CPU AI answer it with the same `Command`.

```ts
type Phase =
  | { kind: 'preRoll'; slot: number }
  | { kind: 'rolling'; slot: number; dice: 1 | 2 }
  | { kind: 'moving'; slot: number; remaining: number }
  | { kind: 'decision'; slot: number; decision: Decision; resume: Resume }
  | { kind: 'landed'; slot: number }
  | { kind: 'turnEnd'; slot: number }
  | { kind: 'roundEnd' } | { kind: 'gameOver' };

type Decision =
  | { kind: 'junction'; options: string[] }               // next space ids (only enabled edges)
  | { kind: 'buyStar'; price: number }
  | { kind: 'shop'; stock: { item: ItemId; price: number }[] }
  | { kind: 'useKey' }                                    // at a Key Door with a Key
  | { kind: 'bridgeToll'; price: number }                 // pay or turn back
  | { kind: 'chestPick'; count: 3 }
  | { kind: 'duelTarget'; candidates: number[]; wager: number[] }
  | { kind: 'itemTarget'; item: ItemId; candidates: number[] };

type Command =
  | { kind: 'useItem'; item: ItemId } | { kind: 'roll' } | { kind: 'stopDie' }
  | { kind: 'answer'; value: string | number | boolean }  // answers the pending Decision
  | { kind: 'continue' };                                 // advance past non-interactive phases

export function apply(state: BoardState, cmd: Command): GameEvent[]; // mutates state, returns events
export function legalCommands(state: BoardState): Command[];        // used by AI, UI and tests
```

- `apply` throws `IllegalCommand` for a command that isn't legal. Tests assert this.
- Each `GameEvent` carries everything the Director needs to animate it without reading state: `{ kind: 'hop', slot, from, to }`, `{ kind: 'coins', slot, delta, reason }`, `{ kind: 'heart', slot, delta }`, `{ kind: 'starBought', slot, newStarSpace }`, `{ kind: 'dazed', slot, scatter: {space, coins}[] }`, `{ kind: 'flag', flag, value }`, `{ kind: 'teleport', slot, to, via: 'cannon'|'pipe'|'bouncer'|'gem' }`, and so on.

### 7.3 Movement algorithm (`Pathing.ts` + `BoardRules.ts`)

```
remaining = rollTotal + thunderBonus
while remaining > 0:
    options = enabledNext(currentSpace, flags)      // filters edgeFlags
    if options.length > 1: → Decision{junction}; resume here after the answer
    move to options[0] (or the chosen one); emit hop
    if space is passing:*  → resolve its interaction (may raise a Decision); DO NOT decrement
    else                   → remaining -= 1
    pick up coinPiles[space] if present (emit coins)
land on currentSpace → resolve landing effect (§7.5)
```

- A walk can never **end** on a passing space, because passing spaces don't decrement `remaining`.
- `passing:door` with the door flag closed: if the player has a Key, raise `useKey`. If they use it, set the flag (the door stays open for everyone) and consume the Key. Otherwise the door's edge stays disabled. The door is modelled as the only entrance to the shortcut, so `enabledNext` simply excludes the shortcut edge.
- `passing:star`: only active when `space === state.starSpace`. If `coins ≥ starPrice`, raise `buyStar`. If the player buys, emit `starBought` and relocate the star with `rng.board.pick(starSpots ≠ current)`.
- **Precompute** `Pathing.distances`: all-pairs BFS over the graph with all flags open. About 48² entries, done once at load. The AI and the validator use it.

### 7.4 Dice

- `roll` → phase `rolling`. `stopDie` → `face = profile[rng.board.int(0,5)]` for each die (Double Die = 2 dice, summed). Faces of 0 are legal (Green profile): the player doesn't move and lands on the current space again.
- The UI spins through the profile's faces as decoration. The face shown stops on the rules result, so presentation never decides it.

### 7.5 Landing effects and round end

| Space | Resolution (numbers live in `config/balance.ts`) |
|---|---|
| blue / red | `±3 × blueRedMultiplier`. The multiplier is ×2 in the last 5 rounds (PRD §4.2). If the twist wheel lands on "Blue/Red values double", it becomes ×4 for the rest of the match (decided, Q9). Coins are clamped to [0, 999]. |
| event | `Events.run(eventId)` → events, may raise Decisions (chest, toll) |
| lucky | `rng.board.weighted` over {coins 5/10, random item, swap with a random player} |
| item | random item from `ITEM_TABLE` weights. If 3 slots are full, discard the new one (emit `itemLost`). |
| chance | pick 2 distinct players and an outcome (swap coins / give 10 / swap stars [rare]) with `rng.board` |
| duel | Decision `duelTarget`. Store a pending duel, which runs after this turn (before the next player). |
| hazard | `heart −1` → if hearts = 0: Dazed (below) |

**Dazed:** `lost = floor(coins / 2)`. Split it across the 3 nearest landing spaces by BFS distance (ties broken by space id order), adding to `coinPiles`. Reset hearts to 3.

**Round end:** each `green` mark → `rng.board.pick(['blue','red'])`. The format comes from the counts (PRD §3.2). Selection: filter the registry by format, remove `recentMinigames`, then `rng.board.pick`. If the pool would be empty, ignore the recency rule.

**Last 5 rounds:** at the start of round `N−4` (only if N ≥ 5), the last-place player (fewest stars, then fewest coins, then highest slot) spins the twist wheel with `rng.board`.

**Bonus stars** (`Scoring.ts`): computed from `stats`. Ties go to all tied players (D13). Final ranking: stars, then coins, then a dice roll-off with `rng.board`.

### 7.6 Items (`Items.ts`)

Each item is `{ id, price, canUse(state, slot), use(state, slot): GameEvent[] }`. Items are used in `preRoll` only. Gem Warp swaps with a random *other* player. Star Compass teleports to the space just before `starSpace` (its predecessor along any incoming edge, picked deterministically by id order), so the next hop passes the Star Tower.

### 7.7 Board events (`Events.ts`)

Each event is a pure function `(state, slot, rng) → { events, decision? }`, plus a `presentation` key the Director uses (§12.2).

| Id | Rules |
|---|---|
| `lever_a` | Toggle `flags.lever_a`. That flips which of two edges is enabled on the one-way loop. |
| `cannon_launch` | Teleport to `rng.board.pick(spacesInZone(otherZone))` |
| `bouncer_up` | Teleport to the linked plateau space (`event` param `to`) |
| `pipe_tunnel` | Teleport to the linked pipe space |
| `bridge_toll` | Decision `bridgeToll`. If the player pays, `coins −5`. If they refuse, their next move starts reversed along the arrival edge (store `status.reverseOnce`). |
| `crusher_block` | `heart −1` to the active player and anyone else on this space |
| `treasure_chest` | Decision `chestPick`. The contents are shuffled with `rng.board` **before** the pick, so the pick can't be gamed. |

---

## 8. Board data, authoring and validation

### 8.1 JSON format (extends PRD §4.7)

```jsonc
{
  "id": "sunny-isles", "gridSize": 2,
  "islands": [                                   // auto-tiled terrain (D7)
    { "zone": "meadow", "top": "grass", "height": 2,          // layers: top + (height-1) below
      "cells": ["0,0:8,6", "9,2:11,4"],                       // x0,z0:x1,z1 rectangles, inclusive
      "holes": ["3,3"], "dirtTop": ["2,1", "3,1", "4,1"] }    // dirt-topped cells inside a grass island
  ],
  "terrain": [ { "asset": "Cube_Grass_Single", "cell": [14,0,2] } ],   // optional manual extras
  "props":   [ { "asset": "Tree_Fruit", "pos": [3.1, 1, -2.4], "rotY": 45, "scale": 1 } ],
  "spaces":  [ { "id": "s01", "type": "blue", "cell": [2,0,0], "next": ["s02"], "zone": "meadow" } ],
  "links":   { "pipe_a": ["s19", "s33"], "bouncer_a": ["s24", "s27"] },
  "starSpots": ["s15","s28","s36","s44"], "startSpace": "s01",
  "cameraBounds": { "min": [-4,0,-4], "max": [40,12,30] }
}
```

### 8.2 Coordinates (fixes an ambiguity in the PRD)

- Terrain cell `(x, y, z)` → world centre `(2x, 2y, 2z)`. Its top surface is at `2y + 1`.
- **`space.cell` is the terrain cell under the space.** The disc's centre is `(2x, 2y + 1.01, 2z)`. The 0.01 lift avoids z-fighting with the grass top at 0.996 + overhang.
- `props[].pos` is a world position. `BoardBuilder` adds pivot correction from the manifest (§9.4), so authors give the point on the ground where the prop stands.

### 8.3 Auto-tiling (`board-view/Autotile.ts`)

For each island, build the filled-cell set and compute a 4-neighbour **exposure mask** (N = −Z, E = +X, S = +Z, W = −X) for every cell.

| Exposed sides | Piece (top layer, grass) | Rotation |
|---|---|---|
| none | `Cube_Grass_Center` | 0 |
| 1 | `Cube_Grass_Side` (base exposure +Z) | rotate +Z onto the exposed side |
| 2 adjacent | `Cube_Grass_Corner` (base exposure −X & +Z) | rotate the pair onto the exposed pair |
| 2 opposite | `Cube_Grass_1x1Center` (base ±Z) | 0 or 90° |
| 3 | `Cube_Grass_1x1End` (base −X, ±Z) | rotate the closed side to match |
| 4 | `Cube_Grass_Single` | 0 |

Rotation convention: `rotation.y = θ` maps +Z → +X at θ = +90°. So a Side whose exposure must face +X uses θ = 90°, −Z uses 180°, and −X uses 270°. For corners, base {−X,+Z} becomes {+Z,+X} at 90°, {+X,−Z} at 180° and {−Z,−X} at 270°.

- **Tall islands (height ≥ 2)** use the `_Tall` family per layer: top = `*_Corner_Tall / *_Side_Tall / *_Center_Tall`, middle layers = `*_CornerCenter_Tall / *_SideCenter_Tall` (interior cells get **nothing**, since they're never visible), bottom = `*_CornerBottom_Tall / *_SideBottom_Tall / Cube_Grass_Bottom_Tall`. The pack has no 1-wide tall pieces. The validator rejects tall islands with 1-wide strips (use single-height for bridges of land).
- **Dirt-topped cells** use the `Cube_Dirt_*` equivalents. The concept's checkerboard of green and brown tiles comes from `dirtTop` plus a **tint variant**: every other grass cell uses a cloned material 6% darker (`materials.variant(mat, 'alt')`). That's still one draw call per variant after merging.
- Output: a list of `{assetId, matrix}`. `BoardBuilder` merges them per zone × material (§19.2).
- Unit-test the mask → piece table (pure function, no three.js: it returns asset ids and angles).

### 8.4 Validation (`board/validate.ts`, run in tests and by `npm run validate:board`)

The validator fails with a list of readable errors when any of these is violated:
- Every asset id exists in the manifest.
- Space ids are unique, every `next` points to an existing space, and every space is reachable from `startSpace`.
- Every space has at least one outgoing edge. The graph contains a cycle through `startSpace` (the board loops).
- About 48 spaces (warn outside 40–56), exactly 3 junctions, the counts per type match the PRD's intent, and there are exactly 4 `starSpots`, each a `passing:star`.
- Each star spot is **12–20 landing-steps** from `startSpace` by BFS (PRD §13).
- Every `edgeFlags` flag is produced by some event. Every `links` entry is a pair of existing spaces.
- Each space's `cell` has a terrain cell under it, and two spaces never share a cell.
- No tall island has a 1-wide strip (§8.3).

---

## 9. Asset pipeline and AssetRegistry

### 9.1 Build step (`scripts/build-assets.ts`, D9)

Input: `docs/asset-index.json`, with each `gltf.path` rewritten from `public/assets/platformer-game-kit` to `assets-src/platformer-game-kit`.

For each asset that is **not** a duplicate (`duplicateOf` absent):
1. Read it with `NodeIO` (register `ALL_EXTENSIONS`).
2. Transform with `dedup()`, `prune()`, then `meshopt({ encoder: MeshoptEncoder, level: 'medium' })`. **No `simplify`**, which would distort the low-poly look, and **no `instance`/`join`**: the game does its own batching.
3. Write `public/models/<id>.glb`. The file names have no spaces and no external `.bin`.

`--passthrough` mode skips steps 1–3 and copies the `.gltf` (and `Cube_Dirt_Center_Tall.bin`) to `public/models/<id>.gltf`. Use it if the optimiser misbehaves. The runtime doesn't care which mode ran.

It then emits `src/assets/manifest.gen.ts`:

```ts
export const MANIFEST = {
  Character: { url: '/models/Character.glb', category: 'characters', rigged: true,
               bounds: { min: [-1.699, 0.01, -0.737], max: [1.699, 3.76, 0.826] }, pivot: 'bottom',
               clips: ['Death','Duck','HitReact','Idle', /* … */ 'Yes'] as const },
  // … 109 entries
} as const;
export type AssetId = keyof typeof MANIFEST;
export type ClipOf<A extends AssetId> = (typeof MANIFEST)[A] extends { clips: readonly (infer C)[] } ? C : never;
```

The result: a typo in an asset id or clip name (`'HitReceive'` vs the pack's `'HitRecieve'`) is a **compile error**, and no file path is ever hard-coded (PRD Appendix B). The loader needs `setMeshoptDecoder(MeshoptDecoder)` (§9.2).

Expected size: glTF→GLB alone removes the 33% base64 overhead (6.3 MB → about 4.7 MB). Meshopt typically reduces geometry another 2–4×. **Measure this in M0** and record it in `PROGRESS.md`. It was not measured while writing this TDD.

### 9.2 AssetRegistry (`assets/AssetRegistry.ts`)

```ts
class AssetRegistry {
  constructor(manager: THREE.LoadingManager);       // GLTFLoader with setMeshoptDecoder(MeshoptDecoder)
  preload(ids: readonly AssetId[], onProgress?: (p: number) => void): Promise<void>;
  get(id: AssetId): LoadedAsset;                     // throws if not preloaded (catches missing preloads early)
  instance(id: AssetId, opts?: { scale?: number; recolor?: Recolor; castShadow?: boolean }): THREE.Object3D;
  clips(id: AssetId): THREE.AnimationClip[];         // shared, never cloned
  geometryParts(id: AssetId): { geometry: BufferGeometry; material: Material; matrix: Matrix4 }[]; // for merging/instancing
}
```

- One `GLTFLoader` and one cache: `Map<AssetId, Promise<GLTF>>`. Concurrent `preload` calls share the in-flight promise.
- **On load, normalise the GLTF once:**
  - Replace every material with `materials.canonical(mat)`, a cache keyed by `name|r,g,b` (§2). The result is a `MeshStandardMaterial` with `roughness 0.8` (PRD §7), `metalness 0`, `side: FrontSide`, and a saturation lift applied to its colour (§10.3).
  - Set `castShadow` / `receiveShadow` defaults per category (§10.2).
  - For skinned meshes, set `frustumCulled = false`. The bounding sphere is computed from the bind pose, and Jump and Death move the mesh off it (skill: animation/performance). There are at most about 12 skinned meshes on screen, so the cost is trivial.
- `instance()` always uses `SkeletonUtils.clone(gltf.scene)` (D10), applies scale and the pivot offset, and recolours by **cloning only the materials it changes** (§11.2).
- **Ownership rule:** geometry, canonical materials and clips belong to the registry and are **never disposed** by scenes or minigames. Scenes dispose only what they create: procedural geometry, recolour clones, canvas textures and merged geometries. Disposing a cached geometry from a clone forces a GPU re-upload and causes a hitch.
- `FrontSide` instead of the pack's double-sided materials halves the fragment work on closed meshes. **Verify in the asset viewer** that no single-plane piece disappears when seen from the camera's side: `Cube_*_Center_Tall` is a top quad, `SideCenter_Tall` is a +Z quad, and `Heart_Outline` and `Star_Outline` are thin. Keep a `DOUBLE_SIDED_IDS` list in `config/scales.ts` for any that do.

### 9.3 Loading phases

| When | What | Size (raw glTF) |
|---|---|---|
| Boot (behind the title screen) | Character, Coin, Star, Star_Outline, Heart, Heart_Outline, Thunder, Cube_Grass_Single, Cloud_1–3, Numbers_0–9, then bake portraits and icons (§14.3) | ≈ 1.4 MB |
| Setup screen (in the background) | Every asset referenced by `sunny-isles.json` and the board event models | ≈ 2.5 MB |
| Minigame intro screen | `def.assets` for the selected minigame (cached after the first time) | ≤ 0.6 MB each |

Before the first board frame and before each minigame's countdown, call `await renderer.compileAsync(scene, camera)` so shader compiles don't cause a hitch on the first frame (skill: performance). The board uses about 4 material variants per lighting setup, so this takes well under a second.

### 9.4 Placement (`assets/placement.ts`)

`place(obj, id, groundPoint)` applies the pivot rule from the manifest:

| `pivot` | Offset applied so `groundPoint` is where the model stands |
|---|---|
| `tile-center` | Not a prop. Tiles use cell maths (§8.2). |
| `bottom`, `bottom-sunk` | none |
| `above-origin` (Grass_1/2/3) | `y −= 1` (the pack pre-raised them by one tile half) |
| `center` | `y += −bounds.min.y × scale` (sits on the ground). For floating pickups, the caller adds a hover height. |
| `*-offcenter` | Additionally recentre X/Z: `−(min+max)/2 × scale`, unless the caller passes `keepPivot: true` (fences, signposts and the lever rotate about their authored pivot) |

### 9.5 World scale (`config/scales.ts`)

These are starting values that match the concept's proportions (a bunny is about 0.8 tile tall; a tile is 2 units). Tune them in the asset viewer (M0) and the board scene (M2). Never scatter scale literals elsewhere.

| Asset(s) | Scale | Resulting height |
|---|---|---|
| Character | 0.42 | 1.58 |
| Enemy, Skull | 0.9 / 0.9 | 1.48 / 1.34 |
| Crab, Bee | 0.8 | 1.21 / 1.50 |
| Tower | 0.32 | 4.7 (about 2 tiles) |
| Tree, Tree_Fruit | 0.4 | 3.45 |
| Bush, Bush_Fruit | 0.35 | 0.78 |
| Rock_1 / Rock_2 | 0.5 | 0.55 / 1.05 |
| Coin (board pickup and HUD) | 0.4 | 0.77 |
| Star (cutscene) | 0.6 | 0.86 |
| Chest, Cannon, Door | 0.5, 0.5, 0.6 | |
| Bouncer, Lever, Hazard_SpikeTrap | 0.6, 0.8, 1.0 (SpikeTrap is exactly one tile) | |
| Blocks, tiles, Bridge_*, Fence_*, Pipe_* | 1.0 (grid-native) | |
| Clouds | 1.0–1.6 (random per instance from `rng.cosmetic`) | |

---

## 10. Rendering and look

### 10.1 Renderer

```ts
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
// alpha: true is only for baking icons with transparent backgrounds (§14.3). In play, scene.background covers the canvas.
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));        // fill-rate cap (skill: performance)
renderer.toneMapping = THREE.ACESFilmicToneMapping;          // PRD. Compare with NeutralToneMapping in M2 (§10.3)
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;                // NOT PCFSoftShadowMap (deprecated r182)
// outputColorSpace already defaults to SRGBColorSpace. Leave it alone.
```

Resize: a `ResizeObserver` on the canvas container sets the size and the camera `aspect`, then calls `updateProjectionMatrix()`. The game is designed for 16:9 but must work from 4:3 to 21:9. The HUD corners are anchored with CSS, so they always fit.

### 10.2 Lights and shadows

- `HemisphereLight(sky #cfe8ff, ground #a3b86c, 1.2)` plus a `DirectionalLight(#fff4e0, 2.4)` sun from about (−0.5, 1, 0.35).
- **Shadow frustum follows the camera focus.** Each frame, the sun's `position` and `target` are offset by the camera's look-at point. Ortho bounds are ±18 units, `near 1`, `far 80`, and `mapSize 2048`. Snap the offset to whole shadow texels (`worldUnitsPerTexel = 36 / 2048`) to stop shadow shimmer while the camera pans. Set `normalBias 0.03`, `bias −0.0002` and `radius 3`.
- **Who casts shadows:** characters, enemies, props, coins, the die block and space discs (they're thin, so casting is cheap). Terrain **receives only**. This avoids self-shadow acne on the tile tops and halves the shadow pass.
- Minigames use the same light rig, with the shadow bounds fitted once to the arena. Shadows stay on `autoUpdate`, because characters always move. Keep the cost down with tight bounds, not by freezing the map.
- **Blob shadows:** add a radial-gradient blob under each character as well (skill: lighting, contact shadows). It reads as "grounded" during hops even when the real shadow is soft. It's one shared `CanvasTexture` and costs one draw per character.

### 10.3 Matching the concept

- **Sky:** `scene.background = CanvasTexture` with a vertical gradient (#5DB7F0 at the top → #FFF6E6 at the horizon) and `colorSpace = SRGBColorSpace`. A background texture without equirect mapping draws as a screen-space quad, which is exactly what a gradient needs. Add light fog (`scene.fog = new Fog(#e9f4ff, 60, 140)`) so distant clouds blend in.
- **Saturation lift without post-processing:** `materials.canonical()` converts each colour to HSL, multiplies S by 1.12 and L by 1.04, then converts back. This costs nothing per frame. PRD §7 asks for "a slight saturation lift", and post-processing would double the fill cost on integrated GPUs.
- **Tone mapping:** ACES darkens and shifts saturated mid-tones. In M2, take a screenshot with ACES and one with `NeutralToneMapping` next to `docs/concept/concept.jpeg`, keep the closer one, and note it in `PROGRESS.md`. It's a one-line switch.
- **Outlines:** the concept has none. Don't add them.

### 10.4 Procedural assets (not in the pack)

| Asset | Construction | Draw calls |
|---|---|---|
| **Space disc** | `CylinderGeometry(0.78, 0.82, 0.12, 32)` with groups: side = material by colour, top = `MeshStandardMaterial` with a `CanvasTexture` icon (256² per type, drawn by `iconCanvas.ts`: a disc with a lighter ring, the colour, and the icon glyph: `!`, clover, lightning bolt, `!?` starburst, spikes, duel glyph). One `InstancedMesh` **per space type** (9 types). | 9 to 18 |
| **Path lines** | One merged ribbon mesh along every graph edge: 0.18 wide, slightly off-white (#F4EBDC), 0.005 above the tile tops, with arrowheads at junctions, one-way edges and every 3rd edge. Built from the space graph in `pathRibbon.ts`. | 1 |
| **Die block** | A `BoxGeometry` with bevelled-looking faces from a 6-material face atlas: one 512² `CanvasTexture` sliced by UV per face, red with white rounded inner squares and **digits drawn on canvas**. That's simpler and lighter than placing `Numbers_*` models. The profile's faces are redrawn per player. | 1 |
| **Junction arrows** | `Arrow` model instances (dark, flat), pulsing scale, placed 1 unit along each option edge | ≤ 3 |
| **Floating "+3"** | HTML in the world-prompt layer (§14.2), not 3D text | 0 |

Every canvas texture sets `colorSpace = SRGBColorSpace` (it's colour data).

---

## 11. Characters and animation

### 11.1 `CharacterView`

```ts
class CharacterView {
  readonly root: THREE.Group;          // move/rotate this. The model is a child (scaled, pivot-corrected)
  constructor(reg: AssetRegistry, color: ColorId);
  play(state: AnimState, opts?: { fade?: number; once?: boolean }): Promise<void>; // resolves on 'finished' for once-clips
  update(dt: number): void;            // mixer.update(dt), called in frameUpdate
  faceTowards(x: number, z: number, dt: number): void;   // yaw damping. The model faces +Z
  attach(prop: THREE.Object3D, bone: 'Head' | 'Fist.R' | 'Torso'): void;
  dispose(): void;                     // mixer.stopAllAction(); mixer.uncacheRoot(model); recolour materials only
}
```

- One `AnimationMixer` per character. `clips(id)` is shared across all mixers (skill: animation, performance).
- Crossfades go through `action.reset().fadeIn(0.15).play()` on the new action and `fadeOut(0.15)` on the old one. One-shots use `LoopOnce` + `clampWhenFinished = true`, and the promise resolves on the mixer's `finished` event.
- Procedural overrides (squash/stretch on landing, look-at tilt) are applied to `root.scale` / `root.rotation`, **after** `mixer.update()`. Never write bone transforms before the mixer runs (skill: animation).

### 11.2 Recolouring (`assets/recolor.ts`)

```ts
type Recolor = Partial<Record<'Main' | 'Main2', string>>;     // keys are material names in Character.gltf
```

For each mesh, map over its material(s). If the material's name is in `Recolor`, clone it once per character (cached in the view) and set `color.set(hex)`. Three's colour management converts the sRGB hex values in the PRD to linear automatically. All other materials stay shared.

| Slot | Main (body) | Main2 (belly) | Accessory |
|---|---|---|---|
| P1 Bloo | #3FA9F5 | #8FD3FF | none (the classic look) |
| P2 Pip | #FF7EB6 | #FFC2DA | `Star` badge on `Torso` (scale 0.12) |
| P3 Sprout | #6CCB4A | #B6EE9A | `Fruit` on `Head` (scale 0.35) |
| P4 Ember | #FF9A2E | #FFD08A | `Heart` on `Head` (scale 0.2, tilted) |

Accessories address the "one model" risk (PRD §15) and help colour-blind players (Q4). Keep `Main_Light` (skin) at the pack colour on everyone (§1.2).

### 11.3 Clip map (`players/clipMap.ts`)

PRD §6 mapping, typed against `ClipOf<'Character'>`:

```ts
export const CHARACTER_CLIPS = {
  idle: 'Idle', hop: 'Jump', run: 'Run', walk: 'Walk', happy: 'Yes', wave: 'Wave',
  sad: 'No', hit: 'HitReact', dazed: 'Death', duck: 'Duck', punch: 'Punch',
  jumpUp: 'Jump', jumpAir: 'Jump_Idle', jumpLand: 'Jump_Land',
} as const satisfies Record<string, ClipOf<'Character'>>;
```

### 11.4 Movement is code-driven (clips are in place)

- **Board hop between spaces** (4 units apart on the grid, or 2 when adjacent): tween `root.position` over **0.40 s** along a parabola, peaking 0.9 units above the line, while playing `Jump` at `timeScale = 0.458 / 0.40`. The clip already lifts `Body` by 0.688 × 0.42 ≈ 0.29, so the code arc adds the rest. Tune the peak by eye. Land with a 70 ms squash (`scale.y 0.85 → 1`) and a dust puff.
- **Minigame running:** logic velocity drives position. The view picks `Idle` / `Run` by speed (cutoff 0.5 u/s) and crossfades. `Run` cycles at 0.708 s; set `timeScale = speed / RUN_SPEED_REF` (clamped 0.8–1.4) to limit foot sliding.
- `Death` moves `Body` back 0.7 × scale on Z. For "Dazed", play `Death`, hold it for 0.6 s, then crossfade to `Idle`. The root never moves, so there's no snapping back.

### 11.5 NPCs

`NpcView` is the same as `CharacterView`, without recolouring, using the monster clip set. Bee uses `Flying` as its idle and is placed at hover height by code. Clip names use the pack spelling `HitRecieve`. The manifest type enforces it.

---

## 12. Board presentation (Director and camera)

### 12.1 Director (`board-view/Director.ts`)

```ts
class Director {
  enqueue(events: GameEvent[]): void;
  get busy(): boolean;
  frameUpdate(dt: number): void;     // runs the head of the queue
}
```

- Every `GameEvent` kind maps to an async handler (`hop`, `coins`, `heart`, `starBought`, `teleport`, `flag`, `dazed`, …) that awaits tweens and clips, then resolves.
- `BoardTurn` loop: when `!director.busy` and the phase needs a command, ask the **controller** of the active slot (the human UI or `BoardAI`). Apply the command, then `enqueue(apply(state, cmd))`. CPUs wait an extra 350 ms before acting so humans can follow.
- A **fast-forward** setting (Options, plus debug `F3`) multiplies the Director's time by 3 and skips non-essential beats. CPU-only stretches feel much shorter with it on.
- The Director never reads `BoardState` to decide *what* happened, only to look up positions. That separation keeps headless simulation and the replay identical to what is shown on screen.

### 12.2 Event presentations

| Event | Beats (≈ duration) |
|---|---|
| Blue/Red | disc flash + `happy`/`sad` + floating ±N + HUD coin roll (0.9 s) |
| Star purchase | camera push-in, Star model spins up from the Tower, `wave`, then star relocation fly-over to the new spot (3.5 s, skippable with A) |
| Lever | `Lever_On/Off` clip, arrow decals rotate on the affected edges (1.2 s) |
| Cannon / Pipe / Bouncer | clip on the prop, the character follows a 3-point `CatmullRomCurve3` arc to the target, camera follows (1.5–2.5 s) |
| Crusher Block | `Enemy` on the brick block plays `Bite_InPlace`, the block drops 1.5 units in 0.15 s, screen shake (respects the Options toggle), `hit` (1.2 s) |
| Chest | 3 chests appear, the player picks one, `Chest_Open`, reveal (2 s) |
| Dazed | `dazed`, coins burst out as instanced `Coin`s along arcs to the 3 target spaces, a skull puff (`Skull` scaled 0.3 that fades out) (2 s) |

### 12.3 Board camera (`BoardCamera.ts`)

- A perspective camera, FOV 35°, pitch 50°, yaw 0, distance 22 (tuned to frame about 5×3 tiles like the concept).
- It follows a **focus point** (the active character) with critical damping, `MathUtils.damp(…, λ = 4, dt)`, clamped to `cameraBounds`.
- Modes: `follow`, `map` (free pan with stick/WASD, zoom with B/Shift or a trigger, distance 22–60), `cutscene` (scripted `CatmullRomCurve3` position and look-at curves). The intro fly-over is a 6 s cutscene ending on the star spot.
- Screen shake is an additive offset that decays exponentially, driven by `rng.cosmetic`.

---

## 13. Input

### 13.1 `InputManager`

```ts
interface ButtonState { down: boolean; pressed: boolean; released: boolean } // pressed/released = edge this tick
interface PlayerInput { move: { x: number; y: number }; a: ButtonState; b: ButtonState; pause: ButtonState }

class InputManager {
  bind(slot: number, device: DeviceRef): void;       // set by the Setup screen join flow
  sample(tick: number): void;                        // once per fixed tick, BEFORE logic
  get(slot: number): Readonly<PlayerInput>;          // humans: devices. CPUs: their policy's output
  setCpu(slot: number, policy: () => PlayerInput): void;
  record(): InputLog; replay(log: InputLog): void;   // determinism tooling
}
```

- **Keyboard:** listen to `keydown`/`keyup` on `window` using **`event.code`** (layout-independent: `KeyW`, `ShiftLeft`, `ShiftRight`). **Latch presses**: a key that goes down and up between two ticks still reports `pressed` on the next tick. `preventDefault()` for Space, the arrow keys and Enter while the canvas has focus (otherwise the page scrolls). On `blur`, clear all keys.
- **Gamepads:** `navigator.getGamepads()` is polled in `sample()`. Use only `mapping === 'standard'` pads: `buttons[0]` = A, `[1]` = B, `[9]` = Start, `[12–15]` = D-pad, `axes[0..1]` = left stick with a 0.25 radial deadzone. Browsers expose a pad only after a button press (Firefox and Safari especially), and the "Press A to join" flow covers that naturally. Keep slots bound by `gamepad.index`, and if a pad disconnects, pause and show "Reconnect controller P2".
- **Move vector:** for keyboard, normalise diagonals. For menus, convert to discrete directions with repeat: 350 ms initial delay, 120 ms repeat.
- **Known limitation:** two players on one keyboard can hit key-rollover ghosting on cheap keyboards (for example WASD + Space with the arrows held). Document it in Options and recommend gamepads. No code fix exists.

### 13.2 Menus

Menus are driven by the same `PlayerInput` (P1 or the active player) through a small focus manager in `ui/store.ts`. The mouse works too (pointer events on buttons), but it is not required anywhere.

---

## 14. UI overlay and audio

### 14.1 Structure

- `#app` contains `<canvas>` and `<div id="ui">` (`position: absolute; inset: 0; pointer-events: none`). Interactive panels set `pointer-events: auto`.
- `ui/store.ts` holds the signals that the UI reads: `screen`, `hud` (per player: coins, stars, hearts, items, portrait URL), `roundLabel`, `prompt` (the current Decision), `toast`, `minigameIntro`, `results`. `Game` writes the signals. Components never import the rules engine.
- **HUD coin roll:** a component tweens its displayed number towards `hud.coins` over 0.4 s, so the rules stay instant and the presentation smooth.
- Font: `import '@fontsource/fredoka/600.css'` and `700.css` in `main.ts`. Panels: `rgba(20,24,32,0.72)`, radius 18px, white text, gold numbers `#FFC83D` (from the concept).

### 14.2 World-space prompts (`ui/world/WorldPrompt.tsx`)

Junction arrows are 3D (§10.4). Floating "+3" text, the step counter above a character's head, and name tags are HTML elements positioned each frame. `projectToScreen(vec3) → {x, y, visible}` runs in `frameUpdate` and writes `element.style.transform` **directly**, not through signals, to avoid 60 renders per second. Each element is pooled (§19).

### 14.3 Baking portraits and icons (`assets/bake.ts`, D11)

At boot, behind the loading overlay:
1. Build a tiny scene with no `background`: the target model, a key light plus hemisphere light, and `renderer.setClearColor(0x000000, 0)` (the renderer is created with `alpha: true`, §10.1). Restore the clear colour afterwards.
2. For each item (4 portraits: recoloured `Character` bust, posed on `Idle` frame 0.3 s; icons: `Coin`, `Star`, `Star_Outline`, `Heart`, `Heart_Half`, `Heart_Outline`, `Thunder`, `Key`, `Gem_Pink`, `Numbers_2`), set a scissor/viewport of 256×256 and render it to the **main canvas**. **In the same task**, `ctx.drawImage(renderer.domElement, …)` copies it into a 2D canvas (the drawing buffer is still valid before the browser composites, so `preserveDrawingBuffer` isn't needed). Then `canvas.toBlob → URL.createObjectURL`.
3. Store the URLs in `hud` signals. The HUD uses plain `<img>` elements.

This gives the same tone mapping and colour space as the game, with no second WebGL context and no image assets.

### 14.4 Audio (`core/AudioBus.ts`)

- One `AudioContext`, created on the first user gesture (the Title "Play" button or a key or pad press). Call `ctx.resume()` there, because browsers block autoplay. Graph: `source → sfxGain | musicGain → masterGain → destination`. Volumes persist through `storage.ts`.
- `play(id, { pitchJitter?, volume? })` uses `AudioBuffer`s decoded at boot. Placeholder SFX are generated by a tiny WebAudio synth (`blip`, `coin`, `hurt`, `jump`, `star`, `drum`) so M1–M9 never block on audio files. Real CC0 files (for example Kenney packs) replace them in M10. Each entry in `public/audio/CREDITS.md` is tagged `PLACEHOLDER` until reviewed.
- Music: one board loop and one minigame loop, streamed through `HTMLAudioElement → MediaElementSource → musicGain`.

---

## 15. Minigame framework

### 15.1 Lifecycle

`MinigameSelect` (rules pick and roulette UI) → `MinigameIntro` (preload `def.assets`, build the arena, `compileAsync`, players toggle Practice/Ready; practice runs the real game in a sandbox with no payout) → `MinigamePlay` (3-2-1-GO, fixed-step `update`, FINISH banner) → `MinigameResult` (placements, payouts applied through a board command `minigameResult`) → `RoundEnd`.

The board scene is **kept alive and not rendered** during minigames. Character views are re-parented into the minigame scene and back. An `Object3D` has one parent, so this is a plain `add()`, and returning to the board is instant.

### 15.2 Interface (PRD §10.4, amended)

```ts
export type MinigameFormat = 'ffa' | '1v3' | '2v2' | 'duel';

export interface MinigameDef {
  id: string; title: string; formats: MinigameFormat[];
  instructions: string; controls: { a?: string; b?: string; move?: string };
  durationSec: number;
  assets: readonly AssetId[];                                  // typed (§9.1)
  create(ctx: MinigameContext): MinigameInstance;
  cpuPolicy(view: CpuView, slot: number, difficulty: Difficulty, rng: Rng): PlayerInput; // ★ explicit
  simulate(players: SimPlayer[], format: MinigameFormat, rng: Rng): MinigameResult;     // ★ headless (§18.3)
}

export interface MinigameContext {
  scene: THREE.Scene; camera: THREE.PerspectiveCamera;
  players: MinigamePlayer[];      // slot, team (0|1 or null for FFA), color, view: CharacterView, input: () => PlayerInput
  assets: AssetRegistry; rng: Rng; audio: AudioBus; format: MinigameFormat;
}

export interface MinigameInstance {
  start(): void;
  update(dt: number): void;       // fixed 60 Hz. Logic only (reads inputs, advances logic state)
  render(dt: number, alpha: number): void; // ★ frame rate. Syncs views, interpolates, plays clips
  isFinished(): boolean;
  getResult(): MinigameResult;    // { placements: number[][]; winners: number[] } (slot indices)
  dispose(): void;                // removes its objects. Disposes ONLY what it created (§9.2)
}
```

- **Per-game folder split:** `logic.ts` holds pure state + `step(state, inputs, rng)` (lint-guarded like `board/`). `view.ts` holds three.js objects mirroring that state. `cpu.ts` holds the policy. `index.ts` holds the `MinigameDef` wiring them together. That makes every game's rules unit-testable (PRD Appendix B: "at least one logic test").
- `simulate()` returns placements from a skill model: each CPU gets `score = skill(difficulty) + rng.normal × σ`, with game-specific shapes (survival games sort by score; team games compare team averages). It never builds a scene.

### 15.3 Payout rules (shared, `Scoring.ts`)

FFA: placements give +10 / +5 / +2 / 0, with ties sharing the higher reward. 1v3 and 2v2: each winner gets +10. Duel: the wager moves. The payout is a board command, so `stats.minigameCoins` updates in one place.

### 15.4 Shared kit (`minigames/kit/`)

| Module | Contents |
|---|---|
| `KinematicBody` | A capsule approximated as a cylinder (r 0.35, h 1.6 at character scale), with velocity, gravity −30, jump impulse 11, coyote time 80 ms, ground check against the arena floor and AABBs, and knockback impulses with friction. Deterministic. |
| `collide.ts` | cylinder–cylinder push-apart (players), cylinder–AABB (blocks, crates), sphere–cylinder (cannonballs, bombs, coins), ray–plane |
| `Arena` | builds a floor from tiles (reuses `Autotile`), kill-plane at y < −6, fixed camera framing helper `frameArena(bounds)` |
| `Countdown` | the 3-2-1-GO / FINISH sequence (UI signals plus SFX). Logic starts on GO. |
| `Spawner<T>` | a deterministic timeline: `at(tick, fn)`, `every(ticks, fn)`, difficulty ramps |
| `Interp` | prev/curr transform buffers per entity for `render(alpha)` |
| `pool.ts` | generic object pool (coins, cannonballs, bombs, particles) |

### 15.5 Per-minigame technical notes

| Game | Logic model | View notes | CPU policy | Watch out for |
|---|---|---|---|---|
| Coin Shower | falling entities on a seeded timeline, pickup radius test | `InstancedMesh` of Coin (up to 60), Bomb pool | move to the nearest coin whose landing point is ≥ 1.2 away from any bomb's landing point | spawn rate per player count, so 2 vs 4 players stays fair |
| Spike Floor Frenzy | 6×6 tile grid, pattern generator (rows, rings, random) with telegraph ticks → active ticks | one `Hazard_SpikeTrap` per tile (36 skinned meshes, each with its own mixer: drive `SpikeTrap_Activate` by setting `action.time` from logic) | flee to the safest tile (most ticks until it fires), path through safe tiles | 36 mixers cost about 0.3 ms. Fine. Don't clone 36 sets of materials. |
| Saw Hop | the blade's angle advances by ω(t). Hit = the blade crosses a player's angle while the player's feet are below the blade's top | `Hazard_Saw` on a pivot arm. Round platform from tiles. | jump when the blade's angular distance is < ω × (reaction + noise) | jump timing on 120 Hz displays → logic is fixed-step anyway |
| Block Bop | block grid at height 3.2, head-bump test when vy > 0 | `Cube_Question` / `Cube_Exclamation` / `Cube_Crate`, bounce tween on hit, coin pop | go to the highest-value reachable block not claimed by a closer player | crates are decoys: they cost a stun of 0.5 s |
| Digit Recall | a sequence of digits shown for N ticks, then players must stand on tiles 0–9 in order | `Numbers_0..9` float above the tiles (scale 1.2), flashing | difficulty = probability of remembering each element correctly | the floor is 5×2 tiles. Show the sequence length on the HUD. |
| Cannon Crossfire (1v3) | the solo player aims 2 cannons (yaw only) and fires with A (cooldown 0.8 s). Cannonball = ballistic sphere. | `Cannon` ×2, Cannonball pool | solo: lead the nearest target. Team: flee from predicted impact points. | the team wins if anyone survives 30 s |
| Key Keeper (1v3) | tag = cylinder overlap. The holder runs 20% faster. Bushes and rocks are AABB obstacles. | `Key` attached to `Fist.R` of the holder | holder: maximise its distance from the chasers' centroid while staying in bounds. Chasers: pursuit with interception. | stalemates in corners → arena has no concave corners |
| Bridge Builders (2v2) | discrete slots across a gap. The carrier picks up crates from a pile and hands them over. The builder places a crate into the next slot (A). | `Bridge_Modular`(_Center) segments appear when filled. `Cube_Crate` is carried on `Fist.L/R`. | a role-based state machine | no physics needed: the bridge is slot-based (D3) |
| Crab Stampede (2v2) | lanes × waves on a timeline. Crab = moving AABB. A hit eliminates the player. | `Crab` `Walk` clip (instanced is impossible for skinned meshes; use a pool of 12 clones) | lane-hop to the lane with the latest incoming crab | 12 crab mixers. Pause off-screen ones. |
| Bounce Brawl (Duel/FFA) | knockback impulse from `Punch` (active frames 0.25–0.45 s of the clip, mapped to ticks). Edge of the mesa = kill-plane. Bouncers launch players upward. | `RockPlatforms_Medium` as the arena, `Bouncer` ×2 | approach the nearest rival, punch when in range, keep away from the edge | knockback tuning: 30–60 minutes of play-testing budgeted in M7 |

---

## 16. CPU AI

### 16.1 Board AI (`players/ai/BoardAI.ts`, pure)

`decide(state, slot, difficulty, rng.cpu): Command`. It answers whatever `legalCommands` allows.

| Decision | Easy | Normal | Hard |
|---|---|---|---|
| Junction | random | if coins ≥ starPrice: shorter path (BFS distance) to `starSpace`, else more blue spaces in the next 6 | expected value over the next 10 spaces: +star, +blue, −red, −hazard (by heart risk), +shop when it needs an item |
| Buy star | always if affordable | always | always (keeping coins for a toll is rarely worth it) |
| Shop | never | buy Thunder Dash if ≤ 6 from the star with coins ≥ star + 5 | value table: Key if a door is on the best path, Star Compass if coins ≥ 40 |
| Use item | random 30% | at once if it helps reach the star this turn | simulates the roll distribution over items to choose |
| Duel target | random | the richest opponent | the opponent it is most likely to beat, weighted by wager |

### 16.2 Minigame CPU noise (defines PRD §10.6)

Each policy outputs an *intended* `PlayerInput`. `CpuDriver` wraps it:
- **Reaction delay:** the policy sees the logic state from `delay` ticks ago (a ring buffer). Easy 27 ticks (450 ms), Normal 15, Hard 7.
- **Noise:** with probability *p* (0.30 / 0.15 / 0.05) per decision window (every 12 ticks), the move direction gets a random rotation of ±60° and button presses get ±6 ticks of jitter. All randomness comes from `rng.cpu:slot`.
- This keeps difficulty a property of the driver, so each game's policy is written once.

---

## 17. Milestone plan

The PRD's order, with tasks, exit tests and the risks each milestone retires. Each milestone ends with a passing `npm test`, a playable build and an updated `docs/PROGRESS.md`.

**M0 Project setup and asset pipeline (retires: tooling, asset size and URLs)**
- `git init`. Scaffold (§3.2), ESLint/Prettier/Vitest config, folder skeleton (§4).
- Move the kit to `assets-src/`, the index to `docs/asset-index.json` and the concept and previews to `docs/concept/`. Write `scripts/build-assets.ts` (both modes). Generate the manifest.
- `AssetRegistry` with the meshopt loader, material canonicalisation and `instance()`.
- **Asset viewer** at `/debug/assets` (a second Vite entry `debug/assets.html`): a grid of every manifest entry, orbit camera (`OrbitControls`), clip dropdown, pivot/bounds helpers, scale slider that prints the `scales.ts` line, FrontSide/DoubleSide toggle.
- Exit tests: the viewer shows all 109 models. Every animated asset plays every clip. Record the GLB total size and the side/corner orientation check (§2) in `PROGRESS.md`. Update `CLAUDE.md` with the real commands.

**M1 Character and input (retires: recolouring, clip mapping, gamepads)**
- `CharacterView`, recolouring, accessories, clip map, `InputManager` (keyboard ×2 + 4 pads, latching, join flow test page), `Loop` with fixed step and interpolation.
- A test scene: 4 bunnies on a tile floor, each driven by its own input slot, run/jump with `KinematicBody`.
- Exit tests: the 4 colours are distinct, faces stay tan, there's no foot sliding at run speed, and two keyboards plus one pad work at once. Unit tests cover input edge latching.

**M2 Board rendering (retires: autotiling, draw calls, look)**
- Author `sunny-isles.json` v0. Start with a rough graph that passes the validator. Art polish comes later.
- `Autotile`, `BoardBuilder` (merge per zone × material, instanced discs, path ribbon, props), lights and shadows, sky, `BoardCamera` follow/map/intro.
- Exit tests: draw calls < 200 and triangles < 300k on the F1 overlay. A side-by-side screenshot with the concept (tone-mapping choice made, §10.3). The validator passes.

**M3 Board rules, pure (retires: rules ambiguity, determinism)**
- `types`, `BoardState`, `BoardRules`, `Pathing`, `Items`, `Events` (rules only), `Scoring`, `rng`, `validate`. Unit tests for every row of §7.5–§7.7, movement with passing spaces, junction resume, Dazed scatter and round-end colour logic.
- `scripts/simulate.ts` with a stub `simulate()` (random placements).
- Exit tests: ≥ 90% coverage on `src/board`. The determinism test passes. 1,000 simulated matches run in < 30 s.

**M4 Turn flow and HUD**
- The `Game` state machine through `BoardTurn` and `RoundEnd` (minigames stubbed as "random result" screens), `Director` handlers for the core events, HUD with baked portraits and icons, die block, junction arrows, the star and shop modals, `BoardAI` Easy.
- Exit tests: a 4-CPU round plays to the end unattended. A human can play a full turn with keyboard and with a pad.

**M5 Minigame framework**
- The kit (§15.4), intro/practice/ready, countdown, results and payouts, format selection, recency rule, debug "force minigame". **Coin Shower** and **Spike Floor Frenzy** with CPU policies and logic tests.
- Exit tests: both games run in FFA with 0–4 humans. Board → minigame → board round-trips 10× without leaking (`renderer.info.memory` stable).

**M6 Complete loop**
- Bonus stars, the final results podium (tile stacks 3/2/1), Last 5 rounds twist, Play Again, Pause, the Options skeleton.
- Exit test: a full 10-round match from Title to Results with 4 CPUs and no console errors. Run it overnight in a loop with the `?autoplay=1&seed=N` debug flag.

**M7 Remaining minigames.** The 8 games in this order: Saw Hop, Block Bop, Digit Recall, Key Keeper, Cannon Crossfire, Crab Stampede, Bridge Builders, Bounce Brawl (the hardest last). Each needs a policy, a logic test and `simulate()`.

**M8 Board events.** Lever, Cannon, Bouncer, Pipe Tunnel, Bridge Toll, Crusher Block, Chest, Key Door: the presentation beats (§12.2), with the rules already in place from M3. Debug "teleport to space" covers acceptance.

**M9 AI and balance.** Normal/Hard board AI, CPU noise tuning, `npm run sim` against PRD §13 targets. Change only `config/balance.ts`.

**M10 Polish.** Juice, real audio, options, performance pass (§19), bug bash, the PRD §12 acceptance checklist.

**Fast path.** M0 → M1 → M3 can start in parallel with M2, because the rules don't depend on rendering. If two agents or sessions are available, run M2 (view) and M3 (rules) side by side. They meet in M4.

---

## 18. Testing strategy

### 18.1 Unit tests (Vitest, `environment: node`)
- `tests/board/*`: one `describe` per rule group. Fixtures are tiny hand-made graphs (5–10 spaces) built with a `makeBoard()` helper, not the real board. Use `rng` seeded with fixed values, and force dice with a `ScriptedRng` test double.
- `tests/core/rng.test.ts`: sequence snapshots per seed (protects against accidental algorithm changes).
- `tests/board-view/autotile.test.ts`: mask → piece/rotation table.
- `tests/minigames/<id>.test.ts`: `step()` with scripted inputs, for example "a player standing still in Saw Hop is eliminated within 3 rotations".
- `tests/boards/sunny-isles.test.ts`: runs `validate()` on the real board file.

### 18.2 Determinism
- `match.determinism.test.ts`: two headless CPU-only 10-round matches with seed 1234 → identical `hashState`. A third with seed 1235 → a different hash (guards against an RNG that is accidentally constant).
- `minigame.determinism.test.ts`: for each game, run its `logic.ts` for 30 s twice with recorded CPU inputs and the same `rng.minigame` seed → identical results.

### 18.3 Simulation (`npm run sim`)
`scripts/simulate.ts --matches 1000 --ai normal --rounds 10 --seed-base 1` runs `BoardState` with `BoardAI` and `def.simulate()` and prints the PRD §13 metrics: average stars per player, coins earned from minigames per round, the last-place comeback rate, and the turns needed to reach the first star. Writes `sim-report.json`. M9 is done when every metric is inside its target band.

### 18.4 Browser smoke checks
A manual checklist per milestone in `PROGRESS.md`, plus optional Playwright scripts (the Playwright MCP tools are available in this environment) that load `/?autoplay=1&seed=7&fast=1` and assert that no console errors appear within 120 s.

---

## 19. Performance plan

### 19.1 Budgets (PRD §10.7)

60 fps at 1080p on an integrated GPU from 2020. < 200 draw calls and < 300k triangles on the board. First interaction < 5 s. No GC spikes.

### 19.2 Board draw-call estimate

| Group | Technique | Calls |
|---|---|---|
| Terrain (4 zones × about 6 materials: Green_Light ×2 variants, Dirt_1/2/3, Rock) | merged per zone × material | ≈ 24 |
| Static props (trees, bushes, rocks, fences, tower, bridges, about 25 materials) | merged per zone × material | ≈ 45 |
| Animated props (lever, cannon, bouncer, chest, crab, enemy, bee) | individual clones | ≈ 20 |
| Space discs | `InstancedMesh` per type × 2 groups | ≤ 18 |
| Path ribbon + arrows | merged + instanced | 2 |
| Characters (4 × about 11 primitive/material pairs) | clones | ≈ 44 |
| Coins, clouds, grass tufts | `InstancedMesh` each | ≈ 6 |
| **Main pass total** | | **≈ 160** |
| Shadow pass (casters only, inside the tight frustum) | | ≈ 60–90 |

The shadow pass makes the total about 230–250 calls per frame. This breaks the 200 budget if the PRD's "draw calls" includes shadows. **Mitigation, in order:** (1) merge the static props' shadow casters into a single depth-only merged mesh per zone, with `castShadow` on the merged group and the colour meshes not casting, which saves about 40; (2) clouds don't cast; (3) freeze the static-only shadow map when the camera is still. Measure in M2 before optimising.

### 19.3 Rules of thumb
- Merging is per zone, not one merge for the whole board, so frustum culling still drops whole zones (skill: performance).
- Set `matrixAutoUpdate = false` and call `updateMatrix()` once on every static object.
- Never allocate in `update`/`render`: module-scope scratch `Vector3`/`Matrix4`, pools for coins, cannonballs, bombs, particles and floating text, no closures per frame, no `array.map`/`filter` in hot loops.
- `await renderer.compileAsync(scene, camera)` before the board's first frame and before each minigame's GO (§9.3).
- Pause mixers of off-screen NPCs. Characters off-screen still update (they're cheap and visible again soon).
- Keep the pixel ratio ≤ 2. Add an Options setting "Performance mode": ratio 1, shadow map 1024, no blob shadows.
- Watch the F1 overlay (`renderer.info.render.calls`/`triangles`, read **after** `render()`; `renderer.info.memory`; `programs.length`). Leaks show up as `memory.geometries` growing across board ↔ minigame round-trips.

---

## 20. Debug tools

PRD §14, made concrete. Everything is compiled in only when `import.meta.env.DEV` or `?debug=1` is set.

| Key or flag | Feature |
|---|---|
| `F1` | overlay: FPS, frame ms, draw calls, triangles, geometries, textures, programs, state machine state, seed, tick |
| `F2` | command console (`debug/commands.ts`): `coins 2 +50`, `stars 0 3`, `item 1 key`, `dice 6` (forces the next roll via `ScriptedRng` hook), `tp 3 s28`, `round 9`, `mg saw-hop 1v3`, `flag lever_a on`, `seed 42` |
| `F3` | Director fast-forward ×3 |
| `F4` | toggle shadow-camera helper and space-id labels |
| `?seed=N` | fixed match seed |
| `?autoplay=1` | all slots CPU and skip intros (overnight soak test, M6) |
| `?replay=<file>` | replay a recorded input log |
| `/debug/assets` | asset viewer (M0) |
| (stretch) board editor | click a tile to log its JSON cell. Shift-click to log a space stub. |

---

## 21. Risk register

| Risk | Likelihood / impact | Mitigation | Owner milestone |
|---|---|---|---|
| Desync between rules and visuals (the Director shows something the rules didn't do) | M / H | The Director only plays events. The headless sim and the view share `apply()`. Soak test with `?autoplay`. | M4, M6 |
| Minigames take longer than planned (10 games) | H / M | The shared kit (§15.4), the logic/view/cpu split, the 2-button rule. Ship M5 with 2 games first. Bounce Brawl last. | M5, M7 |
| Draw calls over budget once shadows are counted | M / M | §19.2 mitigations. Measure in M2. | M2, M10 |
| Auto-tile orientation assumptions are wrong | L / M | Verified from bounds. Confirmed in the asset viewer in M0 before `Autotile` is written. | M0 |
| The optimiser (meshopt) breaks skinned or animated assets | L / M | `--passthrough` fallback. The asset viewer checks every clip after the build. | M0 |
| Two-player keyboard ghosting | M / L | Documented. Recommend gamepads. | M1 |
| Gamepad differences across browsers (non-standard mapping on some Safari/Firefox pads) | M / M | Accept only `standard` mapping in v1. Show a "controller not supported" toast otherwise. | M1 |
| The concept's look isn't reached (ACES dulls colours, shadows look harsh) | M / M | §10.3 comparison in M2. Saturation lift in the material cache. | M2 |
| Too close to the reference game | L / H | §1.2 renames. No mushroom icon. Original names. Review the strings list in M10. | M10 |
| The PRD's 90% coverage target slows down M3 | L / L | Coverage applies to `src/board` and `rng` only. | M3 |

---

## 22. Three.js pitfall checklist

From the project's three.js skills, applied to this codebase. Check these in code review.

- [ ] Imports use `three/addons/...`, never `three/examples/jsm/...`.
- [ ] `THREE.Timer` with `timer.connect(document)` and `timer.update()` first in the loop. No `THREE.Clock` (deprecated r183).
- [ ] `renderer.setAnimationLoop`, not a manual `requestAnimationFrame`.
- [ ] `PCFShadowMap`, not `PCFSoftShadowMap` (deprecated r182).
- [ ] Skinned (and, by D10, all) instances use `SkeletonUtils.clone` (namespace import: `import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js'`).
- [ ] One `AnimationMixer` per animated instance. Clips are shared, never cloned.
- [ ] Bone or root overrides happen **after** `mixer.update()`.
- [ ] Skinned meshes have `frustumCulled = false` (bind-pose bounds don't cover Jump or Death).
- [ ] Canvas and colour textures set `colorSpace = THREE.SRGBColorSpace`. `outputColorSpace` is left at its default.
- [ ] `renderer.info` is read **after** `render()`.
- [ ] `mergeGeometries` (not `mergeBufferGeometries`). Inputs have identical attribute sets (POSITION + NORMAL, indexed: true for the whole pack).
- [ ] `InstancedMesh`: after moving instances, set `instanceMatrix.needsUpdate = true` and call `computeBoundingSphere()`.
- [ ] Disposal traverses subtrees and disposes geometry, materials **and their textures**. `object.dispose()` alone frees nothing else. Never dispose registry-owned resources (§9.2).
- [ ] Materials that need `transparent` (fades, blob shadows) are created with it. Don't toggle `transparent` / `side` / maps at runtime without `needsUpdate` (it recompiles shaders).
- [ ] `layers.enable(n)`, not `layers.set(n)`, when adding raycast layers.
- [ ] `await renderer.compileAsync()` before first frames, not `compile()`.
- [ ] `setPixelRatio(Math.min(devicePixelRatio, 2))`.
- [ ] No per-frame allocation in `update`/`render`.

---

## 23. Decision log

These were open questions in the first draft. The user confirmed all of them on 2026-12-04, and PRD v1.1 reflects them. Add new open questions below as they come up.

| # | Question | Decision | Needed by |
|---|---|---|---|
| Q1 | Bonus-star ties: do all tied players get the star? | **Decided (2026-12-04):** yes, every tied player gets it (D13) | M6 |
| Q2 | Keep the per-player Main_Light recolour as the PRD wrote it, or keep tan faces as in the concept? | **Decided (2026-12-04):** tan faces on all bunnies (§1.2, §11.2) | M1 |
| Q3 | Is it OK to move the raw kit to `assets-src/` and the index and concept to `docs/` (D9)? | **Decided (2026-12-04):** yes, in M0 | M0 |
| Q4 | Colour-blind support beyond accessories (patterns on space discs, shapes on HUD cards)? | **Decided (2026-12-04):** accessories plus distinct space icons only in v1 | M4 |
| Q5 | Should a CPU-only attract mode run on the title screen (PRD Q3)? | **Decided (2026-12-04):** stretch goal for M10, built on `?autoplay` | M10 |
| Q6 | Turn-order minigame vs a simple d10 roll-off? | **Decided (2026-12-04):** d10 roll-off in v1. The turn-order minigame is a stretch goal (§5.2). | M4 |
| Q7 | Do "draw calls" in PRD §10.7 include the shadow pass? | **Decided (2026-12-04):** the 200 budget covers the main pass only. The shadow pass is reported separately on the F1 overlay (§19.2). | M2 |
| Q8 | Is Preact acceptable for the UI (PRD allowed "vanilla TS or Preact")? | **Decided (2026-12-04):** yes, Preact + @preact/signals (D2) | M4 |
| Q9 | The last 5 rounds already double Blue/Red (PRD §4.2). What does the twist outcome "Blue/Red values double" (PRD §4.6) do on top of that? | **Decided (2026-12-04):** it doubles again, to ×4 (±12) | M6 |
