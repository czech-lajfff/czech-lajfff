// Čistá pravidla výběru N12 (oddíl p2-12 přes čtyři dlaždice Prahy 2).
// Převzatý hladový výběr N10/N11; sloty a listy IPR odpovídají N12.
import {
  N10_LIMITS, assignSlots as assignN10, selectAcrossTiles as selectN10, tileWindow,
} from './p2-n10-rules.mjs';

export { tileWindow };

export const N12_TILES = Object.freeze([[2, 1], [3, 1], [-2, 3], [-2, 4]]);
// Blok oddílu p2-12: 5000 + 11 · 128 = 6408.
export const N12_FIRST_SLOT = 5000 + 11 * 128;
export const N12_LIMITS = N10_LIMITS;

// Listy IPR pokrývající dlaždici včetně okna soutěže s lemem 100 m.
const SHEETS = new Map([
  ['2/1', ['56-1', '56-2']],
  ['3/1', ['56-1', '56-2']],
  ['-2/3', ['57-2']],
  ['-2/4', ['57-2']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(`${tile[0]}/${tile[1]}`);
  if (!sheets) throw new Error(`Dlaždice ${tile[0]}/${tile[1]} nepatří oddílu p2-12.`);
  return [...sheets];
}

export const assignSlots = entries => assignN10(entries, N12_TILES, N12_FIRST_SLOT);

export const selectAcrossTiles = (eligible, measure) =>
  selectN10(eligible, measure, N12_LIMITS, N12_TILES, N12_FIRST_SLOT);
