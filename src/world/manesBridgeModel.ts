import * as THREE from 'three';
import type { Terrain } from './Terrain';
import { iprManesProfile } from './iprManesProfile';
import { archAt } from './charlesLayout';
import { MANES, MANES_DECK_DEPTH, MANES_FRAME as f, MANES_PARAPET as parapet, MANES_PIER_HALF, manesDeckProfile, manesOrnaments, manesSpans } from './manesBridgeLayout';
import { bridgeLampCollision } from './bridgeDecorationLayout';

export function manesDeck(terrain: Pick<Terrain, 'bankAt' | 'waterLevelAt' | 'waterLevelAsl'>) {
  const water = terrain.waterLevelAt(...point(f.length / 2));
  const bank = (s: number) => terrain.bankAt(...point(s), 8) + 0.15;
  const profile = iprManesProfile(f.length, terrain.waterLevelAsl, bank) ?? manesDeckProfile(f.length, water, bank);
  return { ...f, ...profile, name: MANES, water };
}

type Wall = { ax: number; az: number; bx: number; bz: number; base: number; top: number };
type Piece = { geo: THREE.BufferGeometry; color: string; far: boolean };
type Row = [number, number, number];
export const MANES_LENS_HEIGHT = 5.25;
const GRANITE = '#6e655a'; // stejná barva jako u kvádrového zdiva ve společném materiálu mostů
const RIM = '#938b80', CONCRETE = '#b5b2ab', SOFFIT = '#c2bfb8', IRON = '#343a35', LENS = '#d9cfae';
const yaw = Math.atan2(-f.uz, f.ux);

function point(s: number, o = 0): [number, number] {
  const { x, z } = f.at(s, o);
  return [x, z];
}

function xyz(s: number, o: number, y: number): Row {
  const [x, z] = point(s, o);
  return [x, y, z];
}

/** Místní X je staničení, −Z je odsazení. Krajní řezy jsou svislé; dolní líc zůstává uzavřený nad klenbou. */
function graded(a: number, b: number, o: number, w: number, loA: number, loB: number, hiA: number, hiB: number) {
  const g = new THREE.BoxGeometry(b - a, 1, w);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const west = p.getX(i) < 0, top = p.getY(i) > 0;
    p.setY(i, west ? (top ? hiA : loA) : (top ? hiB : loB));
  }
  g.computeVertexNormals();
  const [x, z] = point((a + b) / 2, o);
  return g.rotateY(yaw).translate(x, 0, z);
}

