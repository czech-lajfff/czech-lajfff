import { describe, expect, it } from 'vitest';
import { stoneWalls } from '../../src/world/landmarkRules';

const b = (over: object) => ({ id: 1, h: 20, p: [0, 0, 10, 0, 10, 10, 0, 10], t: 'yes', ...over });

describe('zděné stavby bez bytových oken', () => {
  it('pozná samostatnou věž podle jména i typu', () => {
    expect(stoneWalls(b({ id: 94482862, h: 20.7, name: 'věž Biskupského dvora' }), 96)).toBe('tower');
    expect(stoneWalls(b({ id: 94482862, h: 20.7 }), 96)).toBe('tower'); // blok LOD bez jména
    expect(stoneWalls(b({ t: 'bell_tower' }), 76)).toBe('tower');
    expect(stoneWalls(b({ h: 43, name: 'Kostel svatého Štěpána' }), 58)).toBe('tower');
  });
  it('části kostela vedené jako building=yes mají stěny kostela', () => {
    expect(stoneWalls(b({ h: 32, name: 'Kostel svatého Štěpána' }), 387)).toBe('church');
    expect(stoneWalls(b({ t: 'church' }), 400)).toBe('church');
  });
  it('domy, paláce a věže Hradu nechá být', () => {
    expect(stoneWalls(b({ h: 4.3, name: 'Věžníkovský palác', t: 'residential' }), 423)).toBe('');
    expect(stoneWalls(b({ h: 67, name: 'Sluneční věž', t: 'residential' }), 445)).toBe('');
    expect(stoneWalls(b({ name: 'bývalý kostel svatého Prokopa', t: 'residential' }), 233)).toBe('');
    expect(stoneWalls(b({ id: 422194037, h: 36, name: 'Černá věž' }), 123)).toBe('');
    expect(stoneWalls(b({}), 60)).toBe('');
  });
});
