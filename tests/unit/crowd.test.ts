import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CROWD_CELL, CROWD_KEEP, CROWD_LIVE, CROWD_LIVE_ULTRA, CROWD_MID, CROWD_MID_ULTRA, CROWD_NEAR, CROWD_THRIFTY, CROWD_ULTRA, FIGURE_SPHERE, cellDistance, crowdCells, outsideView, selectLive, selectLiveInView, shownCount, sphereInFrustum, spotState, type CrowdSpot } from '../../src/people/crowdLayout';
import { setUltraPeople } from '../../src/people/ultra/ultraFlag';
import { PART, STATE, seatHeight } from '../../src/people/rig';
import { PIVOTS } from '../../src/people/archetypes';
import { TRI_CAP } from '../../src/people/figure';
import { Crowd, UNIQUE_CROWD } from '../../src/attractions/crowd';
import { disposeObject, makeCrowd, vcMaterial } from '../../src/attractions/common';
import { shownPalette, type PeopleRenderer } from '../../src/people/PeopleRenderer';
import { generatePerson } from '../../src/people/generator';
import { mulberry32 } from '../../src/core/util';

/** náměstí 80 × 60 m a řada po okraji mostu 300 m */
function spots(n = 400, seed = 1): number[][] {
  const r = mulberry32(seed), out: number[][] = [];
  for (let i = 0; i < n; i++) out.push([r() * 80 - 40, r() * 0.5, r() * 60 - 30, r() * 6.28]);
  for (let s = 0; s < 300; s += 1.6) out.push([200 + s, 8 + s * 0.01, 50, 0]);
  return out;
}

describe('dělení davu do buněk', () => {
  const sp = spots();
  const cells = crowdCells(sp, mulberry32(5));

  it('každé místo právě v jedné buňce, buňky ne větší než mřížka', () => {
    const seen = new Uint8Array(sp.length);
    for (const c of cells) for (const i of c.members) seen[i]++;
    expect([...seen].every((v) => v === 1)).toBe(true);
    for (const c of cells) {
      const xs = c.members.map((i) => sp[i][0]), zs = c.members.map((i) => sp[i][2]);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(CROWD_CELL);
      expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(CROWD_CELL);
    }
  });

  it('obalová koule buňky pokrývá celé postavy (nohy, hlavu i ramena)', () => {
    for (const c of cells) for (const i of c.members) {
      const [x, y, z] = sp[i];
      for (const [dx, dy, dz] of [[0, 0, 0], [0, 2, 0], [0.5, 1.5, 0.5], [-0.5, 1.5, -0.5]]) {
        expect(Math.hypot(x + dx - c.x, y + dy - c.y, z + dz - c.z)).toBeLessThanOrEqual(c.r + 1e-6);
      }
    }
  });

  it('deterministické a zamíchané (řídnutí nebere jen jeden okraj)', () => {
    const again = crowdCells(sp, mulberry32(5));
    expect(again.map((c) => c.members)).toEqual(cells.map((c) => c.members));
    const big = cells.reduce((a, b) => (b.members.length > a.members.length ? b : a));
    const sorted = [...big.members].sort((a, b) => a - b);
    expect(big.members).not.toEqual(sorted);
  });

  it('most se rozpadne na několik buněk (culling po skupinách, ne jedna obálka)', () => {
    const bridge = cells.filter((c) => c.x > 150);
    expect(bridge.length).toBeGreaterThanOrEqual(Math.floor(300 / CROWD_CELL));
  });

  it('vzdálenost kamery od buňky je 0 uvnitř a roste ven', () => {
    const c = cells[0];
    expect(cellDistance(c, c.x, c.y, c.z)).toBe(0);
    expect(cellDistance(c, c.x + c.r + 100, c.y, c.z)).toBeCloseTo(100);
  });
});

describe('řídnutí a pózy', () => {
  it('počet zobrazených podle úrovně', () => {
    expect(shownCount(40, 0)).toBe(40);
    expect(shownCount(40, 1)).toBe(Math.ceil(40 * CROWD_KEEP[1]));
    expect(shownCount(40, 2)).toBe(0);
    expect(shownCount(1, 1)).toBe(1);
    expect(shownCount(0, 0)).toBe(0);
  });

  it('stav místa: explicitní stav, jinak stání nebo tleskání podle podílu', () => {
    const r = mulberry32(3);
    expect(spotState([0, 0, 0, 0, STATE.SIT], 1, r)).toBe(STATE.SIT);
    expect(spotState([0, 0, 0, 0], 0, r)).toBe(STATE.STAND);
    expect(spotState([0, 0, 0, 0], 1, r)).toBe(STATE.CLAP);
    let clap = 0;
    for (let i = 0; i < 2000; i++) if (spotState([0, 0, 0, 0], 0.2, r) === STATE.CLAP) clap++;
    expect(clap / 2000).toBeGreaterThan(0.15);
    expect(clap / 2000).toBeLessThan(0.25);
  });
});

