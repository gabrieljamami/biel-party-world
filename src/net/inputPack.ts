/**
 * Compact PlayerInput encodings for the wire.
 * - PackedInput: a final PlayerInput (after edge tracking), host → followers, minigame frames.
 * - RawDevice: one guest device's raw state (held buttons + presses since the last send), guest → host.
 * Pure: safe for tests.
 */
import { emptyInput, type ButtonState, type PlayerInput } from '../core/input-types';

/** [move.x, move.y, bits]: bits 0-2 a down/pressed/released, 3-5 b, 6-8 c, 9-11 pause */
export type PackedInput = [number, number, number];

const BTNS = ['a', 'b', 'c', 'pause'] as const;

export function packInput(p: Readonly<PlayerInput>): PackedInput {
  let bits = 0;
  BTNS.forEach((k, i) => {
    const s = p[k];
    if (s.down) bits |= 1 << (i * 3);
    if (s.pressed) bits |= 2 << (i * 3);
    if (s.released) bits |= 4 << (i * 3);
  });
  return [p.move.x, p.move.y, bits];
}

export function unpackInput(v: PackedInput, out: PlayerInput = emptyInput()): PlayerInput {
  out.move.x = v[0];
  out.move.y = v[1];
  BTNS.forEach((k, i) => {
    const b = (v[2] >> (i * 3)) & 7;
    const s: ButtonState = out[k];
    s.down = (b & 1) !== 0;
    s.pressed = (b & 2) !== 0;
    s.released = (b & 4) !== 0;
  });
  return out;
}

/**
 * One guest device. `down` = buttons held now (bit 0 a, 1 b, 2 c, 3 pause); `hit` = buttons pressed at
 * least once since the previous message, so a tap shorter than a network hop still counts.
 */
export interface RawDevice {
  /** guest-local device key: kb0, kb1, pad0… */
  k: string;
  x: number;
  y: number;
  down: number;
  hit: number;
}

export function rawFromInput(k: string, p: Readonly<PlayerInput>, hit: number): RawDevice {
  let down = 0;
  BTNS.forEach((b, i) => {
    if (p[b].down) down |= 1 << i;
  });
  return { k, x: p.move.x, y: p.move.y, down, hit };
}

/** pressed bits of an input (to accumulate `hit` between sends) */
export function pressedBits(p: Readonly<PlayerInput>): number {
  let bits = 0;
  BTNS.forEach((b, i) => {
    if (p[b].pressed) bits |= 1 << i;
  });
  return bits;
}

export const RAW_BUTTONS = BTNS;
