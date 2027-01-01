import { preparedTest } from '../lib/preparedTest';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARCHETYPES, BODIES, cutParts, proportions } from '../../src/people/archetypes';
import { carries, CLOTH, clothKind, EXTRA, extraShown, extraTexel, hasBag, headKind, PAINT_TEXELS, SHOULDER_AT, SWIM_GLSL, TRUNKS_CODE, withExtras } from '../../src/people/carried';
import { buildFigure, triangles } from '../../src/people/figure';
import { personFeatures } from '../../src/people/features';
import { generatePerson } from '../../src/people/generator';
import { dressedFigure, PeopleRenderer, roundShape, shownPalette } from '../../src/people/PeopleRenderer';
import { plainColor } from '../../src/people/bib';
import { JOINT, JOINT_STRIDE, PART, PALETTE_SIZE, STATE } from '../../src/people/rig';
import { setUltraPeople } from '../../src/people/ultra/ultraFlag';
import { linear } from '../../src/people/okLab';
import { RIG_SCALE } from '../../src/people/peopleGeometry';

const summer = { temp: 27, month: 7 };
const tourists = Array.from({ length: 1500 }, (_, i) => generatePerson(i + 1, summer, undefined, 'local', 'tourist'));
const lum = (c: number): number => 0.3 * linear((c >> 16 & 255) / 255) + 0.59 * linear((c >> 8 & 255) / 255) + 0.11 * linear((c & 255) / 255);
/** které díly navíc shader u postavy s druhy `kinds` nechá (stejný výpočet jako `EXTRA_GLSL`) */
const shown = (kinds: number): number[] => Object.values(EXTRA).filter((p) => extraShown(p, kinds));

