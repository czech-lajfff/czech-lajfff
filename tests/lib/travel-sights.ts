// Které velké památky jsou od cíle přesunu vidět, i když leží za obvyklou mezí čekání. Počítá z dat hry:
// `tools/build-travel-sights.ts` z toho píše `src/data/travelSights.json`, test hlídá, že seznam sedí.
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { LANDMARKS } from '../../src/data/landmarks';
import { toLocal } from '../../src/geo/proj';
import { pointInRing } from '../../src/core/util';
import { TOWER_EXIT } from '../../src/activities/taxiExit';
import { placeMetroSign } from '../../src/transit/metroSigns';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { createLandmarks, LandmarkBatches } from '../../src/world/Landmarks';
import type { LandmarkArea } from '../../src/world/landmarkQueue';
import { TOWERS } from '../../src/world/landmarkRules';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

/** do této vzdálenosti se na památky u cíle čeká vždy (`SITE_WAIT_RANGE` v Game.ts) */
const NEAR = 150;
/** dál se památka při přesunu sama nepostaví hned (`PLACE_TRAVEL_R`) */
const FAR = 300;
/** nejmenší podíl obrazu 16:9 (svislý úhel 62°), který památka zabírá a zároveň ji nic nezakrývá */
const SHARE = 0.05;
/** dál než `FAR_EDGE` a pod `SMALL` se na památku čeká, jen když kvůli ní nepřibude dlaždice */
const FAR_EDGE = 200, SMALL = 0.1;
/** dlaždice, na které čeká první obraz (`FIRST_VIEW_RADIUS` ve waitForTravel.ts) */
const FIRST_VIEW = 110;

export interface TravelSight { to: string; x: number; z: number; sights: [number, number][] }
interface Info { rec: ReturnType<typeof decodeTile>['buildings'][number]; base: number; top: number }
interface Monument { x: number; z: number; radius: number; ids: number[]; box: THREE.Box3; ground: number }

const data = (f: string) => readFileSync('public/data/' + f);

