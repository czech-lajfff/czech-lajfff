// Nástupiště lanovky na skutečném terénu: plošina u každých dveří v úrovni podlahy, schody až na zem, bez kolize s vozem.
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { Polyline } from '../../src/core/util';
import { FUNICULAR, funicularBay, funicularRoof } from '../../src/transit/models';
import { FUNICULAR_DOCK, funicularCentre } from '../../src/transit/funicularDutyLogic';
import { FUNICULAR_EXIT_SIGN, FunicularHall, HALL_HALF, HALLS } from '../../src/transit/funicularHalls';
import { t, setLanguage } from '../../src/i18n';
import { lampFalloff } from '../../src/world/lampLight';
import { BED_LEVELS, crownInTrack, signSpot, SLAB_HALF, TRACK_STAIRS_CLEAR, trackBed } from '../../src/transit/funicularTrack';
import { type FunicularPlatform, type funicularPose, PLATFORM_EDGE, PLATFORM_SIDES, PLATFORM_SITES, PLATFORM_WIDTH, platformExit, platformSide } from '../../src/transit/funicularPlatforms';
import { Collision } from '../../src/world/Collision';
import { Transit } from '../../src/transit/Transit';
import { Player } from '../../src/player/Player';
import { funicularShape } from '../../src/transit/petrinCutBanks';
import { inPetrinCut } from '../../src/world/petrinCut';
import { drawn, ground, low, profile, stations, track, up as upward, variants } from './lib/funicularSite';

const hallOf = (name: string, pose: ReturnType<typeof funicularPose>, sides: FunicularPlatform[]) => new FunicularHall(HALLS[name], pose, sides, ground, name === 'Újezd' ? low.exit : undefined);

it('všechny tři stanice mají nástupiště na straně podle skutečnosti a do 1 500 trojúhelníků', () => {
  expect([...stations.keys()].sort()).toEqual(['Nebozízek', 'Petřín', 'Újezd']);
  for (const [name, { sides }] of stations) expect(sides.reduce((n, p) => n + p.position.length / 9, 0), name).toBeLessThanOrEqual(1500);
  // Nebozízek: při jízdě nahoru vlevo, tedy jižně od koleje
  const { pose, sides: [only] } = stations.get('Nebozízek')!;
  expect(only.world(2, 0)[1]).toBeGreaterThan(pose.z + 1);
});

it('u každých dveří je plošina v úrovni podlahy, mezera do 8 cm', () => {
  for (const [name, { pose, sides }] of stations) for (const p of sides) for (let i = 0; i < 4; i++) {
    const { z, floor } = funicularBay(i), at = new THREE.Vector3(p.side * FUNICULAR.width / 2, floor, z).applyEuler(new THREE.Euler(pose.tilt, pose.heading, 0, 'YXZ')).add(pose as never as THREE.Vector3);
    const s = Math.sin(pose.heading), c = Math.cos(pose.heading), edge = [at.x + c * p.side * 0.08, at.z - s * p.side * 0.08] as const;
    expect(Math.abs(p.heightAt(...edge)! - at.y), `${name} oddíl ${i}`).toBeLessThan(0.05);
  }
  expect(PLATFORM_EDGE - FUNICULAR.width / 2).toBeLessThanOrEqual(0.08);
});

it('po nástupišti se dá projít z konce na konec a na obou koncích sejít na zem', () => {
  for (const [name, { sides }] of stations) for (const p of sides) {
    const hall = HALLS[name]?.platform ?? HALLS[name]?.d, T = p.treads, u = PLATFORM_EDGE + PLATFORM_WIDTH / 2;
    for (let i = 1; i < T.length; i++) { expect(Math.abs(T[i].y - T[i - 1].y), `${name} stupeň ${i}`).toBeLessThan(0.19); expect(T[i].a).toBeCloseTo(T[i - 1].b, 6); expect(T[i].b - T[i].a).toBeGreaterThan(0.28); }
    for (const [t, d] of [[T[0], T[0].a], [T[T.length - 1], T[T.length - 1].b]] as const) {
      // Nebozízek: dolní konec na zdi uzavírá zábradlí
      if (PLATFORM_SITES[name] && d > 0) continue;
      if (hall && (d === hall[0] || d === hall[1])) continue; const [x, z] = p.world(t.u ? (t.u[0] + t.u[1]) / 2 : u, d); expect(Math.abs(t.y - (PLATFORM_SITES[name] ? drawn : ground)(x, z)), `${name} konec ${d.toFixed(1)}`).toBeLessThan(0.3); }
  }
});

