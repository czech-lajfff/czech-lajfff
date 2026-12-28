// Karoserie s koly v jedné geometrii pro dávku vozidel Ultra, jako holá pole pro přenos z workeru.
import * as THREE from 'three';
import { BODY_SPECS, OPEN_TENDER, type CarBody } from '../carSpecs';
import { wheelSpots } from '../carGeometry';
import { carShell, DETAIL } from './carShell';
import { coach, type CoachLevel } from './coach';
import { BOAT_KEY, HELM, THROTTLE } from './boatHelm';
import { COACHES } from './coachTypes';
import { lightPlane } from './lightPlane';
import { motorboat } from './motorboat';
import { PLANE_KEY, POWER_LEVER, YOKE, type PlaneKey } from './planeCabin';
import { wheelTilt } from './interior';
import { MAT, Parts } from './parts';
import { TRUCK_TILT } from './steeringRim';
import { truckCab } from './truckCab';
import { WORK_CABS, type WorkCab } from './workCabs';
import { geometryBounds } from '../../core/batchCulling';
import type { BatchPart } from '../../core/gradualBatch';

export type ShellLevel = keyof typeof DETAIL;
/** `aWheel` = střed kola (m / WHEEL_SCALE, celá čísla), čtvrtá složka: 0 karoserie, 1 zadní kolo, 2 řízené kolo, volant (`HUB_CODE` + polovina sklonu věnce, tedy 2,5–3,5), 4 křídlo dveří (posun místo středu) */
export const WHEEL_SCALE = 8, HUB_CODE = 2.6;
export interface PackedMesh {
  position: Float32Array; /** po dvou: osmistěnný zápis (`octNormal`), shader ho rozbalí */ normal: Int16Array; uv: Float32Array; /** po čtyřech: materiál, svítilna, okno, 0 (na kartě řádek `wheelTable`) */ aInfo: Uint8Array; aWheel: Int16Array;
  index: Uint32Array;
}
/** `solid` / `glass` = z modelu jen neprůhledné díly, nebo jen skla; druhá část je prázdná */
export type ShellPart = 'solid' | 'glass';
export interface PackedShell { only?: ShellPart; body: string; level: ShellLevel; solid: PackedMesh; glass: PackedMesh; /** těžiště přístrojů a displeje, jen podrobný model */ screen?: [number, number, number] }
/** modely spojené do polí jedné dávky; pořadí modelů drží `models` */
export interface PackedBatch { mesh: PackedMesh; parts: BatchPart[] }
export interface PackedFleet { models: Pick<PackedShell, 'body' | 'level' | 'screen' | 'only'>[]; solid: PackedBatch; glass: PackedBatch }

/** odkud v noci svítí displeje na desku */
function screenCentre(m: PackedMesh): [number, number, number] | undefined {
  const c: [number, number, number] = [0, 0, 0];
  let n = 0;
  for (let i = 0; i * 4 < m.aInfo.length; i++) if ((m.aInfo[i * 4] & 127) === MAT.GAUGE || (m.aInfo[i * 4] & 127) === MAT.SCREEN) { for (let k = 0; k < 3; k++) c[k] += m.position[i * 3 + k]; n++; }
  return n ? [c[0] / n, c[1] / n, c[2] / n] : undefined;
}

const Q = 32767;
/** jednotková normála do dvou Int16: promítne se na osmistěn a spodní polovina se přeloží do rohů čtverce */
export function octNormal(x: number, y: number, z: number, out: Int16Array, o: number): void {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / l, v = y / l;
  if (z < 0) { const a = u; u = (1 - Math.abs(v)) * (a < 0 ? -1 : 1); v = (1 - Math.abs(a)) * (v < 0 ? -1 : 1); }
  out[o * 2] = Math.round(u * Q); out[o * 2 + 1] = Math.round(v * Q);
}
/** opak `octNormal`; totéž dělá `carOct` v shaderu dávky (carMaterials.ts) */
export function octDecode(n: Int16Array, o: number): [number, number, number] {
  let x = n[o * 2] / Q, y = n[o * 2 + 1] / Q;
  const z = 1 - Math.abs(x) - Math.abs(y), t = Math.max(-z, 0);
  x += x >= 0 ? -t : t; y += y >= 0 ? -t : t;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}
