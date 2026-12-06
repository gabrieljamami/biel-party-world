/**
 * Minigame state checks for online followers: a hash of the logic state (one-shot `events` queues
 * left out: each computer's view empties them at its own frame rate) and an in-place overwrite with
 * the host's state when they differ. Pure: safe for tests.
 */
import { hash32 } from '../core/rng';

const SKIP = 'events';

export function stateHash(state: unknown, rng: { s: number }): number {
  return (hash32(JSON.stringify(state, (k, v: unknown) => (k === SKIP ? undefined : v))) ^ rng.s) >>> 0;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Make `target` deep-equal to `src` (minus `events`), keeping object identities where shapes match. */
export function overwrite(target: unknown, src: unknown): void {
  if (Array.isArray(target) && Array.isArray(src)) {
    target.length = src.length;
    for (let i = 0; i < src.length; i++) {
      const t: unknown = target[i];
      const s: unknown = src[i];
      if (isObj(t) && isObj(s) && Array.isArray(t) === Array.isArray(s)) overwrite(t, s);
      else target[i] = s;
    }
    return;
  }
  if (!isObj(target) || !isObj(src)) return;
  for (const k of Object.keys(target)) if (k !== SKIP && !(k in src)) delete target[k];
  for (const k of Object.keys(src)) {
    if (k === SKIP) continue;
    const t = target[k];
    const s = src[k];
    if (isObj(t) && isObj(s) && Array.isArray(t) === Array.isArray(s)) overwrite(t, s);
    else target[k] = s;
  }
}
