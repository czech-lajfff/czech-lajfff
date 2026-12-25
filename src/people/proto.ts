// Testovací modul postav (C0 #61, C1a #62, C1b #63): simulace ~180 postav kolem hráče v běžící hře přes produkční
// vykreslovač `game.people`, kontrola pózy a světla GPU proti CPU póze a galerie archetypů a stavů pro snímky.
// Hra modul neimportuje; tests/dev/people-proto.mjs ho načte z dev serveru (`import('/src/people/proto.ts')`).
import * as THREE from 'three';
import { STATE, STATE_NAMES, advancePhase, seatHeight, type PersonState } from './rig';
import { ARCHETYPES, BODIES, CUT_NAMES, PIVOTS } from './archetypes';
import { buildFigure, posedFigure, type Level, type Lod } from './figure';
import { generatePerson, type DressWeather } from './generator';
import { PeopleRenderer, type PersonAppearance } from './PeopleRenderer';
import type { PeopleLodConfig } from './peopleSlots';
import { mulberry32 } from '../core/util';

export type Scenario = 'spread' | 'dense';

/** část `Game`, kterou modul potřebuje */
export interface ProtoGame {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  player: { pos: THREE.Vector3 };
  terrain: { heightAt(x: number, z: number): number };
  collision: { groundAt(x: number, z: number, maxY?: number): { y: number } };
  peds: { update(dt: number): void; setVisible(v: boolean): void };
  people: PeopleRenderer;
  time?: { today: { m: number } };
  city?: { weather: { temp: number; p: { rain: number; snow: number } } };
}

/** postava simulace (poloha a stav; vzhled z generátoru) */
export interface ProtoPerson {
  x: number; y: number; z: number;
  heading: number;
  phase: number;
  amp: number;
  state: PersonState;
  look: PersonAppearance;
  /** id ve vykreslovači (−1 = není přidaná) */
  id: number;
}

interface Walker { cx: number; cz: number; dx: number; dz: number; half: number; s: number; dir: number; speed: number; height: number }

/** počasí hry pro generátor oblečení */
export function gameWeather(game: ProtoGame): DressWeather {
  const w = game.city?.weather;
  return { temp: w?.temp ?? 15, rain: w?.p.rain ?? 0, snow: w?.p.snow ?? 0, month: game.time?.today.m };
}

/** rozložení stavů v davu: chůze, běh, stání, čekání (telefon), tleskání */
const MIX: [PersonState, number][] = [[STATE.WALK, 0.68], [STATE.RUN, 0.05], [STATE.STAND, 0.1], [STATE.WAIT, 0.1], [STATE.CLAP, 0.07]];

export class PeopleProto {
  readonly people: ProtoPerson[] = [];
  readonly renderer: PeopleRenderer;
  active = false;
  rec = false;
  readonly t = { sim: [] as number[], write: [] as number[], internal: [] as number[] };
  private walkers: Walker[] = [];
  private rnd: () => number;
  private origUpdate: (dt: number) => void;

  constructor(private game: ProtoGame, opts: { count?: number; scenario?: Scenario; seed?: number; weather?: DressWeather } = {}) {
    this.rnd = mulberry32(opts.seed ?? 61);
    this.renderer = game.people;
    this.spawnAll(opts.count ?? 180, opts.scenario ?? 'spread', opts.weather ?? gameWeather(game));
    game.peds.setVisible(false);
    // připojení do smyčky hry: po aktualizaci chodců (běží jen venku), LOD a data zapíše Game přes people.update
    this.origUpdate = game.peds.update.bind(game.peds);
    game.peds.update = (dt: number) => { this.origUpdate(dt); this.update(dt); };
  }