describe('živí diváci nablízku', () => {
  const cfg = { rIn: 10, rOut: 14, max: 3 };
  it('vstup pod rIn, nejbližší první, nejvýš max', () => {
    const live = selectLive([1, 2, 3, 4, 5], [9, 3, 12, 5, 1], new Set(), cfg);
    expect([...live].sort()).toEqual([2, 4, 5]);
  });
  it('hystereze: živý zůstává do rOut, nad ním odchází', () => {
    const cur = new Set([3]);
    expect(selectLive([3], [12], cur, cfg).has(3)).toBe(true);
    expect(selectLive([3], [15], cur, cfg).has(3)).toBe(false);
    // místo, které vypadlo z kandidátů (buňka daleko), odchází
    expect(selectLive([], [], cur, cfg).size).toBe(0);
  });
  it('vybraný se v pořadí počítá o hysterezi blíž: malý rozdíl ho nevytlačí, velký ano', () => {
    // max 1, hystereze 4 m: živý v 9 m proti novému v 7 m zůstává (9 − 4 < 7), proti novému ve 4 m odchází
    const cur = new Set([7]);
    expect([...selectLive([7, 8], [9, 7], cur, { ...cfg, max: 1 })]).toEqual([7]);
    expect([...selectLive([7, 8], [9, 4], cur, { ...cfg, max: 1 })]).toEqual([8]);
    // shoda pořadové vzdálenosti: přednost má dosud vybraný (žádné přepínání sem a tam)
    expect([...selectLive([8, 7], [5, 9], cur, { ...cfg, max: 1 })]).toEqual([7]);
    // při přeplnění (menší max) vypadnou nejvzdálenější
    expect([...selectLive([7, 8], [13, 6], new Set([7, 8]), { ...cfg, max: 1 })]).toEqual([8]);
  });
  it('kamera vejde do davu: nejbližší jsou živí, i když byl výběr plný z okraje', () => {
    // řada diváků po 1 m; kamera přijde z okraje (x = −15) po 2 m doprostřed řady (x = 30)
    const xs = Array.from({ length: 60 }, (_, i) => i);
    const ids = xs.map((_, i) => i);
    const big = { rIn: 18, rOut: 22, max: 12 };
    let cur = selectLive(ids, xs.map((x) => Math.abs(x + 15)), new Set(), big);
    expect([...cur].sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    // výběr se posouvá s kamerou: nikde nezůstane divák dál než o hysterezi za nejbližšími nevybranými
    for (let cx = -13; cx <= 30; cx += 2) cur = selectLive(ids, xs.map((x) => Math.abs(x - cx)), cur, big);
    const d = [...cur].map((i) => Math.abs(xs[i] - 30));
    expect(cur.size).toBe(12);
    expect(Math.max(...d)).toBeLessThanOrEqual(6 + (big.rOut - big.rIn));
    expect(cur.has(30)).toBe(true);
  });
  it('výchozí konfigurace: vstup blíž než výstup, živí v rámci stropu LOD0, mezistupeň dál než živí', () => {
    expect(CROWD_LIVE.rIn).toBeLessThan(CROWD_LIVE.rOut);
    expect(CROWD_MID.rIn).toBeLessThan(CROWD_MID.rOut);
    expect(CROWD_LIVE.max).toBeLessThanOrEqual(24);
    expect(CROWD_MID.rIn).toBeGreaterThan(CROWD_LIVE.rOut);
  });
});

/** náhrada game.people: počítá přidané a odebrané postavy */
function fakePeople() {
  const alive = new Map<number, { x: number; y: number; z: number; state: number }>();
  let next = 0;
  const p = {
    alive,
    add: (_look: unknown, x: number, y: number, z: number, _h: number, state: number) => { alive.set(next, { x, y, z, state }); return next++; },
    remove: (id: number) => { alive.delete(id); },
    setState: (id: number, state: number) => { const o = alive.get(id); if (o) o.state = state; },
  };
  return p;
}

/** krok hodin (ms), při kterém se za snímek upeče jediná varianta */
const BAKE_STEP = 2;

/** dopeče varianty (rozpočet na snímek); o přepnutí Ultra se dav dozví až v `update`, proto aspoň jeden */
function bakeAll(c: Crowd, cam: THREE.Camera): void {
  c.update(cam, 0.016);
  for (let k = 0; k < 500 && !c.ready; k++) c.update(cam, 0.016);
}

/** vykreslení: culling buněk běží v onBeforeRender se skutečnou kamerou */
function render(c: Crowd, cam: THREE.PerspectiveCamera): void {
  cam.updateMatrixWorld();
  c.updateMatrixWorld();
  c.mesh.onBeforeRender({} as never, null as never, cam, c.mesh.geometry, c.mesh.material as THREE.Material, null as never);
}

function camera(x: number, y: number, z: number, lx: number, ly: number, lz: number): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 3000);
  cam.position.set(x, y, z);
  cam.lookAt(lx, ly, lz);
  cam.updateMatrixWorld();
  return cam;
}

