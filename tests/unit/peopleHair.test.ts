import { describe, expect, it } from 'vitest';
import { DoubleSide, FrontSide, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3, type DataTexture } from 'three';
import { ARCHETYPES, BODIES, proportions, type HairStyle } from '../../src/people/archetypes';
import { personFeatures } from '../../src/people/features';
import { plainColor } from '../../src/people/bib';
import { buildFigure, TRI_CAP, triangles } from '../../src/people/figure';
import { generatePerson, HAIR_YOUNG } from '../../src/people/generator';
import { roundFigure } from '../../src/people/limbJoints';
import { PAINT_TEXELS } from '../../src/people/carried';
import { compactGeometry } from '../../src/people/peopleGeometry';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { PALETTE_SIZE, PART } from '../../src/people/rig';
import { cutsFor, lookArch, PLAYER_BODIES, sanitizeLook } from '../../src/player/playerLook';

const looks = Array.from({ length: 400 }, (_, i) => generatePerson(i, { temp: 14 }));
/** barvy, které má postava v datové textuře */
const palette = (people: PeopleRenderer, id: number) => Array.from((people as unknown as { pal: DataTexture }).pal.image.data as Float32Array).slice(id * PAINT_TEXELS * 4, id * PAINT_TEXELS * 4 + PALETTE_SIZE);
/** vrcholy, které jednoduchá postava právě kreslí */
const drawn = (people: PeopleRenderer, id: number) => people.mesh.getGeometryRangeAt(people.mesh.getGeometryIdAt(id))!.vertexCount;

describe('tílko jednoduché postavy', () => {
  it('má holá ramena jen bez vrstvy s rukávem', () => {
    const people = new PeopleRenderer({ capacity: 64 }), summer = Array.from({ length: 400 }, (_, i) => generatePerson(i, { temp: 30, month: 7 }));
    let bare = 0;
    for (const l of summer) {
      const id = people.add(l, 0, 0, -5), pal = palette(people, id);
      const tank = !!l.wear?.tank && l.palette[PART.SLEEVE] === l.palette[PART.SKIN];
      expect(pal[PART.SKIN] < 0).toBe(tank);
      if (tank) { bare++; expect(plainColor(pal[PART.SKIN])).toBe(l.palette[PART.SKIN]); }
    }
    expect(bare).toBeGreaterThan(20);
    people.dispose();
  });
});

