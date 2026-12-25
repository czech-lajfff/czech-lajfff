// Halenka a sukně jednoduchých postav se v pase dělí rovnou čarou: nic v barvě sukně nesahá nad předěl trupu a nic z halenky pod něj.
import { describe, expect, it } from 'vitest';
import { ARCHETYPES, BODIES, cutParts, proportions } from '../../src/people/archetypes';
import { buildFigure } from '../../src/people/figure';
import { JOINT, JOINT_STRIDE, PART } from '../../src/people/rig';

describe('pas halenky a sukně', () => {
  const skirts = ARCHETYPES.map((a, arch) => ({ arch, name: `${BODIES[a.body].id} ${a.cut}`, body: a.body, cut: cutParts(a.cut) })).filter(({ cut }) => cut.skirt && !cut.jacket && !cut.coat);

  it('existují střihy se sukní bez bundy', () => expect(skirts.length).toBeGreaterThan(0));

  it.each(skirts)('$name: předěl leží v jedné výšce', ({ arch, body }) => {
    const belt = proportions(BODIES[body]).beltY;
    for (const level of [0, 1] as const) {
      const g = buildFigure(arch, level), y = g.attributes.position, rig = g.attributes.aRig, on = (part: number) => [...new Set(g.index!.array)]
        .filter((v) => Math.round(rig.getY(v)) === part && Math.floor(rig.getX(v) + 0.01) % JOINT_STRIDE === JOINT.NONE).map((v) => y.getY(v));
      expect(Math.max(...on(PART.BOTTOM)), `sukně, úroveň ${level}`).toBeCloseTo(belt, 5);
      expect(Math.min(...on(PART.TOP)), `halenka, úroveň ${level}`).toBeGreaterThan(belt - 1e-5);
      g.dispose();
    }
  });
});