describe('dav (Crowd)', () => {
  it('statická úroveň do 48 trojúhelníků na postavu, jeden BatchedMesh bez stínu', () => {
    const sp = spots(200);
    const c = makeCrowd(sp, mulberry32(9), { clap: 0.2 });
    const cam = camera(0, 1.7, 60, 0, 1, 0);
    bakeAll(c, cam);
    expect(c.ready).toBe(true);
    const meshes: THREE.Object3D[] = [];
    c.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o); });
    expect(meshes).toHaveLength(1);
    expect(c.mesh.castShadow).toBe(false);
    render(c, cam);
    const st = c.stats();
    expect(st.persons).toBe(sp.length);
    // vzhledy × pózy (stání, tleskání) × úroveň (statická, mezistupeň)
    expect(st.variants).toBeLessThanOrEqual(32 * 2 * 2);
    expect(st.shown).toBeGreaterThan(0);
    // kamera 60 m od středu: bližší okraj náměstí je v mezistupni (LOD1), ostatní na statické úrovni
    expect(st.shownMid).toBeGreaterThan(0);
    expect(st.tris).toBeLessThanOrEqual(st.shownMid * TRI_CAP[1] + (st.shown - st.shownMid) * TRI_CAP[3]);
    render(c, camera(0, 1.7, 160, 0, 1, 0));
    c.update(camera(0, 1.7, 160, 0, 1, 0), 1);
    render(c, camera(0, 1.7, 160, 0, 1, 0));
    const far = c.stats();
    expect(far.shownMid).toBe(0);
    expect(far.tris / far.shown).toBeLessThanOrEqual(TRI_CAP[3]);
  });

  it('culling po buňkách: za kamerou a daleko nic, z dálky řídnutí', () => {
    const sp = spots(400);
    const c = new Crowd(sp, mulberry32(2));
    // kamera nad náměstím, dívá se pryč od mostu (most za zády)
    const cam = camera(0, 30, 80, 0, 0, 0);
    bakeAll(c, cam);
    render(c, cam);
    const near = c.stats();
    expect(near.shown).toBeGreaterThan(300);
    expect(near.shown).toBeLessThan(sp.length);
    // otočit se: náměstí za zády
    render(c, camera(0, 30, 80, 0, 30, 200));
    expect(c.stats().shown).toBe(0);
    // ze 400 m: řídnutí, z 2 km nic
    render(c, camera(0, 50, 420, 0, 0, 0));
    const mid = c.stats();
    expect(mid.shown).toBeGreaterThan(0);
    expect(mid.cells[1]).toBeGreaterThan(0);
    expect(mid.cells[0]).toBe(0);
    expect(mid.shown).toBeLessThanOrEqual(Math.ceil(sp.length * CROWD_KEEP[1]) + c.cells.length);
    render(c, camera(0, 50, 2000, 0, 0, 0));
    expect(c.stats().shown).toBe(0);
  });

  it('sezení: počátek postavy pod sedákem o výšku sedu podle těla a měřítka', () => {
    const seat = 1.2;
    const c = new Crowd([[0, seat, 0, 0, STATE.SIT], [3, 0, 0, 1]], mulberry32(4));
    // vzhled místa není veřejný: výška sedu musí ležet v rozsahu vzhledů davu
    const y = c.pos[1];
    const min = Math.min(...c.looks.map((l) => seatHeight(PIVOTS, l.body, l.scale)));
    const max = Math.max(...c.looks.map((l) => seatHeight(PIVOTS, l.body, l.scale)));
    expect(seat - y).toBeGreaterThanOrEqual(min - 1e-6);
    expect(seat - y).toBeLessThanOrEqual(max + 1e-6);
    // stojící zůstává na zemi
    expect(c.pos[4]).toBe(0);
  });

  it('nablízku živí přes game.people, úklid je vrátí a nesdílený materiál přežije', () => {
    const people = fakePeople();
    const sp: CrowdSpot[] = [];
    for (let i = 0; i < 40; i++) sp.push([i * 1.5, 0, 0, 0]);
    const c = new Crowd(sp, mulberry32(6), { people: people as unknown as PeopleRenderer, cheer: true });
    const cam = camera(0, 1.7, 4, 0, 1, 0);
    bakeAll(c, cam);
    c.update(cam, 1);
    render(c, cam);
    expect(c.liveCount).toBeGreaterThan(0);
    expect(c.liveCount).toBeLessThanOrEqual(CROWD_LIVE.max);
    expect(people.alive.size).toBe(c.liveCount);
    // živý nemá statickou instanci zároveň viditelnou
    expect(c.stats().shown + c.liveCount).toBeLessThanOrEqual(sp.length);
    // oslava: část živých tleská
    c.setCheer(true);
    expect([...people.alive.values()].some((p) => p.state === STATE.CLAP)).toBe(true);
    // vzdálit se: živí se vrátí do statické úrovně
    const far = camera(0, 1.7, 200, 0, 1, 0);
    c.update(far, 1);
    expect(people.alive.size).toBe(0);
    c.update(cam, 1);
    expect(people.alive.size).toBeGreaterThan(0);
    const mat = c.mesh.material as THREE.Material;
    let disposed = false;
    mat.addEventListener('dispose', () => { disposed = true; });
    disposeObject(c);
    expect(people.alive.size).toBe(0);
    expect(disposed).toBe(false);
    expect(mat.userData.shared).toBe(true);
  });

  it('mezistupeň: nablízku geometrie LOD1 v téže dávce, nejvýš CROWD_MID.max, dál statická úroveň', () => {
    const sp: CrowdSpot[] = [];
    // řada 600 diváků po 0,5 m podél osy x (0–300 m)
    for (let i = 0; i < 600; i++) sp.push([i * 0.5, 0, 0, 0]);
    const people = fakePeople();
    const c = new Crowd(sp, mulberry32(11), { people: people as unknown as PeopleRenderer });
    const cam = camera(-2, 1.7, 0, 100, 1, 0);
    bakeAll(c, cam);
    expect(c.ready).toBe(true);
    c.update(cam, 1);
    render(c, cam);
    const st = c.stats();
    // živí nejblíž, za nimi mezistupeň až do rIn (řada má 2 diváky na metr: víc než max)
    expect(st.live).toBe(CROWD_LIVE.max);
    // kamera v (−2; 1,7), vzdálenost se měří k pasu (y + 1)
    const inMid = sp.filter((s) => Math.hypot(s[0] + 2, 0.7) <= CROWD_MID.rIn).length;
    expect(st.mid).toBe(Math.min(CROWD_MID.max, inMid - CROWD_LIVE.max));
    expect(st.shownMid).toBe(st.mid);
    const meshes: THREE.Object3D[] = [];
    c.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o); });
    expect(meshes).toHaveLength(1);
    // trojúhelníky: mezistupeň do stropu LOD1, ostatní statická úroveň
    expect(st.tris).toBeLessThanOrEqual(st.shownMid * TRI_CAP[1] + (st.shown - st.shownMid) * TRI_CAP[3]);
    expect(st.tris).toBeGreaterThan(st.shownMid * 150);
    // otočit se zády: mezistupeň jen v zorném poli (živí zůstávají, vrhají stín)
    const back = camera(-2, 1.7, 0, -100, 1, 0);
    render(c, back);
    c.update(back, 1);
    expect(c.midCount).toBe(0);
    expect(c.liveCount).toBe(CROWD_LIVE.max);
    // jiný průchod téhož snímku (odraz ve Vltavě v Ultra kouká odjinud) mezistupeň nezmění
    render(c, back);
    c.update(cam, 1);
    expect(c.midCount).toBe(st.mid);
    // kamera daleko: mezistupeň i živí se vrátí do statické úrovně
    const far = camera(-500, 1.7, 0, 100, 1, 0);
    c.update(far, 1);
    render(c, far);
    expect(c.midCount).toBe(0);
    expect(c.liveCount).toBe(0);
    expect(c.stats().shownMid).toBe(0);
    // bez game.people jen mezistupeň
    const solo = new Crowd(sp.slice(0, 40), mulberry32(12));
    bakeAll(solo, cam);
    solo.update(cam, 1);
    expect(solo.liveCount).toBe(0);
    expect(solo.midCount).toBe(40);
  });

  it('vypnutý dav (tribuna mimo show) nemá živé postavy', () => {
    const people = fakePeople();
    const c = new Crowd([[0, 0, 0, 0], [1, 0, 0, 0]], mulberry32(7), { people: people as unknown as PeopleRenderer });
    const cam = camera(0, 1.7, 3, 0, 1, 0);
    bakeAll(c, cam);
    c.update(cam, 1);
    expect(people.alive.size).toBe(2);
    c.setActive(false);
    expect(people.alive.size).toBe(0);
    c.update(cam, 1);
    expect(people.alive.size).toBe(0);
  });
});

