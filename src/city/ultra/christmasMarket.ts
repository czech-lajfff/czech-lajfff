// Vánoční trh na Staroměstském náměstí v úrovni Ultra. Stojí na místech běžného trhu (world/Landmarks.ts), který po dobu
// zobrazení skryje; kalendář ani polohy stánků nemění, přidává jen pódium, občerstvení a betlém (marketSquare.ts). Modul i textury se stahují jen v Ultra (ultraMarket.ts).
import * as THREE from 'three';
import type { MarketSite } from '../../world/Landmarks';
import type { StreetLamps } from '../StreetLamps';
import type { CameraBox } from '../../player/cameraObstruction';
import { HUT_LIGHTS } from './ultraHut';
import { barCounters, stagePeople, squareBoxes, squareLights, squarePlaces, type SquarePlace } from './marketSquare';
import { MarketCrowd, type MarketCrowdContext } from './marketPeople';
import { unpackMarket, type HutLayer, type MarketPlan, type MarketReply, type MarketShapes } from './marketGeometry';
import { ultraTexture } from './ultraTextures';
import { bulbPoints, objectMaterial, sprigMaterial } from './ultraMaterials';
import { sphereOf } from '../../core/batchCulling';
import { shadowDepth } from '../../world/colorBatch';
import { nearShadowBatch } from '../../render/nearShadow';
import { SnowGroup, snowMaterial } from './ultraSnow';
import { releaseAfterUpload, releaseGeometryAfterUpload } from '../../render/releaseBatch';
import { uploadSteps } from '../../render/uploadSteps';
import { ultraRenderer } from '../../world/ultra/prepare';

/** dál než tady stojí běžný trh; zboží a girlandy stánků se kreslí jen zblízka */
export const MARKET_FAR = 900, HUT_FAR = 320;
/** do této vzdálenosti od kamery má stánek plný detail, dál hrubší díly a řidší girlandu (m) */
export const HUT_NEAR = 17;
const LIGHTS_KEY = 'ultra-market';

export interface MarketTextures { wood: THREE.Texture; woodNormal: THREE.Texture; fir: THREE.Texture; firNormal: THREE.Texture }
export async function loadMarketTextures(): Promise<MarketTextures> {
  const [wood, woodNormal, fir, firNormal] = await Promise.all([ultraTexture('prkna', true, true), ultraTexture('prkna-n', false, true), ultraTexture('jedle', true, false), ultraTexture('jedle-n', false, false)]);
  // obrázky dekóduje prohlížeč stranou, jinak by to udělalo až nahrání na kartu
  await Promise.all([wood, woodNormal, fir, firNormal].map((t) => (t.image as HTMLImageElement).decode?.().catch(() => {})));
  return { wood, woodNormal, fir, firNormal };
}

/**
 * Všechny stánky: jedna dávka na vrstvu. Podrobné jsou v okolí kamery, ostatní hrubší; geometrie se přehodí, jen když se
 * některý přiblíží nebo vzdálí. Stánky mimo záběr a mimo stínovou mapu se vynechají po jednom.
 */
class Huts {
  readonly meshes: THREE.BatchedMesh[] = [];
  private readonly at: THREE.Vector3[];
  private readonly near: boolean[];
  /** podoby každé vrstvy: [otevřený, zavřený] stánek */
  private readonly shapes: (readonly [{ near: number; far: number }, { near: number; far: number }])[][] = [];
  private open = true;

  private constructor(stalls: readonly CameraBox[], private readonly looks: readonly number[]) {
    this.at = stalls.map((s) => new THREE.Vector3(s.x, s.y + 1.5, s.z));
    this.near = stalls.map(() => false);
  }

  /** Složí dávky, jednu geometrii za krok. `looks[i]` = podoba stánku `stalls[i]`; `layers[vrstva][podoba]` */
  static *build(stalls: readonly CameraBox[], looks: readonly number[], layers: readonly (readonly HutLayer[])[], materials: readonly THREE.Material[]): Generator<void, Huts> {
    const huts = new Huts(stalls, looks), m = new THREE.Matrix4();
    for (const [l, shapes] of layers.entries()) {
      const all = shapes.flatMap((s) => [s.near, s.far, ...(s.shut ? [s.shut.near, s.shut.far] : [])]), sum = (n: (g: THREE.BufferGeometry) => number) => all.reduce((a, g) => a + n(g), 0);
      const mesh = new THREE.BatchedMesh(stalls.length, sum((g) => g.getAttribute('position').count), sum((g) => g.index!.count), materials[l]);
      mesh.name = `ultra-market:stanky-${l}`;
      mesh.sortObjects = false;
      mesh.frustumCulled = false; // vybírá se po stáncích
      mesh.customDepthMaterial = shadowDepth.batched;
      const ids: [{ near: number; far: number }, { near: number; far: number }][] = [];
      for (const s of shapes) {
        const near = mesh.addGeometry(s.near);
        yield;
        const open = { near, far: mesh.addGeometry(s.far) };
        yield;
        if (!s.shut) { ids.push([open, open]); continue; }
        const shutNear = mesh.addGeometry(s.shut.near);
        yield;
        ids.push([open, { near: shutNear, far: mesh.addGeometry(s.shut.far) }]);
        yield;
      }
      huts.shapes.push(ids);
      stalls.forEach((s, i) => mesh.setMatrixAt(mesh.addInstance(ids[looks[i]][0].far), m.makeRotationY(s.heading).setPosition(s.x, s.y, s.z)));
      huts.meshes.push(mesh);
      yield;
    }
    // stánek 3,9 × 3,3 m vysoký do 3,5 m
    nearShadowBatch(huts.meshes[0], stalls.map((s) => new THREE.Sphere(new THREE.Vector3(s.x, s.y + 1.75, s.z), 3.1)));
    return huts;
  }

