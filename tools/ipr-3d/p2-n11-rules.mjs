// Čistá pravidla výběru N11 (oddíl p2-11 přes tři dlaždice na jihu Prahy 2, Vyšehrad).
// Stejný hladový výběr jako N10, jen jiné dlaždice, slotový blok a listy IPR po dlaždicích.
import {
  N10_LIMITS, assignSlots as assignN10, selectAcrossTiles as selectN10, tileWindow,
} from './p2-n10-rules.mjs';

export { tileWindow };

export const N11_TILES = Object.freeze([[0, 5], [-1, 5], [1, 5]]);
// 128slotový blok oddílu p2-11: 5000 + (11 − 1) · 128.
export const N11_FIRST_SLOT = 5000 + 10 * 128;
export const N11_LIMITS = N10_LIMITS;

// Listy IPR, které okno dlaždice včetně 100m lemu protíná (buildingSheetSources jiný výběr odmítne).
const SHEETS = new Map([
  ['0/5', ['57-2', '57-3']],
  ['-1/5', ['57-2', '57-3']],
  ['1/5', ['56-2', '56-3', '57-2', '57-3']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(`${tile[0]}/${tile[1]}`);
  if (!sheets) throw new Error(`Dlaždice ${tile[0]}/${tile[1]} nepatří oddílu p2-11.`);
  return [...sheets];
}

export const assignSlots = entries => assignN10(entries, N11_TILES, N11_FIRST_SLOT);

export const selectAcrossTiles = (eligible, measure, kept = []) =>
  selectN10(eligible, measure, N11_LIMITS, N11_TILES, N11_FIRST_SLOT, kept);
