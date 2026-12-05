/** Shared Portuguese (pt-BR) labels used by the board and the UI. */
import type { MinigameFormat } from '../board/types';

/** "Todos contra todos", "1 contra 3", "4 contra 4", "Duelo". Team sizes come from the actual teams. */
export function formatLabel(format: MinigameFormat, teams?: readonly [readonly number[], readonly number[]]): string {
  if (format === 'ffa') return 'Todos contra todos';
  if (format === 'duel') return 'Duelo';
  if (teams && teams[1].length) return `${teams[0].length} contra ${teams[1].length}`;
  return format === '1v3' ? '1 contra 3' : '2 contra 2';
}
