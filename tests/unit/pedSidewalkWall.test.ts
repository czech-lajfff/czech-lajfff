// Odsazený chodník ve svahu (src/city/Pedestrians.ts): dům nebo zeď výš, než dosáhne paprsek od osy,
// přitažení nejvýš k hraně vozovky.
import { describe, expect, it } from 'vitest';
import { pedRig } from './support/pedRig';

type Built = { side: number; pts: ArrayLike<number> };

type Wall = { z: number; base: number; top?: number; topB?: number };

/** silnice podél osy x (w = 8, chodníky 5,1 m od osy); svah a zdi (od x = −100 do 100) jen na straně kladného z */
function points(ground: (z: number) => number, walls: Wall[]) {
  const { ctx, peds, inner } = pedRig(0, 0);
  ctx.terrain.heightAt = (_x, z) => ground(z);
  ctx.collision.feetAt = (_x, z) => ground(z);
  // zeď v rovině z = wall.z zasáhne jen paprsek, který vede nad jejím spodkem
  ctx.collision.rayDistance = (ax, az, bx, bz, y, _fixed, y1 = y) => {
    const len = Math.hypot(bx - ax, bz - az);
    let near = len;
    for (const wall of walls) {
      if (az >= wall.z || bz < wall.z) continue;
      // výška paprsku a vršku v místě zdi, jako v Collision.rayDistance
      const t = (wall.z - az) / (bz - az);
      const at = y + (y1 - y) * t, top = wall.top ?? 100;
      const high = top + ((wall.topB ?? top) - top) * (ax + (bx - ax) * t + 100) / 200;
      if (at > wall.base && at <= high) near = Math.min(near, len * t);
    }
    return near;
  };
  ctx.collision.vehicleSegmentsNear = () => walls.map(w => ({ ax: -100, az: w.z, bx: 100, bz: w.z, base: w.base, top: w.top ?? 100, topB: w.topB })) as never;
  peds.addChunk('0,0', [{ id: 1, t: 'primary', w: 8, p: new Float32Array([-40, 0, 40, 0]) }], []);
  const { sources, build } = inner as unknown as { sources: { query(x: number, z: number, r: number): unknown[] }; build(src: unknown): Built[] };
  const paths = sources.query(0, 0, 50).flatMap(src => build.call(inner, src));
  // body chodníku na straně svahu; bez chodníku nic
  return paths.map(p => Array.from({ length: p.pts.length / 2 }, (_, i) => [p.pts[i * 2], p.pts[i * 2 + 1]])).filter(q => q[0][1] > 0).flat();
}

/** vzdálenosti chodníku od osy */
const sidewalks = (ground: (z: number) => number, ...walls: Wall[]) => points(ground, walls).map(([, z]) => z);

// silnice w = 8: chodník 5,1 m od osy, hrana vozovky 4 m
const FLOOR = 4.3;

