// Dlouhý kabát: horní okraj sedí na trupu a od pasu k lemu padá skoro rovně, bez zvonovitého schodu.
import { describe, expect, it } from 'vitest';
import { ARCHETYPES, BODIES, cutParts, proportions } from '../../src/people/archetypes';
import { buildFigure } from '../../src/people/figure';
import { JOINT, JOINT_STRIDE, PART } from '../../src/people/rig';

const coats = ARCHETYPES.map((a, i) => ({ i, id: a.id, cut: cutParts(a.cut), p: proportions(BODIES[a.body]) }))
  .filter(({ cut }) => cut.coat && !cut.tall);

/** prstence pevného dílu zblízka: výška → největší |x| */
function rings(arch: number, part: number): [number, number][] {
  const g = buildFigure(arch, 0), pos = g.attributes.position, rig = g.attributes.aRig;
  const ys = new Map<number, number>();
  for (let v = 0; v < pos.count; v++) {
    if (Math.round(rig.getY(v)) !== part) continue;
    if (Math.floor(rig.getX(v) + 0.01) % JOINT_STRIDE !== JOINT.NONE) continue;
    const y = Math.round(pos.getY(v) * 1e5) / 1e5;
    ys.set(y, Math.max(ys.get(y) ?? 0, Math.abs(pos.getX(v))));
  }
  g.dispose();
  return [...ys.entries()].sort((a, b) => b[0] - a[0]);
}

describe('kabát v pase', () => {
  it('existují kabáty', () => expect(coats.length).toBeGreaterThan(0));

  it.each(coats)('$id: horní okraj kabátu sedí na obvodu trupu v pase', ({ i, p }) => {
    const band = rings(i, PART.TOP);
    const top = band.find(([y]) => Math.abs(y - p.waistY) < 1e-4);
    const hem = p.kneeY + p.height * 0.02;
    const hemRx = band.find(([y]) => Math.abs(y - hem) < 1e-4)?.[1] ?? 0;
    expect(top, 'prstenec v pase').toBeTruthy();
    expect(hemRx).toBeGreaterThan(p.waistW);
    expect(top![1], 'šířka proti trupu').toBeGreaterThan(p.waistW - 0.002);
    expect(top![1], 'odskok od trupu').toBeLessThan(p.waistW + 0.004);
    // kabát musí v pase opravdu začínat: první prstenec pod pasem leží na přímce k lemu
    const below = band.find(([y]) => y < p.waistY - 1e-4 && y >= p.beltY - p.height * 0.01);
    expect(below, 'prstenec pod pasem').toBeTruthy();
    const t = (p.waistY - below![0]) / (p.waistY - hem);
    expect(below![1], 'šířka pod pasem').toBeLessThan(p.waistW + (hemRx - p.waistW) * t + 0.012);
  });

  it.each(coats)('$id: od pasu k lemu nevyskočí zvonovitý schod', ({ i, p }) => {
    const hem = p.kneeY + p.height * 0.02;
    const band = rings(i, PART.TOP).filter(([y]) => y <= p.waistY + 1e-4 && y >= hem - 1e-4);
    const waist = band.find(([y]) => Math.abs(y - p.waistY) < 1e-4)?.[1] ?? 0;
    const hemRx = band.find(([y]) => Math.abs(y - hem) < 1e-4)?.[1] ?? 0;
    expect(waist).toBeGreaterThan(0);
    expect(hemRx).toBeGreaterThan(waist);
    for (const [y, rx] of band) {
      const t = (p.waistY - y) / (p.waistY - hem);
      const line = waist + (hemRx - waist) * t;
      // v bocích smí být jen vůle kolem 1 cm plus rezerva stěny osmiboké trubice
      expect(rx, `${y.toFixed(3)} nad přímkou`).toBeLessThan(line + 0.035);
    }
  });

  it.each(coats)('$id: kabát v pase zůstane širší než kalhoty', ({ i, p }) => {
    const g = buildFigure(i, 0), pos = g.attributes.position, rig = g.attributes.aRig;
    const at = (part: number, y: number) => [...new Set(g.index!.array)].filter((v) => Math.round(rig.getY(v)) === part && Math.floor(rig.getX(v) + 0.01) % JOINT_STRIDE === JOINT.NONE && Math.abs(pos.getY(v) - y) < 1e-5);
    const pants = at(PART.BOTTOM, p.beltY), coat = at(PART.TOP, p.beltY - p.height * 0.005);
    const reach = (vs: number[], axis: 'getX' | 'getZ') => Math.max(...vs.map((v) => pos[axis](v)));
    expect(coat.length).toBeGreaterThan(0);
    for (const axis of ['getX', 'getZ'] as const) expect(reach(coat, axis), axis).toBeGreaterThan(reach(pants, axis));
    g.dispose();
  });
});