interface Placed { geo: THREE.BufferGeometry; at?: readonly [number, number, number]; flip?: boolean; steer?: boolean; /** volant kolem středu `hub` */ hub?: readonly [number, number, number]; /** sklon věnce, jede v poslední složce (`HUB_CODE`) */ tilt?: number }

function join(parts: readonly Placed[]): PackedMesh {
  let nv = 0, ni = 0;
  for (const { geo } of parts) { nv += geo.getAttribute('position').count; ni += geo.index!.count; }
  const out: PackedMesh = {
    position: new Float32Array(nv * 3), normal: new Int16Array(nv * 2), uv: new Float32Array(nv * 2),
    aInfo: new Uint8Array(nv * 4), aWheel: new Int16Array(nv * 4), index: new Uint32Array(ni),
  };
  let v = 0, k = 0;
  for (const { geo, at = [0, 0, 0], flip = false, steer, hub, tilt = 0 } of parts) {
    const p = geo.getAttribute('position').array, n = geo.getAttribute('normal').array, count = p.length / 3, s = flip ? -1 : 1;
    for (let i = 0; i < count; i++) {
      const o = v + i;
      // kolo na druhé straně je otočené o 180° kolem svislé osy
      out.position[o * 3] = p[i * 3] * s + at[0]; out.position[o * 3 + 1] = p[i * 3 + 1] + at[1]; out.position[o * 3 + 2] = p[i * 3 + 2] * s + at[2];
      octNormal(n[i * 3] * s, n[i * 3 + 1], n[i * 3 + 2] * s, out.normal, o);
      if (hub) for (let c = 0; c < 4; c++) out.aWheel[o * 4 + c] = Math.round((c < 3 ? hub[c] : HUB_CODE + tilt / 2) / WHEEL_SCALE * Q);
      else if (steer !== undefined) for (let c = 0; c < 4; c++) out.aWheel[o * 4 + c] = Math.round((c < 3 ? at[c] / WHEEL_SCALE : (steer ? 2 : 1) / WHEEL_SCALE) * Q);
    }
    const slide = geo.getAttribute('aSlide')?.array;
    if (slide) for (let i = 0; i < count; i++) if (slide[i * 3] || slide[i * 3 + 2]) for (let c = 0; c < 4; c++) out.aWheel[(v + i) * 4 + c] = Math.round((c < 3 ? slide[i * 3 + c] : 4) / WHEEL_SCALE * Q);
    out.uv.set(geo.getAttribute('uv').array, v * 2);
    out.aInfo.set(geo.getAttribute('aInfo').array, v * 4);
    const idx = geo.index!.array;
    for (let i = 0; i < idx.length; i++) out.index[k + i] = idx[i] + v;
    v += count; k += idx.length;
  }
  return out;
}

/** model, ze kterého zůstane jen část `only` */
export function keepPart(shell: PackedShell, only?: ShellPart): PackedShell {
  return only ? { ...shell, only, [only === 'solid' ? 'glass' : 'solid']: join([]) } : shell;
}

export function packShell(key: CarBody | typeof OPEN_TENDER, level: ShellLevel): PackedShell {
  const open = key === OPEN_TENDER, body = open ? 'fire' : key, spec = BODY_SPECS[body], m = carShell(spec, DETAIL[level], open);
  const wheels = wheelSpots(spec).map(([x, z]): Placed => ({ geo: m.wheel, at: [x, spec.wheelRadius, z], flip: x < 0, steer: z > 0 }));
  const packed: PackedShell = { body: key, level, solid: join([{ geo: m.body }, ...wheels, ...(m.steering ? [{ geo: m.steering, hub: spec.cockpit.wheel, tilt: wheelTilt(body) }] : [])]), glass: join([{ geo: m.glass }]) };
  for (const g of [m.body, m.glass, m.wheel, m.steering]) g?.dispose();
  if (level === 'near') packed.screen = screenCentre(packed.solid);
  return packed;
}