describe('odsazený chodník ve svahu', () => {
  const expectAt = (z: number[], at: number) => {
    expect(z.length).toBeGreaterThan(0);
    for (const v of z) expect(v).toBeCloseTo(at, 1);
  };

  it('na rovině zůstane ve své vzdálenosti', () => {
    expectAt(sidewalks(() => 0), 5.1);
  });

  it('svah bez zdi chodník neposune ani nezahodí', () => {
    expectAt(sidewalks(v => v > 3 ? 2.5 : 0), 5.1);
  });

  it('před domem, který stojí výš než paprsek od osy, se přitáhne, ale ne do vozovky', () => {
    // svah od 3 m: chodník je 1 m nad ulicí, dům začíná 1,2 m nad ulicí ve 5,2 m od osy
    const z = sidewalks(v => v > 3 ? 1 : 0, { z: 5.2, base: 1.2 });
    expect(z.length).toBeGreaterThan(0);
    for (const v of z) {
      expect(v).toBeLessThan(5);
      expect(v).toBeGreaterThanOrEqual(FLOOR);
    }
  });

  it('zeď nad zlomem svahu nepodleze ani paprsek přímo z osy', () => {
    const z = sidewalks(v => v > 2.5 ? 1 : 0, { z: 4.6, base: 1.2 });
    expect(z.length).toBeGreaterThan(0);
    for (const v of z) {
      expect(v).toBeLessThan(4.6);
      expect(v).toBeGreaterThanOrEqual(FLOOR);
    }
  });

  it('zeď na úzkém vyvýšeném pásu najde', () => {
    // pás 1 m nad ulicí jen mezi 3,5 a 4,75 m, dál 0,5 m; zeď ve 4,25 m je blíž, než kam se smí chodník přitáhnout
    expect(sidewalks(v => v > 4.75 ? 0.5 : v > 3.5 ? 1 : 0, { z: 4.25, base: 1.2 })).toHaveLength(0);
  });

  it('na terase, jejíž líc stojí u vozovky, chodník zůstane nahoře', () => {
    expectAt(sidewalks(v => v > 4.2 ? 1 : 0, { z: 4.2, base: -0.3, top: 0.95 }), 5.1);
  });

  it('zeď, za kterou terén stoupá až dalším zlomem, za terasu nepovažuje', () => {
    expect(sidewalks(v => v > 4.75 ? 2 : v > 3.5 ? 1 : 0, { z: 4.25, base: 1.2, top: 1.8 })).toHaveLength(0);
  });

  it('líc terasy ve stoupající ulici pozná podle povrchu hned za ním', () => {
    // terén před zdí stoupá (rozmazaný stupeň), hned za ní je dlažba u jejího vršku
    expectAt(sidewalks(v => v > 3.5 ? 2.2 : v * 0.37, { z: 3.4, base: 1.1, top: 2.2 }), 5.1);
  });

  it('za korunou, pod kterou povrch zase klesá, chodník nenechá', () => {
    expect(sidewalks(v => v > 4.7 ? 0.4 : v > 4.2 ? 1 : 0, { z: 4.2, base: -0.3, top: 0.95 })).toHaveLength(0);
  });

  it('v klesající ulici chodník pod zídkou nenechá', () => {
    expect(sidewalks(v => v > 3.5 ? -1 : 0, { z: 4.2, base: -1.2, top: 0.1 })).toHaveLength(0);
  });

  it('druhou zeď na terase chodník nepřejde', () => {
    // druhá zeď stojí nad paprskem od osy; úsek smí zmizet nebo zůstat před ní
    for (const v of sidewalks(v => v > 4.2 ? 1 : 0, { z: 4.2, base: -0.3, top: 0.95 }, { z: 4.7, base: 1.1, top: 2.5 })) expect(v).toBeLessThan(4.7);
  });

  it('před zdí těsně u konce dosahu chodník zastaví', () => {
    const z = sidewalks(v => v > 3.5 ? 1 : 0, { z: 5.3, base: 0.8, top: 2 });
    expect(z.length).toBeGreaterThan(0);
    for (const v of z) {
      expect(v).toBeLessThan(5);
      expect(v).toBeGreaterThanOrEqual(FLOOR);
    }
  });

  it('u šikmého vršku zdi rozhodne výška v místě přechodu', () => {
    // stoupající ulice, dlažba 2,2 m; vršek zdi stoupá od 1,6 (x = −100) do 3,6 (x = 100), 2,5 m dosáhne u x = −10
    const pts = points(v => v > 3.5 ? 2.2 : v * 0.37, [{ z: 3.4, base: 1.1, top: 1.6, topB: 3.6 }]);
    const up = pts.filter(([, z]) => z > 5);
    expect(up.length).toBeGreaterThan(0);
    for (const [x] of up) expect(x).toBeLessThan(-9);
    expect(Math.max(...up.map(([x]) => x))).toBeGreaterThan(-20);
  });

  it('se zdí u vozovky chodník nevznikne', () => {
    expect(sidewalks(v => v > 2.5 ? 1 : 0, { z: 3.3, base: 1.2 })).toHaveLength(0);
  });
});