describe('culling po postavách v buňce na okraji záběru (#115)', () => {
  it('sphereInFrustum: mimo, na okraji, uvnitř', () => {
    const cam = camera(0, 1.7, 0, 0, 1.7, -100);
    const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    expect(sphereInFrustum(f.planes, 0, 1.7, -50, 1)).toBe(1);
    expect(sphereInFrustum(f.planes, 0, 1.7, 50, 1)).toBe(-1);
    // koule přes kameru protíná blízkou rovinu
    expect(sphereInFrustum(f.planes, 0, 1.7, 0, 2)).toBe(0);
    // shoda s THREE.Frustum.intersectsSphere
    const r = mulberry32(3);
    for (let k = 0; k < 500; k++) {
      const x = r() * 200 - 100, y = r() * 20, z = r() * 200 - 100, rad = r() * 5;
      expect(sphereInFrustum(f.planes, x, y, z, rad) >= 0).toBe(f.intersectsSphere(new THREE.Sphere(new THREE.Vector3(x, y, z), rad)));
    }
  });

  it('kamera uprostřed buňky: diváci za zády se nekreslí, po otočení ano', () => {
    // čtverec 30 × 30 m (jedna až čtyři buňky), kamera uprostřed se dívá na −z
    const sp: CrowdSpot[] = [];
    const r = mulberry32(21);
    for (let i = 0; i < 300; i++) sp.push([r() * 30 - 15, 0, r() * 30 - 15, 0]);
    const c = new Crowd(sp, mulberry32(22));
    const fwd = camera(0, 1.7, 0, 0, 1.7, -100);
    bakeAll(c, fwd);
    render(c, fwd);
    const visibleOf = () => sp.map((_, i) => c.mesh.getVisibleAt((c as unknown as { inst: Int32Array }).inst[i]));
    const vis = visibleOf();
    const behind = sp.map((s) => s[2] > FIGURE_SPHERE.r);
    // nikdo za zády (dál než poloměr koule postavy za kamerou), všichni před kamerou v záběru
    expect(sp.some((_, i) => behind[i] && vis[i])).toBe(false);
    const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(fwd.projectionMatrix, fwd.matrixWorldInverse));
    for (let i = 0; i < sp.length; i++) {
      const inside = fr.intersectsSphere(new THREE.Sphere(new THREE.Vector3(sp[i][0], FIGURE_SPHERE.y, sp[i][2]), FIGURE_SPHERE.r));
      expect(vis[i], `místo ${i}`).toBe(inside);
    }
    const before = c.stats().shown;
    expect(before).toBeLessThan(sp.length * 0.6);
    // otočit se: vidět jsou ti, kdo byli za zády
    const back = camera(0, 1.7, 0, 0, 1.7, 100);
    render(c, back);
    const vis2 = visibleOf();
    expect(sp.some((_, i) => behind[i] && !vis2[i] && sp[i][2] > 5 && Math.abs(sp[i][0]) < sp[i][2] * 0.5)).toBe(false);
    // stojící kamera: bez zápisu do dávky (three pak seznam instancí nepřepočítává)
    const priv = c.mesh as unknown as { _visibilityChanged: boolean };
    priv._visibilityChanged = false;
    render(c, back);
    expect(priv._visibilityChanged).toBe(false);
  });
});

describe('sdílené materiály atrakcí', () => {
  it('vcMaterial je sdílený podle parametrů a úklid místa ho neuvolní', () => {
    const a = vcMaterial(0.7), b = vcMaterial(0.7), c = vcMaterial(0.7, { metalness: 0.1 });
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    expect(a.userData.shared).toBe(true);
    let disposed = false;
    a.addEventListener('dispose', () => { disposed = true; });
    const g = new THREE.Group();
    const geo = new THREE.BoxGeometry();
    let geoDisposed = false;
    geo.addEventListener('dispose', () => { geoDisposed = true; });
    g.add(new THREE.Mesh(geo, a));
    disposeObject(g);
    expect(disposed).toBe(false);
    expect(geoDisposed).toBe(true);
  });
});

