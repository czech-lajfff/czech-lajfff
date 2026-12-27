// Podrobné památky Ultra ve hře: v dosahu je postaví worker, shadery se přeloží předem a teprve pak vystřídají běžný
// model. Dál od kamery se obě podoby prolnou maskou jako LOD památek, takže obrys nikde nepřeskočí. Prolnutí běží v čase:
// po překročení hranice vždy doběhne, takže rastr nezůstane stát, ani když se kamera zastaví uprostřed pásma.
import * as THREE from 'three';
import { retryDelay } from '../../tileRetry';
import { LOD_DIST, lodLevel } from '../../viewLod';
import type { LandmarkRuntime, PlacedLandmark } from '../../Landmarks';
import { ultraTextureSize } from '../../../render/ultraTextureSize';
import type { GroundGrid, LandmarkReply, LandmarkRequest } from './landmarkWorker';
import { MODELS } from './models';
import { releaseGeometryAfterUpload } from '../../../render/releaseBatch';
import { unpack, type PackedModel } from './mason';
import { cullRuns, Hands } from './runs';
import { windowLight } from './windowLight';
import { stoneMaterial, stoneTextures, stoneUniforms, type StoneMaterial, type StoneTextures } from './stone';

/** podrobný model po tuto vzdálenost od obalové koule (m), drobná výzdoba, stíny hmoty a výzdoby; stavba s předstihem */
const NEAR = 700, BAND = 80, FINE = 260, FINE_BAND = 40, SHADOW = 420, FINE_SHADOW = 70, BUILD = 950, DROP = 1700;
const FADE_S = 0.4;
const KEYS = Object.keys(MODELS);
const nearOf = (key: string): number => MODELS[key].near ?? NEAR, fineOf = (key: string): number => MODELS[key].fine ?? FINE;
/** kde drobná výzdoba úplně zmizí (za `fine` se rozplývá); u dlouhé památky platí i podél její osy */
export const fineReach = (key: string): number => { const f = fineOf(key); return f + Math.min(FINE_BAND, f * 0.3); };

/** zapnout, nebo nechat zapnuté? Vrací se o `gap` dál, než kde se zapíná, aby podoby na hranici nepřeskakovaly. */
export const holds = (on: boolean, d: number, middle: number, gap: number): boolean => d < middle + (on ? gap / 2 : -gap / 2);
/** maska 0 (plné krytí) až 16 (nic) se posune k cíli; celá cesta trvá FADE_S */
export const fadeTo = (mask: number, shown: boolean, dt: number): number => (shown ? Math.max(0, mask - dt / FADE_S * 16) : Math.min(16, mask + dt / FADE_S * 16));
/** vzdálenost bodu od kvádru w × d s patou v počátku a výškou `top`, v rámci památky */
export const outlineDistance = (p: THREE.Vector3, w: number, d: number, top: number): number => Math.hypot(Math.max(0, Math.abs(p.x) - w / 2), Math.max(0, p.y - top, -p.y), Math.max(0, Math.abs(p.z) - d / 2));
const _at = new THREE.Vector3(), _inv = new THREE.Matrix4();

export interface FieldContext {
  landmarks: LandmarkRuntime;
  /** přeloží shadery předem, aby výměna za hry neškubla */
  prepare: (o: THREE.Object3D) => Promise<unknown>;
  view: () => { camera: THREE.Vector3; hours: number; day: { y: number; m: number; d: number; wd: number }; wet: number; ice: number };
}
interface Live {
  key: string; at: PlacedLandmark; group: THREE.Group | null; ready: boolean; busy: boolean; mask: number; trim: number; near: boolean; close: boolean; fails: number; retryAt: number;
  base: StoneMaterial | null; fine: StoneMaterial | null; far: StoneMaterial | null; farMesh: THREE.Mesh | null; baseMesh: THREE.Mesh | null; fineMesh: THREE.Mesh | null;
  parts: { name: string; mesh: THREE.Mesh; rest: THREE.Matrix4 }[]; hands: Hands | null; triangles: number;
}