it('stupně ani zábradlí nezasahují do vozu a svítidla jsou nad nástupištěm', () => {
  for (const [name, { sides, pose }] of stations) for (const p of sides) {
    const s = Math.sin(pose.heading), c = Math.cos(pose.heading), P = p.position;
    for (let i = 0; i < P.length; i += 3) expect(((P[i] - pose.x) * c - (P[i + 2] - pose.z) * s) * p.side).toBeGreaterThan(FUNICULAR.width / 2 + 0.03);
    expect(p.lamps.length).toBe(HALLS[name] ? 0 : 2);
    for (const l of p.lamps) expect(p.heightAt(l.x, l.z)).toBeCloseTo(l.y, 5);
  }
});

it('oba směry stojí ve stanici na stejném místě a rozjezd neskočí', () => {
  const L = 500, dock = 13.4, end = 16.2; let last = funicularCentre(0, L, dock, end);
  expect(last).toBe(dock);
  for (let s = 0.5; s <= L; s += 0.5) { const q = funicularCentre(s, L, dock, end); expect(q - last).toBeGreaterThanOrEqual(0); expect(q - last).toBeLessThan(0.56); last = q; }
  expect(last).toBeCloseTo(L - end); expect(funicularCentre(304.3, L, dock, end)).toBeCloseTo(298.3);
});

it('haly konečných: do 2 500 trojúhelníků s nástupištěm, vůz jimi projede a dveřmi se dojde na plošinu', () => {
  for (const name of ['Újezd', 'Petřín']) {
    const { pose, sides } = stations.get(name)!, spec = HALLS[name], hall = hallOf(name, pose, sides), P = hall.position;
    expect((P.length + sides.reduce((n, p) => n + p.position.length, 0)) / 9, name).toBeLessThanOrEqual(2500);
    expect(P.every(Number.isFinite)).toBe(true);
    // paprsky podél vozu u boků i v ose, od podlahy po 10 cm nad střechou, dva metry před vůz i za něj (portálem): nic v cestě
    const mesh = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(P, 3)), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const car = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pose.tilt, pose.heading, 0, 'YXZ')).setPosition(pose.x, pose.y, pose.z), out = spec.portal === 'top' ? -1 : 1;
    for (const u of [-1.35, 0, 1.35]) for (const up of [-1.6, -0.8, 0.1]) {
      const at = (z: number) => new THREE.Vector3(u, funicularRoof(z) + up, z).applyMatrix4(car), a = at(-out * 6.1), b = at(out * 8.5), dir = b.clone().sub(a), ray = new THREE.Raycaster(a, dir.clone().normalize(), 0, dir.length());
      expect(ray.intersectObject(mesh).map((h) => `${name} ${u} ${up}: ${h.distance.toFixed(1)}`)).toEqual([]);
    }
    // dveře: práh zvenku i zevnitř do jednoho stupně, v kolizi mezera aspoň 0,9 m
    for (const d of spec.doors) {
      const m = (d.a + d.b) / 2, inside = hall.world(d.side * (HALL_HALF - 0.45), m), outside = hall.world(d.side * (HALL_HALF + 0.7), m), level = sides.map((p) => p.heightAt(...inside)).find((y) => y !== undefined) ?? ground(...inside);
      expect(Math.abs(level - ground(...outside)), `${name} práh`).toBeLessThan(0.4); expect(d.b - d.a).toBeGreaterThan(0.9);
      const [ax, az] = inside, [bx, bz] = outside, cross = (q: { ax: number; az: number; bx: number; bz: number }) => { const f = (px: number, pz: number, ux: number, uz: number, vx: number, vz: number) => (ux - px) * (vz - pz) - (uz - pz) * (vx - px); return f(ax, az, bx, bz, q.ax, q.az) * f(ax, az, bx, bz, q.bx, q.bz) < 0 && f(q.ax, q.az, q.bx, q.bz, ax, az) * f(q.ax, q.az, q.bx, q.bz, bx, bz) < 0; };
      expect(hall.segs.some(cross)).toBe(false);
    }
  }
});

