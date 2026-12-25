// Diváci maratonu: skupinky za zábranami, póza mávání v davu a strop chodců.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Crowd } from '../../src/attractions/crowd';
import { Marathon } from '../../src/attractions/Marathon';
import { FENCE } from '../../src/attractions/marathonGate';
import type { Attractions } from '../../src/attractions/Attractions';
import route from '../../src/data/marathonRoute.json';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { gateSpectators, pedestriansWith, SPECTATORS, SPECTATOR_R, SPECTATOR_REACH, spectatorGroups, spectatorOffset } from '../../src/attractions/marathonCrowd';
import { courseHalf } from '../../src/attractions/marathonWalk';
import { mulberry32 } from '../../src/core/util';
import { ARCHETYPES } from '../../src/people/archetypes';
import { buildFigure, LEVEL } from '../../src/people/figure';
import { STATE } from '../../src/people/rig';

describe('diváci podél trati', () => {
  it('stojí ve skupinkách po 1–5, nikdo v druhém a míst je dost i pro start', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const groups = spectatorGroups(SPECTATOR_REACH.start, mulberry32(seed)), all = groups.flat();
      expect(all.length).toBeGreaterThan(SPECTATORS.start.near + SPECTATORS.start.far);
      for (const g of groups) { expect(g.length).toBeGreaterThan(0); expect(g.length).toBeLessThanOrEqual(5); }
      for (let i = 0; i < all.length; i++) {
        expect(Math.abs(all[i].along)).toBeLessThanOrEqual(SPECTATOR_REACH.start + 0.1);
        for (let j = 0; j < i; j++) if (all[i].side === all[j].side) expect(Math.hypot(all[i].along - all[j].along, all[i].out - all[j].out)).toBeGreaterThan(0.55);
      }
      expect(new Set(all.map((s) => s.side)).size).toBe(2);
    }
  });
  it('část tleská a mává, většina se jen dívá', () => {
    const all = Array.from({ length: 20 }, (_, i) => spectatorGroups(60, mulberry32(i + 1))).flat(2);
    const share = (...states: number[]) => all.filter((s) => states.includes(s.state)).length / all.length;
    expect(share(STATE.CLAP)).toBeGreaterThan(0.3); expect(share(STATE.CLAP)).toBeLessThan(0.5);
    expect(share(STATE.WAVE)).toBeGreaterThan(0.08); expect(share(STATE.WAVE)).toBeLessThan(0.2);
  });
  it('přední řada je za zábranou i mimo pás zavřený pro chodce', () => {
    for (let w = 2; w <= 24; w += 0.5) for (const barrier of [3.6, 5, 7.5]) {
      expect(spectatorOffset(w, barrier)).toBeGreaterThan(barrier + 0.6);
      expect(spectatorOffset(w, barrier) - SPECTATOR_R).toBeGreaterThan(courseHalf(w));
    }
  });
  it('do stropu chodců se počítají, pod ním nikoho neuberou', () => {
    expect(pedestriansWith(0, 90, 100)).toBe(90);
    expect(pedestriansWith(10, 90, 100)).toBe(90);
    expect(pedestriansWith(54, 90, 100)).toBe(46);
    expect(pedestriansWith(120, 90, 100)).toBe(0);
  });
});

it('sousedé ve skupince nemají stejný vzhled, ani když je vzhledů málo', () => {
  const spots = Array.from({ length: 44 }, (_, i): [number, number, number] => [i * 0.7, 0, 0]);
  for (const fewerVariants of [false, true]) {
    const crowd = new Crowd(spots, mulberry32(5), { looks: 24, mixed: true, fewerVariants });
    const looks = Array.from((crowd as unknown as { lookOf: Uint8Array }).lookOf);
    expect(crowd.looks).toHaveLength(fewerVariants ? 6 : 24);
    for (let i = 0; i + 5 <= looks.length; i++) expect(new Set(looks.slice(i, i + 5)).size).toBe(5);
    crowd.dispose();
  }
});

it('daleko od počátku mapy se dav na světových místech kreslí a mávající mají vlastní pózu', () => {
  const x = -130, z = 3050, spots = [STATE.STAND, STATE.CLAP, STATE.WAVE].map((st, i) => [x + i, 0, z, 0, st]);
  const crowd = new Crowd(spots, mulberry32(3), { looks: 1 });
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
  camera.position.set(x, 1.7, z + 30); camera.lookAt(x, 1, z); camera.updateMatrixWorld();
  for (let i = 0; i < 200 && !crowd.ready; i++) crowd.update(camera, 0.016);
  expect(crowd.ready).toBe(true);
  (crowd as unknown as { cull(c: THREE.Camera): void }).cull(camera);
  expect(crowd.stats().shown).toBe(3);
  expect(new Set([0, 1, 2].map((i) => crowd.mesh.getGeometryIdAt(i))).size).toBe(3);
});