export class LandmarkField {
  readonly root = new THREE.Group();
  private readonly live = new Map<string, Live>();
  private readonly calls = new Map<number, { ok: (r: LandmarkReply) => void; fail: (e: Error) => void }>();
  private next = 1;
  private on = false;
  private textures!: StoneTextures;
  private readonly assets = new URL(import.meta.env.BASE_URL, document.baseURI).href;

  private constructor(private readonly ctx: FieldContext, private readonly worker: Worker) {
    this.root.name = 'ultra-landmarks';
    worker.onmessage = (e: MessageEvent<LandmarkReply>) => {
      const c = this.calls.get(e.data.id);
      this.calls.delete(e.data.id);
      if ('error' in e.data) c?.fail(new Error(e.data.error)); else c?.ok(e.data);
    };
    worker.onerror = (e) => { e.preventDefault(); const waiting = [...this.calls.values()]; this.calls.clear(); for (const c of waiting) c.fail(new Error(e.message || 'worker památek')); };
  }

  static async load(ctx: FieldContext): Promise<LandmarkField> {
    const worker = new Worker(new URL('./landmarkWorker.ts', import.meta.url), { type: 'module' }), field = new LandmarkField(ctx, worker);
    try {
      const r = await field.ask({ id: 0, root: field.assets, textures: ultraTextureSize() });
      if ('layers' in r) field.textures = stoneTextures(r.layers);
      return field;
    } catch (error) { worker.terminate(); throw error; }
  }

  private ask(r: LandmarkRequest): Promise<LandmarkReply> {
    const id = this.next++;
    return new Promise((ok, fail) => { this.calls.set(id, { ok, fail }); this.worker.postMessage({ ...r, id }); });
  }

  install(): void { this.ctx.landmarks.setRockStone?.(this.textures); this.on = true; this.ctx.landmarks.batches.fullDetail = true; this.ctx.landmarks.group.add(this.root); }
  uninstall(): void {
    this.ctx.landmarks.setRockStone?.();
    this.on = false;
    this.ctx.landmarks.batches.fullDetail = false;
    this.root.removeFromParent();
    for (const l of this.live.values()) { if (l.ready) this.plain(l); l.mask = 16; l.near = false; }
  }

  /** památky v dosahu, které ještě nestojí (snímky a testy); těsně pod hranicí se kreslí běžný model, na ten se nečeká */
  get waiting(): string[] {
    if (!this.on) return [];
    const cam = this.ctx.view().camera;
    return Object.keys(MODELS).filter((key) => {
      const at = this.ctx.landmarks.placed.get(key);
      if (!at || at.entry.hidden) return false;
      const l = this.live.get(key);
      return holds(l?.near ?? false, this.distance(key, at, cam), nearOf(key) - BAND / 2, BAND / 4) && (l?.mask ?? 16) > 0;
    });
  }
  /** nějaká památka se právě prolíná (oběma směry); `update` běží každý snímek, jinak by se prolnutí táhlo sekundy */
  get fading(): boolean {
    if (this.on) for (const l of this.live.values()) if (l.ready && l.mask > 0 && l.mask < 16) return true;
    return false;
  }
  get pending(): boolean { return this.waiting.length > 0; }
  /** postavené památky a jejich trojúhelníky (ladění, testy) */
  get stats(): Record<string, number> { return Object.fromEntries([...this.live.values()].filter((l) => l.ready).map((l) => [l.key, l.triangles])); }

  /** od obalové koule, u modelů s `outline` od skutečného obrysu */
  private distance(key: string, at: PlacedLandmark, cam: THREE.Vector3): number {
    const e = at.entry;
    if (!MODELS[key].outline) return Math.max(0, cam.distanceTo(e.center) - e.radius);
    _inv.copy(e.matrix).invert();
    const top = 2 * _at.copy(e.center).applyMatrix4(_inv).y;
    return outlineDistance(_at.copy(cam).applyMatrix4(_inv), at.site.w, at.site.d, top);
  }

