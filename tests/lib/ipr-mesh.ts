import { expect } from 'vitest';

// V hustých smyčkách porovnáme každou hodnotu stejně jako toBe (i -0).
// Při neshodě doplní Vitest výpis obou hodnot k popisu místa.
export function checkMeshValue(actual: number | boolean, expected: number | boolean, field: string, index: number, id?: number) {
  if (!Object.is(actual, expected)) {
    const owner = id === undefined ? '' : `OSM ${id}, `;
    expect(actual, `${owner}index ${index}, ${field}`).toBe(expected);
  }
}