it('z horní stanice hráč z obou nástupišť i z kolejiště dojde dveřmi ven a zpátky', () => {
  const { pose, sides } = stations.get('Petřín')!, hall = hallOf('Petřín', pose, sides), [door] = HALLS['Petřín'].doors, d = (door.a + door.b) / 2, bbox = { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 };
  const col = new Collision({ bbox, heightAt: ground, water: { pool: () => 0 } } as never, { walls: [], parapets: [], deckAt: () => null } as never);
  col.addSegs('hala', hall.segs); col.addSegs('nástupiště', sides.flatMap((p) => p.segs));
  col.sportSurfaces.push((x, z) => { for (const p of sides) { const y = p.heightAt(x, z); if (y !== undefined) return y; } return undefined; });
  const input = { uiOpen: false, axis: (_n: string, p: string) => Number(p === 'KeyW'), isDown: () => false, pressed: () => false };
  const walk = (from: [number, number], ...to: [number, number][]) => {
    const p = new Player(input as never, col); p.spawn(...from);
    return to.every(([x, z]) => { for (let n = 0; n < 1500 && Math.hypot(x - p.pos.x, z - p.pos.z) > 0.8; n++) p.update(1 / 60, Math.atan2(x - p.pos.x, z - p.pos.z)); return Math.hypot(x - p.pos.x, z - p.pos.z) <= 0.8; });
  };
  const way = [2.5, 4.8].map((u) => hall.world(u * door.side, d)), park: [number, number] = [-1762, 630];
  for (const side of [1, -1]) {
    const seat = hall.world(side * 2.3, 1.3), end = hall.world(side * 2.3, d);
    expect(walk(seat, end, ...way, park), `ven ze strany ${side}`).toBe(true);
    expect(walk(park, way[1], way[0], end, seat), `dovnitř na stranu ${side}`).toBe(true);
  }
  expect(walk(hall.world(0, -4.7), hall.world(0, d), ...way, park), 'z kolejiště').toBe(true);
});

it('označník stojí mimo nástupiště, kolej i stěny haly', () => {
  for (const [name, { pose, sides }] of stations) {
    const at = signSpot(name, pose)!, s = Math.sin(pose.heading), c = Math.cos(pose.heading), u = Math.abs(c * (at.x - pose.x) - s * (at.z - pose.z));
    for (const p of sides) expect(p.heightAt(at.x, at.z), name).toBeUndefined();
    expect(u, name).toBeGreaterThan(HALLS[name] ? HALL_HALF + 0.6 : PLATFORM_EDGE + PLATFORM_WIDTH + 0.2);
  }
  expect(signSpot('Jinde', stations.get('Petřín')!.pose)).toBeNull();
});

it('strom u trati nebo haly ustoupí, když by větvemi zasáhl do profilu vozu', () => {
  const halls = [...stations].filter(([n]) => HALLS[n]).map(([name, { pose }]) => ({ name, pose })), { pose } = stations.get('Petřín')!;
  const at = (u: number, d: number): [number, number] => [pose.x + Math.cos(pose.heading) * u + Math.sin(pose.heading) * d, pose.z - Math.sin(pose.heading) * u + Math.cos(pose.heading) * d];
  expect(crownInTrack(...at(4.5, 12), 14, 4.5, halls)).toBe(true);
  expect(crownInTrack(...at(12, 12), 14, 12, halls)).toBe(false);
  // vedle haly, dál od koleje
  expect(crownInTrack(...at(-6, 0), 14, 6, halls)).toBe(true);
  expect(crownInTrack(...at(-9, 0), 14, 9, halls)).toBe(false);
});

it('trať je souvislá deska s podložkami pod kolejnicemi, bez pražců, přerušená kolej se nespojí', () => {
  const pt = (s: number) => ({ x: 0, z: s, nx: 1, nz: 0, s }), quads: { p: number[]; n: readonly number[] }[] = [];
  trackBed([pt(0), pt(1.5), pt(3), null, pt(6), pt(7.5)], () => 10, (_x, _z, p, _c, n) => { quads.push({ p, n }); });
  const flat = quads.filter((q) => q.n[1] === 1), xs = (q: { p: number[] }) => q.p.filter((_, i) => i % 3 === 0), at = (lift: number) => flat.filter((q) => Math.abs(q.p[1] - 10 - lift) < 1e-6);
  // tři úseky desky, každý ze tří pásů, které dohromady dají celou šířku
  expect(at(BED_LEVELS[0])).toHaveLength(9);
  expect(at(BED_LEVELS[0]).reduce((w, q) => w + Math.max(...xs(q)) - Math.min(...xs(q)), 0)).toBeCloseTo(3 * 2 * SLAB_HALF, 6);
  // podložka je jen pod kolejnicí, ne přes celou kolej jako pražec
  expect(at(BED_LEVELS[1])).toHaveLength(12);
  for (const q of at(BED_LEVELS[1])) { expect(Math.max(...xs(q)) - Math.min(...xs(q))).toBeLessThan(0.35); expect(Math.abs(Math.max(...xs(q)) + Math.min(...xs(q))) / 2).toBeCloseTo(0.72, 6); }
  expect([...BED_LEVELS]).toEqual([...BED_LEVELS].sort((a, b) => a - b));
  // plochy míří ven podle své normály a přes přerušení nic nevede
  for (const { p, n } of quads) {
    const u = [3, 4, 5].map((i) => p[i] - p[i - 3]), v = [6, 7, 8].map((i) => p[i] - p[i - 6]);
    expect((u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2]).toBeGreaterThan(0);
    expect(p.filter((_, i) => i % 3 === 2).some((z) => z > 3.2 && z < 5.8)).toBe(false);
  }
});