  private async build(l: Live): Promise<void> {
    l.busy = true;
    try {
      const { site, under, ground } = l.at, step = 1, m = 10;
      const g: GroundGrid = { x: -site.w / 2 - m, z: -site.d / 2 - m, nx: Math.ceil(site.w + 2 * m) + 1, nz: Math.ceil(site.d + 2 * m) + 1, step, h: new Float32Array(0) };
      g.h = new Float32Array(g.nx * g.nz);
      for (let j = 0; j < g.nz; j++) for (let i = 0; i < g.nx; i++) g.h[j * g.nx + i] = ground(g.x + i * step, g.z + j * step);
      const r = await this.ask({ id: 0, root: this.assets, key: l.key, under, ground: g, data: l.at.data });
      if (!('model' in r) || this.live.get(l.key) !== l) return;
      this.assemble(l, r.model);
      await this.ctx.prepare(l.group!).catch(() => {});
      l.ready = true; l.fails = 0;
    } catch (error) {
      l.fails++; l.retryAt = performance.now() + retryDelay(l.fails);
      console.warn(`Ultra: památku ${l.key} se nepodařilo postavit, zkusím to znovu.`, error);
    } finally { l.busy = false; }
  }

  private assemble(l: Live, model: PackedModel): void {
    const group = l.group = new THREE.Group(), mat = (l.base = stoneMaterial(this.textures, l.at.origin - (MODELS[l.key].floodDrop ?? 0), MODELS[l.key].flood, MODELS[l.key].farFlood));
    group.name = `ultra:${l.key}`;
    group.visible = false;
    l.at.entry.matrix.decompose(group.position, group.quaternion, group.scale);
    const mesh = (p: NonNullable<PackedModel['base']>, m: StoneMaterial) => { const o = new THREE.Mesh(unpack(p), m.material); o.receiveShadow = true; group.add(o); return o; };
    if (model.base) l.baseMesh = mesh(model.base, mat);
    if (model.fine) l.fineMesh = mesh(model.fine, (l.fine = stoneMaterial(this.textures, l.at.origin - (MODELS[l.key].floodDrop ?? 0), MODELS[l.key].flood, MODELS[l.key].farFlood)));
    if (model.far) l.farMesh = mesh(model.far, (l.far = stoneMaterial(this.textures, l.at.origin - (MODELS[l.key].floodDrop ?? 0), MODELS[l.key].flood, MODELS[l.key].farFlood)));
    if (model.runs?.base) cullRuns(l.baseMesh!, model.runs.base);
    if (model.runs?.fine) cullRuns(l.fineMesh!, model.runs.fine, fineReach(l.key));
    const clock = model.parts.filter((p) => /^(hour(?!glass)|minute)/.test(p.name) && !l.at.entry.parts.has(p.name));
    if (clock.length) l.hands = new Hands(clock.map((p) => ({ ...p, matrix: new THREE.Matrix4().fromArray(p.matrix) })), (p) => mesh(p, mat));
    for (const p of model.parts) {
      if (clock.includes(p)) continue;
      const o = mesh(p.geometry, mat);
      o.matrixAutoUpdate = false;
      o.matrix.fromArray(p.matrix);
      l.parts.push({ name: p.name, mesh: o, rest: o.matrix.clone() });
    }
    // ručičky hodin se přepisují, ty v paměti zůstanou
    for (const m of [l.baseMesh, l.fineMesh, l.farMesh, ...l.parts.map((p) => p.mesh)]) if (m) releaseGeometryAfterUpload(m.geometry, group.name);
    l.triangles = model.triangles;
    this.root.add(group);
  }

  /** vrátí běžný model */
  private plain(l: Live): void {
    const b = this.ctx.landmarks.batches, e = l.at.entry;
    if (l.group) l.group.visible = false;
    if (l.at.swap) { e.handoff = false; l.at.swap(false); return; }
    b.setCulled(e, false);
    if (e.handoff) { e.handoff = false; b.setLevel(e, e.level, 0); }
  }

  private drop(l: Live): void {
    this.plain(l);
    this.live.delete(l.key);
    l.group?.removeFromParent();
    for (const m of [l.baseMesh, l.fineMesh, l.farMesh, l.hands?.mesh, ...l.parts.map((p) => p.mesh)]) m?.geometry.dispose();
    l.base?.material.dispose(); l.fine?.material.dispose(); l.far?.material.dispose();
  }

