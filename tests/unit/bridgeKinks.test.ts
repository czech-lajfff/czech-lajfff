import { Raycaster, Vector3, type Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { joinedParapet, mitredSpan, type DeckSeg } from '../../src/world/Bridges';
import { builtSolidParapets } from '../lib/solid-parapets';

// Body uprostřed bývalých klínů na vnější straně lomu: cesta OSM, x, z.
const WEDGES = [
  [16237897, 5320, -2855.7],
  [42748961, -973.3, 3669],
  [35392253, 1660.1, -2463.2],
  [27792986, -824.9, 4326.4],
  [34185881, 1117.6, -577.7],
] as const;

describe('lomy mostovek', () => {
  it('konec s lomem mimo 2–60° zůstane rovný, i když druhý konec pokos má', () => {
    // díl po ose x: na začátku lom 10°, na konci 90°
    const seg: DeckSeg = { ax: 0, az: 0, bx: 10, bz: 0, ha: 5, hb: 5, hw: 5,
      joinPrevUx: Math.cos(Math.PI / 18), joinPrevUz: Math.sin(Math.PI / 18), joinNextUx: 0, joinNextUz: 1 };
    const e = mitredSpan(seg, 0, 1, 5, 0);
    expect([e.bx, e.bz]).toEqual([10, -5]);
    expect([e.ax, e.az]).toEqual([joinedParapet(seg, 0, 1, 5).ax, joinedParapet(seg, 0, 1, 5).az]);
    expect(Math.abs(e.ax)).toBeGreaterThan(.3);
    // rovný konec dostane přesah jako dřív
    expect(mitredSpan(seg, 0, 1, 5, .15).bx).toBeCloseTo(10.15);
  });

  it('v lomu leží asfalt bez klínu desky nebo díry', async () => {
    const { bridges } = await builtSolidParapets();
    bridges.group.updateMatrixWorld(true);
    const ray = new Raycaster();
    for (const [id, x, z] of WEDGES) {
      const floor = bridges.deckAt(x, z, undefined, id) ?? bridges.deckAt(x, z)!;
      ray.set(new Vector3(x, floor + 1, z), new Vector3(0, -1, 0));
      const hit = ray.intersectObject(bridges.group, true)[0];
      // deska je nejvýš ve výšce mostovky, asfalt leží nad ní
      expect((hit?.point.y ?? -1e9) - floor, `${id} (${x}, ${z})`).toBeGreaterThan(.02);
    }
  }, 120_000);

  it('na Vysočanské v lomu neprosvítá řidiči deska pod asfaltem', async () => {
    const { bridges } = await builtSolidParapets();
    bridges.group.updateMatrixWorld(true);
    const ray = new Raycaster();
    // lom cesty 16237897 a směr jízdy k němu; oko 14 m před lomem, paprsky po 0,0001 sklonu
    const [x, z] = [5321.6, -2859.9], len = Math.hypot(11.8, 5.6), ux = 11.8 / len, uz = 5.6 / len;
    const eye = new Vector3(x - ux * 14, bridges.deckAt(x, z, undefined, 16237897)! + 2.35, z - uz * 14);
    let seen = 0, slab = 0;
    for (let e = .12; e <= .22; e += .0001) {
      ray.set(eye, new Vector3(ux, -e, uz).normalize());
      const hit = ray.intersectObject(bridges.group, true)[0];
      if (!hit || Math.hypot(hit.point.x - x, hit.point.z - z) > 1.5) continue;
      seen++;
      const color = (hit.object as Mesh).geometry.attributes.color, red = color?.getX(hit.face!.a) ?? 0;
      if (red >= .1 && red < .5) slab++;
    }
    expect(seen).toBeGreaterThan(100);
    expect(slab).toBe(0);
  }, 120_000);

  it('na Vysočanské za lomem neprosvítá deska vozovkou ani shora', async () => {
    const { bridges } = await builtSolidParapets();
    bridges.group.updateMatrixWorld(true);
    const ray = new Raycaster();
    // díl za lomem, celá vozovka: výšky asfaltu se nesmějí propadnout pod desku
    const [ax, az, bx, bz] = [5321.6, -2859.9, 5341.9, -2853.8], len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
    let slab = 0;
    for (let s = .8; s <= 9; s += .2) for (let o = -4.5; o <= 4.5; o += .25) {
      const x = ax + ux * s - uz * o, z = az + uz * s + ux * o;
      ray.set(new Vector3(x, bridges.deckAt(x, z, undefined, 16237897)! + 1, z), new Vector3(0, -1, 0));
      const hit = ray.intersectObject(bridges.group, true)[0];
      const red = (hit?.object as Mesh | undefined)?.geometry.attributes.color?.getX(hit.face!.a) ?? 1;
      // bez zásahu je v mostě díra, ta se počítá také
      if (!hit || (red >= .1 && red < .5)) slab++;
    }
    expect(slab).toBe(0);
  }, 120_000);

  it('na Vysočanské je v lomu souvislá zídka', async () => {
    const { bridges } = await builtSolidParapets();
    bridges.group.updateMatrixWorld(true);
    const ray = new Raycaster();
    const x = (5318.71 + 5319.66) / 2, z = (-2853.8 - 2853.44) / 2, len = Math.hypot(.95, .36);
    let nx = -.36 / len, nz = .95 / len;
    if (nz < 0) { nx = -nx; nz = -nz; }
    const floor = bridges.deckAt(x - nx * .5, z - nz * .5, undefined, 16237897)!;
    for (const up of [.3, .8]) {
      ray.set(new Vector3(x - nx * 2, floor + up, z - nz * 2), new Vector3(nx, 0, nz));
      expect(ray.intersectObject(bridges.group, true)[0]?.distance ?? Infinity, `${up} m`).toBeLessThan(2.4);
    }
  }, 120_000);
});