  private spawnAll(count: number, scenario: Scenario, weather: DressWeather): void {
    const r = this.rnd, pp = this.game.player.pos;
    const [rMin, rMax] = scenario === 'dense' ? [2, 70] : [3, 200];
    for (let i = 0; i < count; i++) {
      // rovnoměrně po ploše; ve 'spread' jako hra: za 120 m jen 40 % postav
      let d = 0;
      for (let k = 0; k < 20; k++) {
        d = Math.sqrt(rMin * rMin + r() * (rMax * rMax - rMin * rMin));
        if (scenario === 'dense' || d < 120 || r() < 0.4) break;
      }
      const a = r() * Math.PI * 2, h = r() * Math.PI * 2;
      const cx = pp.x + Math.cos(a) * d, cz = pp.z + Math.sin(a) * d;
      const look = generatePerson(1000 + i, weather), B = BODIES[look.body];
      let u = r(), state: PersonState = STATE.WALK;
      for (const [s, w] of MIX) { if (u < w) { state = s; break; } u -= w; }
      const slow = B.kind === 'adult' ? 1 : 0.8;
      const speed = state === STATE.WALK ? (1 + r() * 0.6) * slow : state === STATE.RUN ? (2.8 + r()) * slow : 0;
      const w: Walker = { cx, cz, dx: Math.sin(h), dz: Math.cos(h), half: 4 + r() * 10, s: (r() * 2 - 1) * 4, dir: r() < 0.5 ? 1 : -1, speed, height: look.height };
      const th = this.game.terrain.heightAt(cx, cz);
      const y = this.game.collision.groundAt(cx, cz, th + 0.5).y;
      this.walkers.push(w);
      this.people.push({ x: cx, y, z: cz, heading: 0, phase: r() * Math.PI * 2, amp: speed > 0 ? 1 : 0, state, look, id: -1 });
    }
    this.simulate(0);
  }

  /** pohyb tam a zpět po úsečce, fáze kroku podle ujeté dráhy */
  simulate(dt: number): void {
    for (let i = 0; i < this.people.length; i++) {
      const w = this.walkers[i], p = this.people[i];
      if (w.speed > 0) {
        const ds = w.speed * dt;
        w.s += w.dir * ds;
        if (w.s > w.half) { w.s = w.half; w.dir = -1; } else if (w.s < -w.half) { w.s = -w.half; w.dir = 1; }
        p.phase = advancePhase(p.phase, ds, w.height);
      }
      p.x = w.cx + w.dx * w.s; p.z = w.cz + w.dz * w.s;
      p.heading = Math.atan2(w.dx * w.dir, w.dz * w.dir);
    }
  }

  /** zápis poloh a fází do vykreslovače */
  write(): void {
    const r = this.renderer;
    for (const p of this.people) {
      r.setTransform(p.id, p.x, p.y, p.z, p.heading);
      if (p.amp > 0) r.setGait(p.id, p.phase, p.amp);
    }
  }

  update(dt: number): void {
    if (!this.active) return;
    const t0 = performance.now();
    this.simulate(dt);
    const t1 = performance.now();
    // práce three v onBeforeRender/onBeforeShadow předchozího snímku (people.update ji nuluje)
    const internal = this.renderer.internalMs;
    this.write();
    const t2 = performance.now();
    if (this.rec) { this.t.sim.push(t1 - t0); this.t.write.push(t2 - t1); this.t.internal.push(internal); }
  }

  /** ručně mimo smyčku hry: simulace, zápis a LOD/data vykreslovače */
  frame(dt = 0): void {
    this.update(dt);
    this.renderer.update(dt, this.game.camera);
  }

  /** přidá (true) nebo odebere (false) všechny postavy z vykreslovače hry */
  setActive(v: boolean): void {
    if (v === this.active) return;
    this.active = v;
    const r = this.renderer;
    for (const p of this.people) {
      if (v) { p.id = r.add(p.look, p.x, p.y, p.z, p.heading, p.state); r.setGait(p.id, p.phase, p.amp); } else { r.remove(p.id); p.id = -1; }
    }
    if (v) this.frame(0);
    else r.update(0, this.game.camera);
  }

  /** počet postav v LOD 0/1/2 */
  lodCounts(): number[] {
    const c = [0, 0, 0];
    for (const p of this.people) { const l = this.renderer.slots.lodOf(p.id); if (l < 3) c[l]++; }
    return c;
  }

  dispose(): void {
    this.setActive(false);
    this.game.peds.update = this.origUpdate;
    this.game.peds.setVisible(true);
  }
}

