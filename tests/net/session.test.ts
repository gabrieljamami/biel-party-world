/** Room handshake over the BroadcastChannel transport (no browser, no internet). */
import { describe, it, expect } from 'vitest';
import { NetSession } from '../../src/net/NetSession';
import { localTransport } from '../../src/net/LocalTransport';
import { isRoomCode, newRoomCode, normaliseCode } from '../../src/net/Transport';
import type { GuestMsg } from '../../src/net/protocol';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('room codes', () => {
  it('are 5 unambiguous characters', () => {
    for (let i = 0; i < 50; i++) {
      const c = newRoomCode();
      expect(isRoomCode(c)).toBe(true);
      expect(c).not.toMatch(/[01OIL]/);
    }
    expect(normaliseCode(' ab-c 9z ')).toBe('ABC9Z');
  });
});

describe('NetSession (local transport)', () => {
  it('handshake, input, follower queue, peer leave', async () => {
    const code = 'TSTA2';
    const host = await NetSession.host(localTransport, code);
    const joins: number[] = [];
    const leaves: number[] = [];
    host.onPeerJoin = (_p, n) => joins.push(n);
    host.onPeerLeave = (_p, n) => leaves.push(n);
    const got: GuestMsg[] = [];
    host.onGuest = (_p, m) => got.push(m);

    const a = await NetSession.join(localTransport, code);
    const b = await NetSession.join(localTransport, code);
    expect(a.myN).toBe(1);
    expect(b.myN).toBe(2);
    expect(joins).toEqual([1, 2]);
    expect(host.guests()).toHaveLength(2);

    // guest → host: input lands in RemoteInputs; other messages go to onGuest
    a.toHost({ t: 'in', d: [{ k: 'kb0', x: 1, y: 0, down: 1, hit: 1 }] });
    a.toHost({ t: 'menuPick', id: 4, i: 2 });
    await wait(50);
    expect(host.remote.devices()).toEqual([{ peer: a.selfId, n: 1, dev: 'kb0' }]);
    expect(host.remote.takeHits().get(`${a.selfId}|kb0`)).toBe(1);
    expect(got).toEqual([{ t: 'menuPick', id: 4, i: 2 }]);

    // host → guests: follower messages are queued in order
    host.broadcast({ t: 'f', i: [[0, 0, 1]] });
    host.broadcast({ t: 'mgExit' });
    expect((await b.follow.next()).t).toBe('f');
    expect((await b.follow.next()).t).toBe('mgExit');

    // a guest leaves
    b.close();
    await wait(300);
    expect(leaves).toEqual([2]);
    expect(host.guests()).toEqual([a.selfId]);

    // the host closes the room: the guest is told
    let ended = '';
    a.onEnd = (r) => (ended = r);
    host.close();
    await wait(300);
    expect(ended).toBe('hostLeft');
    a.close();
  });

  it('refuses new guests while the host is not accepting', async () => {
    const code = 'TSTB3';
    const host = await NetSession.host(localTransport, code);
    host.accepting = () => false;
    await expect(NetSession.join(localTransport, code)).rejects.toThrow('busy');
    host.close();
  });

  it('a room code can only be hosted once', async () => {
    const host = await NetSession.host(localTransport, 'TSTC4');
    await expect(NetSession.host(localTransport, 'TSTC4')).rejects.toThrow('taken');
    host.close();
  });
});
