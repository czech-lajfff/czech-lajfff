import { describe, expect, it } from 'vitest';
import { distinguishNeighbours, generatePerson } from '../../src/people/generator';
import { walkingGait } from '../../src/people/archetypes';
import { PART } from '../../src/people/rig';

describe('chodci zblízka', () => {
  it('v létě lze vyhrnout košili, v zimě jsou i dvoubarevné bundy s dlouhými rukávy', () => {
    const looks = (temp: number, month: number) => Array.from({ length: 256 }, (_, i) => generatePerson(i, { temp, month }));
    const shirts = looks(27, 7).filter(p => p.outfit.top === 'shirt' && p.outfit.bottom !== 'dress');
    expect(shirts.some(p => p.palette[PART.SLEEVE] === p.palette[PART.SKIN])).toBe(true);
    expect(shirts.some(p => p.palette[PART.SLEEVE] === p.palette[PART.TOP])).toBe(true);
    const jackets = looks(-5, 1).filter(p => p.outfit.top === 'jacket');
    expect(jackets.some(p => p.palette[PART.SLEEVE] !== p.palette[PART.TOP])).toBe(true);
    expect(jackets.every(p => p.palette[PART.SLEEVE] !== p.palette[PART.SKIN])).toBe(true);
  });

  it('sousedé nedostanou stejný svršek, při přebarvení zůstanou díly šatů pohromadě', () => {
    const look = Array.from({ length: 256 }, (_, i) => generatePerson(i, { temp: 30 })).find(p => p.outfit.bottom === 'dress')!;
    const placed = [{ x: 0, z: 0, look }];
    for (let i = 1; i < 5; i++) {
      const other = distinguishNeighbours(look, i, 0, placed);
      expect(other.arch).toBe(look.arch);
      expect(other.palette[PART.TOP]).toBe(other.palette[PART.BOTTOM]);
      expect(placed.every(n => n.look.palette[PART.TOP] !== other.palette[PART.TOP])).toBe(true);
      placed.push({ x: i, z: 0, look: other });
    }
    expect(distinguishNeighbours(look, 12, 0, placed)).toBe(look);
  });

  it('i stejná těla mají různou fázi a kratšímu švihu odpovídá kratší krok', () => {
    const a = walkingGait(1, 0, 1), b = walkingGait(2, 0, 1);
    expect(walkingGait(1, 0, 1)).toEqual(a);
    expect(a.phase).not.toBe(b.phase);
    expect((a.amp - b.amp) * (a.stride - b.stride)).toBeGreaterThan(0);
  });
});
