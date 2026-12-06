/** Online input: wire encodings and a guest's device read by the host's InputManager. */
import { describe, it, expect } from 'vitest';
import { packInput, unpackInput, rawFromInput, pressedBits } from '../../src/net/inputPack';
import { emptyInput } from '../../src/core/input-types';
import { RemoteInputs } from '../../src/net/NetSession';
import { InputManager } from '../../src/core/InputManager';

const fakeWindow = { addEventListener() {}, removeEventListener() {} } as unknown as Window;

describe('inputPack', () => {
  it('packs and unpacks a PlayerInput exactly (through JSON)', () => {
    const p = emptyInput();
    p.move.x = 0.7071067811865475;
    p.move.y = -1 / 3;
    p.a = { down: true, pressed: true, released: false };
    p.b = { down: false, pressed: false, released: true };
    p.c = { down: true, pressed: false, released: false };
    const back = unpackInput(JSON.parse(JSON.stringify(packInput(p))));
    expect(back).toEqual(p);
  });

  it('raw device: held buttons and presses', () => {
    const p = emptyInput();
    p.a = { down: true, pressed: true, released: false };
    p.c = { down: false, pressed: true, released: true };
    const raw = rawFromInput('kb0', p, pressedBits(p));
    expect(raw).toEqual({ k: 'kb0', x: 0, y: 0, down: 0b001, hit: 0b101 });
  });
});

describe('remote device on the host', () => {
  it('a tap shorter than a network hop still presses for exactly one tick', () => {
    const im = new InputManager(fakeWindow);
    const remote = new RemoteInputs();
    im.remote = remote;
    im.bind(2, { kind: 'remote', peer: 'g1', dev: 'kb0', n: 1 });
    // the guest pressed and released A between two of its messages: held = 0, hit = A
    remote.update('g1', 1, { k: 'kb0', x: 0, y: 0, down: 0, hit: 1 });
    im.sample(0);
    expect(im.get(2).a.pressed).toBe(true);
    im.sample(1);
    expect(im.get(2).a.pressed).toBe(false);
  });

  it('held buttons, movement, and the join list', () => {
    const im = new InputManager(fakeWindow);
    const remote = new RemoteInputs();
    im.remote = remote;
    remote.update('g1', 1, { k: 'pad0', x: 1, y: 0, down: 0b010, hit: 0b010 });
    im.sample(0);
    const devs = im.deviceInputs().filter((d) => d.device.kind === 'remote');
    expect(devs).toHaveLength(1);
    expect(devs[0]!.device).toEqual({ kind: 'remote', peer: 'g1', dev: 'pad0', n: 1 });
    expect(devs[0]!.input.b.pressed).toBe(true);
    expect(devs[0]!.input.move.x).toBe(1);
    expect(im.deviceInputs(true).some((d) => d.device.kind === 'remote')).toBe(false);
    im.sample(1);
    const again = im.deviceInputs().find((d) => d.device.kind === 'remote')!;
    expect(again.input.b.down).toBe(true);
    expect(again.input.b.pressed).toBe(false);
    // the guest leaves: its devices disappear
    remote.removePeer('g1');
    im.sample(2);
    expect(im.deviceInputs().some((d) => d.device.kind === 'remote')).toBe(false);
  });

  it('a guest cannot pause the host', () => {
    const im = new InputManager(fakeWindow);
    const remote = new RemoteInputs();
    im.remote = remote;
    im.bind(0, { kind: 'remote', peer: 'g1', dev: 'kb0', n: 1 });
    remote.update('g1', 1, { k: 'kb0', x: 0, y: 0, down: 0b1000, hit: 0b1000 });
    im.sample(0);
    expect(im.get(0).pause.pressed).toBe(false);
  });
});