/**
 * Mikrobenchmark CPU (performance.now má v Chrome rozlišení 0,1 ms, proto se opakuje v cyklu): simulace, zápis
 * poloh, `PeopleRenderer.update` (LOD, vrhače stínu, data) a práce BatchedMesh uvnitř three (culling po instancích
 * a seznam draw pro hlavní a stínový průchod). Vrací ms na jeden snímek.
 */
export function bench(game: ProtoGame, proto: PeopleProto, iters = 400): { sim: number; write: number; update: number; internalMain: number; internalShadow: number } {
  const r = proto.renderer, cam = game.camera;
  cam.updateMatrixWorld();
  const time = (fn: () => void) => { fn(); const t0 = performance.now(); for (let i = 0; i < iters; i++) fn(); return (performance.now() - t0) / iters; };
  const sim = time(() => proto.simulate(1 / 60));
  const write = time(() => proto.write());
  const update = time(() => r.update(1 / 60, cam));
  let sun: THREE.DirectionalLight | null = null;
  game.scene.traverse((o) => { if ((o as THREE.DirectionalLight).isDirectionalLight && o.castShadow) sun = o as THREE.DirectionalLight; });
  const m = r.mesh;
  const internalMain = time(() => m.onBeforeRender(game.renderer, game.scene, cam, m.geometry, m.material as THREE.Material, null as unknown as THREE.Group));
  const sc = (sun as THREE.DirectionalLight | null)?.shadow.camera ?? cam;
  const internalShadow = time(() => m.onBeforeShadow(game.renderer, game.scene, cam, sc, m.geometry, r.depthMaterial, null as unknown as THREE.Group));
  return { sim, write, update, internalMain, internalShadow };
}

// ---------------------------------------------------------------------------------------------------------------
// Testovací scéna (kontrola pózy a světla, galerie): vlastní scéna se sluncem a stínem, render mimo smyčku hry.

function studio(size: number, sunDir = new THREE.Vector3(0.6, 1, 0.35)): { scene: THREE.Scene; sun: THREE.DirectionalLight; ground: THREE.Mesh; dispose(): void } {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.copy(sunDir).multiplyScalar(size);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 0.1, far: size * 4 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(size * 3, size * 3).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }));
  ground.receiveShadow = true;
  scene.add(ground);
  return { scene, sun, ground, dispose: () => { ground.geometry.dispose(); (ground.material as THREE.Material).dispose(); } };
}

/** konfigurace LOD, která vynutí úroveň `lod` pro všechny postavy (testovací scény; stín vrhají všechny) */
function forcedLod(lod: Lod): Partial<PeopleLodConfig> {
  const t = lod === 0 ? [1e6, 2e6] : lod === 1 ? [0, 1e6] : [0, 0];
  return { lodDist: t, hyst: 0, maxLod0: 1e6, shadowDist: 1e6, maxShadow: 1e6, shadowDetailDist: 1e6, maxDist: 1e7 };
}

/** postava testovací scény */
interface StudioPerson { x: number; z: number; heading: number; phase: number; amp: number; state: PersonState; look: PersonAppearance }

/** vykreslovač s postavami testovací scény (vynucená úroveň LOD, dt = 0: fáze se neposouvá) */
function studioRenderer(people: StudioPerson[], lod: Lod, camera: THREE.Camera): PeopleRenderer {
  const r = new PeopleRenderer({ capacity: people.length + 4, name: 'people-studio', lod: forcedLod(lod) });
  for (const p of people) {
    const id = r.add(p.look, p.x, 0, p.z, p.heading, p.state);
    r.setGait(id, p.phase, p.amp);
  }
  r.update(0, camera);
  return r;
}

/** CPU kopie postavy v póze (statická geometrie pro běžný Mesh); `restNormals` = normály klidové pózy (kontrola) */
export function cpuPosedFigure(p: StudioPerson, level: Level, opts: { palette?: boolean; restNormals?: boolean } = {}): THREE.BufferGeometry {
  const s = p.look.scale;
  const m = new THREE.Matrix4().makeRotationY(p.heading).scale(new THREE.Vector3(s, s, s)).setPosition(p.x, 0, p.z);
  const g = posedFigure(p.look.arch, level, { state: p.state, phase: p.phase, amp: p.amp }, { matrix: m, palette: opts.palette ? p.look.palette : undefined });
  if (opts.restNormals) {
    const rest = buildFigure(p.look.arch, level);
    rest.applyMatrix4(m);
    g.setAttribute('normal', rest.attributes.normal);
  }
  return g;
}

