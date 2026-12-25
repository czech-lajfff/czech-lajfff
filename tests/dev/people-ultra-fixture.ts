// Kontrolní scéna postav: pevné světlo a kamery, skutečný Avatar. Snímky dělá tests/dev/people-ultra-shots.mjs.
import * as THREE from 'three';
import 'three/examples/jsm/loaders/GLTFLoader.js'; // Vite ho připraví předem, jinak stránku uprostřed snímku obnoví
import { installCityLighting } from '../../src/core/cityLighting';
import { type Duty, Avatar } from '../../src/player/Avatar';
import { avatarOpts } from '../../src/player/Player';
import { wearCareerUniform } from '../../src/player/careerUniforms';
import { DEFAULT_LOOK, sanitizeLook, type CareerUniform, type PlayerLook } from '../../src/player/playerLook';
import { guardLook } from '../../src/activities/castleGuard';
import { PedRender, type PedPose } from '../../src/city/PedRender';
import type { Carried } from '../../src/city/seasonalCarry';
import { pedUmbrella } from '../../src/city/pedLogic';
import { CROSIER_DOWN, crosierGeometry } from '../../src/city/crosier';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { STATE, STATE_NAMES, seatHeight, type PersonState } from '../../src/people/rig';
import { ARCHETYPES, BODIES, PIVOTS, handHoldOffset } from '../../src/people/archetypes';
import { distinguishNeighbours, generatePerson, type CrowdOrigin, type DressWeather, type PersonLook } from '../../src/people/generator';
import type { Occasion } from '../../src/people/wear';
import type { CastleUniform } from '../../src/people/ultra/ultraGearLook';
import type { AvatarState, SportPose, WorkPose } from '../../src/player/Avatar';
import { bodyDims } from '../../src/player/avatarRig';
import { loadUltraBody } from '../../src/people/ultra/ultraAssets';
import { collarMesh } from '../../src/people/ultra/ultraCollar';
import { UltraFigure, type FaceShape } from '../../src/people/ultra/UltraFigure';
import { fadeMaterial, type FirstPersonCut } from '../../src/people/ultra/ultraMaterials';
import { biteAt, type RiderHabit } from '../../src/people/ultra/ultraRiders';
import type { SitStyle } from '../../src/people/ultra/ultraPedPose';
import type { CounterSpot } from '../../src/people/ultra/ultraCounter';
import { seatedY } from '../../src/people/PlacePeople';
import { PLAIN_FACE } from '../../src/people/features';
import { leverHands } from '../../src/player/crewPose';
import { BONE, type ClimbPoseTargets, type WheelRim } from '../../src/player/avatarPose';

installCityLighting();
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
const hemi = new THREE.HemisphereLight('#bcd6ff', '#5b5246', 0.9);
const sun = new THREE.DirectionalLight('#fff3dc', 2.2);
// protisvětlo jako v náhledu editoru postavy (ui/LookPreview.ts), jen na vyžádání
const rim = new THREE.PointLight(0xdfeaff, 1.5, 0, 0);
rim.position.set(-1.8, 2.8, -3); rim.visible = false;
sun.position.set(2.2, 4, 3.2); sun.castShadow = true;
// odsazení jako podrobná stínová mapa v Ultra (render/UltraShadows.ts): 3 cm podél normály a 1,8 cm do hloubky
sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0016; sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 12 });
scene.add(hemi, sun, rim);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: 0.95 }));
floor.receiveShadow = true;
scene.add(floor);
// schody ve směru +x: stupeň 0,16 × 0,32 m
const STEP = { rise: 0.16, run: 0.32, count: 8 };
const stairY = (x: number) => STEP.rise * Math.min(STEP.count, Math.max(0, Math.floor((x + 1.28) / STEP.run)));
const stairs = new THREE.Group();
for (let i = 1; i <= STEP.count; i++) {
  const step = new THREE.Mesh(new THREE.BoxGeometry(STEP.run, STEP.rise * i, 1.4), new THREE.MeshStandardMaterial({ color: i % 2 ? '#a29c92' : '#8f897f', roughness: 0.9 }));
  step.position.set(-1.28 + (i + 0.5) * STEP.run, STEP.rise * i / 2, 0); step.receiveShadow = true;
  stairs.add(step);
}
scene.add(stairs);
const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.0155), new THREE.MeshStandardMaterial({ color: '#1c1d20', roughness: 0.7 }));
const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.035, 0.012), wheel.material); wheel.add(spoke);
scene.add(wheel);
const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 60);
const avatars: Avatar[] = [];
const props: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];