  /** všechny geometrie dávky */
  idsOf(mesh: THREE.BatchedMesh): number[] { return [...new Set(this.shapes[this.meshes.indexOf(mesh)].flat().flatMap(({ near, far }) => [near, far]))]; }

  /** otevírací doba: okenice a zboží se vymění v téže dávce */
  setOpen(open: boolean): void {
    if (open === this.open) return;
    this.open = open;
    this.at.forEach((_, i) => this.pick(i));
  }

  private pick(i: number): void {
    this.meshes.forEach((mesh, l) => { const s = this.shapes[l][this.looks[i]][this.open ? 0 : 1]; mesh.setGeometryIdAt(i, this.near[i] ? s.near : s.far); });
  }

  update(eye: THREE.Vector3): void {
    this.at.forEach((p, i) => {
      const near = p.distanceTo(eye) < HUT_NEAR + (this.near[i] ? 1.5 : 0);
      if (near === this.near[i]) return;
      this.near[i] = near;
      this.pick(i);
    });
  }
}

/** vykreslené předměty skupiny */
const drawn = (root: THREE.Object3D): THREE.Mesh[] => { const out: THREE.Mesh[] = []; root.traverse((o) => { if ((o as THREE.Mesh).geometry) out.push(o as THREE.Mesh); }); return out; };

/** skupina, která si při kreslení sama vybere podrobný nebo běžný trh podle vzdálenosti kamery */
class MarketGroup extends THREE.LOD {
  private readonly eye = new THREE.Vector3();
  constructor(private site: MarketSite, private near: THREE.Object3D, private huts: THREE.Object3D, private stalls: Huts, private foliage: THREE.Mesh) { super(); this.add(near); }
  override update(camera: THREE.Camera): void {
    const d = this.eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(this.site.tree);
    this.near.visible = d < MARKET_FAR;
    this.site.plain.visible = !this.near.visible;
    this.huts.visible = d < HUT_FAR;
    if (this.huts.visible) this.stalls.update(this.eye);
    // karty jsou v náhodném pořadí, na dálku stačí jejich část
    const n = this.foliage.geometry.index!.count;
    this.foliage.geometry.setDrawRange(0, Math.ceil(n / 12 * THREE.MathUtils.clamp(1.25 - d / 400, 0.35, 1)) * 12);
  }
}

/** Geometrie trhu z workeru: na hlavním vláknu trvá její výpočet přes sekundu. Po chybě vyhodí výjimku a `ultraMode` to zkusí znovu. */
export function loadMarketShapes(market: UltraMarket): Promise<MarketShapes> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./marketWorker.ts', import.meta.url), { type: 'module' });
    const fail = (message: string) => { worker.terminate(); reject(new Error(message)); };
    worker.onerror = (e) => { e.preventDefault(); fail(e.message || 'worker vánočního trhu'); };
    worker.onmessageerror = () => fail('worker vánočního trhu');
    worker.onmessage = (e: MessageEvent<MarketReply>) => {
      if ('error' in e.data) { fail(e.data.error); return; }
      worker.terminate();
      resolve(unpackMarket(e.data.shapes));
    };
    worker.postMessage(market.plan);
  });
}

/**
 * Podrobný trh. Konstruktor jen rozvrhne místa, scénu skládá `build` po krocích (ultraMarket.ts); `install` ji pak ukáže
 * najednou místo běžného trhu.
 */