const PAL = [0xe0ac86, 0x3a2a1c, 0x2f6fb0, 0x22283a, 0x1a1a1a, 0xb02a2a, 0x2f6fb0, 0x22283a, 0x241c17, 0x5a5348, 0, 0x0c0c0c];

/** dvojice postav pro kontrolu (stejná dávka, opačná fáze, různé archetypy a měřítka) */
export function posePair(archs: [number, number] = [0, 13], state: PersonState = STATE.WALK, heading = Math.PI / 2): StudioPerson[] {
  const mk = (arch: number, x: number, phase: number, scale: number): StudioPerson => ({
    x, z: 0, heading, phase, amp: 1, state, look: { arch, scale, palette: PAL },
  });
  return [mk(archs[0], -0.9, 0.9, 1.04), mk(archs[1], 0.9, 0.9 + Math.PI, 0.97)];
}

/** IoU GPU pózy proti CPU póze; `control*` = proti CPU póze posunuté o čtvrt kroku (citlivost měřítka) */
export interface PoseCheck { silhouetteIoU: number; shadowIoU: number; pixels: number; shadowPixels: number; controlSilhouetteIoU: number; controlShadowIoU: number }

function readMask(renderer: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget, scene: THREE.Scene, cam: THREE.Camera, buf: Uint8Array, fn: (i: number) => boolean): Uint8Array {
  const W = rt.width;
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear();
  renderer.render(scene, cam);
  renderer.readRenderTargetPixels(rt, 0, 0, W, W, buf);
  const m = new Uint8Array(W * W);
  for (let i = 0; i < W * W; i++) m[i] = fn(i) ? 1 : 0;
  return m;
}
const iou = (a: Uint8Array, b: Uint8Array) => { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { i += a[k] & b[k]; u += a[k] | b[k]; } return { iou: u ? i / u : 0, u }; };
const group = (ms: THREE.Object3D[]) => { const g = new THREE.Group(); g.add(...ms); return g; };

/**
 * Vykreslí GPU dvojici a CPU kopii do render targetu (bokem a shora se stínem) a porovná masky (IoU).
 * `show` = nechá poslední pohled (perspektiva, GPU vpředu, CPU vzadu) na plátně pro snímek.
 */
