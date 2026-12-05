/** Headless balance simulation (PRD §13, TDD §18.3). */
import { readFileSync, writeFileSync } from 'node:fs';
import type { BoardDef, Difficulty } from '../src/board/types';
import { buildGraph } from '../src/board/Pathing';
import { runHeadlessMatch, defaultConfig, DEFAULT_SIM_POOL, type SimMinigame } from '../src/sim/headless';
import { lastPlace } from '../src/board/BoardState';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1]! : def;
};
const matches = Number(arg('matches', '1000'));
const ai = arg('ai', 'normal') as Difficulty;
const rounds = Number(arg('rounds', '10'));
const seedBase = Number(arg('seed-base', '1'));
const players = Number(arg('players', '4'));

const def = JSON.parse(readFileSync('src/boards/sunny-isles.json', 'utf8')) as BoardDef;
const g = buildGraph(def);
let pool: SimMinigame[] = DEFAULT_SIM_POOL;
try {
  const reg = await import('../src/minigames/simRegistry');
  pool = reg.SIM_POOL;
} catch {
  /* minigame registry not available: generic skill model */
}

const t0 = performance.now();
let totalStars = 0;
let totalMgCoins = 0;
let comebacks = 0;
let firstStarTurns = 0;
let firstStarCount = 0;
let bought = 0;
for (let m = 0; m < matches; m++) {
  let lastAtTwist = -1;
  let turns = 0;
  let firstStar = -1;
  const { state } = runHeadlessMatch(g, defaultConfig(seedBase + m, ai, rounds, players), pool, {
    onEvents(ev, s) {
      for (const e of ev) {
        if (e.kind === 'turnStart') turns++;
        // last place when the last 5 rounds start (the twist wheel was removed)
        if (e.kind === 'roundStart' && e.lastRounds && lastAtTwist < 0) lastAtTwist = lastPlace(s);
        if (e.kind === 'roundStart' && e.round === Math.ceil(rounds / 2) && rounds < 5 && lastAtTwist < 0) lastAtTwist = lastPlace(s);
        if (e.kind === 'starBought') {
          bought++;
          if (firstStar < 0) firstStar = Math.ceil(turns / players);
        }
      }
    },
  });
  if (state.phase.kind !== 'gameOver') throw new Error('not finished');
  totalStars += state.players.reduce((a, p) => a + p.stars, 0);
  totalMgCoins += state.players.reduce((a, p) => a + p.stats.minigameCoins, 0);
  if (state.phase.ranking[0] === lastAtTwist) comebacks++;
  if (firstStar >= 0) {
    firstStarTurns += firstStar;
    firstStarCount++;
  }
}
const ms = performance.now() - t0;
const report = {
  matches,
  ai,
  rounds,
  avgStarsPerPlayer: totalStars / (matches * players),
  avgBoughtStarsPerPlayer: bought / (matches * players),
  minigameCoinsPerPlayerPerRound: totalMgCoins / (matches * players * rounds),
  lastPlaceComebackRate: comebacks / matches,
  avgRoundOfFirstStar: firstStarCount ? firstStarTurns / firstStarCount : null,
  seconds: ms / 1000,
};
const targets = {
  avgStarsPerPlayer: [1.5, 2.5],
  minigameCoinsPerPlayerPerRound: [5, 8],
  lastPlaceComebackRate: [0.15, 1],
};
console.log(JSON.stringify(report, null, 2));
for (const [k, [lo, hi]] of Object.entries(targets)) {
  const v = report[k as keyof typeof report] as number;
  console.log(`${v >= lo! && v <= hi! ? 'PASS' : 'MISS'}  ${k} = ${v.toFixed(3)} (target ${lo}–${hi})`);
}
writeFileSync('sim-report.json', JSON.stringify(report, null, 2));