it('služební schodiště vede vpravo při jízdě nahoru vedle vozu a na skutečné trati drží rozpočet', () => {
  const points = Array.from({ length: Math.ceil(track.length / 1.5) + 1 }, (_, i) => {
    const s = Math.min(i * 1.5, track.length), [x, z, h] = track.sample(s); return { x, z, nx: Math.cos(h), nz: -Math.sin(h), s }; });
  let tris = 0, plain = 0; const steps: number[][] = [];
  const [from, to] = TRACK_STAIRS_CLEAR, base = new Set<string>();
  trackBed(points, ground, (_x, _z, p) => { plain += p.length / 9; base.add(p.join()); });
  trackBed(points, ground, (_x, _z, p, _c, n) => { tris += p.length / 9; if (n[1] && !base.has(p.join())) steps.push(p); }, (s) => s > from && s < track.length - to);
  expect(tris).toBeLessThan(12_000); expect(tris).toBeGreaterThan(plain);
  for (const p of steps) for (let i = 0; i < p.length; i += 3) {
    const q = track.project(p[i], p[i + 2]);
    expect(q.d).toBeGreaterThan(FUNICULAR.width / 2 + 0.05); expect(q.d).toBeLessThan(SLAB_HALF + 0.02);
    expect(q.s).toBeGreaterThan(from - 1); expect(q.s).toBeLessThan(track.length - to + 1);
    // sever; stupeň není utopený v terénu
    const [ax, az, h] = track.sample(q.s); expect((p[i] - ax) * Math.cos(h) - (p[i + 2] - az) * Math.sin(h)).toBeLessThan(0);
    expect(p[i + 1]).toBeGreaterThan(ground(p[i], p[i + 2]) + 0.05 - 1e-6);
  }
});

it('svítidla haly nástupiště osvětlí, ale bílé stěny nepřepálí', () => {
  for (const [name, spec] of Object.entries(HALLS)) {
    const { pose, sides } = stations.get(name)!, lamps = hallOf(name, pose, sides).lamps;
    for (const p of sides) for (const t of p.treads) {
      const [x, z] = p.world(PLATFORM_EDGE + PLATFORM_WIDTH / 2, (t.a + t.b) / 2), light = lamps.reduce((n, l) => n + l.power * lampFalloff(Math.hypot(l.x - x, l.z - z), l.head), 0);
      expect(light, name).toBeGreaterThan(0.08); expect(light, name).toBeLessThan(0.65);
    }
  }
});