/** kabina pracovního vozu z místa řidiče; kola a nástavbu dál kreslí jeho vlastní model */
export function packCab(key: WorkCab): PackedShell {
  const { build, spec, lift, len, top, axleY } = WORK_CABS[key], P = new Parts();
  truckCab(P, build, DETAIL.near, { len, top, axleY, slim: 0.04 });
  const up: Pick<Placed, 'at'> = { at: [0, lift, 0] }, body = P.solid.build(), panes = P.glass.build(), wheel = P.steer.solid.build();
  const packed: PackedShell = { body: key, level: 'near', solid: join([{ geo: body, ...up }, { geo: wheel, ...up, hub: spec.cockpit.wheel, tilt: TRUCK_TILT }]), glass: join([{ geo: panes, ...up }]) };
  for (const g of [body, panes, wheel]) g.dispose();
  packed.screen = screenCentre(packed.solid);
  return packed;
}

/** motorový člun: volant se otáčí s kormidlem, plynová páka jako neřízené kolo (`rearRoll` v UltraCarSource.add) */
export function packBoat(level: ShellLevel): PackedShell {
  const m = motorboat(level), parts: Placed[] = [{ geo: m.body }];
  if (m.steering) parts.push({ geo: m.steering, hub: HELM.hub, tilt: HELM.tilt });
  if (m.lever) parts.push({ geo: m.lever, at: THROTTLE.at, steer: false });
  const packed: PackedShell = { body: BOAT_KEY, level, solid: join(parts), glass: join([{ geo: m.glass }]) };
  for (const g of [m.body, m.glass, m.steering, m.lever]) g?.dispose();
  if (level === 'near') packed.screen = screenCentre(packed.solid);
  return packed;
}

/** letadlo: řízení se otáčí s křidélky, plynová páka jako u člunu; vrtuli kreslí běžný model */
export function packPlane(key: PlaneKey, level: ShellLevel): PackedShell {
  const m = lightPlane(level, key === PLANE_KEY), parts: Placed[] = [{ geo: m.body }];
  if (m.steering) parts.push({ geo: m.steering, hub: YOKE.hub, tilt: YOKE.tilt });
  if (m.lever) parts.push({ geo: m.lever, at: POWER_LEVER.at, steer: false });
  const packed: PackedShell = { body: key, level, solid: join(parts), glass: join([{ geo: m.glass }]) };
  for (const g of [m.body, m.glass, m.steering, m.lever]) g?.dispose();
  if (level === 'near') packed.screen = screenCentre(packed.solid);
  return packed;
}

/** článek vozu MHD (coachTypes.ts) */
export function packCoach(key: string, level: CoachLevel): PackedShell {
  const c = COACHES[key], m = coach(c, level), at: Placed[] = [];
  for (const [z, steer] of c.axles ?? []) for (const s of [-1, 1]) at.push({ geo: m.wheel!, at: [s * (c.w / 2 - 0.17), 0.48, z], flip: s < 0, steer });
  const packed: PackedShell = { body: key, level, solid: join([{ geo: m.body }, ...at, ...(m.lever ? [{ geo: m.lever.geo, at: m.lever.at, steer: false }] : [])]), glass: join([{ geo: m.glass }]) };
  for (const g of [m.body, m.glass, m.wheel, m.lever?.geo]) g?.dispose();
  return packed;
}

