/**
 * What the note board says, worked out with no React (run ISA
 * wall-kit F6). Every state is said in words, never by a
 * colour alone (Alex is colourblind), and every count is a number in words.
 */
import { houseClock } from '../home/header.ts';
import type { NoteBoardState } from './board.ts';

/** The wall stays on the note board this long after a line is finished (ISC-116). */
export const HOLD_AFTER_LINE = 90_000;

/** Saving, in two lines: the state and what it means. */
export function savingWords(state: Pick<NoteBoardState, 'saving' | 'owed' | 'savedAt'>): { line: string; sub: string; saved: boolean } {
  switch (state.saving) {
    case 'saving':
      return { line: 'Guardando', sub: state.owed === 1 ? 'un cambio en camino' : `${state.owed} cambios en camino`, saved: false };
    case 'waiting':
      return { line: 'Todavía no se guardó', sub: 'queda acá y se manda cuando la casa responda', saved: false };
    case 'not-here':
      return { line: 'No se guardó', sub: 'esta pantalla quizás no puede escribir la nota', saved: false };
    case 'full':
      return { line: 'La nota está llena', sub: 'borrala para escribir más', saved: false };
    case 'refused':
      return { line: 'Esa línea no se guardó', sub: 'la casa no pudo guardarla', saved: false };
    case 'saved': {
      if (!state.savedAt) return { line: 'Guardado', sub: 'se guarda al levantar el dedo', saved: true };
      const clock = houseClock(new Date(state.savedAt));
      return { line: `Guardado · ${clock.time} ${clock.half}`, sub: 'se guarda al levantar el dedo', saved: true };
    }
  }
}

/** The header's Undo: what it takes back, or that there is nothing to. */
export function undoWords(state: Pick<NoteBoardState, 'cleared' | 'strokes'>): { sub: string; can: boolean } {
  if (state.cleared) return { sub: 'traer la nota de vuelta', can: true };
  if (state.strokes.length) return { sub: 'la última línea', can: true };
  return { sub: 'nada para deshacer', can: false };
}

export function clearWords(state: Pick<NoteBoardState, 'strokes'>): { sub: string; can: boolean } {
  return state.strokes.length ? { sub: 'se puede deshacer por 10 segundos', can: true } : { sub: 'nada para borrar', can: false };
}

/** "Undo for 6 more seconds." while a clear can still be undone here. */
export function undoLeftWords(until: number, now: number): string {
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return left === 1 ? 'Se puede deshacer 1 segundo más.' : `Se puede deshacer ${left} segundos más.`;
}

/**
 * Whether the board holds the wall (ISC-116): a finger on the sheet, a line
 * finished within HOLD_AFTER_LINE, a clear whose Undo is still offered, or a
 * change the house has not yet saved.
 */
export function noteHolds(args: { fingerDown: boolean; lastLineAt: number | null; now: number; offered: boolean; owed: number }): boolean {
  return args.fingerDown
    || args.offered
    || args.owed > 0
    || (args.lastLineAt !== null && args.now - args.lastLineAt < HOLD_AFTER_LINE);
}