it('z vozu se ve všech stanicích a obou směrech vystoupí na nástupiště, ne do kolejiště', () => {
  const water = { pool: () => 0, levels: [0], isWater: () => false }, world = { bbox: { minX: -2000, minZ: 0, maxX: 0, maxZ: 1500 }, heightAt: ground, water };
  const collision = new Collision(world as never, { walls: [], deckAt: () => null } as never);
  for (const [name, { pose, sides }] of stations) {
    collision.addSegs(`funicular:${name}`, sides.flatMap((p) => p.segs));
    if (HALLS[name]) collision.addSegs(`funicular-hall:${name}`, hallOf(name, pose, sides).segs);
    collision.sportSurfaces.push((x, z) => { for (const p of sides) { const y = p.heightAt(x, z); if (y !== undefined) return y; } return undefined; });
  }
  const free = (x: number, y: number, z: number) => !collision.inside(x, z, y + 0.5) && !collision.resolve(x, z, 0.4, y, 1.8).hit;
  let checked = 0;
  for (const v of variants) {
    const track = new Polyline(funicularShape(v.shape)), up = v === upward;
    v.stops.forEach((st, i) => {
      const { pose, sides } = stations.get(st.name)!;
      // na začátku trati čeká vůz tam, kam přijel z druhého směru
      const [x, z] = track.sample(i ? funicularCentre(st.s, track.length, 6, FUNICULAR_DOCK[v.stops.at(-1)!.name]) : track.project(pose.x, pose.z).s);
      const spot = platformExit(sides, { x, z }, free)!, label = `${st.name} ${up ? 'nahoru' : 'dolů'}`;
      expect(spot, label).not.toBeNull();
      // postava stojí celá na plošině u dveří a výška souhlasí s tou, kterou pro ni najde kolize
      expect(sides.some((p) => p.treads.some((t) => t.door && t.y === spot.yHint) && p.heightAt(spot.x, spot.z) === spot.yHint), label).toBe(true);
      expect(collision.groundAt(spot.x, spot.z, spot.yHint).y, label).toBeCloseTo(spot.yHint, 3);
      const u = (spot.x - pose.x) * Math.cos(pose.heading) - (spot.z - pose.z) * Math.sin(pose.heading);
      expect(Math.abs(u), label).toBeGreaterThan(FUNICULAR.width / 2 + 0.4);
      expect(PLATFORM_SIDES[st.name], label).toContain(Math.sign(u));
      checked++;
    });
    const [bx, bz] = track.sample(track.length / 4);
    for (const { sides } of stations.values()) expect(platformExit(sides, { x: bx, z: bz }), 'mimo stanici').toBeNull();
  }
  // nahoru tři stanice, dolů dvě: v Nebozízku vůz dolů nestaví
  expect(checked).toBe(5);
});

it('cestující vystupují jen na stranu, kde je nástupiště', () => {
  for (let i = 0; i < 6; i++) expect(platformSide('Nebozízek', i)).toBe(-1);
  expect(new Set([0, 1, 2, 3].map((i) => platformSide('Petřín', i)))).toEqual(new Set([1, -1]));
});

it('deska na skutečném svahu nepřekryje kolejnice a terén jí neproroste', () => {
  // hra bere vyšší z hladké a nakreslené výšky terénu (Transit.funicularGround)
  const top = ground;
  const slab: number[][] = [], point = (s: number, u: number) => { const [x, z, h] = track.sample(s); return [x + Math.cos(h) * u, z - Math.sin(h) * u] as const; };
  const points = Array.from({ length: Math.floor(track.length / 1.5) }, (_, i) => { const [x, z, h] = track.sample(i * 1.5); return { x, z, nx: Math.cos(h), nz: -Math.sin(h), s: i * 1.5 }; });
  trackBed(points, top, (_x, _z, p, _c, n) => { if (n[1] === 1 && p.every((_, i) => i % 3 !== 1 || Math.abs(p[i] - top(p[i - 1], p[i + 1]) - BED_LEVELS[0]) < 1e-6)) slab.push(p); });
  // výška desky v bodě: trojúhelník, ve kterém bod leží
  const height = (x: number, z: number): number => {
    let y = -Infinity;
    for (const p of slab) if (Math.abs(p[0] - x) < 5 && Math.abs(p[2] - z) < 5) for (const o of [0, 9]) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.slice(o, o + 9), d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      const k = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (k > -1e-6 && l > -1e-6 && k + l < 1 + 1e-6) y = Math.max(y, k * ay + l * by + (1 - k - l) * cy);
    }
    return y;
  };
  let seen = 0;
  for (let s = 1; s < track.length - 3; s += 0.7) {
    for (const u of [-0.72, 0.72]) {
      // kolejnice je rovná po třech metrech
      const s0 = Math.floor(s / 3) * 3, y = [s0, s0 + 3].map((q) => top(...point(Math.min(q, track.length), u))), rail = y[0] + (y[1] - y[0]) * (s - s0) / 3 + BED_LEVELS[2];
      expect(height(...point(s, u)), `kolejnice ${s.toFixed(1)}`).toBeLessThan(rail);
    }
    for (const u of [-2, -1.2, -0.3, 0.3, 1.2, 2]) { const [x, z] = point(s, u), y = height(x, z); if (y === -Infinity) continue; seen++; expect(y, `terén ${s.toFixed(1)} ${u}`).toBeGreaterThan(top(x, z)); }
  }
  expect(seen).toBeGreaterThan(3500);
  // ani stupně a bočnice služebního schodiště v desce nezmizí
  const bed = new Set<string>(); let stairs = 0;
  trackBed(points, top, (_x, _z, p) => { bed.add(p.join()); });
  trackBed(points, top, (_x, _z, p, _c, n) => {
    if (bed.has(p.join()) || !n[1]) return;
    for (let i = 0; i < p.length; i += 3) { stairs++; const y = height(p[i], p[i + 2]); if (y > -Infinity) expect(p[i + 1], `schodiště ${p[i].toFixed(1)} ${p[i + 2].toFixed(1)}`).toBeGreaterThan(y - 1e-6); }
  }, (s) => s > 12 && s < track.length - 28);
  expect(stairs).toBeGreaterThan(4000);
});

