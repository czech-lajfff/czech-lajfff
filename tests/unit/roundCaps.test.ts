import { PerspectiveCamera } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARCHETYPES, BODIES, cutParts, proportions } from '../../src/people/archetypes';
import { PAINT_TEXELS } from '../../src/people/carried';
import { buildFigure, type Lod } from '../../src/people/figure';
import { generatePerson } from '../../src/people/generator';
import { PeopleRenderer, mutedKnit } from '../../src/people/PeopleRenderer';
import { PART } from '../../src/people/rig';
import { setUltraPeople } from '../../src/people/ultra/ultraFlag';

vi.mock('../../src/people/ultra/UltraCrowd', () => ({ UltraCrowd: class { group = { parent: null }; update() {} covers() { return false; } drop() {} dispose() {} } }));
afterEach(() => setUltraPeople(false));

describe('čepice jednoduchých postav v Ultra', () => {
  it('je zaoblená, nad očima a úzká', () => {
    ARCHETYPES.forEach((a, i) => {
      const cap = cutParts(a.cut).cap && !cutParts(a.cut).tall, p = proportions(BODIES[a.body]);
      for (const l of [0, 1, 2] as Lod[]) {
        const g = buildFigure(i, l, undefined, true), pos = g.getAttribute('position'), rig = g.getAttribute('aRig');
        if (!cap || l === 2) continue;
        let wide = 0, low = Infinity;
        for (let v = 0; v < pos.count; v++) if (Math.round(rig.getY(v)) === PART.SPARE && pos.getY(v) > p.headY - p.headR * 0.4) { wide = Math.max(wide, Math.abs(pos.getX(v))); low = Math.min(low, pos.getY(v)); }
        expect(wide).toBeGreaterThan(p.headR); expect(wide).toBeLessThan(p.headR * 1.45);
        expect(low).toBeGreaterThan(p.headY + p.headR * 0.18);
      }
    });
  });
  it('ruka je tvarovaná: ke špičkám užší než v kloubech a stejně dlouhá jako původní', () => {
    ARCHETYPES.forEach((a, i) => {
      const p = proportions(BODIES[a.body]), wrist = p.shoulderY - (p.upperArm + p.forearm) * Math.cos(p.armTilt);
      for (const l of [0, 1] as Lod[]) {
        const g = buildFigure(i, l, undefined, true), pos = g.getAttribute('position'), rig = g.getAttribute('aRig'), z: Record<'tip' | 'palm', number[]> = { tip: [], palm: [] };
        let low = Infinity;
        for (let v = 0; v < pos.count; v++) {
          if (Math.round(rig.getY(v)) !== PART.SKIN || pos.getX(v) < p.shoulderX * 0.9 || pos.getY(v) > wrist) continue;
          low = Math.min(low, pos.getY(v));
          z[pos.getY(v) < wrist - p.handLen * 0.85 ? 'tip' : 'palm'].push(pos.getZ(v));
        }
        const width = (q: number[]) => Math.max(...q) - Math.min(...q);
        expect(z.tip.length).toBeGreaterThan(4); expect(width(z.tip)).toBeLessThan(width(z.palm) * 0.75);
        expect(wrist - low).toBeGreaterThan(p.handLen * 0.9); expect(wrist - low).toBeLessThan(p.handLen * 1.1);
      }
    });
  });
  it('zapne se jen v Ultra a po návratu je vše jako předtím', () => {
    const people = new PeopleRenderer({ capacity: 64 }), cam = new PerspectiveCamera(), looks = Array.from({ length: 20 }, (_, i) => generatePerson(i, { temp: 0, month: 12 }));
    const ids = looks.map((l, i) => people.add(l, i, 0, -30));
    const state = () => ids.map((id) => people.mesh.getGeometryIdAt(id)), pal = () => Array.from((people as unknown as { pal: { image: { data: Float32Array } } }).pal.image.data);
    people.update(0.1, cam);
    const plain = state(), colors = pal(), size = people.mesh.geometry.getAttribute('position').count;
    setUltraPeople(true); people.update(0.1, cam);
    expect(state().every((g, i) => g !== plain[i])).toBe(true);
    const now = pal(), at = (i: number, part: number) => now[ids[i] * PAINT_TEXELS * 4 + part], capped = looks.findIndex((l) => l.wear!.head === 'beanie' && l.wear!.scarf !== null);
    expect(at(capped, PART.SPARE)).toBe(mutedKnit(looks[capped].palette[PART.ACCENT]));
    // chybějící čepice má barvu vlasů, chybějící šála barvu svršku
    const bare = looks.findIndex((l) => l.outfit.winter && !l.wear!.head), open = looks.findIndex((l) => l.outfit.winter && l.wear!.scarf === null);
    expect(at(bare, PART.SPARE)).toBe(at(bare, PART.HAIR)); expect(at(open, PART.ACCENT)).toBe(at(open, PART.TOP));
    expect(people.mesh.geometry.getAttribute('position').count).toBeGreaterThan(size);
    setUltraPeople(false); people.update(0.1, cam);
    expect(state()).toEqual(plain); expect(pal()).toEqual(colors);
    people.dispose();
  });
});
