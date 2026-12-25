import { expect } from 'vitest';

// Pouze při řazení detailů v pásech připouštíme změnu pořadí celých
// líců. Pořadí vrcholů, atributy i násobnost každé trojice zůstávají.
export function checkTrim(before, after, strips) {
  if (!strips) {
    expect(after).toEqual(before);
    return;
  }
  expect(after.length).toBe(before.length);
  expect(after.length % 3).toBe(0);
  const triangles = rows => Array.from({ length: rows.length / 3 }, (_, i) =>
    rows.slice(3*i, 3*i+3)).sort();
  expect(triangles(after)).toEqual(triangles(before));
}