export function poseCheck(renderer: THREE.WebGLRenderer, opts: { lod?: Lod; archs?: [number, number]; state?: PersonState; show?: boolean } = {}): PoseCheck {
  const lod = opts.lod ?? 0, state = opts.state ?? STATE.WALK;
  const people = posePair(opts.archs, state);
  const side = new THREE.OrthographicCamera(-2.2, 2.2, 2.2, -0.2, 0.1, 20); side.position.set(0, 1, 8); side.lookAt(0, 1, 0);
  const top = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.1, 20); top.position.set(0, 10, 0); top.up.set(0, 0, -1); top.lookAt(0, 0, 0);
  const gpu = studioRenderer(people, lod, side);
  const st = studio(4), scene = st.scene, ground = st.ground;
  const cpuMat = new THREE.MeshStandardMaterial({ color: 0xb0b0b0, roughness: 0.85 });
  const shift = (ps: StudioPerson[]) => ps.map((p) => ({ ...p, phase: p.phase + Math.PI / 2 }));
  const cpuOf = (ps: StudioPerson[], level: Level) => ps.map((p) => { const m = new THREE.Mesh(cpuPosedFigure(p, level), cpuMat); m.castShadow = true; return m; });
  // stín vrhá geometrie LOD1 (nejbližší postavy), CPU kopie pro stín proto také v LOD1
  const cpu = cpuOf(people, lod), ctrl = cpuOf(shift(people), lod), cpuS = cpuOf(people, 1), ctrlS = cpuOf(shift(people), 1);
  const cpuGroup = group(cpu), ctrlGroup = group(ctrl), cpuSGroup = group(cpuS), ctrlSGroup = group(ctrlS), gpuGroup = group([gpu.mesh]);
  const W = 256, rt = new THREE.WebGLRenderTarget(W, W);
  const buf = new Uint8Array(W * W * 4);
  const prevRT = renderer.getRenderTarget(), prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  const read = (c: THREE.Camera, fn: (i: number) => boolean) => readMask(renderer, rt, scene, c, buf, fn);
  const figure = (i: number) => buf[i * 4 + 3] > 0;
  const shade = (i: number) => buf[i * 4] < 120;
  try {
    // silueta bokem (bez země)
    ground.visible = false;
    scene.add(gpuGroup); const sg = read(side, figure); scene.remove(gpuGroup);
    scene.add(cpuGroup); const sc = read(side, figure); scene.remove(cpuGroup);
    scene.add(ctrlGroup); const sx = read(side, figure); scene.remove(ctrlGroup);
    ground.visible = true;
    // stín shora: postavy nekreslí barvu ani hloubku, jen vrhají stín
    const hide = (mats: THREE.Material[], v: boolean) => { for (const m of mats) { m.colorWrite = v; m.depthWrite = v; } };
    hide([gpu.material, cpuMat], false);
    scene.add(gpuGroup); const hg = read(top, shade); scene.remove(gpuGroup);
    scene.add(cpuSGroup); const hc = read(top, shade); scene.remove(cpuSGroup);
    scene.add(ctrlSGroup); const hx = read(top, shade); scene.remove(ctrlSGroup);
    hide([gpu.material, cpuMat], true);
    const s = iou(sg, sc), h = iou(hg, hc);
    if (opts.show) {
      const cam = new THREE.PerspectiveCamera(30, renderer.domElement.width / renderer.domElement.height, 0.1, 100);
      renderer.setRenderTarget(null);
      renderer.setClearColor(0x9fb4c8, 1);
      cam.position.set(3.2, 2.0, 5.5); cam.lookAt(0, 0.9, 0);
      scene.add(gpuGroup);
      cpuGroup.position.set(0, 0, -3); scene.add(cpuGroup);
      renderer.render(scene, cam);
      scene.remove(gpuGroup, cpuGroup);
    }
    return { silhouetteIoU: s.iou, shadowIoU: h.iou, pixels: s.u, shadowPixels: h.u, controlSilhouetteIoU: iou(sg, sx).iou, controlShadowIoU: iou(hg, hx).iou };
  } finally {
    renderer.setRenderTarget(prevRT); renderer.setClearColor(prevClear, prevAlpha);
    rt.dispose(); st.dispose(); cpuMat.dispose();
    for (const m of [...cpu, ...ctrl, ...cpuS, ...ctrlS]) m.geometry.dispose();
    gpu.dispose();
  }
}

/** rozdíl osvětlení GPU proti CPU (0–255 na kanál, jen pixely postav) */
export interface LightCheck { meanDiff: number; over12: number; pixels: number; controlMeanDiff: number; controlOver12: number }

/**
 * Kontrola světla: GPU dvojice (paleta, normály otočené ve shaderu) proti CPU kopii s barvami vrcholů a normálami
 * z CPU pózy, pohled zepředu šikmo, slunce zepředu. Kontrola: CPU kopie s normálami klidové pózy (bez otočení),
 * ukazuje, že měřítko chybu normál pozná. `show` nechá na plátně GPU vlevo a CPU vpravo.
 */