describe('živí v Ultra: přednost v záběru', () => {
  const cfg = { rIn: 18, rOut: 22, max: 3 }, far = CROWD_ULTRA.margin + 0.5;
  it('nejdřív do 4 m i za zády, pak v záběru s rezervou, pak ostatní', () => {
    expect([...selectLiveInView([1, 2, 3, 4], [5, 3, 15, 16], [far, far, 0, CROWD_ULTRA.margin], new Set(), cfg)]).toEqual([2, 3, 4]);
    // volná místa dostanou i lidé mimo záběr, nikdo dál než rIn
    expect([...selectLiveInView([1, 2, 3], [5, 17, 19], [far, 0, 0], new Set(), cfg)]).toEqual([2, 1]);
  });
  it('na hranici záběru ani vzdálenosti se dva nestřídají', () => {
    const one = { ...cfg, max: 1 }, edge = CROWD_ULTRA.margin + CROWD_ULTRA.keep / 2;
    expect([...selectLiveInView([1, 2], [10, 9], [edge, 0], new Set([1]), one)]).toEqual([1]);
    expect([...selectLiveInView([1, 2], [10, 9], [edge, 0], new Set([2]), one)]).toEqual([2]);
    expect([...selectLiveInView([1, 2], [10, 5], [0, 0], new Set([1]), one)]).toEqual([2]);
  });
  it('odklon od záběru', () => {
    const t = Math.tan(0.5);
    expect(outsideView(0, 0, -5, t, t)).toBe(0);
    expect(outsideView(Math.tan(0.7) * 5, 0, -5, t, t)).toBeCloseTo(0.2);
    expect(outsideView(0, 0, 5, t, t)).toBeCloseTo(Math.PI - 0.5);
  });
});

