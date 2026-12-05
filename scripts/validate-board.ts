import { readFileSync } from 'node:fs';
import { validateBoard } from '../src/board/validate';
import { buildGraph, distance } from '../src/board/Pathing';
import type { BoardDef } from '../src/board/types';

const file = process.argv[2] ?? 'src/boards/sunny-isles.json';
const def = JSON.parse(readFileSync(file, 'utf8')) as BoardDef;
const { errors, warnings } = validateBoard(def);
for (const w of warnings) console.warn(`warn: ${w}`);
for (const e of errors) console.error(`ERROR: ${e}`);
if (!errors.length) {
  const g = buildGraph(def);
  const landing = def.spaces.filter((s) => !s.type.startsWith('passing')).length;
  console.log(`${def.id}: ${def.spaces.length} spaces (${landing} landing). Star spots from start:`);
  for (const s of def.starSpots) console.log(`  ${s}: ${distance(g, def.startSpace, s)} steps`);
  console.log('OK');
}
process.exit(errors.length ? 1 : 0);