export function lightCheck(renderer: THREE.WebGLRenderer, opts: { lod?: Lod; archs?: [number, number]; state?: PersonState; show?: boolean } = {}): LightCheck {
  const lod = opts.lod ?? 0, state = opts.state ?? STATE.CLAP;
  const people = posePair(opts.archs, state, 0.5).map((p, i) => ({ ...p, look: { ...p.look, palette: generatePerson(7 + i * 5, { temp: 14 }).palette }, phase: state === STATE.CLAP ? 0.6 : p.phase }));
  const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  cam.position.set(1.2, 1.5, 5); cam.lookAt(0, 0.85, 0);
  const gpu = studioRenderer(people, lod, cam);
  const st = studio(4, new THREE.Vector3(0.5, 0.9, 1)), scene = st.scene;
  st.ground.visible = false;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const cpu = group(people.map((p) => new THREE.Mesh(cpuPosedFigure(p, lod, { palette: true }), mat)));
  const ctrl = group(people.map((p) => new THREE.Mesh(cpuPosedFigure(p, lod, { palette: true, restNormals: true }), mat)));
  const gpuGroup = group([gpu.mesh]);
  const W = 384, rt = new THREE.WebGLRenderTarget(W, W);
  const prevRT = renderer.getRenderTarget(), prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  const shot = (o: THREE.Object3D) => {
    const buf = new Uint8Array(W * W * 4);
    scene.add(o); readMask(renderer, rt, scene, cam, buf, () => false); scene.remove(o);
    return buf;
  };
  const diff = (a: Uint8Array, b: Uint8Array) => {
    let sum = 0, over = 0, n = 0;
    for (let i = 0; i < W * W; i++) {
      if (!a[i * 4 + 3] || !b[i * 4 + 3]) continue;
      const d = (Math.abs(a[i * 4] - b[i * 4]) + Math.abs(a[i * 4 + 1] - b[i * 4 + 1]) + Math.abs(a[i * 4 + 2] - b[i * 4 + 2])) / 3;
      sum += d; n++; if (d > 12) over++;
    }
    return { mean: n ? sum / n : 0, over: n ? over / n : 0, n };
  };
  try {
    const g = shot(gpuGroup), c = shot(cpu), x = shot(ctrl);
    const d = diff(g, c), dx = diff(x, c);
    if (opts.show) {
      renderer.setRenderTarget(null);
      renderer.setClearColor(0x9fb4c8, 1);
      // pravoúhlý pohled: obě dvojice ze stejného úhlu
      const asp = renderer.domElement.width / renderer.domElement.height, hh = 1.9;
      const view = new THREE.OrthographicCamera(-hh * asp, hh * asp, hh, -hh, 0.1, 100);
      view.position.set(0, 0.95 + 0.25 * 9, 9); view.lookAt(0, 0.95, 0);
      gpuGroup.position.set(-2.1, 0, 0); cpu.position.set(2.1, 0, 0);
      scene.add(gpuGroup, cpu);
      renderer.render(scene, view);
      scene.remove(gpuGroup, cpu);
    }
    return { meanDiff: d.mean, over12: d.over, pixels: d.n, controlMeanDiff: dx.mean, controlOver12: dx.over };
  } finally {
    renderer.setRenderTarget(prevRT); renderer.setClearColor(prevClear, prevAlpha);
    rt.dispose(); st.dispose(); mat.dispose();
    for (const m of [...cpu.children, ...ctrl.children] as THREE.Mesh[]) m.geometry.dispose();
    gpu.dispose();
  }
}

export interface GalleryOpts {
  /** úroveň: 0–2 kreslí GPU (PeopleRenderer), 3 = statická úroveň z CPU pózy s barvami vrcholů */
  level: Level;
  /** archetypy (výchozí všechny); s `weather` se místo nich generují postavy */
  archs?: number[];
  /** počasí: postavy z generátoru (seed 1…count) */
  weather?: DressWeather;
  count?: number;
  /** sloupců v mřížce */
  cols?: number;
  /** 0 = stání, 1 = chůze (fáze se mezi postavami posouvá) */
  amp?: number;
  /** stavy po sloupcích (místo mřížky archetypů: sloupec = stav, řádek = archetyp z `archs`); sedícím se přidá lavička */
  states?: PersonState[];
  /** vzdálenost kamery v násobcích šířky mřížky (LOD se v galerii volí ručně, ne podle vzdálenosti) */
  zoom?: number;
  /** natočení postav */
  heading?: number;
}

/**
 * Galerie postav na plátně (smyčka hry musí stát): mřížka archetypů na zvolené úrovni, postavy z generátoru pro dané
 * počasí, nebo stavy po sloupcích. Vrací popisky ve stejném pořadí (pro titulek snímku).
 */