describe('dav v Ultra', () => {
  afterEach(() => { vi.restoreAllMocks(); setUltraPeople(false); });
  /** náhrada game.people s plynulým mizením */
  function fading() {
    const p = fakePeople(), going = new Map<number, () => void>(), show = new Float32Array(20_000);
    return Object.assign(p, {
      going,
      slots: { show },
      appear: (id: number) => { going.delete(id); show[id] = 0; },
      /** všichni noví už jsou celí */
      whole: () => { show.fill(1); },
      vanish: (id: number, done: () => void) => { going.set(id, done); },
      finish: () => { for (const [id, done] of [...going]) { going.delete(id); p.alive.delete(id); done(); } },
    });
  }
  const square: CrowdSpot[] = [];
  for (let x = -24; x <= 24; x += 2) for (let z = -24; z <= 24; z += 2) square.push([x + 0.5, 0, z + 0.5, 0]);

  // Koho dav vybere mezi živé, závisí na tom, v kolika snímcích se varianty upekly (vybraní mají při dalším výběru přednost).
  // Řízené hodiny drží oba krajní případy: všechno v jednom snímku a nejvýš jedna varianta na snímek.
  it.each([0, BAKE_STEP])('do 25 m v záběru je každý živý nebo v bližším modelu, do 45 m není nikdo hranatý, živých je nejvýš 48 (krok hodin %d ms)', (tick) => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += tick));
    setUltraPeople(true);
    const people = fading(), c = new Crowd(square, mulberry32(5), { people: people as unknown as PeopleRenderer });
    const cam = camera(0, 1.7, 0, 0, 1.7, -100);
    c.update(cam, 0.016);
    expect(c.ready).toBe(tick === 0);
    bakeAll(c, cam); c.update(cam, 1); people.whole(); c.update(cam, 1); c.update(cam, 1); render(c, cam);
    clock.mockRestore();
    const priv = c as unknown as { liveId: Int32Array; mid: Uint8Array };
    expect(c.liveCount).toBe(CROWD_LIVE_ULTRA.max);
    square.forEach(([x, , z], i) => {
      const seen = z < 0 && Math.abs(x) < -z * 0.9, d = Math.hypot(x, z);
      if (d < CROWD_ULTRA.near - 0.1) expect(priv.liveId[i], `u kamery ${i}`).toBeGreaterThanOrEqual(0);
      if (seen && d < 16) expect(priv.liveId[i] >= 0 || priv.mid[i] === 2, `v záběru ${i}`).toBe(true);
      if (seen && d < CROWD_NEAR.rIn) expect(priv.liveId[i] >= 0 || priv.mid[i] > 0, `v záběru ${i}`).toBe(true);
    });
    const st = c.stats();
    expect(st.shownNear).toBeGreaterThan(0);
    // TRI_CAP platí pro postavu mimo Ultra. Oblé ruce a čepice mají v bližším modelu 766–942 trojúhelníků a v mezistupni 322–400,
    // taška a klobouk přidají nejvýš 68 a 22. Dav má v průměru 842 a 351–360, strop je asi 1 % nad tím.
    expect(st.tris).toBeLessThanOrEqual(st.shownNear * 850 + st.shownMid * 365 + (st.shown - st.shownNear - st.shownMid) * TRI_CAP[3]);
    disposeObject(c);
  });

  /** lidé po obou okrajích mostu dlouhého 480 m s rozestupem `step`, kamera uprostřed kouká podél něj */
  const row = (step: number): CrowdSpot[] => Array.from({ length: Math.round(960 / step) }, (_, i) => [(i % 2 ? 1 : -1) * (3 + (i % 3) * 0.6), 0, 240 - Math.floor(i / 2) * step, 0]);
  /** jako na Karlově mostě (NewYear.ts) a trojnásobná tlačenice */
  const bridge = row(1.1), packed = row(0.4);
  /** `tick` (ms) je krok řízených hodin: na skutečných by výběr živých i počet trojúhelníků závisely na rychlosti stroje */
  const onBridge = (tick: number, ultra: boolean, spots = bridge) => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += tick));
    setUltraPeople(ultra);
    const people = fading(), c = new Crowd(spots, mulberry32(5), { people: people as unknown as PeopleRenderer });
    const cam = camera(0, 1.7, 0, 0, 1.7, -100);
    bakeAll(c, cam);
    for (let k = 0; k < 4; k++) { c.update(cam, 1); people.whole(); }
    render(c, cam);
    clock.mockRestore();
    return { c, st: c.stats(), mid: (c as unknown as { mid: Uint8Array }).mid, live: (c as unknown as { liveId: Int32Array }).liveId };
  };

  it.each([0, BAKE_STEP])('most: do 45 m bližší model, za ním mezistupeň do 120 m (krok hodin %d ms)', (tick) => {
    const { st, mid, live } = onBridge(tick, true);
    bridge.forEach(([x, , z], i) => {
      const d = Math.hypot(x, z);
      if (z > -8 || live[i] >= 0) return;
      if (d < CROWD_NEAR.rIn - 1) expect(mid[i], `bližší ${i}`).toBe(2);
      else if (d > CROWD_NEAR.rOut && d < CROWD_MID_ULTRA.rIn - 1) expect(mid[i], `mezistupeň ${i}`).toBe(1);
      if (d > CROWD_MID_ULTRA.rOut) expect(mid[i], `mezistupeň je moc daleko ${i}`).toBe(0);
    });
    // s dosahem 25 a 45 m to bylo 34 000 trojúhelníků
    expect(st.tris).toBeLessThan(100_000);
  });

  it.each([0, BAKE_STEP])('tlačenice na mostě: stropy počtu drží nejvýš 150 000 trojúhelníků navíc (krok hodin %d ms)', (tick) => {
    const { st } = onBridge(tick, true, packed);
    expect(st.near).toBe(CROWD_NEAR.max);
    expect(st.mid).toBeGreaterThan(400);
    expect(st.mid).toBeLessThanOrEqual(CROWD_MID_ULTRA.max);
    // s dosahem 25 a 45 m to bylo 135 000; teď 284 572 (všechno v jednom snímku) a 284 952 (nejvýš jedna varianta na snímek)
    expect(st.tris).toBeLessThanOrEqual(285_000);
  });

  it.each([0, BAKE_STEP])('mimo Ultra má tlačenice na mostě stejné počty jako dřív: 20 živých a mezistupeň do 45 m, nejvýš 150 lidí (krok hodin %d ms)', (tick) => {
    const { c, st, mid, live } = onBridge(tick, false, packed);
    expect(st.live).toBe(CROWD_LIVE.max);
    expect(st.near).toBe(0);
    expect(st.mid).toBe(CROWD_MID.max);
    packed.forEach(([x, , z], i) => { if (mid[i]) { expect(mid[i]).toBe(1); expect(Math.hypot(x, z)).toBeLessThan(CROWD_MID.rOut); expect(live[i]).toBe(-1); } });
    expect(CROWD_LIVE).toEqual({ rIn: 18, rOut: 22, max: 20 });
    expect(CROWD_MID).toEqual({ rIn: 45, rOut: 50, max: 150 });
    // bližší model se mimo Ultra ani nepřipraví
    expect(st.variants).toBe((c as unknown as { variants: number[] }).variants.length * 2);
  });

  it('za tmou se dav připraví celý: úrovně i podrobné postavy hned, mimo Ultra a daleko od davu nic', async () => {
    const settle = vi.fn(async () => {}), people = Object.assign(fading(), { settle });
    const c = new Crowd(square, mulberry32(5), { people: people as unknown as PeopleRenderer });
    const cam = camera(0, 1.7, 0, 0, 1.7, -100);
    setUltraPeople(false); await c.settle(cam, 5000);
    expect(c.ready).toBe(false);
    setUltraPeople(true); await c.settle(camera(0, 1.7, 400, 0, 1.7, 500), 5000);
    expect(c.ready).toBe(false);
    await c.settle(cam, 20_000);
    expect(c.ready).toBe(true);
    expect(c.liveCount).toBe(CROWD_LIVE_ULTRA.max);
    // bez prolnutí: místo živého už nekreslí statická postava
    const priv = c as unknown as { liveId: Int32Array; covered: Uint8Array };
    expect(square.every((_, i) => (priv.liveId[i] >= 0) === (priv.covered[i] === 1))).toBe(true);
    expect(c.stats().near).toBeGreaterThan(0);
    expect(settle).toHaveBeenCalledTimes(1);
    // když čas dojde nebo dav mezitím zmizí, nic se nerozbije
    const late = new Crowd(square, mulberry32(5), { people: people as unknown as PeopleRenderer });
    await late.settle(cam, 0);
    expect(late.liveCount).toBe(0);
    const gone = late.settle(cam, 20_000);
    disposeObject(late);
    await gone;
    expect(late.liveCount).toBe(0);
    expect(people.alive.size).toBe(CROWD_LIVE_ULTRA.max);
  });

  it('výměna při otočení se překrývá: nikdo na okamžik nezmizí', () => {
    setUltraPeople(true);
    const people = fading(), c = new Crowd(square, mulberry32(5), { people: people as unknown as PeopleRenderer });
    const priv = c as unknown as { liveId: Int32Array; covered: Uint8Array };
    const front = camera(0, 1.7, 0, 0, 1.7, -100), back = camera(0, 1.7, 0, 0, 1.7, 100);
    bakeAll(c, front);
    for (let k = 0; k < 10; k++) { c.update(front, 0.1); people.whole(); }
    const before = square.map((_, i) => priv.liveId[i] >= 0);
    c.update(back, 0.21);
    const fresh = square.map((_, i) => i).filter((i) => priv.liveId[i] >= 0 && !before[i]);
    expect(fresh.length).toBeGreaterThan(5);
    // noví mají pod sebou statickou postavu, odcházející ji už mají také
    expect(fresh.every((i) => !priv.covered[i])).toBe(true);
    expect(before.every((was, i) => !was || priv.liveId[i] >= 0 || !priv.covered[i])).toBe(true);
    expect(people.going.size).toBeGreaterThan(5);
    // zpět dřív, než zmizí: vrátí se tytéž postavy, na žádném místě nestojí dvě živé
    c.update(front, 0.21);
    expect(new Set([...people.alive.values()].map((p) => `${p.x}:${p.z}`)).size).toBe(people.alive.size);
    for (let k = 0; k < 10; k++) { c.update(front, 0.1); people.whole(); }
    people.finish();
    expect(people.alive.size).toBe(CROWD_LIVE_ULTRA.max);
    expect(square.every((_, i) => (priv.liveId[i] >= 0) === (priv.covered[i] === 1))).toBe(true);
    c.setActive(false);
    expect(people.alive.size).toBe(0);
  });

  it('přepnutí tam a zpět vymění podobu všech, nikdo při tom nezmizí a dávka neroste', () => {
    // mimo buňku kamery i živé: všichni zůstávají ve statické úrovni nebo mezistupni
    const cam = camera(0, 1.7, 125, 0, 1, 0), cap = (c: Crowd) => (c.mesh.geometry.attributes.position as THREE.BufferAttribute).count;
    type Priv = { inst: Int32Array; lookOf: Uint8Array; variant: Map<number, number>; queue: number[] };
    /** barvy a polohy geometrie každé instance, jak je opravdu kreslí */
    const drawn = (c: Crowd) => {
      const { position, color } = c.mesh.geometry.attributes, idx = c.mesh.geometry.index!;
      return [...(c as unknown as Priv).inst].map((id) => {
        const g = c.mesh.getGeometryRangeAt(c.mesh.getGeometryIdAt(id))!;
        let h = 0;
        for (let k = g.start; k < g.start + g.count; k++) { const v = idx.getX(k); h = (h * 31 + position.getX(v) * 7 + position.getY(v) * 11 + color.getX(v) * 1013) % 1e6; }
        return Math.round(h * 100);
      });
    };
    const built = (ultra: boolean) => {
      setUltraPeople(ultra);
      const c = new Crowd(square, mulberry32(5), {});
      bakeAll(c, cam); c.update(cam, 1); render(c, cam);
      const out = { look: drawn(c), stats: c.stats() };
      disposeObject(c);
      return out;
    };
    const plain = built(false), round = built(true);
    expect(round.look.every((h, i) => h !== plain.look[i])).toBe(true);

    setUltraPeople(false);
    const c = new Crowd(square, mulberry32(5), {}), priv = c as unknown as Priv;
    bakeAll(c, cam); c.update(cam, 1); render(c, cam);
    expect(drawn(c)).toEqual(plain.look);
    const caps: number[] = [];
    for (let k = 0; k < 6; k++) {
      const ultra = k % 2 === 0;
      setUltraPeople(ultra);
      // během pečení každý drží starou, nebo už novou podobu
      do {
        c.update(cam, 0.001); render(c, cam);
        expect(c.stats().shown).toBe(plain.stats.shown);
      } while (!c.ready);
      c.update(cam, 1); render(c, cam);
      expect(drawn(c), `přepnutí ${k}`).toEqual((ultra ? round : plain).look);
      const live = [...priv.variant.values()];
      expect(new Set(live).size).toBe(live.length);
      expect(live.every((id) => c.mesh.getGeometryRangeAt(id)!.count > 0)).toBe(true);
      caps.push(cap(c));
    }
    expect(caps[5]).toBe(caps[1]);
    // přepnutí a návrat dřív, než se začne péct: není co měnit
    const before = [...priv.variant];
    setUltraPeople(true); setUltraPeople(false);
    c.update(cam, 0.001);
    expect(c.ready).toBe(true);
    // návrat uprostřed pečení vrátí jen to, co se stihlo vyměnit
    // (řízené hodiny: v jednom kroku se upeče všechno, nebo jediná varianta; pokaždé se dav vrátí celý)
    for (const tick of [0, BAKE_STEP]) {
      let now = 0;
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += tick));
      setUltraPeople(true); c.update(cam, 0.001);
      expect(c.ready, `krok hodin ${tick} ms`).toBe(tick === 0);
      setUltraPeople(false);
      now = 0; clock.mockImplementation(() => (now += BAKE_STEP));
      bakeAll(c, cam); c.update(cam, 1); render(c, cam);
      clock.mockRestore();
      expect(drawn(c), `krok hodin ${tick} ms`).toEqual(plain.look);
      expect(priv.variant.size).toBe(before.length);
    }
    disposeObject(c);
  });
});