it('kolej pod lávkou zůstane na terénu a nevyleze na mostovku', () => {
  // lávky u Újezdu a pod Hladovou zdí vedou nad tratí, kolize v těch místech vrací jejich mostovku
  const ctx = { terrain: { heightAt: () => 10, drawnHeightAt: () => 10.1 }, collision: { groundAt: () => 14.5 } };
  expect((Transit.prototype as unknown as { funicularGround(this: unknown, x: number, z: number): number }).funicularGround.call({ ctx }, 0, 0)).toBe(10.1);
});

const { clearExitTimer } = Transit.prototype as unknown as { clearExitTimer(): void };

it('horní stanice Petřín po výstupu z obou nástupišť otočí pohled ke schodům a ceduli Východ, ostatní stanice drží původní směr', () => {
  const petrin = stations.get('Petřín')!;
  const upX = -Math.sin(petrin.pose.heading), upZ = -Math.cos(petrin.pose.heading);
  for (const side of petrin.sides) {
    const spot = platformExit([side], petrin.pose, () => true, HALLS['Petřín'])!;
    expect(spot.heading, `Petřín side ${side.side}`).toBeDefined();
    // pohled míří nahoru do kopce ke schodům (dot > 0,95)
    expect(Math.sin(spot.heading!) * upX + Math.cos(spot.heading!) * upZ, `dot side ${side.side}`).toBeGreaterThan(0.95);
    // cedule leží mimo profil vozu a pod pásovým oknem na severní stěně
    const signInnerEdge = FUNICULAR_EXIT_SIGN.u - FUNICULAR_EXIT_SIGN.width / 2;
    const signOuterEdge = FUNICULAR_EXIT_SIGN.u + FUNICULAR_EXIT_SIGN.width / 2;
    expect(signInnerEdge).toBeGreaterThan(FUNICULAR.width / 2);
    expect(signOuterEdge).toBeLessThan(HALL_HALF);
    expect(FUNICULAR_EXIT_SIGN.belowRoof - FUNICULAR_EXIT_SIGN.height / 2).toBeGreaterThan(1.25);
  }
  const ujezd = stations.get('Újezd')!;
  expect(platformExit(ujezd.sides, ujezd.pose, () => true, HALLS['Újezd'])!.heading).toBeUndefined();
  const nebozizek = stations.get('Nebozízek')!;
  expect(platformExit(nebozizek.sides, nebozizek.pose, () => true, HALLS['Nebozízek'])!.heading).toBeUndefined();
  // dvojjazyčný text cedule Východ / Exit
  setLanguage('cs'); expect(t('funicular.exitSign')).toBe('Východ');
  setLanguage('en'); expect(t('funicular.exitSign')).toBe('Exit');
  setLanguage('cs');
});