function joinBatch(meshes: readonly PackedMesh[], consume: boolean): PackedBatch {
  let nv = 0, ni = 0;
  for (const m of meshes) { nv += m.position.length / 3; ni += m.index.length; }
  // Ve workeru má každý model pro každý atribut vlastní buffer z join(). Po přenosu bez
  // příjemce nezůstanou data připojená k modelům až do vytvoření obou celých dávek.
  const release = (name: keyof PackedMesh) => {
    if (consume && typeof structuredClone === 'function') structuredClone(null, { transfer: meshes.map(m => m[name].buffer as ArrayBuffer) });
  };
  const index = new Uint32Array(ni), parts: BatchPart[] = [];
  let v = 0, k = 0;
  for (const m of meshes) {
    const vertexCount = m.position.length / 3, indexCount = m.index.length, { box, sphere } = geometryBounds(m.position, m.index, 0, indexCount);
    for (let i = 0; i < indexCount; i++) index[k + i] = m.index[i] + v;
    parts.push({ vertexStart: v, vertexCount, indexStart: k, indexCount, box: [...box.min.toArray(), ...box.max.toArray()], sphere: [...sphere.center.toArray(), sphere.radius] });
    v += vertexCount; k += indexCount;
  }
  release('index');
  const joinAttribute = <T extends Float32Array | Int16Array | Uint8Array>(name: Exclude<keyof PackedMesh, 'index'>, out: T): T => {
    let offset = 0;
    for (const m of meshes) {
      out.set(m[name], offset);
      offset += m[name].length;
    }
    release(name);
    return out;
  };
  const mesh: PackedMesh = {
    position: joinAttribute('position', new Float32Array(nv * 3)),
    normal: joinAttribute('normal', new Int16Array(nv * 2)),
    uv: joinAttribute('uv', new Float32Array(nv * 2)),
    aInfo: joinAttribute('aInfo', new Uint8Array(nv * 4)),
    aWheel: joinAttribute('aWheel', new Int16Array(nv * 4)),
    index,
  };
  return { mesh, parts };
}

/** Spojí karoserie a skla. Jen worker předává výhradně vlastní, nesdílené modely k odpojení. */
export function packFleet(shells: readonly PackedShell[], consume = false): PackedFleet {
  return {
    models: shells.map(({ body, level, screen, only }) => ({ body, level, screen, only })),
    solid: joinBatch(shells.map((s) => s.solid), consume),
    glass: joinBatch(shells.map((s) => s.glass), consume),
  };
}

/** body a materiály jednoho modelu ze sloučené dávky */
export function partOf({ mesh, parts }: PackedBatch, i: number): Pick<PackedMesh, 'position' | 'aInfo'> {
  const from = parts[i].vertexStart, to = from + parts[i].vertexCount;
  return { position: mesh.position.subarray(from * 3, to * 3), aInfo: mesh.aInfo.subarray(from * 4, to * 4) };
}

/**
 * Hodnoty `aWheel` (střed kola nebo posuv dveří a kód dílu) všech modelů: liší se jich jen desítky, vrchol proto na kartě
 * nese jen číslo řádku ve volném čtvrtém bajtu `aInfo` (8 B na vrchol méně). Řádek 0 je karoserie, samé nuly.
 */
export const wheelTable = new THREE.DataTexture(new Float32Array(256 * 4), 256, 1, THREE.RGBAFormat, THREE.FloatType);
wheelTable.needsUpdate = true;
const wheelRows = new Map<string, number>();

/** zapíše do `aInfo` čísla řádků `wheelTable` */
function indexWheels({ aWheel, aInfo }: PackedMesh): void {
  const data = wheelTable.image.data as Float32Array;
  let last = '', row = 0;
  for (let i = 0; i < aWheel.length; i += 4) {
    if (!(aWheel[i] || aWheel[i + 1] || aWheel[i + 2] || aWheel[i + 3])) { aInfo[i + 3] = 0; continue; }
    const key = `${aWheel[i]},${aWheel[i + 1]},${aWheel[i + 2]},${aWheel[i + 3]}`;
    if (key !== last) {
      let found = wheelRows.get(key);
      if (found === undefined) {
        found = wheelRows.size + 1;
        if (found > 255) throw new Error('vozidla Ultra: tabulka kol je plná');
        wheelRows.set(key, found);
        // stejný převod jako u normalizovaného atributu Int16
        for (let c = 0; c < 4; c++) data[found * 4 + c] = Math.max(aWheel[i + c] / Q, -1);
        wheelTable.needsUpdate = true;
      }
      last = key; row = found;
    }
    aInfo[i + 3] = row;
  }
}

export function unpackMesh(m: PackedMesh): THREE.BufferGeometry {
  indexWheels(m);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 2, true));
  g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
  g.setAttribute('aInfo', new THREE.BufferAttribute(m.aInfo, 4));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  return g;
}