describe('taška, pokrývka hlavy a vzor jednoduché postavy v Ultra', () => {
  it('každý kus, který má podrobná podoba navíc, má i jednoduchá', () => {
    const bag = { backpack: EXTRA.BACKPACK, crossbody: EXTRA.CROSSBODY, shoulder: EXTRA.SHOULDER } as Record<string, number>, seen = new Set<number>();
    for (const l of tourists) {
      const w = l.wear!, parts = shown(extraTexel(l.arch, l.palette, w, 0, true)[3]);
      parts.forEach((p) => seen.add(p));
      if (w.bag && !w.swim) expect(parts).toContain(bag[w.bag]); else expect(parts.filter((p) => p < EXTRA.CAP)).toEqual([]);
      const cap = w.head === 'cap' ? EXTRA.CAP : w.head === 'hat' || w.head === 'straw' ? EXTRA.HAT : null;
      expect(parts.filter((p) => p >= EXTRA.CAP)).toEqual(cap ? [cap] : []);
      // vsedě tašku odloží obě podoby
      expect(shown(extraTexel(l.arch, l.palette, w, 0, false)[3]).filter((p) => p < EXTRA.CAP)).toEqual([]);
    }
    expect(seen.size).toBe(5);
    expect([STATE.SIT, STATE.DRIVE, STATE.SKATE].some(carries)).toBe(false);
    expect(carries(STATE.STAND) && carries(STATE.WALK)).toBe(true);
  });

  it('pokrývku hlavy má člověk v zimě právě jednu: ze střihu, nebo jako díl navíc', () => {
    for (let i = 1; i < 600; i++) for (const temp of [-4, 9]) {
      const l = generatePerson(i, { temp, month: temp < 0 ? 1 : 10 }), { head } = l.wear!, cap = cutParts(ARCHETYPES[l.arch].cut).cap;
      if (head && head !== 'headband') expect(+cap + +(headKind(l.arch, l.wear) > 0), `${ARCHETYPES[l.arch].id} ${head}`).toBe(1);
      if (!head) expect(headKind(l.arch, l.wear)).toBe(0);
    }
  });

  preparedTest('pruhy má tričko a svetr, košile a bunda jen průměr; druhá barva a základ dají stejný jas jako dosavadní průměr', 3, function* () {
    const kinds = new Set<number>();
    const looks = [...tourists, ...Array.from({ length: 600 }, (_, i) => generatePerson(i + 1, { temp: 13, month: 10 }))];
    const batch = Math.ceil(looks.length / 4);
    for (const [i, l] of looks.entries()) {
      if (i > 0 && i % batch === 0) yield;
      const w = l.wear!, kind = clothKind(l.palette, w); kinds.add(kind);
      if (!kind) continue;
      expect(w.pattern).not.toBe('plain');
      if (kind <= CLOTH.YOKE) expect(l.palette[PART.SLEEVE]).toBe(l.palette[PART.SKIN]); else expect(w.fabric).toBe('knit');
      if (kind !== CLOTH.STRIPE && kind !== CLOTH.KNIT_STRIPE) continue;
      const people = new PeopleRenderer({ capacity: 64 }), base = lum(shownPalette(l.arch, l.scale, l.palette, true, false, w, true)[PART.TOP]), mean = lum(shownPalette(l.arch, l.scale, l.palette, true, false, w)[PART.TOP]);
      people.dispose();
      expect(Math.abs(mean - base)).toBeGreaterThan(0);
    }
    expect([...kinds].sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it.each(ARCHETYPES.map(({ id, body }, a) => ({ id, body, a })))('batoh leží těsně za zády, tašky na boku a díly navíc zůstanou v rozpočtu ($id)', ({ body, id, a }) => {
    const geo = ([0, 1, 2] as const).map((l) => dressedFigure(a, l));
    geo.forEach((g, lod) => {
      const plain = triangles(buildFigure(a, lod as 0 | 1 | 2, undefined, true));
      expect(triangles(g) - plain, `${id} ${lod}`).toBeLessThanOrEqual(lod === 2 ? 90 : 150);
      const pos = g.attributes.position, rig = g.attributes.aRig, h = BODIES[body].height, at = (part: number) => Array.from({ length: pos.count }, (_, i) => i).filter((i) => Math.round(rig.getY(i)) === part);
      for (const part of Object.values(EXTRA)) for (const i of at(part)) expect(Math.floor(rig.getX(i) / JOINT_STRIDE)).toBe(body);
      const near = geo[0], P = near.attributes.position, R = near.attributes.aRig;
      const back = Math.min(...Array.from({ length: P.count }, (_, i) => i).filter((i) => [PART.TOP, PART.DETAIL].includes(Math.round(R.getY(i)) as 2) && R.getX(i) % JOINT_STRIDE < 0.5 && P.getY(i) > 0.6 * h && P.getY(i) < 0.8 * h).map((i) => P.getZ(i)));
      const pack = at(EXTRA.BACKPACK).filter((i) => rig.getZ(i) < 0.4).map((i) => pos.getZ(i));
      expect(Math.max(...pack), `${id} mezera za zády`).toBeGreaterThan(back - 0.03);
      expect(Math.min(...pack), `${id} hloubka`).toBeGreaterThan(back - 0.24);
      for (const part of [EXTRA.CROSSBODY, EXTRA.SHOULDER]) for (const i of at(part)) { expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true); expect(Math.hypot(pos.getX(i), pos.getZ(i))).toBeLessThan(0.45); }
      for (const part of [EXTRA.CAP, EXTRA.HAT]) expect(Math.min(...at(part).map((i) => pos.getY(i)))).toBeGreaterThan(0.86 * h * (BODIES[body].kind === 'child' ? 0.95 : 1));
    });
  });

  it('pevná síť davu dostane jen díly, které člověk má', () => {
    const body = buildFigure(0, 3, undefined, true), pack = withExtras(0, body, roundShape(0), true, 8), parts = (g: typeof pack) => new Set(Array.from(g.index!.array, (v) => Math.round(g.attributes.aRig.getY(v))).filter((p) => p >= PALETTE_SIZE));
    expect([...parts(pack)]).toEqual([EXTRA.BACKPACK]);
    expect(triangles(pack) - triangles(body)).toBe(8);
    expect([...parts(withExtras(0, body, roundShape(0), false, 3 * 8 + 32))].sort()).toEqual([EXTRA.SHOULDER, EXTRA.CAP]);
  });

  it('plavky nechají holé paže, ramena, nohy a u žen i záda nad výstřihem ve všech úrovních a střizích', () => {
    const js = SWIM_GLSL.replace(/float (swimMark)\(([^)]*)\)/, (_, n, a) => `function ${n}(${a.replace(/float /g, '')})`).replace(/float /g, 'let ');
    const step = (e: number, v: number) => +(v >= e), smoothstep = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const mark = new Function('max', 'step', 'smoothstep', `${js}; return swimMark;`)(Math.max, step, smoothstep) as (kind: number, ax: number, y: number, z: number, wx: number, wy: number) => number;
    const at = (kind: number, x: number, y: number, z = 0.1) => mark(kind, x, y, z, 0.0005, 0.0005);
    const { FITTED, ONEPIECE, BIKINI, TRUNKS } = CLOTH;
    expect([at(TRUNKS, 0.05, 0.5), at(TRUNKS, 0.05, 0.35), at(TRUNKS, 0.05, 0.27), at(TRUNKS, 0.02, 0.6), at(TRUNKS, 0.048, 0.78)]).toEqual([1, 1, 0, 0, 0]);
    for (const kind of [ONEPIECE, BIKINI]) {
      expect([at(kind, 0.02, 0.7), at(kind, 0.02, 0.5), at(kind, 0.048, 0.78)]).toEqual([1, 1, 1]); // hrudník, klín, ramínko
      expect([at(kind, 0.05, 0.44), at(kind, 0.09, 0.48), at(kind, 0.02, 0.76), at(kind, 0.02, 0.75, -0.1), at(kind, 0.08, 0.78)]).toEqual([0, 0, 0, 0, 0]); // stehno, bok, výstřih, záda, rameno
    }
    expect([at(ONEPIECE, 0.02, 0.6), at(BIKINI, 0.02, 0.6)]).toEqual([1, 0]);
    expect([at(FITTED, 0.05, 0.5), at(FITTED, 0.05, 0.4), at(FITTED, 0.02, 0.6), at(FITTED, 0.048, 0.78)]).toEqual([1, 0, 0, 0]);

    const seen = new Set<string>(), data = (p: PeopleRenderer) => (p as unknown as { pal: { image: { data: Float32Array } } }).pal.image.data;
    try {
      for (const ultra of [false, true]) {
        setUltraPeople(ultra);
        const people = new PeopleRenderer({ capacity: 64 });
        for (let i = 1; i < 90; i++) {
          const l = generatePerson(i, { temp: 31, month: 7 }, undefined, 'local', 'bathe'), swim = l.wear!.swim;
          if (!swim) continue;
          seen.add(swim.style);
          const kind = clothKind(l.palette, l.wear), id = people.add(l, 0, 0, 0), o = id * PAINT_TEXELS * 4, skin = plainColor(data(people)[o + PART.SKIN]), h = proportions(BODIES[ARCHETYPES[l.arch].body]).shoulderY / SHOULDER_AT;
          expect(data(people)[o + PALETTE_SIZE + 3]).toBe(kind === TRUNKS ? TRUNKS_CODE : kind);
          expect(shown(data(people)[o + PALETTE_SIZE + 3])).toEqual([]);
          for (const part of [PART.SLEEVE, PART.SHIN, PART.SHOES]) expect(data(people)[o + part]).toBe(skin);
          if (!BODIES[ARCHETYPES[l.arch].body].female) expect(data(people)[o + PART.TOP]).toBe(skin);
          for (const lod of [0, 1, 2] as const) {
            const { position: P, aRig: R } = buildFigure(l.arch, lod).attributes;
            for (let v = 0; v < P.count; v++) {
              const part = Math.round(R.getY(v)), joint = Math.floor(R.getX(v) % JOINT_STRIDE + 0.01), y = P.getY(v) / h;
              if (part !== PART.TOP && part !== PART.BOTTOM || joint === JOINT.L_UPPER_ARM || joint === JOINT.R_UPPER_ARM) continue;
              // pod klínem a na ramenou vedle ramínek je kůže
              if (y < (kind === TRUNKS ? 0.29 : 0.42) || y > 0.76 && Math.abs(P.getX(v)) / h > 0.06) expect(mark(kind, Math.abs(P.getX(v)) / h, y, P.getZ(v) / h, 0.0005, 0.0005), `${swim.style} ${lod}`).toBe(0);
            }
          }
        }
        people.dispose();
      }
    } finally { setUltraPeople(false); }
    expect([...seen].sort()).toEqual(['bikini', 'fitted', 'onepiece', 'trunks']);
  });

  it('mimo Ultra paleta ani geometrie nic navíc nemají', () => {
    const people = new PeopleRenderer({ capacity: 64 }), l = tourists.find((q) => hasBag(q.wear) && clothKind(q.palette, q.wear))!, id = people.add(l, 0, 0, 0);
    const data = (people as unknown as { pal: { image: { data: Float32Array } } }).pal.image.data, o = id * PAINT_TEXELS * 4;
    expect([...data.slice(o + PALETTE_SIZE, o + PALETTE_SIZE + 4)]).toEqual([0, 0, 0, 0]);
    expect([...data.slice(o, o + PALETTE_SIZE)]).toEqual(shownPalette(l.arch, l.scale, l.palette, false));
    people.dispose();
  });

  it('účes má člověk s taškou i bez ní stejný a podoby s taškou se staví nejvýš po jedné za snímek', () => {
    const people = new PeopleRenderer({ capacity: 64 }), priv = people as unknown as { undressed: Set<number>; dressed: Map<number, number[]>; row: Uint16Array };
    const other = tourists.filter((l) => (hasBag(l.wear) || headKind(l.arch, l.wear)) && l.palette[PART.HAIR] !== l.palette[PART.SKIN] && personFeatures(l.arch, l.scale, l.palette, l.wear).hair !== BODIES[ARCHETYPES[l.arch].body].hair).slice(0, 40);
    expect(other.length).toBe(40);
    const cam = new THREE.PerspectiveCamera(); cam.updateMatrixWorld();
    // síť čte přímo z dávky: vrcholy vlasů v kresleném rozsahu
    const hairOf = (geometry: number) => {
      const { vertexStart: from, vertexCount: n } = people.mesh.getGeometryRangeAt(geometry)!, { position, aRig } = people.mesh.geometry.attributes, out: number[] = [];
      for (let i = from; i < from + n; i++) if (Math.round(aRig.getY(i) / RIG_SCALE[1]) === PART.HAIR) out.push(position.getX(i), position.getY(i), position.getZ(i));
      return out;
    };
    try {
      setUltraPeople(true);
      const pairs = other.map((l) => [people.add(l, 0, 0, -5), people.add({ ...l, wear: { ...l.wear!, bag: null, head: null } }, 1, 0, -5)]);
      people.update(0, cam);
      expect(priv.undressed.size).toBeGreaterThan(5);
      for (let i = 0; i < 200 && priv.undressed.size; i++) { const before = priv.dressed.size; people.update(0, cam); expect(priv.dressed.size - before).toBeLessThanOrEqual(1); }
      expect(priv.undressed.size).toBe(0);
      const geo = (people as unknown as { roundGeo: number[][] }).roundGeo;
      for (const [k, [full]] of pairs.entries()) for (const lod of [0, 1, 2]) {
        const row = priv.row[full], hair = hairOf(priv.dressed.get(row)![lod]);
        expect(hair, `${k} ${lod}`).toEqual(hairOf(geo[row][lod]));
        if (lod < 2) expect(hair.length).toBeGreaterThan(0);
        expect(people.mesh.getGeometryRangeAt(priv.dressed.get(row)![lod])!.vertexCount).toBeGreaterThan(people.mesh.getGeometryRangeAt(geo[row][lod])!.vertexCount);
      }
      for (const [full] of pairs) expect(priv.dressed.get(priv.row[full])).toContain(people.mesh.getGeometryIdAt(full));
    } finally { setUltraPeople(false); people.dispose(); }
  });
});