export function gallery(renderer: THREE.WebGLRenderer, opts: GalleryOpts): string[] {
  const level = opts.level, amp = opts.amp ?? 1;
  const looks = opts.weather
    ? Array.from({ length: opts.count ?? 24 }, (_, i) => generatePerson(i + 1, opts.weather!))
    : (opts.archs ?? ARCHETYPES.map((_, i) => i)).map((arch, i) => ({ arch, scale: 1, palette: generatePerson(arch * 7 + 3 + i, { temp: 12 }).palette, outfit: null }));
  const states = opts.states;
  const cols = states ? states.length : opts.cols ?? Math.min(10, looks.length);
  const cells = states ? looks.flatMap((l) => states.map((s) => ({ l, s }))) : looks.map((l) => ({ l, s: (amp > 0 ? STATE.WALK : STATE.STAND) as PersonState }));
  const rows = Math.ceil(cells.length / cols);
  const dx = states ? 1.15 : 0.85, dz = states ? 2.6 : 1.6;
  const w = (cols - 1) * dx, d = (rows - 1) * dz;
  const heading = opts.heading ?? 0.35;
  const people: StudioPerson[] = cells.map(({ l, s }, i) => ({
    x: (i % cols) * dx - w / 2, z: Math.floor(i / cols) * dz - d / 2, heading,
    phase: s === STATE.CLAP ? 0.5 + (i % cols) * 0.7 : i * 0.9, amp: s === STATE.STAND ? 0 : amp, state: s, look: l,
  }));
  const st = studio(Math.max(w, d) * 0.7 + 2);
  const meshes: THREE.Mesh[] = [];
  let gpu: PeopleRenderer | null = null;
  const cam = new THREE.PerspectiveCamera(30, renderer.domElement.width / renderer.domElement.height, 0.1, 400);
  const zoom = opts.zoom ?? 1;
  const span = Math.max(w * 0.62, d * 1.1, 1.6) * zoom;
  const aim = 0.75 + Math.max(0, 1 - zoom) * 0.7;
  cam.position.set(0, aim + 0.65 + span * 0.55, d / 2 + span * 2.1); cam.lookAt(0, aim, 0);
  // lavičky pod sedícími (spodek stehen na sedáku)
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.9 });
  for (const p of people) {
    if (p.state !== STATE.SIT) continue;
    const body = ARCHETYPES[p.look.arch].body, hgt = seatHeight(PIVOTS, body, p.look.scale);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.62, hgt, 0.42).translate(0, hgt / 2, -0.02), benchMat);
    b.position.set(p.x, 0, p.z); b.rotation.y = p.heading; b.castShadow = b.receiveShadow = true;
    meshes.push(b); st.scene.add(b);
  }
  if (level === 3) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    for (const p of people) {
      const m = new THREE.Mesh(cpuPosedFigure(p, 3, { palette: true }), mat);
      m.castShadow = true; meshes.push(m); st.scene.add(m);
    }
  } else {
    gpu = studioRenderer(people, level as Lod, cam);
    st.scene.add(gpu.mesh);
  }
  const prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  renderer.setRenderTarget(null);
  renderer.setClearColor(0xb4c4d4, 1);
  renderer.render(st.scene, cam);
  renderer.setClearColor(prevClear, prevAlpha);
  for (const m of meshes) { m.geometry.dispose(); if (m.material !== benchMat) (m.material as THREE.Material).dispose(); }
  benchMat.dispose();
  gpu?.dispose(); st.dispose();
  return cells.map(({ l, s }) => {
    const a = ARCHETYPES[l.arch];
    const o = (l as { outfit: { top: string; bottom: string; winter: boolean } | null }).outfit;
    const base = o ? `${BODIES[a.body].id}: ${o.top}, ${o.bottom}${o.winter ? ', čepice a šála' : ''}` : `${BODIES[a.body].id}/${CUT_NAMES[a.cut]}`;
    return states ? `${STATE_NAMES[s]} ${base}` : base;
  });
}
