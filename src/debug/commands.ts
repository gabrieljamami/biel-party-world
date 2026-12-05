/**
 * F2 command console (TDD §20): coins 2 +50 · stars 0 3 · item 1 key · dice 6 · tp 3 s28 ·
 * round 9 · mg saw-hop · flag lever_a on · fast. Dev builds or ?debug=1 only.
 */
import type { Game } from '../core/Game';
import type { BoardPlayState } from '../core/states/BoardPlayState';
import { forceNextRoll } from '../board/BoardRules';
import { minigameOverride } from '../core/states/MinigameState';
import type { ItemId } from '../config/balance';

export function installConsole(game: Game, parent: HTMLElement): void {
  const box = document.createElement('div');
  box.className = 'debug-console';
  box.style.display = 'none';
  const input = document.createElement('input');
  input.placeholder = 'coins 0 +50 | stars 0 3 | item 1 key | dice 6 | tp 0 s10 | round 9 | mg coin-shower | flag lever_a on | fast';
  const out = document.createElement('div');
  out.className = 'out';
  box.append(input, out);
  parent.appendChild(box);
  addEventListener('keydown', (e) => {
    if (e.code === 'F2') {
      e.preventDefault();
      const show = box.style.display === 'none';
      box.style.display = show ? 'block' : 'none';
      game.input.enabled = !show;
      if (show) input.focus();
    }
    if (e.code === 'F3') {
      e.preventDefault();
      game.params.fast = !game.params.fast;
      out.textContent = `fast-forward ${game.params.fast ? 'on' : 'off'}`;
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    out.textContent = run(game, input.value.trim());
    input.value = '';
  });
}

export function run(game: Game, line: string): string {
  const [cmd, ...a] = line.split(/\s+/);
  const board = game.state && 'session' in game.state ? (game.state as BoardPlayState).session : null;
  const st = board?.state;
  const n = (i: number) => Number(a[i]);
  try {
    switch (cmd) {
      case 'mg':
        minigameOverride.id = a[0] ?? null;
        return `next minigame: ${a[0]}`;
      case 'fast':
        game.params.fast = !game.params.fast;
        return `fast ${game.params.fast}`;
    }
    if (!st || !board) return 'no match running';
    switch (cmd) {
      case 'coins': {
        const p = st.players[n(0)]!;
        p.coins = Math.max(0, a[1]!.startsWith('+') || a[1]!.startsWith('-') ? p.coins + n(1) : n(1));
        break;
      }
      case 'stars':
        st.players[n(0)]!.stars = n(1);
        break;
      case 'item':
        st.players[n(0)]!.items.push(a[1] as ItemId);
        break;
      case 'dice':
        forceNextRoll(st, n(0));
        return `next roll: ${n(0)}`;
      case 'tp':
        st.players[n(0)]!.space = a[1]!;
        board.bs.at[n(0)] = a[1]!;
        board.bs.snapAll();
        break;
      case 'round':
        st.round = n(0);
        break;
      case 'flag':
        st.flags[a[0]!] = a[1] !== 'off';
        break;
      default:
        return `unknown: ${cmd}`;
    }
    board.syncHud();
    return 'ok';
  } catch (err) {
    return String(err);
  }
}