it('v malém davu není nikdo oblečený stejně, ani v prohlížeči s méně variantami', () => {
  for (let seed = 1; seed <= 40; seed++) for (const temp of [-5, 8, 28]) {
    const sp: CrowdSpot[] = Array.from({ length: UNIQUE_CROWD }, (_, i) => [i, 0, 0, 0]);
    const c = new Crowd(sp, mulberry32(seed), { looks: 8, weather: { temp }, fewerVariants: seed % 2 === 0 });
    const lookOf = [...(c as unknown as { lookOf: Uint8Array }).lookOf];
    const worn = lookOf.map((k) => { const l = c.looks[k]; return `${l.cut}:${l.palette[PART.TOP]}:${l.palette[PART.BOTTOM]}`; });
    expect(new Set(worn).size, `semínko ${seed}, ${temp} °C`).toBe(UNIQUE_CROWD);
    disposeObject(c);
  }
});

it('jednoduchá postava v Ultra má jas látky, kůže a světlých vlasů jako podrobná; mimo Ultra a ve stejnokroji se látka nemění', () => {
  const light = (c: number) => 0.3 * (c >> 16 & 255) + 0.59 * (c >> 8 & 255) + 0.11 * (c & 255);
  let striped = 0;
  for (let seed = 1; seed < 600; seed++) {
    const l = generatePerson(seed, { temp: seed % 2 ? 6 : 22 }), of = (ultra: boolean, uniform = false, dressed = true) => shownPalette(l.arch, l.scale, l.palette, ultra, uniform, dressed ? l.wear : undefined);
    expect(of(false)).toEqual(of(false, false, false));
    expect(of(true, true)).toEqual(of(true, true, false));
    const plain = of(true, false, false), worn = of(true);
    expect(light(worn[PART.SKIN])).toBeLessThan(light(l.palette[PART.SKIN]));
    if (l.wear && l.wear.fabric !== 'knit' && l.wear.fabric !== 'cotton') expect(worn[PART.TOP]).toBe(plain[PART.TOP]);
    if (!l.wear || !['knit', 'cotton'].includes(l.wear.fabric) || l.wear.pattern !== 'stripe' || l.palette[PART.TOP] === l.palette[PART.SKIN]) continue;
    striped++;
    // na tmavé látce jsou pruhy světlé, na světlé tmavé
    const top = light(plain[PART.TOP]);
    if (top > 90) expect(light(worn[PART.TOP])).toBeLessThan(top * 0.95); else if (top < 45) expect(light(worn[PART.TOP])).toBeGreaterThan(top);
    // kapuce a límec z látky svršku drží jeho barvu
    if (l.palette[PART.SPARE] === l.palette[PART.TOP]) expect([worn[PART.ACCENT], worn[PART.SPARE]]).toContain(worn[PART.TOP]);
  }
  expect(striped).toBeGreaterThan(5);
});