/** Vkládá se do existujících dávek mostů; otevřená nadklenbová pole mají jen čela sloupků a společný podhled. */
export function buildManesBridge(d: ReturnType<typeof manesDeck>, terrain: Pick<Terrain, 'heightAt'>,
  strip: (a: Row[], b: Row[], normals: Row[]) => THREE.BufferGeometry) {
  const pieces: Piece[] = [], walls: Wall[] = [], navigation: Wall[] = [];
  const add = (geo: THREE.BufferGeometry, color: string, far = true) => pieces.push({ geo, color, far });
  const put = (g: THREE.BufferGeometry, s: number, o: number, y: number, color: string, far = false) => {
    const [x, z] = point(s, o);
    add(g.rotateY(yaw).translate(x, y, z), color, far);
  };
  const box = (s: number, o: number, y: number, l: number, h: number, w: number, color: string, far = false) =>
    put(new THREE.BoxGeometry(l, h, w), s, o, y, color, far);
  const wall = (a: number, o: number, b: number, p: number, base: number, top: number): Wall => {
    const [ax, az] = point(a, o), [bx, bz] = point(b, p);
    return { ax, az, bx, bz, base, top };
  };
  const height = d.height;
  for (let i = 1; i < d.breaks.length; i++) {
    const a = d.breaks[i - 1], b = d.breaks[i], ya = height(a), yb = height(b);
    // Dolní líc desky je 0,65 m nad korunou klenby; uzavírá prostory mezi jejími žebry.
    add(graded(a, b, 0, 2 * f.hw, ya - MANES_DECK_DEPTH, yb - MANES_DECK_DEPTH, ya, yb), RIM);
    for (const side of [-1, 1]) {
      const o = side * parapet.offset, top = parapet.height;
      add(graded(a, b, o, 0.34, ya, yb, ya + top - 0.16, yb + top - 0.16), GRANITE, false);
      add(graded(a, b, o, parapet.width, ya + top - 0.16, yb + top - 0.16, ya + top, yb + top), RIM, false);
      // Svislé sloupky rozdělují betonové výplně do panelů.
      for (let s = Math.ceil((a + 0.001) / 4) * 4; s < b; s += 4)
        box(s, o, height(s) + 0.45, 0.19, 0.9, 0.41, RIM);
      // Úsečky 2 m: výškový obal konzervativní jen o centimetry; pro lodě jsou nad hladinou.
      const n = Math.ceil((b - a) / 2), face = o - side * parapet.width / 2;
      for (let j = 0; j < n; j++) {
        const s0 = a + (b - a) * j / n, s1 = a + (b - a) * (j + 1) / n;
        walls.push(wall(s0, face, s1, face, Math.min(height(s0), height(s1)), Math.max(height(s0), height(s1)) + top));
      }
    }
  }

  const pier = (s: number, outline: [number, number][], bottom: number, top: number) => {
    const shape = new THREE.Shape(outline.map(([a, b]) => new THREE.Vector2(a, b)));
    put(new THREE.ExtrudeGeometry(shape, { depth: top - bottom, bevelEnabled: false }).rotateX(-Math.PI / 2),
      s, 0, bottom, GRANITE, true);
    for (const [j, [a, o]] of outline.entries()) {
      const [b, p] = outline[(j + 1) % outline.length];
      const w = wall(s + a, o, s + b, p, bottom, top);
      walls.push(w); navigation.push(w);
    }
  };
  const h = MANES_PIER_HALF;
  for (const s of f.pierStations) {
    // Kompaktní žulové zhlaví s klínem a seříznutou špičkou. Stejný obrys pro kolizi i síť.
    const tip = 9.74;
    const [px, pz] = point(s);
    pier(s, [[-h, -7.5], [-1.15, -tip], [1.15, -tip], [h, -7.5], [h, 7.5], [1.15, tip], [-1.15, tip], [-h, 7.5]],
      terrain.heightAt(px, pz) - 0.25, height(s) - 0.6);
    for (const side of [-1, 1]) box(s, side * 8.78, height(s) - 0.38, 2.4, 0.34, 2.05, RIM, true);
  }
  for (const [a, b] of [[0, f.abutments[0]], [f.abutments[1], f.length]]) {
    const half = (b - a) / 2;
    const bottom = terrain.heightAt(...point((a + b) / 2)) - 0.25;
    // Opěra nemá svislou hráz přes pole, kolize končí přesně v líci.
    const top = Math.min(height(a), height(b)) - 0.6;
    if (a === 0) {
      // Šikmý průchod pod Klárovem. Osa z OSM v souřadnicích mostu,
      // nízká klenba podle fotografie, nikoli zaměřený stavební profil.
      const mid = (o: number) => 3.19 + 0.124 * o;
      const halfPath = 1.85, left = mid(-f.hw), right = mid(f.hw);
      const base = Math.min(bottom, 0), spring = height(0) - 0.83;
      pier(0, [[0,-f.hw], [left-halfPath,-f.hw], [right-halfPath,f.hw], [0,f.hw]], base, spring);
      pier(0, [[left+halfPath,-f.hw], [b,-f.hw], [b,f.hw], [right+halfPath,f.hw]], base, spring);
      const offsets = Array.from({ length: 13 }, (_, i) => halfPath * (i / 6 - 1));
      const arch = (o: number) => offsets.map(u => xyz(mid(o)+u, o, spring + 0.27 * (1 - (u/halfPath)**2)));
      add(strip(arch(-f.hw), arch(f.hw), offsets.map(() => [0,-1,0])), SOFFIT);
      for (const side of [-1, 1]) {
        const o = side * f.hw, n: Row = [side * f.uz, 0, -side * f.ux];
        const cap = (s: number) => xyz(s, o, height(s)-0.6);
        add(strip(arch(o), offsets.map(u => cap(mid(o)+u)), offsets.map(() => n)), RIM);
        for (const [lo, hi] of [[0,mid(o)-halfPath], [mid(o)+halfPath,b]])
          add(strip([xyz(lo,o,spring),xyz(hi,o,spring)], [cap(lo),cap(hi)], [n,n]), GRANITE);
      }
      continue;
    }
    pier((a + b) / 2, [[-half, -f.hw], [half, -f.hw], [half, f.hw], [-half, f.hw]], bottom, top);
    add(graded(a, b, 0, 2 * f.hw, top - 0.02, top - 0.02, height(a) - 0.6, height(b) - 0.6), GRANITE);
  }

  for (const { a, b, crown, rise } of manesSpans(height)) {
    const arc = (s: number) => archAt(a, b, crown, rise, s);
    const count = 14;
    const rows = Array.from({ length: count + 1 }, (_, i) => {
      const s = a + (b - a) * i / count;
      return { s, ...arc(s) };
    });
    const row = (o: number, y: number) => rows.map(q => xyz(q.s, o, q.y + y));
    add(strip(row(f.hw, 0), row(-f.hw, 0), rows.map(q => [f.ux * q.ns, q.ny, f.uz * q.ns])), SOFFIT);
    add(strip(row(f.hw, 0.58), row(-f.hw, 0.58), rows.map(q => [-f.ux * q.ns, -q.ny, -f.uz * q.ns])), SOFFIT);
    for (const side of [-1, 1]) {
      const o = side * f.hw, n: Row = [side * f.uz, 0, -side * f.ux];
      add(strip(row(o, 0), row(o, 0.58), rows.map(() => n)), RIM);
      for (let i = 1; i < rows.length; i++) {
        const p = rows[i - 1], q = rows[i];
        // Použije #480 pro vyšší lodě. Pakliže je pole dost vysoké, žádná skrytá hráz.
        navigation.push(wall(p.s, o, q.s, o, Math.min(p.y, q.y), Infinity));
      }
      add(strip(rows.map(q => xyz(q.s, o, height(q.s) - 0.91)),
        rows.map(q => xyz(q.s, o, height(q.s) - 0.61)), rows.map(() => n)), CONCRETE);
      for (let j = 0; j < 11; j++) {
        const s = a + (b - a) * (j + 0.5) / 11, bottom = arc(s).y + 0.54, top = height(s) - 0.88;
        if (top - bottom > 0.11) box(s, side * (f.hw - 0.33), (bottom + top) / 2, 0.64, top - bottom, 0.63, CONCRETE, true);
      }
    }
  }

  const ornaments = manesOrnaments();
  // Stylizované plastické vlysy: nízké fasety figur, gesto a rytmus skupiny, nikoli přenos fotografie do textury.
  for (const { s, side, o, motif } of ornaments.reliefs) {
    const y = height(s) - 1.42;
    box(s, o, y, 2.25, 1.65, 0.12, '#7f766c');
    const three = motif === 'bilek' || motif === 'plavci';
    for (let j = 0; j < (three ? 3 : 2); j++) {
      const u = s + (j - (three ? 1 : 0.5)) * 0.65, v = o + side * 0.12, h = y + (j === 1 ? 0.16 : 0);
      figure(put, u, v, h - 0.62, 1.22, '#a09586', j % 2 ? -1 : 1, 0.52);
    }
    if (motif === 'plavci')
      put(new THREE.BoxGeometry(1.63, 0.065, 0.045).rotateZ(side * 0.48), s, o + side * 0.25, y, RIM);
  }
  for (const { s, side, o, motif } of ornaments.entries) {
    if (motif === 'znak') {
      const y = height(s);
      box(s, o, y + 0.57, 0.81, 1.14, 0.52, GRANITE);
      put(new THREE.CylinderGeometry(0.33, 0.33, 0.1, 5).rotateX(Math.PI / 2), s, o + side * 0.29, y + 0.62, RIM);
    } else {
      const y = terrain.heightAt(...point(s, o));
      const basin = new THREE.Shape();
      basin.absarc(0, 0, 1.83, 0, 2 * Math.PI, false);
      const hole = new THREE.Path();
      hole.absarc(0, 0, 1.64, 0, 2 * Math.PI, true);
      basin.holes.push(hole);
      put(new THREE.ExtrudeGeometry(basin, { depth: 0.27, bevelEnabled: false, curveSegments: 3 })
        .rotateX(-Math.PI / 2).scale(1.3, 1, 0.88), s, o, y - 0.035, RIM);
      put(new THREE.CircleGeometry(1.65, 12).rotateX(-Math.PI / 2).scale(1.3, 1, 0.88), s, o, y + 0.12, '#5e7375');
      const fountain = o - side * 0.67;
      box(s, fountain, y + 0.25, 0.86, 0.5, 0.76, GRANITE);
      put(new THREE.CylinderGeometry(0.69, 0.37, 0.34, 6), s, fountain, y + 0.64, RIM);
      box(s, fountain - side * 0.20, y + 0.97, 0.51, 0.56, 0.46, GRANITE);
      put(new THREE.SphereGeometry(0.16, 6, 3), s, fountain + side * 0.06, y + 1.15, RIM);
    }
  }
  // Kafka: pomník v parčíku za Rudolfinem (uzel OSM 331954741), ne uprostřed chodníku.
  const statueX = -486.5, statueZ = -250.9, y = terrain.heightAt(statueX, statueZ);
  const s = f.station(statueX, statueZ), o = f.offset(statueX, statueZ);
  box(s, o, y + 0.15, 1.8, 0.3, 1.56, RIM);
  box(s, o, y + 0.93, 1.15, 1.4, 0.95, '#b8a99a');
  figure(put, s, o, y + 1.62, 2.85, '#37524a', 1, 1);
  put(new THREE.SphereGeometry(1, 6, 3).scale(0.23, 0.07, 0.32), s - 0.46, o + 0.12, y + 2.94, '#37524a');

  const lamps = ornaments.lamps.map(({ s, o }) => {
    const y = height(s) + parapet.height;
    put(new THREE.CylinderGeometry(0.22, 0.31, MANES_LENS_HEIGHT - 0.32, 6, 1, true), s, o, y + 2.465, '#797c6d', true);
    put(new THREE.CylinderGeometry(0.24, 0.25, 0.58, 6, 1, true), s, o, y + MANES_LENS_HEIGHT, LENS);
    put(new THREE.CylinderGeometry(0.27, 0.29, 0.13, 6), s, o, y + MANES_LENS_HEIGHT + 0.33, IRON);
    put(new THREE.CylinderGeometry(0.27, 0.23, 0.11, 6, 1, true), s, o, y + MANES_LENS_HEIGHT - 0.32, IRON);
    const position = { ...f.at(s, o), y, head: MANES_LENS_HEIGHT };
    // The concrete pylon stands just inside the parapet; its low plinth blocks pedestrians.
    walls.push(...bridgeLampCollision({ ...position, yaw }, 0.3, 1.45));
    return position;
  });
  return { pieces, walls, navigation, lamps };
}

type Place = (g: THREE.BufferGeometry, s: number, o: number, y: number, color: string) => void;

function figure(put: Place, s: number, o: number, y: number, h: number, color: string, gesture: number, depth: number) {
  const part = (x: number, z: number, v: number, rx: number, ry: number, rz: number, angle = 0) => {
    const g = new THREE.IcosahedronGeometry(1, 0).scale(rx * h, ry * h, rz * h * depth).rotateZ(angle);
    put(g, s + h * x, o + h * z, y + h * v, color);
  };
  part(0, 0, 0.61, 0.15, 0.25, 0.12, gesture * 0.11);
  part(-0.02 * gesture, 0, 0.89, 0.10, 0.11, 0.10);
  part(-0.071, 0, 0.25, 0.067, 0.25, 0.078, -0.07);
  part(0.073, 0, 0.26, 0.064, 0.25, 0.075, 0.09);
  part(0.14 * gesture, 0.018, 0.69, 0.063, 0.19, 0.068, gesture * 0.6);
  part(-0.13 * gesture, 0, 0.55, 0.054, 0.18, 0.066, -gesture * 0.21);
}