export function travelSights(): TravelSight[] {
  const base = decodeBase(data('world/base.bin'));
  const terrain = new Terrain(decodeTerrain(data('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const bridges = new Bridges(base, terrain);
  const collision = new Collision(terrain, bridges);
  const size = 500;
  const tiles = new Map<string, { data: ReturnType<typeof decodeTile>; infos: Info[] } | null>();
  const tile = (tx: number, tz: number) => {
    const key = `${tx},${tz}`;
    let t = tiles.get(key);
    if (t !== undefined) return t;
    const file = 'world/' + tileFile(tx, tz);
    if (!existsSync('public/data/' + file)) { tiles.set(key, null); return null; }
    const d = decodeTile(data(file));
    const infos = d.buildings.map((rec) => {
      let y = Infinity;
      for (let i = 0; i < rec.p.length; i += 2) y = Math.min(y, terrain.heightAt(rec.p[i], rec.p[i + 1]));
      return { rec, base: y + (rec.minH ?? 0), top: y + rec.h };
    });
    collision.addTile(key, infos, d.roads);
    tiles.set(key, t = { data: d, infos });
    return t;
  };
  /** klíče dlaždic, které se dotýkají kruhu (jako `WorldStream.wantedAround`) */
  const keys = (x: number, z: number, r: number) => {
    const out: string[] = [];
    for (let tz = Math.ceil((z - r) / size) - 1; tz <= Math.floor((z + r) / size); tz++)
      for (let tx = Math.ceil((x - r) / size) - 1; tx <= Math.floor((x + r) / size); tx++) {
        const dx = Math.max(tx * size - x, 0, x - (tx + 1) * size), dz = Math.max(tz * size - z, 0, z - (tz + 1) * size);
        if (Math.hypot(dx, dz) <= r && tile(tx, tz)) out.push(`${tx},${tz}`);
      }
    return out;
  };
  const around = (x: number, z: number, r: number) => keys(x, z, r).map((k) => tiles.get(k)!);

  // Památky se opravdu postaví; obálku tvoří vše, co vloží do dávek.
  const monuments: Monument[] = [];
  let box: THREE.Box3 | null = null;
  const add = LandmarkBatches.prototype.add;
  LandmarkBatches.prototype.add = function (obj, ...rest) {
    obj.updateMatrixWorld(true);
    (box ??= new THREE.Box3()).union(new THREE.Box3().setFromObject(obj));
    return add.call(this, obj, ...rest);
  };
  try {
    const infosNear = (x: number, z: number, r: number) => around(x, z, r + 60).flatMap((t) => t.infos)
      .filter((i) => Math.abs(i.rec.p[0] - x) <= r && Math.abs(i.rec.p[1] - z) <= r);
    const landmarks = createLandmarks(new THREE.Scene(), collision, { infosNear } as never, bridges, false);
    const asked: LandmarkArea[] = [];
    landmarks.placePending({ isAreaLoaded: (x: number, z: number, radius: number) => { asked.push({ x, z, radius }); return false; } } as never, false);
    for (const p of asked) {
      box = null;
      landmarks.placePending({
        isAreaLoaded: (x: number, z: number) => x === p.x && z === p.z,
        tilesNear: (x: number, z: number, r: number) => around(x, z, r),
      } as never, false);
      landmarks.placeNear(p.x, p.z);
      const built = box as THREE.Box3 | null;
      const tower = TOWERS.find((t) => Math.abs(t.c[0] - p.x) < 0.01 && Math.abs(t.c[1] - p.z) < 0.01);
      if (built) monuments.push({ ...p, ids: tower?.ids ?? [], box: built, ground: collision.terrain.heightAt(p.x, p.z) });
    }
  } finally { LandmarkBatches.prototype.add = add; }

  /** podíl obrazu, který z bodu zabírá nezakrytá část památky */
  const share = (x: number, z: number, m: Monument): number => {
    // bod v domě se posune ven
    let ex = x, ez = z;
    const blocks = around(x, z, 60).flatMap((t) => t.infos);
    const inside = (px: number, pz: number) => blocks.some((i) => (i.rec.minH ?? 0) < 2.5 && pointInRing(px, pz, i.rec.p));
    for (let r = 3; r < 40 && inside(ex, ez); r += 3) for (let a = 0; a < 16; a++) {
      const px = x + Math.cos(a * Math.PI / 8) * r, pz = z + Math.sin(a * Math.PI / 8) * r;
      if (!inside(px, pz)) { ex = px; ez = pz; break; }
    }
    const ey = terrain.heightAt(ex, ez) + 2.5;
    const { min, max } = m.box;
    const cx = (min.x + max.x) / 2, cz = (min.z + max.z) / 2, dist = Math.hypot(cx - ex, cz - ez) || 1;
    const ux = (cx - ex) / dist, uz = (cz - ez) / dist;
    const width = Math.abs(uz) * (max.x - min.x) + Math.abs(ux) * (max.z - min.z), depth = Math.abs(ux) * (max.x - min.x) + Math.abs(uz) * (max.z - min.z);
    const height = max.y - m.ground, face = Math.max(5, dist - depth / 2), k = 2 * Math.tan(31 * Math.PI / 180) * face;
    const area = Math.min(1, height / k) * Math.min(1, width / (k * 16 / 9));
    if (area < SHARE) return 0;
    const line = around((ex + cx) / 2, (ez + cz) / 2, dist / 2 + 60).flatMap((t) => t.infos).filter((i) => {
      if (m.ids.includes(i.rec.id)) return false;
      const p = i.rec.p;
      if (p[0] > min.x - 2 && p[0] < max.x + 2 && p[1] > min.z - 2 && p[1] < max.z + 2) return false;
      const t = Math.max(0, Math.min(1, ((p[0] - ex) * (cx - ex) + (p[1] - ez) * (cz - ez)) / (dist * dist)));
      return Math.hypot(p[0] - ex - (cx - ex) * t, p[1] - ez - (cz - ez) * t) < width / 2 + 60;
    });
    let seen = 0, total = 0;
    for (const w of [-0.4, -0.2, 0, 0.2, 0.4]) for (const h of [0.2, 0.45, 0.7, 0.92]) {
      const px = ex + ux * face - uz * w * width, pz = ez + uz * face + ux * w * width, py = m.ground + h * height;
      const dx = px - ex, dz = pz - ez;
      let hidden = false;
      for (let s = 0.08; s < 0.94 && !hidden; s += 0.04) if (terrain.heightAt(ex + dx * s, ez + dz * s) > ey + (py - ey) * s) hidden = true;
      for (const i of line) {
        if (hidden) break;
        const p = i.rec.p, n = p.length;
        for (let j = 0; j < n; j += 2) {
          const ax = p[j], az = p[j + 1], bx = p[(j + 2) % n], bz = p[(j + 3) % n];
          const den = dx * (bz - az) - dz * (bx - ax);
          if (!den) continue;
          const t = ((ax - ex) * (bz - az) - (az - ez) * (bx - ax)) / den, q = ((ax - ex) * dz - (az - ez) * dx) / den;
          if (t > 0.002 && t < 0.97 && q >= 0 && q <= 1) { const y = ey + (py - ey) * t; if (y < i.top && y > i.base) { hidden = true; break; } }
        }
      }
      total++;
      if (!hidden) seen++;
    }
    return area * seen / total;
  };

  const transit = JSON.parse(data('transit.json').toString()) as { metroStations: { name: string; entrances: { name?: string; x: number; z: number }[] }[] };
  // Cíle přesně tak, jak je dostane `waitForTravel`: vchod metra a místo, kam vozí taxi.
  const dests = [
    ...transit.metroStations.flatMap((s) => s.entrances.map((e) => ({ to: `metro ${s.name} ${e.name ?? ''}`.trim(), x: e.x, z: e.z, metro: true }))),
    ...LANDMARKS.map((l) => {
      const [x, z] = toLocal(l.lat, l.lon);
      return { to: `taxi ${l.id}`, ...(l.id === 'stm-vez' ? TOWER_EXIT : { x: x + 6, z: z + 6 }), metro: false };
    }),
  ];
  const out: TravelSight[] = [];
  for (const d of dests) {
    const dist = (m: Monument) => Math.hypot(m.x - d.x, m.z - d.z);
    const usual = new Set(keys(d.x, d.z, FIRST_VIEW));
    for (const m of monuments) if (dist(m) <= NEAR) for (const k of keys(m.x, m.z, m.radius)) usual.add(k);
    // U vchodu uvnitř domu stojí po načtení okolí značka vedle něj a hráč u ní.
    let view: { x: number; z: number } = d;
    if (d.metro) {
      const near = around(d.x, d.z, 60);
      view = placeMetroSign(d.x, d.z, { buildings: near.flatMap((t) => t.data.buildings), roads: near.flatMap((t) => t.data.roads) }) ?? d;
    }
    const sights = monuments.filter((m) => {
      if (dist(m) <= NEAR || dist(m) > FAR) return false;
      const seen = share(view.x, view.z, m);
      return seen >= SHARE && (dist(m) <= FAR_EDGE || seen >= SMALL || keys(m.x, m.z, m.radius).every((k) => usual.has(k)));
    });
    if (!sights.length) continue;
    const round = (v: number) => Math.round(v * 100) / 100;
    out.push({ to: d.to, x: round(d.x), z: round(d.z), sights: sights.map((m) => [round(m.x), round(m.z)] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1]) });
  }
  return out.sort((a, b) => a.to.localeCompare(b.to, 'cs') || a.x - b.x || a.z - b.z);
}