it.each(['tram', 'bus'] as const)('skutečný výstup z %s mimo tunel proběhne bez chyby a otočí hráče podle vozu', (kind) => {
  const mesh = new THREE.Object3D();
  mesh.position.set(10, 2, 20);
  mesh.rotation.y = 1.25;
  const spawned: unknown[][] = [];
  const player = {
    mode: 'transit',
    pos: new THREE.Vector3(10, 2, 20),
    setVisible() {},
    spawn(...args: unknown[]) { spawned.push(args); this.mode = 'foot'; this.pos.set(args[0] as number, (args[3] as number) ?? 2, args[1] as number); },
  };
  const rig = { yaw: 0.4, pitch: 0.3, firstPerson: false, firstPersonSeat: true, followPitch: 0, target: new THREE.Vector3(10, 2, 20), setMode() {}, snap() {} };
  const fake = {
    ctx: {
      player, rig,
      hud: { notify() {} },
      world: { tiles: new Map() },
      vehicles: { bores: [] },
      collision: { groundAt: () => ({ y: 2, water: false }), inside: () => false, blocksExit: () => false, resolve: (x: number, z: number) => ({ x, z, hit: false }) },
    },
    riding: { kind, mesh },
    attending: null,
    early: { car: null },
    footView: false,
    inside: null,
    seatNode: null,
    underground: false,
    rideTunnel: { hide() {} },
    onRide: [],
    exitTimer: null,
    clearExitTimer,
    exitSpot: Transit.prototype.exitSpot,
  };
  expect(() => Transit.prototype.exit.call(fake, fake.riding as unknown as Parameters<Transit['exit']>[0])).not.toThrow();
  expect(player.mode).toBe('foot');
  expect(spawned).toHaveLength(1);
  expect(spawned[0][2]).toBe(1.25);
  expect(rig.yaw).toBe(0.4);
  expect(rig.target.x).toBe(player.pos.x);
  expect(rig.target.y).toBe(player.pos.y);
  expect(rig.target.z).toBe(player.pos.z);
});

it('výstup z lanovky na Petříně přesune cíl kamery na hráče před rig.snap()', () => {
  const petrin = stations.get('Petřín')!;
  const mesh = new THREE.Object3D();
  mesh.position.set(petrin.pose.x, petrin.pose.y, petrin.pose.z);
  mesh.rotation.y = petrin.pose.heading;
  const player = {
    mode: 'transit',
    pos: new THREE.Vector3(petrin.pose.x, petrin.pose.y, petrin.pose.z),
    setVisible() {},
    spawn(x: number, z: number, _h: number, yHint?: number) {
      this.mode = 'foot';
      this.pos.set(x, yHint ?? petrin.pose.y, z);
    },
  };
  let targetAtSnap: THREE.Vector3 | null = null;
  const rig = {
    yaw: 0, pitch: 0.4, firstPerson: false, firstPersonSeat: true, followPitch: 0,
    target: new THREE.Vector3(petrin.pose.x, petrin.pose.y, petrin.pose.z),
    setMode() {},
    snap() { targetAtSnap = this.target.clone(); },
  };
  const fake = {
    ctx: {
      player, rig,
      hud: { notify() {} },
      world: { tiles: new Map() },
      vehicles: { bores: [] },
      collision: { groundAt: () => ({ y: petrin.pose.y, water: false }), inside: () => false, blocksExit: () => false, resolve: (x: number, z: number) => ({ x, z, hit: false }) },
    },
    funicularSides: new Map([['Petřín', petrin.sides]]),
    funicularExit: Transit.prototype.funicularExit,
    riding: { kind: 'funicular', mesh },
    attending: null,
    early: { car: null },
    footView: true,
    inside: null,
    seatNode: null,
    underground: false,
    rideTunnel: { hide() {} },
    onRide: [],
    exitTimer: null,
    clearExitTimer,
    exitSpot: Transit.prototype.exitSpot,
  };
  Transit.prototype.exit.call(fake, fake.riding as unknown as Parameters<Transit['exit']>[0]);
  expect(targetAtSnap).not.toBeNull();
  expect(targetAtSnap!.x).toBeCloseTo(player.pos.x, 6);
  expect(targetAtSnap!.y).toBeCloseTo(player.pos.y, 6);
  expect(targetAtSnap!.z).toBeCloseTo(player.pos.z, 6);
});

/** nejvyšší vodorovná nebo šikmá plocha sítě v bodě pod výškou `below` */
const topAt = (h: { position: number[]; normal: number[] }, x: number, z: number, below = Infinity): number => {
  let top = -Infinity;
  for (let i = 0; i < h.position.length; i += 9) {
    if (h.normal[i + 1] < 0.1) continue;
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = h.position.slice(i, i + 9), det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-9) continue;
    const p = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, q = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det, y = p * ay + q * by + (1 - p - q) * cy;
    if (p >= -1e-6 && q >= -1e-6 && p + q <= 1 + 1e-6 && y < below) top = Math.max(top, y);
  }
  return top;
};