  update(dt: number): void {
    if (!this.on) return;
    const { camera, hours, day, wet, ice } = this.ctx.view(), { landmarks } = this.ctx, b = landmarks.batches;
    stoneUniforms.uStoneWet.value = wet;
    stoneUniforms.uStoneIce.value = ice;
    let building = [...this.live.values()].some((l) => l.busy), nearest: { key: string; at: PlacedLandmark; d: number } | null = null;
    for (const key of KEYS) {
      const at = landmarks.placed.get(key);
      if (!at) continue;
      const d = this.distance(key, at, camera), l = this.live.get(key);
      if (!l?.ready) {
        const wait = l && (l.busy || l.fails > 0 && performance.now() < l.retryAt);
        if (d < nearOf(key) + BUILD - NEAR && !wait && (!nearest || d < nearest.d)) nearest = { key, at, d };
        continue;
      }
      if (d > nearOf(key) + DROP - NEAR) { this.drop(l); continue; }
      const e = at.entry, off = landmarks.forceLod !== null || e.hidden, shown = l.group!.visible, was = l.near;
      l.near = !off && holds(was, d, nearOf(key) - BAND / 2, BAND / 4);
      // běžný model se nejdřív sám prolne se svým zástupcem
      if (off || (!shown && (!l.near || e.handoff))) { if (shown) this.plain(l); l.mask = 16; l.near = false; continue; }
      l.mask = fadeTo(l.mask, l.near, dt);
      if (l.mask === 16) { if (shown) this.plain(l); continue; }
      e.handoff = true;
      const k = Math.round(l.mask);
      if (at.swap) at.swap(k === 0);
      else { b.setCulled(e, k === 0); if (k > 0) b.setLevel(e, lodLevel(d, LOD_DIST.landmarks, 1), -k); }
      l.group!.visible = true;
      l.base!.door.value = k;
      l.base!.lit.value = windowLight(key, day, hours);
      if (l.fine) l.fine.lit.value = l.base!.lit.value;
      if (l.far) l.far.lit.value = l.base!.lit.value;
      if (l.baseMesh) l.baseMesh.castShadow = d < SHADOW;
      if (l.fineMesh) {
        const reach = fineOf(key), band = fineReach(key) - reach;
        l.close = holds(l.close, d, reach - band / 2, band / 4);
        // výzdoba se s novým modelem objeví rovnou, dál se prolíná sama
        l.trim = shown ? fadeTo(l.trim, l.close, dt) : l.close ? 0 : 16;
        const out = Math.round(l.trim), f = Math.max(k, out);
        l.fine!.door.value = f;
        l.fineMesh.visible = f < 16;
        const shade = !MODELS[key].plainShadow;
        l.fineMesh.castShadow = shade && d < FINE_SHADOW;
        // hrubá náhrada výzdoby je doplněk téže masky
        if (l.farMesh) { l.farMesh.visible = out > 0; l.far!.door.value = k > 0 ? k : out === 16 ? 0 : -out; l.farMesh.castShadow = shade && d < SHADOW && d >= FINE_SHADOW; }
      }
      if (l.hands) { l.hands.mesh.visible = d < FINE; if (d < FINE) l.hands.set(hours); }
      for (const p of l.parts) {
        const pose = e.parts.get(p.name)?.local;
        if (pose) p.mesh.matrix.multiplyMatrices(p.rest, pose);
        p.mesh.matrixWorldNeedsUpdate = true;
        // karusel apoštolů je v klidu za zavřenými okénky
        p.mesh.visible = d < FINE && !(p.name.startsWith('carousel') && landmarks.orlojT < 0) && !(p.name === 'water' && !fountainSeason(day.m));
        p.mesh.castShadow = false;
      }
    }
    if (nearest && !building) {
      let l = this.live.get(nearest.key);
      if (!l) this.live.set(nearest.key, (l = { key: nearest.key, at: nearest.at, group: null, ready: false, busy: false, mask: 16, trim: 16, near: false, close: false, fails: 0, retryAt: 0, base: null, fine: null, far: null, farMesh: null, baseMesh: null, fineMesh: null, parts: [], hands: null, triangles: 0 }));
      building = true;
      void this.build(l);
    }
  }
}
/** kašny tečou od dubna do října (odhad podle zahrádek a zpráv o pražských kašnách), v zimě jsou vypuštěné; měsíc 1–12 */
export const fountainSeason = (month: number): boolean => month >= 4 && month <= 10;
