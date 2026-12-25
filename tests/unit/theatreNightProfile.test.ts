import { describe, expect, it } from 'vitest';
import type { Mesh, MeshStandardMaterial } from 'three';
import { nationalTheatre } from '../../src/world/nationalTheatre';
import { packTheatreNight, THEATRE_NIGHT_GAIN, type TheatreNightPart } from '../../src/world/theatreNightProfile';
import { TowerKit } from '../../src/world/towerModels';

describe('Noční profil Národního divadla', () => {
  it('omezuje změnu jasu a dává přednost římse a koruně před kamenem', () => {
    const { stone, cornice, crown } = THEATRE_NIGHT_GAIN;
    expect(stone).toBeGreaterThan(0);
    expect(stone).toBeLessThan(1);
    expect(cornice).toBeGreaterThan(1);
    expect(crown).toBeGreaterThan(cornice);
    expect(crown).toBeLessThanOrEqual(2.2);
  });

  it('neoznačené barvy památek nekóduje', () => {
    expect(packTheatreNight({ r: 0, g: 0.3, b: 0.7 })).toEqual([0, 0.3, 0.7]);
  });

  it.each([0, 1, 2])('LOD %i: přenese všechny značky a beze ztrát obnoví denní albedo', (lod) => {
    const k = new TowerKit();
    k.lod = lod;
    nationalTheatre(k);
    const parts = new Set<TheatreNightPart>();
    for (const child of k.group.children) {
      const { color } = (child as Mesh<never, MeshStandardMaterial>).material;
      const part = child.userData.theatreNightPart as TheatreNightPart;
      parts.add(part);
      const packed = packTheatreNight(color, part);
      expect(packed.map(Math.abs)).toEqual(color.toArray());
      expect(packed.map(c => c < 0)).toEqual([
        part === 'stone' || part === 'crown' || part === 'attic',
        part === 'attic' || part === 'triga',
        part === 'cornice' || part === 'crown',
      ]);
    }
    expect(parts).toEqual(new Set(['stone', 'cornice', 'crown', 'attic', 'triga']));
  });
});