describe('účes jednoduché postavy', () => {
  it('je stejný jako u podrobné, i když se dávka zvětší uprostřed', () => {
    const people = new PeopleRenderer({ capacity: 64 }), ids = looks.map((l) => people.add(l, 0, 0, -5));
    let other = 0;
    looks.forEach((l, i) => {
      const bald = l.palette[PART.HAIR] === l.palette[PART.SKIN], hair = personFeatures(l.arch, l.scale, l.palette, l.wear).hair;
      if (!bald && hair !== BODIES[ARCHETYPES[l.arch].body].hair) other++;
      people.setLook(ids[i], l);
    });
    expect(other).toBeGreaterThan(100);
    const cam = new PerspectiveCamera(); cam.updateMatrixWorld();
    people.update(0, cam);
    // Počty vrcholů záleží jen na postavě a účesu: stejnou dvojici nestavět znovu pro každý vzhled.
    const counts = new Map<string, number[]>();
    looks.forEach((l, i) => {
      const bald = l.palette[PART.HAIR] === l.palette[PART.SKIN], hair = bald ? undefined : personFeatures(l.arch, l.scale, l.palette, l.wear).hair;
      let lods = counts.get(`${l.arch} ${hair}`);
      if (!lods) counts.set(`${l.arch} ${hair}`, lods = [roundFigure(l.arch, hair), buildFigure(l.arch, 1, hair), buildFigure(l.arch, 2)].map((g) => compactGeometry(g).attributes.position.count));
      expect(lods, `${i} ${hair}`).toContain(drawn(people, ids[i]));
    });
    people.dispose();
  });

  it('po přípravě se při doplnění ulice staví nejvýš dvě varianty najednou', () => {
    const people = new PeopleRenderer({ capacity: 64 }), rows = () => (people as unknown as { plainGeo: unknown[] }).plainGeo.length, dress = { temp: 14, month: 4 };
    for (let i = 0; i < 600; i++) people.prepareLook(generatePerson(i * 7919 + 13, dress, undefined, i % 2 ? 'centre' : 'local'));
    for (let wave = 0; wave < 12; wave++) {
      const before = rows();
      for (let i = 0; i < 25; i++) people.add(generatePerson(500_000 + wave * 25 + i, dress), 0, 0, -5);
      expect(rows() - before).toBeLessThanOrEqual(2);
    }
    people.dispose();
  });

  it('bez multi_draw další geometrie nepřidává', () => {
    const people = new PeopleRenderer({ capacity: 64, fewerGeometries: true }), before = people.mesh.geometry.attributes.position.count;
    looks.forEach((l) => people.add(l, 0, 0, -5));
    expect(people.mesh.geometry.attributes.position.count).toBe(before);
    people.dispose();
  });

  it('žádný účes nepřekročí strop trojúhelníků', () => {
    const seen = new Map<string, [number, HairStyle]>();
    for (let i = 0; i < 6000; i++) {
      const l = generatePerson(i, { temp: i % 2 ? 0 : 20 }), hair = personFeatures(l.arch, l.scale, l.palette, l.wear).hair;
      seen.set(`${l.arch}/${hair}`, [l.arch, hair]);
    }
    for (const [key, [arch, hair]] of seen) {
      expect(triangles(roundFigure(arch, hair)), key).toBeLessThanOrEqual(TRI_CAP[0]);
      expect(triangles(buildFigure(arch, 1, hair)), key).toBeLessThanOrEqual(TRI_CAP[1]);
    }
  });

  describe('dlouhé vlasy nejsou zepředu mezi hlavou a rameny průhledné a vejdou se do stropu', () => {
    const parts = [0, 1, 2, 3];
    function wornStyles() {
      // těla a střihy, které s dlouhými vlasy opravdu nosí hráč nebo chodci
      const worn = new Set(PLAYER_BODIES.flatMap((body) => cutsFor(body).map((cut) => lookArch(sanitizeLook({ body, cut, hair: 'long' })))));
      for (let i = 0; i < 6000; i++) {
        const l = generatePerson(i, { temp: i % 2 ? 0 : 20 });
        if (personFeatures(l.arch, l.scale, l.palette, l.wear).hair === 'long') worn.add(l.arch);
      }
      return [...worn];
    }
    let styles: ReturnType<typeof wornStyles>;
    it.each(parts)('střihy, díl %i', part => {
      const all = styles ??= wornStyles();
      const mat = new MeshBasicMaterial(), ray = new Raycaster(), from = new Vector3(), way = new Vector3();
      for (let i = part; i < all.length; i += parts.length) {
        const arch = all[i];
        const a = ARCHETYPES[arch], p = proportions(BODIES[a.body]);
        for (const level of [0, 1] as const) {
          const g = buildFigure(arch, level, 'long'), mesh = new Mesh(g, mat), name = `${a.id} úroveň ${level}`;
          expect(triangles(g), name).toBeLessThanOrEqual(TRI_CAP[level]);
          let through = 0;
          // zepředu a zešikma: kde paprsek vůbec projde vlasy, musí narazit i na přivrácenou plochu
          for (const turn of [-0.5, 0, 0.5]) for (let r = 0; r <= 8; r++) for (let c = -9; c <= 9; c += 2) {
            way.set(-Math.sin(turn), 0, -Math.cos(turn));
            from.set(c / 10 * p.headR, p.headY - (0.3 + r / 8 * 1.6) * p.headR, p.headZ - 0.6 * p.headR).addScaledVector(way, -2);
            ray.set(from, way);
            mat.side = DoubleSide;
            if (!ray.intersectObject(mesh).some((h) => Math.round(g.attributes.aRig.getY(h.face!.a)) === PART.HAIR)) continue;
            through++;
            mat.side = FrontSide;
            expect(ray.intersectObject(mesh).length, `${name}, otočení ${turn}, řádek ${r}, sloupec ${c}`).toBeGreaterThan(0);
          }
          if (level === 0) expect(through, name).toBeGreaterThan(40);
          g.dispose();
        }
      }
    });
  });

  it('plavé odstíny jsou popelavé, ne žluté', () => {
    for (const c of HAIR_YOUNG.slice(4, 7)) {
      const [r, , b] = [16, 8, 0].map((s) => (c >> s) & 255);
      expect((r - b) / r, c.toString(16)).toBeLessThan(0.45);
    }
  });
});