let traits: Shot['traits'];
const createFigure = UltraFigure.create;
// `&light` = zjednodušená podrobná postava (tools/people-light) místo plné
const light = new URLSearchParams(location.search).has('light');
UltraFigure.create = (look, ...rest) => createFigure({ ...look, light, ...(traits && { face: { ...PLAIN_FACE, ...look.face, ...traits } }) }, ...rest);

export interface Shot {
  size: [number, number]; night?: boolean; stairs?: boolean; fov?: number; /** blízká rovina kamery (hra má 0,3 m) */ near?: number;
  eye: [number, number, number]; at: [number, number, number];
  /** Hradní stráž: postavy davu ve stejné paletě jako u brány; `march` = fáze kroku 0–1 */
  guards?: { uniform: CastleUniform; x?: number; z?: number; yaw?: number; march?: number }[];
  /** rekvizity: kvádry [šířka, výška, hloubka, x, y středu, z, barva] */
  props?: [number, number, number, number, number, number, string][];
  /** lidé z davu; `hand` = drží za ruku předchozího, který je po této straně druhého (místo se dopočítá) */
  crowd?: { body: string; /** taška, šála a hlava bez čepice místo vylosovaných */ dress?: { bag?: 'backpack' | 'crossbody' | null; scarf?: number | null; head?: null }; /** jede ve voze s hráčem */ aboard?: boolean; seed?: number; temp?: number; state?: (typeof STATE_NAMES)[number]; phase?: number; amp?: number; x?: number; z?: number; yaw?: number; hand?: 'left' | 'right'; /** pořadí toho, na koho se dívá */ look?: number; /** co sedící dělá s rukama */ habit?: RiderHabit; /** jídlo na téhle části cesty k ústům (0–1) */ bite?: number; /** obsluha u pultu v čase `beat` (s, ultraCounter.ts) */ counter?: CounterSpot; beat?: number; sit?: SitStyle; /** výška sedadla (m): posadí se na ni jako lidé ve městě */ seat?: number }[];
  /** světlo zezadu zleva */
  rim?: boolean;
  /** rysy tváře vnucené všem podrobným lidem z `crowd` */
  traits?: Partial<FaceShape>;
  /** náhodní lidé podle semínka a počasí, tak jak vznikají na ulici */
  lineup?: { seed: number; weather: DressWeather; occasion?: Occasion; /** z koho se losuje, výchozí jsou místní */ origin?: CrowdOrigin; x: number; z?: number; yaw?: number; state?: (typeof STATE_NAMES)[number]; phase?: number; amp?: number; /** výška sedáku nebo podložky, na které leží či sedí */ seat?: number }[];
  /** chodci s věcí v ruce, kreslí je PedRender jako na ulici */
  walkers?: { seed: number; weather: DressWeather; carried: Carried; x: number; yaw?: number; state?: (typeof STATE_NAMES)[number]; phase?: number; umbrella?: boolean }[];
  /** volant a pohled očima řidiče (`own`); ruce drží věnec */
  wheel?: { rim: WheelRim; at: [number, number]; own?: boolean };
  /** pult řidiče tramvaje: sklon páky (rad); levá ruka na páce, pravá na desce */
  desk?: { tilt: number; own?: boolean };
  people: { look?: Partial<PlayerLook>; /** límec roláku v této barvě */ collar?: number; /** natočení hlavy [sklon, otočení] */ head?: [number, number]; wear?: CareerUniform; x?: number; z?: number; yaw?: number; state?: AvatarState; work?: WorkPose; sport?: SportPose; phase?: number; /** cíle lezení */ climb?: ClimbPoseTargets; speed?: number; time?: number; /** otočení na místě v posledních 0,35 s */ turn?: number; swim?: boolean; gear?: 'traffic' | 'boxing' | 'hero'; duty?: Duty; face?: [number, number, number, number] }[];
}
let crowd: PeopleRenderer | null = null;
let view: PedRender | null = null;
const guardIds: number[] = [];
/** podrobné postavy davu */
const detailed = () => (crowd as unknown as { crowd: { people: Map<number, { fade: number }> } | null }).crowd?.people;
const ready = (a: Avatar) => (a as unknown as { ultra: unknown }).ultra !== null;
const api = {
  async shot(s: Shot, ultra: boolean) {
    for (const a of avatars.splice(0)) a.dispose();
    renderer.setSize(...s.size);
    scene.background = new THREE.Color(s.night ? '#0b1020' : '#a9bccd');
    rim.visible = !!s.rim;
    hemi.intensity = s.night ? 0.12 : 0.9; sun.intensity = s.night ? 0.7 : 2.2; sun.color.set(s.night ? '#ffb56b' : '#fff3dc');
    stairs.visible = !!s.stairs;
    for (const p of props.splice(0)) { p.removeFromParent(); p.geometry.dispose(); p.material.dispose(); }
    for (const [w, h, d, x, y, z, color] of s.props ?? []) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
      m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
      scene.add(m); props.push(m);
    }
    traits = s.traits;
    for (const p of s.people) {
      const own = sanitizeLook({ ...DEFAULT_LOOK, ...p.look });
      const a = new Avatar(avatarOpts(p.wear ? wearCareerUniform(own, p.wear) : own, { tram: 3, ambulance: 3, police: 3 }));
      a.root.position.set(p.x ?? 0, s.stairs ? stairY(p.x ?? 0) : 0, p.z ?? 0); if (s.stairs) a.ground = stairY; a.root.rotation.y = p.yaw ?? 0;
      if (p.swim) a.setSwimKit(true);
      if (p.duty) a.setDuty(p.duty);
      if (p.gear === 'traffic') a.setTrafficUniform(true);
      if (p.gear === 'hero') a.setHeroCostume(true);
      if (p.gear === 'boxing') { a.setBoxingGloves('#a02020'); a.setBoxingHeadguard('#203a70'); }
      if (p.state === 'kayak') a.animate(1 / 60, 0, 'kayak'); // výstroj se mění až s pózou
      scene.add(a.root); avatars.push(a);
    }
    if (ultra) for (let i = 0; i < 600 && !avatars.every(ready); i++) await new Promise(r => setTimeout(r, 50));
    for (const [i, p] of s.people.entries()) if (p.collar !== undefined && ultra) {
      const body = BODIES.findIndex((b) => b.id === (p.look?.body ?? 'man')), u = (avatars[i] as unknown as { ultra: { group: THREE.Group; rig: { skeleton: THREE.Skeleton }; fade: THREE.IUniform<number>; first: FirstPersonCut; cabin: THREE.IUniform<THREE.Vector2> } }).ultra;
      const m = collarMesh(BODIES[body].id, await loadUltraBody(BODIES[body].id), bodyDims(body), p.collar);
      fadeMaterial(m.material, u.fade, u.first, u.cabin); m.bind(u.rig.skeleton, new THREE.Matrix4()); u.group.add(m);
    }
    s.people.forEach((p, i) => {
      const a = avatars[i] as unknown as Pick<Avatar, 'animate'> & { phase: number; time: number; ultra: { setFace(...f: number[]): void } | null };
      a.phase = 0; a.time = 3; avatars[i].setWork(p.work ?? null); avatars[i].setSport(p.sport ?? null);
      for (let t = 0; t < (p.time ?? 0.5); t += 1 / 60) {
        if (p.turn && t > (p.time ?? 0.5) - 0.35) avatars[i].root.rotation.y += p.turn / 21;
        a.animate(1 / 60, p.speed ?? 0, p.state ?? 'ground', s.desk ? { crank: null, crankR: 0, grip: null, recline: 0.04, footwell: [-0.45, 0.5], hands: leverHands({ at: [0.36, 0.16, 0.47], reach: 0.143, tilt: s.desk.tilt }, [-0.25, 0.19, 0.49]) } : s.wheel && { crank: null, crankR: 0, grip: null, recline: 0.04, wheelGrip: [0.18, ...s.wheel.at], wheelRim: s.wheel.rim, footwell: [-0.3, s.wheel.at[1] + 0.28] }, p.phase ?? 0, undefined, 'dribble', p.climb);
      }
      if (p.head) { const h = avatars[i].bones[BONE.HEAD].rotation; h.x += p.head[0]; h.y += p.head[1]; }
      if (p.face) a.ultra?.setFace(...p.face);
    });
    wheel.visible = !!s.wheel;
    if (s.wheel) {
      const { rim, at } = s.wheel;
      wheel.geometry.dispose(); wheel.geometry = new THREE.TorusGeometry(rim.radius, 0.0155, 12, 56);
      wheel.position.set(0, ...at); wheel.rotation.set(rim.tilt, 0, -rim.turn);
      const own = avatars[0]; own.firstPersonArms = !!s.wheel.own; own.firstPerson = !!s.wheel.own;
    }
    if (s.desk) avatars[0].firstPersonArms = avatars[0].firstPerson = !!s.desk.own;
    for (const id of guardIds.splice(0)) crowd!.remove(id);
    camera.fov = s.fov ?? 30; camera.aspect = s.size[0] / s.size[1]; camera.near = s.near ?? 0.05; camera.updateProjectionMatrix();
    camera.position.set(...s.eye); camera.lookAt(...s.at); camera.updateMatrixWorld();
    for (const [i, g] of (s.guards ?? []).entries()) {
      if (!crowd) { crowd = new PeopleRenderer(); scene.add(crowd.mesh); }
      const look = guardLook(i, g.uniform === 'light');
      const id = crowd.add(look, g.x ?? 0, 0, g.z ?? 0, g.yaw ?? 0);
      guardIds.push(id); crowd.setUltraGear(id, { castle: g.uniform });
      if (g.march !== undefined) { crowd.setState(id, STATE.WALK); crowd.setGait(id, g.march, 1); }
    }
    const placed: { id: number; look: PersonLook; x: number; z: number; yaw: number }[] = [];
    for (const g of s.crowd ?? []) {
      if (!crowd) { crowd = new PeopleRenderer(); scene.add(crowd.mesh); }
      let look = generatePerson(0, { temp: g.temp ?? 14 });
      for (let n = g.seed ?? 1, left = g.seed ?? 1; left > 0; n++) { look = generatePerson(n * 37 + 5, { temp: g.temp ?? 14 }); if (BODIES[ARCHETYPES[look.arch].body].id === g.body) left--; if (n > 9000) throw new Error(`tělo ${g.body} chybí`); }
      if (g.dress) look = { ...look, wear: { ...look.wear!, ...g.dress } };
      let { x = 0, z = 0, yaw = 0 } = g;
      const last = placed.at(-1);
      if (g.hand && last) {
        const o = handHoldOffset(last.look, look, g.hand);
        yaw = last.yaw; x = last.x + o.x * Math.cos(yaw) + o.z * Math.sin(yaw); z = last.z + o.z * Math.cos(yaw) - o.x * Math.sin(yaw);
      }
      const state = STATE_NAMES.indexOf(g.state ?? 'stand') as PersonState, sit = seatHeight(PIVOTS, look.body, look.scale), id = crowd.add(look, x, !g.seat ? 0 : g.state === 'lie' ? g.seat - sit : seatedY(g.seat, sit), z, yaw, state);
      if (g.hand && last) crowd.holdHands(last.id, id, g.hand);
      if (g.aboard) crowd.setCabin(id, 0.6, true);
      if (g.habit) crowd.setHabit(id, g.habit);
      if (g.counter) crowd.setCounter(id, g.counter);
      if (g.sit) crowd.setSit(id, g.sit);
      placed.push({ id, look, x, z, yaw }); guardIds.push(id);
    }
    const staffs: (() => void)[] = [];
    for (const g of s.lineup ?? []) {
      if (!crowd) { crowd = new PeopleRenderer(); scene.add(crowd.mesh); }
      const { x, z = 0, yaw = 0 } = g, look = distinguishNeighbours(generatePerson(g.seed, g.weather, undefined, g.origin ?? 'local', g.occasion), x, z, placed);
      const id = crowd.add(look, x, g.seat === undefined ? 0 : g.seat - seatHeight(PIVOTS, look.body, look.scale), z, yaw, STATE_NAMES.indexOf(g.state ?? 'stand') as PersonState);
      if (look.wear?.costume === 'mikulas') { // berla, ve hře ji kreslí PedRender
        crowd.setHold(id, true);
        const staff = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>(crosierGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }));
        staffs.push(() => { crowd!.handPoint(id, staff.position); staff.rotation.y = yaw; staff.scale.set(look.height / 1.78, staff.position.y / CROSIER_DOWN, look.height / 1.78); });
        staffs.at(-1)!(); staff.castShadow = true;
        scene.add(staff); props.push(staff);
      }
      placed.push({ id, look, x, z, yaw }); guardIds.push(id);
    }
    const walkers: PedPose[] = (s.walkers ?? []).map((g) => ({ seed: g.seed, x: g.x, y: 0, z: 0, h: g.yaw ?? 0, state: STATE_NAMES.indexOf(g.state ?? 'walk') as PersonState, umbrella: !!g.umbrella, umbrellaColor: pedUmbrella(g.seed), carried: g.carried, look: generatePerson(g.seed, g.weather), draw: null }));
    if (walkers.length || view) {
      if (!crowd) { crowd = new PeopleRenderer(); scene.add(crowd.mesh); }
      if (!view) { view = new PedRender(crowd, 16); scene.add(view.umbrellas, view.crosiers, view.carried); }
      view.write(walkers, true, 0, camera.position);
      walkers.forEach((w, i) => { w.draw!.phase = s.walkers![i].phase ?? i * 0.8; w.draw!.amp = 1; });
      view.write(walkers, true, 0, camera.position);
    }
    const shown = [...guardIds, ...walkers.map((w) => w.draw!.id)];
    (s.crowd ?? []).forEach((g, i) => { if (g.look !== undefined) crowd!.lookAt?.(placed[i].id, placed[g.look].id); });
    const hold = () => (s.crowd ?? s.lineup ?? []).forEach((g, i) => crowd!.setGait(placed[i].id, g.phase ?? 0, 'amp' in g ? g.amp ?? 1 : 1));
    if (crowd) crowd.mesh.visible = shown.length > 0;
    let dressed = true;
    if (shown.length) {
      for (let i = 0; i < 400 && (i < 40 || (ultra && !dressed)); i++) {
        hold(); crowd!.update(1 / 30, camera); dressed = shown.every((id) => (detailed()?.get(id)?.fade ?? 0) >= 1); await new Promise(r => setTimeout(r, 25));
      }
      (s.crowd ?? []).forEach((g, i) => {
        const p = g.bite === undefined ? undefined : (detailed()?.get(placed[i].id) as { fade: number; time: number; seed: number } | undefined);
        if (!p) return;
        for (p.time = 0; p.time < 40 && !(biteAt(p.time, p.seed) >= g.bite! && biteAt(p.time - 0.1, p.seed) < g.bite!); p.time += 0.02);
        crowd!.update(1 / 60, camera);
      });
    }
    camera.fov = s.fov ?? 30; camera.aspect = s.size[0] / s.size[1];
    camera.position.set(...s.eye); camera.lookAt(...s.at); camera.updateProjectionMatrix();
    if (staffs.length || walkers.length) { // věci v ruce se drží dlaně z posledního vykreslení
      scene.updateMatrixWorld(true); staffs.forEach((f) => f());
      if (walkers.length) view!.write(walkers, true, 0, camera.position);
    }
    // obsluha se rozhoduje na začátku cyklu, teprve pak se čas posune na snímek
    const works = (s.crowd ?? []).map((g, i) => ({ beat: g.beat, work: (detailed()?.get(placed[i].id) as unknown as { work?: { t: number } } | undefined)?.work }));
    if (works.some((w) => w.work && typeof w.work.t !== 'number')) throw new Error('CounterWork už nemá čas `t`');
    if (works.some((w) => w.work)) for (const start of [true, false]) {
      for (const w of works) if (w.work) w.work.t = start ? 0 : w.beat ?? 0;
      hold(); crowd!.update(1 / 60, camera);
    }
    renderer.info.autoReset = false; renderer.info.reset();
    renderer.render(scene, camera);
    return { ready: [...avatars.map(ready), ...(ultra ? [dressed] : [])], calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  },
  /**
   * Poslední záběr nakreslený do stejného cíle jako ve hře (HalfFloat, 4 vzorky): neplatná hodnota v jediném vzorku tam zničí celý
   * pixel (černé čárky), kdežto plátno s 8 bity ji zředí. Vrátí počty vadných pixelů a hodnoty (řádky odspodu).
   */
  hdr(samples = 4): { nan: number; inf: number; negative: number; extreme: number; at: [number, number][]; width: number; height: number; data: Uint16Array } {
    const { width, height } = renderer.getDrawingBufferSize(new THREE.Vector2()), target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples });
    renderer.setRenderTarget(target); renderer.render(scene, camera);
    const data = new Uint16Array(width * height * 4), at: [number, number][] = [], n = { nan: 0, inf: 0, negative: 0, extreme: 0 };
    renderer.readRenderTargetPixels(target, 0, 0, width, height, data);
    renderer.setRenderTarget(null); target.dispose();
    for (let i = 0; i < data.length; i += 4) {
      const v = [0, 1, 2].map((c) => THREE.DataUtils.fromHalfFloat(data[i + c]));
      const bad = v.some(Number.isNaN) ? 'nan' : v.some((x) => Math.abs(x) === Infinity) ? 'inf' : v.some((x) => x < 0) ? 'negative' : v.some((x) => x > 50) ? 'extreme' : null;
      if (!bad) continue;
      n[bad]++;
      if (at.length < 12) at.push([(i / 4) % width, height - 1 - Math.floor(i / 4 / width)]);
    }
    return { ...n, at, width, height, data };
  },
};
(window as unknown as { shots: typeof api }).shots = api;