export class UltraMarket {
  /** hotová scéna; platí až po dokončení `build` */
  root: THREE.LOD | null = null;
  private installed = false;
  private lit = '';
  private open = true;
  /** co se mění podle otevírací doby, dokud scéna nestojí, je prázdné */
  private switchOpen: ((open: boolean) => void) | null = null;
  private crowd: MarketCrowd | null;
  /** stejná místa jako běžný trh (marketLayout.ts) */
  readonly stalls: readonly CameraBox[];
  /** pódium, kruhové občerstvení a betlém */
  readonly places: readonly SquarePlace[];
  /** všechno, co má na náměstí kolizi */
  readonly obstacles: readonly CameraBox[];

  constructor(private site: MarketSite, private lamps: Pick<StreetLamps, 'addMapLights' | 'removeMapLights'>, private tex: MarketTextures, crowd?: MarketCrowdContext) {
    const stalls = this.stalls = site.all;
    const places = this.places = squarePlaces(site.tree, site.ground);
    this.obstacles = [...stalls, ...squareBoxes(places)];
    this.crowd = crowd ? new MarketCrowd(crowd, [...stalls, ...barCounters(places)], (period, hours, busy) => stagePeople(places, period, hours, busy)) : null;
  }

  /** zadání pro výpočet geometrie (marketGeometry.ts) */
  get plan(): MarketPlan { const { x, y, z } = this.site.tree; return { tree: { x, y, z }, stalls: this.stalls, places: this.places }; }

  /** Složí scénu a nahraje ji na grafickou kartu. Krok je nejvýš jedna geometrie, atribut nebo textura; nic z toho není vidět do `install`. */
  *build(shapes: MarketShapes): Generator<Promise<unknown> | void, void> {
    const { site, tex, stalls, places } = this, { tree, looks, solids, greens, snows, squares } = shapes;
    const near = new THREE.Group(), huts = new THREE.Group();
    const plain = objectMaterial(tex.wood, tex.woodNormal, { sparkle: true }), lit = objectMaterial(tex.wood, tex.woodNormal, { lights: HUT_LIGHTS, sparkle: true }), needles = sprigMaterial(tex.fir, tex.firNormal);
    const snow = snowMaterial(), litSnow = snowMaterial(HUT_LIGHTS), treeSnow = new SnowGroup(), hutSnow = new SnowGroup();
    near.add(treeSnow); huts.add(hutSnow);
    const add = (parent: THREE.Object3D, m: THREE.Mesh) => { m.castShadow = m.receiveShadow = true; parent.add(m); return m; };

    const origin = site.tree, foliage = add(near, new THREE.Mesh(tree.foliage, needles));
    foliage.position.copy(origin);
    add(near, new THREE.Mesh(tree.solid, plain)).position.copy(origin);
    add(treeSnow.inner, new THREE.Mesh(tree.snow, snow)).position.copy(origin);
    const ball = new THREE.SphereGeometry(1, 16, 11), count = ball.getAttribute('position').count;
    ball.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    ball.setAttribute('aSurf', new THREE.BufferAttribute(new Float32Array(count * 4).map((_, i) => [0, 0.12, 0.88, 0][i % 4]), 4));
    const baubles = add(near, new THREE.InstancedMesh(ball, plain, tree.baubles.length)) as THREE.InstancedMesh, m = new THREE.Matrix4(), c = new THREE.Color();
    tree.baubles.forEach((b, i) => { baubles.setMatrixAt(i, m.makeScale(b.r, b.r, b.r).setPosition(b.p.x, b.p.y, b.p.z)); baubles.setColorAt(i, c.set(b.color)); });
    baubles.position.copy(origin);
    baubles.castShadow = false;
    yield;

    const row = yield* Huts.build(stalls, looks, [solids, greens, snows], [lit, needles, litSnow]);
    add(huts, row.meshes[0]);
    add(huts, row.meshes[1]).castShadow = false;
    add(hutSnow.inner, row.meshes[2]).castShadow = false;
    const swaps: ((open: boolean) => void)[] = [];
    places.forEach((p, i) => {
      const o = squares[i], solid = add(huts, new THREE.Mesh(o.solid, objectMaterial(tex.wood, tex.woodNormal, { lights: o.lights, sparkle: true }))), green = add(huts, new THREE.Mesh(o.garland, needles));
      const cover = add(hutSnow.inner, new THREE.Mesh(o.cover, snowMaterial(o.lights)));
      cover.castShadow = false;
      const { shut } = o;
      if (shut) swaps.push((open) => { solid.geometry = open ? o.solid : shut; (solid.material as THREE.Material).userData.lamp.w = open ? o.lights.lampPower : 0; });
      for (const q of [solid, green, cover]) { q.position.set(p.x, p.y, p.z); q.rotation.y = p.heading; }
      green.castShadow = false;
    });
    near.add(huts, bulbPoints(shapes.bulbs));
    const root = new MarketGroup(site, near, huts, row, foliage);
    root.name = 'ultra-market';
    yield;
    // obálky, které by jinak dopočítal až první snímek
    // u sněhu s celočíselnou polohou `sphereOf` kvádr nepočítá, po uvolnění vrcholů by už nešel zjistit
    const box = new THREE.Box3();
    for (const mesh of row.meshes) for (const id of row.idsOf(mesh)) { sphereOf(mesh, id); yield; mesh.getBoundingBoxAt(id, box); yield; }
    for (const o of drawn(root)) {
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).computeBoundingSphere();
      if (!(o as THREE.BatchedMesh).isBatchedMesh && !o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      yield;
    }
    // trh je hotový a dál se jen vybírá, co se kreslí: po nahrání na kartu data v paměti nikdo nečte
    const shut = squares.flatMap((q) => (q.shut ? [q.shut] : []));
    for (const g of shut) { if (!g.boundingSphere) g.computeBoundingSphere(); releaseGeometryAfterUpload(g, 'ultra-market:zavřeno'); yield; }
    for (const o of drawn(root)) if ((o as THREE.BatchedMesh).isBatchedMesh) releaseAfterUpload(o as THREE.BatchedMesh); else releaseGeometryAfterUpload(o.geometry, 'ultra-market');
    if (ultraRenderer.current) yield* uploadSteps(ultraRenderer.current, [...drawn(root).map((o) => o.geometry), ...shut], Object.values(tex));
    this.switchOpen = (open) => { row.setOpen(open); lit.userData.lamp.w = open ? HUT_LIGHTS.lampPower : 0; for (const swap of swaps) swap(open); };
    this.root = root;
    this.switchOpen(this.open);
  }