/** maraton na skutečné trati, rovném terénu a bez budov */
async function flat() {
  const graph = new RoadGraph(readRoads()), closed = new Map<string, unknown>();
  const a = {
    day: { y: 2026, m: 5, d: 3 }, hour: 8, ready: () => false, crowdOpts: (o: object) => o,
    deps: { roadGraph: () => graph, setEventRoadClosures() {}, setWalkClosure: (id: string, c: unknown) => { if (c) closed.set(id, c); else closed.delete(id); } },
    ctx: {
      scene: new THREE.Scene(), settings: { quality: 'medium' }, player: { pos: { x: 0, z: 0 } }, world: { tilesNear: () => [], tiles: new Map(), onTileUnloaded: [] }, terrain: { heightAt: () => 0 },
      collision: { bridges: { deckAt: () => null }, groundAt: () => ({ y: 0, bridge: false }), inside: () => false, resolve: () => ({ hit: false }) },
    },
  };
  // nápis na bráně se kreslí na atrapu plátna
  globalThis.document ??= { createElement: () => {
    const canvas = { width: 0, height: 0, getContext: () => ink }, ink: object = new Proxy({}, { get: (_, k) => (k === 'canvas' ? canvas : () => ({ width: 0, addColorStop() {} })), set: () => true });
    return canvas;
  } } as unknown as Document;
  const m = new Marathon(a as unknown as Attractions, async () => route);
  m.positionAtKm(0); await Promise.resolve(); m.positionAtKm(0);
  return { m, closed, a };
}

