// Zimní oblečení jednoduchých postav: dlaně mají vlastní díl pro rukavice a kabát v pase zakrývá kalhoty i přes břicho.
import { describe, expect, it } from 'vitest';
import { ARCHETYPES, BODIES, cutParts, proportions } from '../../src/people/archetypes';
import { clothKind, extraTexel, glovesDrawn } from '../../src/people/carried';
import { buildFigure, HANDS } from '../../src/people/figure';
import { JOINT, JOINT_STRIDE, PART, PALETTE_SIZE } from '../../src/people/rig';
import type { Wear } from '../../src/people/wear';

const figures = ARCHETYPES.map((a, arch) => ({ arch, name: `${BODIES[a.body].id} ${a.cut}`, p: proportions(BODIES[a.body]), cut: cutParts(a.cut) }));
const coats = figures.filter(({ cut }) => cut.coat && !cut.tall);

describe('zimní oblečení jednoduchých postav', () => {
  it.each(figures)('$name: obě dlaně jdou obarvit zvlášť', ({ arch }) => {
    for (const level of [0] as const) {
      const g = buildFigure(arch, level), rig = g.attributes.aRig;
      const joints = new Set([...g.index!.array].filter((v) => rig.getY(v) === HANDS).map((v) => Math.floor(rig.getX(v) + 0.01) % JOINT_STRIDE));
      expect([...joints].sort(), `úroveň ${level}`).toEqual([JOINT.L_FOREARM, JOINT.R_FOREARM].sort());
      g.dispose();
    }
  });

  it('existují kabáty', () => expect(coats.length).toBeGreaterThan(0));

  it.each(coats)('$name: kabát v pase obepíná kalhoty', ({ arch, p }) => {
    const g = buildFigure(arch, 0), pos = g.attributes.position, rig = g.attributes.aRig;
    const trunk = (part: number, y: number) => [...new Set(g.index!.array)].filter((v) => Math.round(rig.getY(v)) === part && Math.floor(rig.getX(v) + 0.01) % JOINT_STRIDE === JOINT.NONE && Math.abs(pos.getY(v) - y) < 1e-5);
    const pants = trunk(PART.BOTTOM, p.beltY), coat = trunk(PART.TOP, p.beltY - p.height * 0.005);
    const reach = (vs: number[], axis: 'getX' | 'getZ') => Math.max(...vs.map((v) => pos[axis](v)));
    for (const axis of ['getX', 'getZ'] as const) expect(reach(coat, axis), axis).toBeGreaterThan(reach(pants, axis));
    g.dispose();
  });
});

describe('rukavice ve čtvrtém texelu', () => {
  const palette = Array.from({ length: PALETTE_SIZE }, (_, i) => 0x101010 * (i + 1));
  const code = (wear: Partial<Wear>, bag: boolean) => extraTexel(0, palette, { pattern: 'plain', fabric: 'wool', bag: 'backpack', head: 'cap', ...wear } as Wear, 0x123456, bag)[3];

  it('bunda v mrazu je kreslí, ať nese tašku nebo ne', () => {
    for (const bag of [false, true]) expect(glovesDrawn(code({}, bag)), `taška ${bag}`).toBe(true);
  });

  it.each(['trunks', 'fitted', 'onepiece', 'bikini'] as const)('plavky %s nechají dlaně holé', (style) => {
    const swim = { style } as Wear['swim'];
    expect(clothKind(palette, { swim } as Wear)).toBeGreaterThan(0);
    for (const bag of [false, true]) expect(glovesDrawn(code({ swim }, bag))).toBe(false);
  });
});