it('v horní hale mají schody plnou šířku až ke zdi, svah do ní nezasahuje a madlo jde rovnoběžně se stupni', () => {
  const { pose, sides } = stations.get('Petřín')!, hall = hallOf('Petřín', pose, sides), [door] = HALLS['Petřín'].doors;
  for (const p of sides) for (let d = -8.35; d <= 8.35; d += 0.17) {
    const tread = p.heightAt(...p.world(PLATFORM_EDGE + 0.5, d))!;
    for (const u of [PLATFORM_EDGE + 0.05, 2, 2.6, 3, 3.15]) {
      const at = p.world(u, d);
      expect(p.heightAt(...at), `${p.side} ${d} ${u}`).toBe(tread);
      expect(ground(...at), `dno ${p.side} ${d} ${u}`).toBeLessThan(tread + 0.05); // poslední stupeň u portálu je v úrovni dna
      expect(topAt(hall, ...at, tread + 0.8), `podlaha haly ${p.side} ${d} ${u}`).toBeLessThan(tread);
    }
    // terén se kreslí až pod zdí, u dveří do parku je z něj práh
    const sill = p.side === door.side && d < -6.6;
    expect(inPetrinCut(...p.world(sill ? 3.15 : HALL_HALF + 0.05, d)), `výřez ${p.side} ${d}`).toBe(true);
    if (p.side === door.side && d < door.b + 0.2 || Math.abs(d) > 8.2) continue;
    const rail = topAt(hall, ...p.world(HALL_HALF - 0.09, d), tread + 1.6) - tread;
    expect(rail, `madlo ${p.side} ${d}`).toBeGreaterThan(0.93); expect(rail, `madlo ${p.side} ${d}`).toBeLessThan(1.18);
  }
});

it('schody v Nebozízku mají zábradlí po obou stranách a označník stojí vedle nich', () => {
  const { pose, sides: [p] } = stations.get('Nebozízek')!, S = p.treads.filter((t) => t.u), foot = S[0], [inner, outer] = PLATFORM_SITES['Nebozízek'].stairs, s = Math.sin(pose.heading), c = Math.cos(pose.heading);
  for (const u of [inner, outer]) for (let d = foot.a + 0.3; d < S[S.length - 1].a - 0.1; d += 0.3) {
    const a = p.world(u - 0.2, d), b = p.world(u + 0.2, d), cross = (q: { ax: number; az: number; bx: number; bz: number }) => {
      const side = (x: number, z: number, x0: number, z0: number, x1: number, z1: number) => (x1 - x0) * (z - z0) - (z1 - z0) * (x - x0);
      return side(...a, q.ax, q.az, q.bx, q.bz) * side(...b, q.ax, q.az, q.bx, q.bz) < 0 && side(q.ax, q.az, ...a, ...b) * side(q.bx, q.bz, ...a, ...b) < 0;
    };
    expect(p.segs.some(cross), `${u} ${d}`).toBe(true);
  }
  const at = signSpot('Nebozízek', pose)!, u = Math.abs(c * (at.x - pose.x) - s * (at.z - pose.z)), d = s * (at.x - pose.x) + c * (at.z - pose.z);
  expect(u).toBeGreaterThan(outer + 0.6); expect(d).toBeGreaterThan(foot.a + 0.5);
});

it('v průchodu pod Nebozízkem nevykukuje bok desky mostu před dolní zdí', () => {
  const mesh = (name: string, p: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial()); m.name = name; return m; };
  const slab: number[] = [], points = Array.from({ length: 40 }, (_, i) => { const s = 280 + i * 1.5, [x, z, h] = track.sample(s); return { x, z, nx: Math.cos(h), nz: -Math.sin(h), s }; });
  trackBed(points, ground, (_x, _z, p) => { slab.push(...p); });
  const scene = [mesh('deska', slab), mesh('nástupiště', stations.get('Nebozízek')!.sides[0].position)], ray = new THREE.Raycaster();
  // pohled od schodů z výšky očí (snímek schody-nastupiste) na horní část dolní zdi průchodu
  const cam = new THREE.PerspectiveCamera(65, 1280 / 720, 0.1, 100); cam.position.set(-1583.39, 89.59, 590.6); cam.lookAt(-1577.09, 87.59, 583.86); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  let wall = 0;
  for (let x = 708; x <= 760; x += 3) for (let y = 402; y <= 440; y += 3) {
    ray.setFromCamera(new THREE.Vector2(x / 640 - 1, 1 - y / 360), cam); const hit = ray.intersectObjects(scene)[0];
    expect(hit?.object.name, `${x} ${y}`).not.toBe('deska'); if (hit) wall++;
  }
  expect(wall).toBeGreaterThan(100);
});