describe('rozmístění na skutečné trati', () => {
  it('Podolí v 10.23: auto v uzavírce uvolní místo mezi zábranami a diváky, mezera zmizí mimo záběr', async () => {
    const { m, a } = await flat();
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
    Object.assign(a.ctx, { camera });
    a.hour = 10 + 23 / 60;
    const car = { pos: new THREE.Vector3(-281.3, 0, 2792.8), heading: 4.09879684, carSpec: { width: 1.78, length: 4.1 } };
    const vehicles = { strandedCar: undefined as typeof car | undefined };
    Object.assign(a.deps, { vehicles });
    const entry = m['routeSites'].find(e => Math.abs(e.sample.km - 21.059) < 0.001)!;
    const update = () => {
      m['syncCar']();
      entry.site.update(car.pos.x, car.pos.z, () => true);
    };
    const panel = () => entry.props.find(p => p.kind === 'barrier' && Math.hypot(p.x + 279.66, p.z - 2793.377) < 0.01);
    update();
    expect(panel()).toBeDefined();
    vehicles.strandedCar = car;
    update();
    expect(panel()).toBeUndefined();
    const spectator = entry.props.find(p => p.kind === 'spectator')!;
    const point = car.pos.clone();
    car.pos.set(spectator.x, spectator.y, spectator.z);
    update();
    expect(entry.props.some(p => Math.hypot(p.x - spectator.x, p.z - spectator.z) < 0.6)).toBe(false);
    car.pos.copy(point);
    update();
    expect(panel()).toBeUndefined();
    camera.position.copy(point).add(new THREE.Vector3(0, 2, 15));
    camera.lookAt(point);
    camera.updateMatrixWorld();
    vehicles.strandedCar = undefined;
    update();
    expect(panel()).toBeUndefined();
    camera.rotateY(Math.PI);
    camera.updateMatrixWorld();
    update();
    expect(panel()).toBeDefined();
  });
  it('u brány stojí 30 lidí po obou stranách do 25 m, všichni za souvislou řadou zábran', async () => {
    const { m, closed } = await flat();
    const spots = gateSpectators(mulberry32(4)).flat();
    expect(spots.every((p) => Math.abs(p.along) <= 25)).toBe(true);
    m['startFinish']!.obj = m['buildStartFinish']();
    const { x, z, h } = m['gateCenter']().center, props = m['startProps'];
    const at = (p: { x: number; z: number }) => ({ across: (p.x - x) * Math.cos(h) - (p.z - z) * Math.sin(h), along: (p.x - x) * Math.sin(h) + (p.z - z) * Math.cos(h) });
    const people = props.filter((p) => p.kind === 'spectator').map(at), near = people.filter((p) => Math.abs(p.along) < 25.1);
    console.log('u brány', near.length, 'celkem', people.length, 'do 12 m', near.filter((p) => Math.abs(p.along) < 12).length, 'zábran', props.length - people.length);
    expect(near.length).toBeGreaterThanOrEqual(28);
    expect(people.length).toBeLessThanOrEqual(SPECTATORS.start.near + SPECTATORS.start.far);
    for (const side of [-1, 1]) expect(near.filter((p) => p.across * side > 0).length).toBeGreaterThan(9);
    expect(Math.min(...near.map((p) => Math.abs(p.across)))).toBeGreaterThan(FENCE.side + 0.6);
    expect(closed.has('maraton-brana') && closed.has('maraton-divaci:start')).toBe(true);
    // sloupy brány stojí 6 m od osy: běžci je obíhají, středem se proběhne
    const post = (across: number, along: number) => m['archPostBlocked'](x + Math.cos(h) * across + Math.sin(h) * along, z - Math.sin(h) * across + Math.cos(h) * along);
    expect([post(-6, 0), post(6, 0.5)]).toEqual([true, true]);
    expect([post(0, 0), post(3, 0), post(6, 3)]).toEqual([false, false, false]);
  }, 30_000);
  it('střední kvalita: u brány je každý v záběru do 20 m podrobný, za zády nikdo, a dav se vejde do 8 000 trojúhelníků', async () => {
    const { m, a } = await flat(), alive = new Map<number, { arch: number; x: number; z: number }>();
    let next = 0;
    const people = { add: (l: { arch: number }, x: number, _y: number, z: number) => { alive.set(next, { arch: l.arch, x, z }); return next++; }, remove: (id: number) => alive.delete(id), setState() {} };
    Object.assign(a, { crowdOpts: (o: object) => ({ ...o, people }) });
    m['startFinish']!.obj = m['buildStartFinish']();
    const crowd = m['startCrowd']!, { x, z, h } = m['gateCenter']().center, size = [LEVEL.LOD0, LEVEL.LOD1].map((l) => ARCHETYPES.map((_, i) => buildFigure(i, l).index!.count / 3));
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 5000), box = new THREE.Frustum(), ball = new THREE.Sphere();
    const inside = (px: number, pz: number, r: number) => box.intersectsSphere(ball.set(new THREE.Vector3(px, 1, pz), r));
    for (let i = 0; i < 400 && !crowd.ready; i++) crowd.update(camera, 0.016);
    let most = 0, where = '', boxy = 0, hidden = 0;
    const look = (u: number, w: number, turn: number) => {
      camera.position.set(x + Math.cos(h) * u + Math.sin(h) * w, 1.75, z - Math.sin(h) * u + Math.cos(h) * w);
      camera.rotation.set(0, h + turn, 0);
      camera.updateMatrixWorld();
      box.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      crowd.update(camera, 0.016);
      (crowd as unknown as { cull(c: THREE.Camera): void }).cull(camera);
      const c = crowd as unknown as { pos: Float32Array; live: Set<number>; midSet: Set<number> };
      for (let i = 0; i < crowd.persons; i++) {
        const px = c.pos[i * 3], pz = c.pos[i * 3 + 2], fine = c.live.has(i) || c.midSet.has(i);
        if (Math.hypot(px - camera.position.x, 0.75, pz - camera.position.z) <= 20 && inside(px, pz, 0.5) && !fine) boxy++;
        if (fine && !inside(px, pz, 2.6)) hidden++;
      }
      let tris = crowd.stats().tris;
      for (const p of alive.values()) if (inside(p.x, p.z, 1)) tris += size[Math.hypot(p.x - camera.position.x, p.z - camera.position.z) <= 13 ? 0 : 1][p.arch];
      if (tris > most) { most = tris; where = `${u} m napříč, ${w} m podél, ${Math.round(turn * 57.3)}°`; }
      return tris;
    };
    for (let u = -14; u <= 14; u += 2) for (let w = -32; w <= 32; w += 4) for (let k = 0; k < 12; k++) look(u, w, k * Math.PI / 6);
    console.log('diváci u brány nejvýš', most, 'trojúhelníků:', where);
    expect(boxy).toBe(0);
    expect(hidden).toBe(0);
    expect(most).toBeLessThanOrEqual(8000);
    crowd.dispose();
  }, 60_000);
  it('u stanovišť po celé trati nestojí nikdo před čárou zábran ani v panelu', async () => {
    const { m } = await flat();
    let count = 0, closest = Infinity, panel = Infinity;
    m['routeSites'].forEach((entry, i) => {
      m['buildRouteSite'](entry, i);
      const { x, z, h } = entry.sample, fences = entry.props.filter((p) => p.kind === 'barrier');
      const line = Math.min(...fences.map((p) => Math.abs((p.x - x) * Math.cos(h) - (p.z - z) * Math.sin(h))));
      for (const p of entry.props) if (p.kind === 'spectator') {
        count++;
        const along = (p.x - x) * Math.sin(h) + (p.z - z) * Math.cos(h), across = Math.abs((p.x - x) * Math.cos(h) - (p.z - z) * Math.sin(h));
        if (Math.abs(along) < 32 && Number.isFinite(line)) closest = Math.min(closest, across - line);
        for (const f of fences) {
          const u = Math.max(-1.25, Math.min(1.25, (p.x - f.x) * Math.sin(h) + (p.z - f.z) * Math.cos(h)));
          panel = Math.min(panel, Math.hypot(p.x - f.x - Math.sin(h) * u, p.z - f.z - Math.cos(h) * u));
        }
      }
    });
    console.log('diváků po trati', count, 'za čárou', closest.toFixed(2), 'od panelu', panel.toFixed(2));
    expect(count).toBeGreaterThan(400);
    expect(closest).toBeGreaterThan(0.5);
    expect(panel).toBeGreaterThan(0.45);
  }, 60_000);
});
