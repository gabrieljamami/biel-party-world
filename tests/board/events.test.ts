import { describe, it, expect } from 'vitest';
import { fixture, makeBoard, kinds } from '../helpers';
import type { EventId, SpaceDef } from '../../src/board/types';

function eventBoard(event: EventId, extra: Partial<SpaceDef>[] = [], links = {}) {
  const spaces = [
    { id: 'a', next: ['ev'] },
    { id: 'ev', type: 'event' as const, event, next: ['b'] },
    { id: 'b', next: ['c'] },
    { id: 'c', next: ['a'], zone: 'mesa' as const },
    ...extra.map((e) => ({ next: ['a'], ...e }) as SpaceDef),
  ];
  const f = fixture(makeBoard(spaces as never, { links }));
  f.begin();
  return f;
}

describe('board events', () => {
  it('lever toggles its flag', () => {
    const f = eventBoard('lever_a');
    const ev = f.roll(1);
    expect(ev.find((e) => e.kind === 'flag')).toMatchObject({ flag: 'lever_a', value: true });
    expect(f.s.flags.lever_a).toBe(true);
    expect(f.s.players[0]!.stats.eventLandings).toBe(1);
  });

  it('cannon launches to a space in another zone', () => {
    const f = eventBoard('cannon_launch');
    const ev = f.roll(1);
    expect(ev.find((e) => e.kind === 'teleport')).toMatchObject({ via: 'cannon', to: 'c' });
    expect(f.s.players[0]!.space).toBe('c');
  });

  it('pipe and bouncer teleport to the linked space', () => {
    const f = eventBoard('pipe_tunnel', [], { pipe_a: ['ev', 'c'] });
    f.roll(1);
    expect(f.s.players[0]!.space).toBe('c');
    const g = eventBoard('bouncer_up', [], { bouncer_a: ['b', 'ev'] });
    g.roll(1);
    expect(g.s.players[0]!.space).toBe('b');
    const h = eventBoard('pipe_tunnel', [], {});
    h.roll(1);
    expect(h.s.players[0]!.space).toBe('ev');
  });

  it('bridge toll: pay 5, or refuse and go back', () => {
    const f = eventBoard('bridge_toll');
    f.roll(1);
    expect(f.s.phase).toMatchObject({ kind: 'decision', decision: { kind: 'bridgeToll', price: 5 } });
    f.run({ kind: 'answer', value: true });
    expect(f.s.players[0]!.coins).toBe(5);
    expect(f.s.players[0]!.space).toBe('ev');
    f.run({ kind: 'continue' });
    f.roll(1);
    const ev = f.run({ kind: 'answer', value: false });
    expect(ev.find((e) => e.kind === 'teleport')).toMatchObject({ via: 'back', to: 'a' });
    expect(f.s.players[1]!.space).toBe('a');
    // can't afford: auto refuse
    f.run({ kind: 'continue' });
    f.s.players[2]!.coins = 2;
    const ev2 = f.roll(1);
    expect(ev2.find((e) => e.kind === 'toll')).toMatchObject({ paid: false });
    expect(f.s.phase.kind).toBe('turnEnd');
  });

  it('crusher block hits everyone on the space', () => {
    const f = eventBoard('crusher_block');
    f.s.players[2]!.space = 'ev';
    const ev = f.roll(1);
    expect(ev.find((e) => e.kind === 'crusher')).toMatchObject({ victims: [0, 2] });
    expect(ev.filter((e) => e.kind === 'dazed').map((e) => (e.kind === 'dazed' ? e.slot : -1))).toEqual([0, 2]);
  });

  it('treasure chest contents are shuffled before the pick', () => {
    const f = eventBoard('treasure_chest');
    f.roll(1);
    const contents = f.s.pendingChest!.slice();
    expect(contents.slice().sort()).toEqual(['bomb', 'coins1', 'coins10']);
    const pick = contents.indexOf('coins10');
    const ev = f.run({ kind: 'answer', value: pick });
    expect(kinds(ev)).toContain('chestOpened');
    expect(f.s.players[0]!.coins).toBe(20);
    expect(f.s.pendingChest).toBeNull();
    f.run({ kind: 'continue' });
    f.roll(1);
    const bomb = f.s.pendingChest!.indexOf('bomb');
    const evBomb = f.run({ kind: 'answer', value: bomb });
    expect(evBomb.find((e) => e.kind === 'dazed')).toMatchObject({ slot: 1 });
    f.run({ kind: 'continue' });
    f.roll(1);
    f.run({ kind: 'answer', value: f.s.pendingChest!.indexOf('coins1') });
    expect(f.s.players[2]!.coins).toBe(11);
  });
});