  /** přeloží shadery předem, jeden předmět za krok, aby výměna za hry neškubla */
  *compile(prepare: (o: THREE.Object3D) => Promise<unknown>): Generator<Promise<unknown> | void, void> {
    const jobs: Promise<unknown>[] = [];
    for (const o of drawn(this.root!)) { jobs.push(prepare(o).catch(() => {})); yield; }
    yield Promise.all(jobs);
  }

  install(): void {
    if (this.installed || !this.root) return;
    this.installed = true;
    const { parent } = this.site;
    parent.add(this.root!);
    // před běžným trhem: podle vzdálenosti ho skryje dřív, než ho three.js zapíše ke kreslení, jinak by jeden snímek ukázal oba
    parent.children.unshift(parent.children.pop()!);
    this.site.ultra = this.obstacles;
    this.site.counters = barCounters(this.places);
    this.site.onShown = () => this.syncLights();
    this.syncLights();
  }

  /** otevírací doba: mimo ni mají stánky spuštěné okenice a zhasnuto, řetězy, strom a betlém svítí dál */
  setOpen(open: boolean): void {
    if (open === this.open) return;
    this.open = open;
    this.switchOpen?.(open);
    this.syncLights();
  }

  /** světla v mapě lamp platí, jen když je trh vidět; pulty svítí jen v otevírací době */
  private syncLights(): void {
    const lit = this.installed && this.site.shown() ? this.open ? 'open' : 'shut' : '';
    if (lit === this.lit) return;
    this.lit = lit;
    this.lamps.removeMapLights(LIGHTS_KEY);
    if (!lit) return;
    // světlo stánků a stromu na dlažbě a lidech jde stejnou mapou jako pouliční lampy
    this.lamps.addMapLights(LIGHTS_KEY, [
      ...(this.open ? this.stalls : []).map((s) => ({ y: s.y, light: { x: s.x + Math.sin(s.heading) * 1.9, z: s.z + Math.cos(s.heading) * 1.9, h: 2.1, power: 1, color: [1, 0.62, 0.3] as const, fan: null } })),
      ...[0, 1, 2, 3, 4, 5].map((i) => ({ y: this.site.tree.y, light: { x: this.site.tree.x + Math.sin(i * Math.PI / 3) * 4.6, z: this.site.tree.z + Math.cos(i * Math.PI / 3) * 4.6, h: 2.6, power: 0.34, color: [1, 0.7, 0.38] as const, fan: null } })),
      ...this.places.filter((p) => this.open || p.kind !== 'obcerstveni').flatMap((p) => squareLights(p).map(([x, z, h, power]) => ({ y: p.y, light: { x, z, h, power, color: [1, 0.64, 0.32] as const, fan: null } }))),
    ].map((l) => ({ ...l, first: true })));
  }

  /** jednou za snímek hry: lidé na trhu */
  update(dt: number): void { this.crowd?.update(dt, this.installed && this.site.shown()); }

  uninstall(): void {
    if (!this.installed) return;
    this.installed = false;
    this.site.parent.remove(this.root!);
    this.site.plain.visible = true;
    this.site.onShown = null;
    this.site.ultra = this.site.counters = null;
    this.crowd?.clear();
    this.syncLights();
  }
}