it('pruhované tričko v dálce má průměr dvou pětin pruhů, svetr poloviny, stejně jako kresba podrobné postavy', () => {
  // podíl pruhů přímo ze shaderu: `wearBars(…, duty)` vynechá právě `duty`
  const shader = readFileSync('src/people/ultra/ultraMaterials.ts', 'utf8'), duty = (step: string) => Number(shader.match(new RegExp(`wearBars\\(y / ${step}, ([\\d.]+)\\)`))![1]);
  const linear = (c: number) => ((c & 255) / 255 + 0.055) ** 2.4 / 1.055 ** 2.4;
  const person = Array.from({ length: 600 }, (_, seed) => generatePerson(seed, { temp: 22 })).find((l) => l.wear?.fabric === 'cotton' && l.palette[PART.TOP] !== l.palette[PART.SKIN])!;
  const palette = person.palette.map((c, i) => i === PART.TOP ? 0x1c1c1e : c);
  for (const [fabric, share, tone] of [['cotton', duty('0.034'), 1], ['knit', duty('0.055'), 0.82]] as const) {
    const of = (pattern: 'plain' | 'stripe') => linear(shownPalette(person.arch, person.scale, palette, true, false, { ...person.wear!, fabric, pattern })[PART.TOP]);
    expect(of('stripe') - of('plain'), fabric).toBeCloseTo(tone * share * 0.31, 2);
  }
});

it('úsporný dav má mimo Ultra podrobnější jen lidi do 20 m v záběru, v Ultra jako každý jiný', () => {
  const sp: CrowdSpot[] = Array.from({ length: 60 }, (_, i) => [(i % 10) * 2, 0, -8 - Math.floor(i / 10) * 4, 0]), cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500);
  cam.updateMatrixWorld(true);
  const c = new Crowd(sp, mulberry32(3), { thrifty: true }), run = () => { for (let k = 0; k < 4000 && (k < 3 || !c.ready); k++) c.update(cam, 0.3); return c.stats(); };
  const close = () => { const mid = (c as unknown as { midSet: Set<number> }).midSet; expect(mid.size).toBeGreaterThan(5); for (const i of mid) expect(Math.hypot(sp[i][0], 1, sp[i][2])).toBeLessThan(CROWD_THRIFTY.mid.rOut); };
  expect(run().near).toBe(0); close();
  const before = c.stats().mid;
  setUltraPeople(true);
  expect(run().near).toBeGreaterThan(0);
  expect(c.stats().mid).toBeGreaterThan(before);
  setUltraPeople(false);
  expect(run().near).toBe(0); close();
  disposeObject(c);
});

it('dávka davu nemá nevyužité vrcholy a běžnému davu stačí počáteční kapacita', () => {
  const sp: CrowdSpot[] = Array.from({ length: 300 }, (_, i) => [i % 20, 0, -8 - Math.floor(i / 20), 0]), cam = new THREE.PerspectiveCamera();
  cam.updateMatrixWorld(true);
  const c = new Crowd(sp, mulberry32(5), { company: true, cheer: true }), priv = c as unknown as { mesh: THREE.BatchedMesh; variant: Map<number, number>; maxVertices: number; maxIndices: number };
  const before = [priv.maxVertices, priv.maxIndices];
  c.prepareCheer(); bakeAll(c, cam);
  expect([priv.maxVertices, priv.maxIndices]).toEqual(before);
  const index = priv.mesh.geometry.index!;
  for (const id of priv.variant.values()) {
    const r = priv.mesh.getGeometryRangeAt(id)!, used = new Set<number>();
    for (let k = r.indexStart!; k < r.indexStart! + r.indexCount!; k++) used.add(index.getX(k));
    expect(used.size).toBe(r.vertexCount);
  }
  disposeObject(c);
});
