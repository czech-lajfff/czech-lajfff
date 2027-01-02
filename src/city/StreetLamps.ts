import { lightApproach } from './lampApproach';
import * as THREE from 'three';
import type { RoadRec, AreaRec } from '../data/types';
import type { Collision } from '../world/Collision';
import { slabDepth, strakonickaLampArea } from '../world/strakonicka';
import { onRoad, RAIL_OVERHANG, type TramClearance } from '../transit/tramClearance';
import { facadeBounce, gasLit, lampNeighbourKeys, layoutLampsSteps, relocateLampForParking, LampStyle, type LampRec } from './lampLayout';
import { PARKING_HALF_LENGTH, PARKING_HALF_WIDTH, ParkingIndex } from '../vehicles/parkingObstacles';
import { TILE_SIZE } from '../data/worldCodec.mjs';
import { roadwaysAt } from './foreignRoadway';
import { GridIndex, bboxOf } from './spatial';
import { lightInFogGLSL } from '../world/fogLight';
import { LAMP_GLOW_HALF_RADIUS, LampMap, lampFan, lampHaloExponent, lampUniforms, type LightSource, type ShopFront } from '../world/lampLight';
import { nightOnly, withNightVariant } from '../world/nightVariant';
import { GLOW_BLENDING, uHdrScene } from '../render/displaySpace';
import { applySeeThrough, SEE_GONE, seeGoneUniforms } from '../world/seeThrough';
import type { Obstacle } from '../world/wholeFade';
import { lampBlinkOn } from './lampHackLogic';
import { temporarySiteAt } from '../world/temporarySites';
import { ENTRANCE_LIGHTS, inEntrance } from './entranceZones';
import { inWallensteinLoggia } from '../world/wallensteinGarden';
import { pointInArea } from '../world/Terrain';
import { tunnelCeilingLights } from '../world/vysehradTunnel';
import { FOOTING_CELL } from '../world/footing';

/** poloměr patky lampy a rezerva na zaokrouhlení polohy na decimetry (m) */
export const LAMP_R = 0.2;
/** deska nejvýš takhle nad patou není strop; tloušťka mostovky bez vlastního údaje (m) */
const DECK_STEP = 0.5, DECK_DEPTH = 0.6;
/** do téhle vzdálenosti (m) se lampa a trolejový stožár spojí do jednoho sloupu */
const MAST_REACH = 2;

type ParkingView = Pick<ParkingIndex, 'nearby' | 'hasConflict' | 'conflicts'>;
interface ParkingPart { index: ParkingIndex; minX: number; minZ: number; maxX: number; maxZ: number }

interface Lamp extends LampRec { id?: string; generatedBy?: string; y: number; light: LightSource; ceiling?: true; /** svítidlo dočasné stavby (kluziště): pouliční lampy od něj nedrží odstup, jinak by se se sezónou stěhovaly */ temporary?: true; head?: number; /** síla kulaté záře kolem svítidla (0–1), 0 = svítí jen na okolí */ halo?: number; /** překážka stožáru pro auta; přesazení jí mění výšku na místě */ pole?: { base: number; top: number } }

/** `first` = při zaplnění blízké mapy má přednost před pouličními lampami */
type MapLight = Pick<Lamp, 'y' | 'light'> & Partial<Lamp> & { first?: boolean };
type LampHackAction = 'off' | 'blink';
interface LampEffect { action: LampHackAction; startedAt: number; until: number; on: boolean }

/** Jak daleko od hranice dlaždice sahá vozovka nebo kolej vedená v sousední (m): kusy silnic přesahují až o 50 m, nejširší má 20,7 m. */
const LANE_REACH = 61;

/** Stable identity is derived from generated local coordinates, never a mesh or array index. */
const lampId = (x: number, z: number, style: LampStyle): string => `${Math.round(x * 10)},${Math.round(z * 10)},${style}`;

/** úroveň detailu lamp (napojí se na nastavení kvality) */
export type LampQuality = 'low' | 'medium' | 'high';
const QUALITY: Record<LampQuality, { poles: number; glow: number; gloss: number }> = {
  low: { poles: 140, glow: 500, gloss: 0 },
  medium: { poles: 200, glow: 800, gloss: 160 },
  high: { poles: 260, glow: 1100, gloss: 220 },
};

/** barva a jas světla: elektrické kandelábry v centru, stožáry jinde bělejší, plynové lampy nejteplejší */
const LIGHT: Record<LampStyle, { color: [number, number, number]; power: number }> = {
  [LampStyle.Historic]: { color: [1.0, 0.76, 0.47], power: 0.85 },
  [LampStyle.Modern]: { color: [1.0, 0.83, 0.6], power: 0.75 },
};

const GASLIGHT: LightSource['color'] = [1.0, 0.68, 0.32];

const MAX_POLES = 2500;
const MAX_GLOW = 7000;
const HEAD: Record<LampStyle, [number, number]> = { [LampStyle.Historic]: [0, 4.35], [LampStyle.Modern]: [1.45, 7.9] };

function part(g: THREE.BufferGeometry, color: string, glow: number): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const n = ng.attributes.position.count;
  const c = new THREE.Color(color);
  const col = new Float32Array(n * 3), gl = new Float32Array(n);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; gl[i] = glow; }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.setAttribute('glow', new THREE.BufferAttribute(gl, 1));
  ng.deleteAttribute('uv');
  return ng;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of parts) n += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['glow', 1]] as const) {
    const arr = new Float32Array(n * size);
    let o = 0;
    for (const g of parts) { arr.set(g.attributes[name].array as Float32Array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

/**
 * Historický kandelábr (litina), ~5 m: patka, kónický sokl, štíhlý dřík, příčka pro opření žebříku,
 * kalich, čtyřboká lucerna rozšířená nahoru, stříška a hrot. Obecný tvar pražských kandelábrů, 71 trojúhelníků (strop 72,
 * tests/unit/cityModels.test.ts); kreslí se instancovaně do 200 m (medium), v centru jich je v pohledu až ~70.
 */
export function historicGeometry(): THREE.BufferGeometry {
  const iron = '#1d2621';
  const plinth = new THREE.CylinderGeometry(0.19, 0.21, 0.22, 4, 1, true); plinth.rotateY(Math.PI / 4); plinth.translate(0, 0.11, 0);
  // sokl končí uvnitř dříku (poloměr menší než vepsaný kruh čtyřhranu), jinak bylo otevřeným vrškem vidět skrz
  const base = new THREE.CylinderGeometry(0.05, 0.18, 0.8, 6, 1, true); base.translate(0, 0.62, 0);
  const shaft = new THREE.CylinderGeometry(0.045, 0.076, 2.79, 4, 1, true); shaft.translate(0, 2.38, 0);
  const bar = new THREE.BoxGeometry(0.62, 0.045, 0.045); bar.translate(0, 3.42, 0);
  const cradle = new THREE.CylinderGeometry(0.2, 0.05, 0.3, 4, 1, true); cradle.rotateY(Math.PI / 4); cradle.translate(0, 3.93, 0);
  const lantern = new THREE.CylinderGeometry(0.28, 0.17, 0.58, 4, 1, false); lantern.rotateY(Math.PI / 4); lantern.translate(0, 4.37, 0);
  const roof = new THREE.ConeGeometry(0.36, 0.3, 4, 1, true); roof.rotateY(Math.PI / 4); roof.translate(0, 4.81, 0);
  const tip = new THREE.ConeGeometry(0.04, 0.2, 3, 1, true); tip.translate(0, 5.06, 0);
  return merge([part(plinth, iron, 0), part(base, iron, 0), part(shaft, iron, 0), part(bar, iron, 0), part(cradle, iron, 0),
    part(lantern, '#d9cfae', 1), part(roof, iron, 0), part(tip, iron, 0)]);
}

/**
 * Moderní stožár s výložníkem a plochou LED hlavou, ~8 m: patka, kuželový dřík, výložník, hlava zúžená ke konci,
 * svítící ploška zespodu. 42 trojúhelníků (strop 48).
 */
export function modernGeometry(): THREE.BufferGeometry {
  const steel = '#7d8186';
  const foot = new THREE.CylinderGeometry(0.11, 0.13, 0.5, 6, 1, true); foot.translate(0, 0.25, 0);
  const pole = new THREE.CylinderGeometry(0.055, 0.1, 7.55, 5, 1, true); pole.translate(0, 4.275, 0);
  const arm = new THREE.CylinderGeometry(0.035, 0.035, 1.3, 3, 1, true); arm.rotateX(Math.PI / 2 - 0.12); arm.translate(0, 8.0, 0.62);
  const head = new THREE.BoxGeometry(0.3, 0.1, 0.66);
  // hlava se ke konci zužuje a ztenčuje (vrcholy na +z)
  const hp = head.attributes.position;
  for (let i = 0; i < hp.count; i++) if (hp.getZ(i) > 0) { hp.setX(i, hp.getX(i) * 0.65); hp.setY(i, hp.getY(i) * 0.6); }
  head.computeVertexNormals();
  head.translate(0, 8.05, 1.5);
  const lens = new THREE.PlaneGeometry(0.2, 0.5); lens.rotateX(Math.PI / 2); lens.translate(0, 7.995, 1.48);
  return merge([part(foot, steel, 0), part(pole, steel, 0), part(arm, steel, 0), part(head, '#5b5f63', 0), part(lens, '#e8e4da', 1)]);
}

function poleMaterial(on: { value: number }, color: THREE.Color): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 });
  withNightVariant(m);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLampOn = on;
    sh.uniforms.uLampCol = { value: color };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow; varying float vGlow;' + nightOnly('attribute float aLampEnabled; varying float vLampEnabled;'))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;' + nightOnly('vLampEnabled = aLampEnabled;'));
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;' + nightOnly('uniform float uLampOn; uniform vec3 uLampCol; varying float vLampEnabled;'))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + nightOnly('\ntotalEmissiveRadiance += uLampCol * vGlow * vLampEnabled * uLampOn * 3.0;'));
  };
  return applySeeThrough(m);
}

/**
 * Záře lamp v jednom draw callu (aditivně): billboard u lucerny a její odraz na mokré dlažbě, protáhlý ke kameře a ležící
 * tam, kde by ho ukázalo zrcadlo (světlo na zemi samo kreslí world/lampLight.ts).
 */
function glowMaterial(on: { value: number }, wet: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uOn: on, uWet: wet, uHdrScene, ...seeGoneUniforms, ...THREE.UniformsLib.fog },
    fog: true,
    transparent: true,
    depthWrite: false,
    ...GLOW_BLENDING,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: `
      attribute float kind;
      attribute vec3 iBase; attribute vec3 iHead; attribute vec3 iPar; attribute vec3 iCol;
      uniform float uWet; uniform float uHdrScene;
      varying float vFar; varying vec2 vUv; varying float vKind; varying vec3 vCol; varying float vI; varying float vDepth; varying float vHaloScale;
      ${SEE_GONE}
      void main(){
        vec4 mv; float fade = 1.0;
        vKind = kind; vCol = iCol; vHaloScale = 1.0; vFar = 0.0;
        if (kind < 0.5) {
          vec3 hp = iBase + iHead;
          vec2 to = cameraPosition.xz - hp.xz;
          float d = length(to), up = cameraPosition.y - iBase.y, near = step(0.3, up) * iPar.x * step(${GLOSS_WET}, uWet);
          to /= max(d, 0.01);
          float at = d * iHead.y / (iHead.y + max(up, 0.3)), len = clamp(d * 0.16, 1.2, 9.0);
          vec2 q = hp.xz + to * (at + position.x * len) + vec2(to.y, -to.x) * position.z * (0.35 + d * 0.006);
          vec3 wp = near < 0.5 ? iBase : vec3(q.x, iBase.y + 0.16, q.y);
          mv = viewMatrix * vec4(wp, 1.0);
          vUv = position.xz;
          vI = iPar.z * uWet * near;
        } else {
          vec3 hp = iBase + iHead;
          float d = distance(hp, cameraPosition);
          // Lokální závoj lucerny mizí s odstupem. Z dálky zůstane bod, ne svítící kotouč.
          vHaloScale = 1.0 + 1.1 * (1.0 - smoothstep(24.0, 110.0, d));
          float s = iPar.y * (1.0 + d / 180.0) * vHaloScale;
          // Ultra: světlo na druhém břehu nesmí zapadnout pod velikost bodu obrazu, jinak je z něj vidět jen odraz ve vodě.
          // Z několika set metrů je tam lampa jen slabý bod, jinak by svah s pár cestami vypadal jako osvětlené sídliště.
          if (uHdrScene > 0.5) { vFar = smoothstep(90.0, 320.0, d); s = max(s, d * 0.016 * vFar); fade = min(1.0, pow(320.0 / max(d, 1.0), 0.45)); }
          mv = viewMatrix * vec4(hp, 1.0);
          mv.xy += position.xy * s;
          vUv = position.xy;
          // záře nezůstane viset nad schovanou lampou
          vI = iPar.z * fade * (1.0 - seeGone(iBase));
        }
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uOn; uniform float fogNear; uniform float fogFar;
      varying float vFar; varying vec2 vUv; varying float vKind; varying vec3 vCol; varying float vI; varying float vDepth; varying float vHaloScale;
      void main(){
        float a;
        if (vKind < 0.5) { a = 1.0 - smoothstep(0.0, 1.0, length(vUv)); a = a * a * 0.5; }
        else {
          // Širší, měkký závoj; ostré jádro si zachová velikost i při rozšíření billboardu.
          float r2 = dot(vUv, vUv), core2 = r2 * vHaloScale * vHaloScale;
          a = exp2(r2 * ${lampHaloExponent(LAMP_GLOW_HALF_RADIUS.halo).toFixed(4)}) * 0.9 * (1.0 - 0.72 * vFar)
            + exp2(core2 * ${lampHaloExponent(LAMP_GLOW_HALF_RADIUS.core).toFixed(4)}) * 0.8;
        }
        a *= vI * uOn * ${lightInFogGLSL('vDepth', 0.15)};
        if (a < 0.002) discard;
        gl_FragColor = vec4(vCol * a, 1.0);
        #include <display_color>
        gl_FragColor.rgb *= 1.0 + 3.0 * vFar;
      }`,
  });
}

/** záře všech lamp a zvlášť odlesky na zemi: obě geometrie čtou stejná data, odlesk jen z prvních lamp v pořadí */
export function glowGeometries(max: number): { glow: THREE.InstancedBufferGeometry; gloss: THREE.InstancedBufferGeometry } {
  const pos: number[] = [], kind: number[] = [], idx: number[] = [];
  // odraz na zemi (rovina XZ)
  const SEG = 10;
  pos.push(0, 0, 0); kind.push(0);
  for (let i = 0; i < SEG; i++) { const a = (i / SEG) * Math.PI * 2; pos.push(Math.cos(a), 0, Math.sin(a)); kind.push(0); }
  for (let i = 0; i < SEG; i++) idx.push(0, 1 + ((i + 1) % SEG), 1 + i);
  const onGround = idx.splice(0);
  // billboard (rovina XY)
  const b = pos.length / 3;
  pos.push(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0); kind.push(1, 1, 1, 1);
  idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx);
  for (const [name, n] of [['iBase', 3], ['iHead', 3], ['iPar', 3], ['iCol', 3]] as const) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n);
    a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(name, a);
  }
  g.instanceCount = 0;
  const gloss = new THREE.InstancedBufferGeometry();
  for (const name in g.attributes) gloss.setAttribute(name, g.attributes[name]);
  gloss.setIndex(onGround);
  gloss.instanceCount = 0;
  return { glow: g, gloss };
}

/** pod touto vlhkostí shader odlesk nekreslí (step v glowMaterial) */
const GLOSS_WET = 0.02;

/**
 * Pouliční lampy: jeden InstancedMesh na typ (kandelábr, stožár), záře jako jeden aditivní draw call.
 * Data po dlaždicích: addChunk(key, roads, areas) / removeChunk(key).
 */
/** kolik lamp `pump` přesadí mezi dvěma pohledy na hodiny */
const RESEAT_BATCH = 16;

export interface LampDetail { begin(): void; take(historic: boolean, x: number, y: number, z: number, yaw: number, d2: number): boolean; end(): void }

/** úseky výloh, které právě svítí na chodník (Buildings.shopGlow) */
export interface ShopGlow { open: (front: ShopFront) => ShopFront[] }
/** jas záře otevřené výlohy; stejný jako večerní podíl v shopLitShare, ulice tedy nejsou světlejší */
const OPEN_SHOP_LIGHT = 0.55;
/** dosah vzdálenější mapy světla od kamery s rezervou na její posun (m) */
const SHOP_MAP_REACH = 3300;

/** okolí hráče (m), jehož dlaždice dostanou lampy přednostně */
const LAMPS_FIRST = 120;

/** okolí kamery (m), po jehož vějířích se překreslí blízká mapa světla */
const NEAR_FANS = 110;

/** vzdálenost bodu od čtverce dlaždice; klíče mimo mřížku (voda) lampy ulic nemají */
function tileDistance(key: string, { x, z }: { x: number; z: number }): number {
  const [tx, tz] = key.split(',').map(Number);
  if (!Number.isInteger(tx) || !Number.isInteger(tz)) return Infinity;
  return Math.hypot(Math.max(tx * TILE_SIZE - x, 0, x - (tx + 1) * TILE_SIZE), Math.max(tz * TILE_SIZE - z, 0, z - (tz + 1) * TILE_SIZE));
}

/** jediná dlaždice vlastnící střed Vyšehradského tunelu, ať přesah silnice sousední dlaždice světla nezdvojí */
const TUNNEL_TILE = (() => {
  const c = tunnelCeilingLights[Math.floor(tunnelCeilingLights.length / 2)];
  return `${Math.floor(c.x / TILE_SIZE)},${Math.floor(c.z / TILE_SIZE)}`;
})();

export class StreetLamps {
  readonly group = new THREE.Group();
  /** 0 = zhasnuto, 1 = svítí (řídí CityLife podle slunce a počasí) */
  readonly on = { value: 0 };
  /** vlhkost silnic zvětšuje odlesk světla */
  readonly wet = { value: 0 };
  quality: LampQuality = 'high';
  nearby(x: number, z: number, radius = 3) { return this.index.query(x, z, radius); }
  /** roste s každou změnou lamp v okolí */
  revision = 0;

  /** Moderní lampa blíž než 2 m od paty trolejového stožáru: ve městě mívají společný sloup, svítidlo je na něm. */
  mastLamp(x: number, y: number, z: number): { x: number; z: number } | null {
    let best = MAST_REACH, found: Lamp | null = null;
    for (const lamp of this.index.query(x, z, MAST_REACH)) {
      const d = Math.hypot(lamp.x - x, lamp.z - z);
      if (d < best && lamp.style === LampStyle.Modern && !lamp.ceiling && !lamp.temporary && Math.abs(lamp.y - y) < 0.6) { best = d; found = lamp; }
    }
    return found;
  }

  /** Je v dosahu aktivního pouličního svítidla skutečně nějaká lampa? Používají to noční venkovní aktivity. */
  isLitNear(x: number, z: number, radius = 24): boolean {
    if (this.on.value < 0.2) return false;
    return this.index.query(x, z, radius).some((lamp) => !lamp.ceiling
      && Math.hypot(lamp.x - x, lamp.z - z) <= radius
      && (!lamp.id || !this.disabledUntil.has(lamp.id)));
  }

  /** Generic electric fixtures are the only fictional terminal targets; historic/gas lamps stay untouched. */
  terminalTargets(x: number, z: number, radius: number, now: number): {
    id: string; x: number; z: number; enabled: boolean; remaining: number; busy: boolean; effect: LampHackAction | null;
  }[] {
    const active = this.effectRemaining(now);
    return this.index.query(x, z, radius).filter((lamp) => !!lamp.id && !lamp.ceiling && lamp.style === LampStyle.Modern
      && Math.hypot(lamp.x - x, lamp.z - z) <= radius).map((lamp) => {
        const effect = this.effects.get(lamp.id!);
        const remaining = Math.max(0, (effect?.until ?? 0) - now);
        const busy = active > 0 && remaining === 0;
        return { id: lamp.id!, x: lamp.x, z: lamp.z, enabled: remaining === 0 && !busy, remaining, busy, effect: remaining > 0 ? effect!.action : null };
      });
  }

  effectRemaining(now: number): number {
    let remaining = 0;
    for (const effect of this.effects.values()) remaining = Math.max(remaining, effect.until - now);
    return Math.max(0, remaining);
  }

  effectAction(id: string, now: number): LampHackAction | null {
    const effect = this.effects.get(id);
    return effect && effect.until > now ? effect.action : null;
  }

  /** Start a local temporary visual effect; callers must revalidate target, range, and game mode. */
  temporarilyDisable(id: string, now: number, duration: number): boolean {
    return this.temporarilySet(id, 'off', now, duration);
  }

  temporarilySet(id: string, action: LampHackAction, now: number, duration: number): boolean {
    const lamp = this.lampsById.get(id);
    if (!lamp || lamp.style !== LampStyle.Modern || !Number.isFinite(now) || !Number.isFinite(duration) || duration <= 0 || this.effectRemaining(now) > 0) return false;
    this.effects.set(id, { action, startedAt: now, until: now + duration, on: true });
    if (action === 'off') this.disabledUntil.set(id, now + duration);
    this.changedVisual();
    return true;
  }

  /** Expire visual overrides using the continuous game clock; effects are never persisted. */
  updateEffects(now: number): void {
    let changed = false;
    this.effectNow = now;
    for (const [id, effect] of this.effects) {
      if (effect.until <= now || !this.lampsById.has(id)) { this.effects.delete(id); this.disabledUntil.delete(id); changed = true; continue; }
      if (effect.action === 'blink') {
        const phase = lampBlinkOn(effect.startedAt, now);
        if (phase !== effect.on) { effect.on = phase; changed = true; }
      }
    }
    if (changed) this.changedVisual();
  }

  /** cesty bez veřejného osvětlení (world.unlitPaths) */
  darkPaths: ReadonlySet<number> | undefined;
  /** průjezdný profil tramvají, do kterého se lampy nestaví */
  tramClear: TramClearance | null = null;
  private index = new GridIndex<Lamp>(100);
  private readonly lampsById = new Map<string, Lamp>();
  /** stojící lampy (ne zavěšené) do `r` m od bodu, pro skvrny u paty */
  forEachNear(x: number, z: number, r: number, cb: (x: number, y: number, z: number) => void): void {
    for (const l of this.index.query(x, z, r, [], false)) if (!l.ceiling && l.head === undefined && (l.x - x) ** 2 + (l.z - z) ** 2 < r * r) cb(l.x, l.y, l.z);
  }
  /** Dočasné vypnutí se ukládá jen v paměti a při odnačtení dlaždice zanikne. */
  private readonly effects = new Map<string, LampEffect>();
  /** Backwards-compatible diagnostic for the original blackout browser check. */
  readonly disabledUntil = new Map<string, number>();
  private effectNow = 0;
  // Pevné lampy nábřeží i lucerny mostů mají v rozmístění příznak bridge.
  private riverLights = new GridIndex<Lamp>(250);
  riverRevision = 0;
  lampsOverRiver(x: number, z: number) { return this.riverLights.query(x, z, 750, [], false); }

  private collisionCandidates: Lamp[] = [];

  /** Paty skutečně rozmístěných lamp, včetně těch, které teď nesvítí. */
  poleAt(x: number, z: number, y: number, radius: number): boolean {
    const near = this.collisionCandidates, r = radius + 0.16;
    this.index.query(x, z, r, near, false);
    const hit = near.some(l => Math.abs(l.y - y) < 1 && (l.x - x) ** 2 + (l.z - z) ** 2 < r * r);
    near.length = 0;
    return hit;
  }

  private readonly mapLights = new GridIndex<MapLight>(100);
  private shops = new GridIndex<ShopFront>(100);
  readonly light = new LampMap();
  /** podíl rozsvícených výloh (world/windowLights.ts) */
  private shopLit = 0;
  private shopGlow: ShopGlow | null = null;
  /** `glow` (Ultra): svítí jen otevřené provozovny, pak na společném podílu nezáleží. Mapa se překreslí, jen když se u výloh v jejím dosahu něco změnilo. */
  setShopLight(share: number, glow: ShopGlow | null): void {
    this.shopLit = glow ? OPEN_SHOP_LIGHT : share;
    if (glow === this.shopGlow) return;
    const was = this.shopGlow;
    this.shopGlow = glow;
    const same = (a: ShopFront[], b: ShopFront[]): boolean => a.length === b.length && a.every((f, i) => f.ax === b[i].ax && f.az === b[i].az && f.bx === b[i].bx && f.bz === b[i].bz);
    if (!was || !glow || this.shops.query(this.litAt.x, this.litAt.y, SHOP_MAP_REACH).some((f) => !same(was.open(f), glow.open(f)))) this.light.invalidate();
  }
  /** lampy v okolí, kterým chybí vějíř paprsků, od nejvzdálenější; null = po změně lamp zjistit znovu */
  private unlit: MapLight[] | null = null;
  private litAt = new THREE.Vector2(1e9, 0);
  private poles: THREE.InstancedMesh[];
  private poleEnabled: THREE.InstancedBufferAttribute[];
  private glow: THREE.Mesh;
  /** odlesky na mokré zemi, jen lampy do `gloss` metrů; za sucha se nekreslí */
  private gloss: THREE.Mesh;
  private glossGeo: THREE.InstancedBufferGeometry;
  private glowGeo: THREE.InstancedBufferGeometry;
  private lastPos = new THREE.Vector3(1e9, 0, 0);
  private lastYaw = 0;
  private fwd = new THREE.Vector3();
  private lastOn = -1;
  /** úroveň Ultra (city/ultra/streetDetail.ts) převezme stožáry u kamery; záře a světlo na zemi zůstávají */
  private detail: LampDetail | null = null;
  total = 0;

  constructor(private collision: Collision, private parking?: (key: string) => Float32Array | undefined,
    private excludeParking?: (key: string, excluded: Set<string>) => void) {
    this.group.name = 'streetLamps';
    const warm = new THREE.Color('#ffc27a'), led = new THREE.Color('#ffe3bd');
    this.poles = [
      new THREE.InstancedMesh(historicGeometry(), poleMaterial(this.on, warm), MAX_POLES),
      new THREE.InstancedMesh(modernGeometry(), poleMaterial(this.on, led), MAX_POLES),
    ];
    this.poleEnabled = this.poles.map((pole) => {
      const state = new THREE.InstancedBufferAttribute(new Float32Array(MAX_POLES), 1);
      pole.geometry.setAttribute('aLampEnabled', state);
      return state;
    });
    for (const m of this.poles) {
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
    }
    const { glow, gloss } = glowGeometries(MAX_GLOW), mat = glowMaterial(this.on, this.wet);
    this.glowGeo = glow;
    this.glossGeo = gloss;
    this.glow = new THREE.Mesh(glow, mat);
    this.gloss = new THREE.Mesh(gloss, mat);
    for (const m of [this.gloss, this.glow]) {
      m.frustumCulled = false;
      m.renderOrder = 2;
      m.visible = false;
      this.group.add(m);
    }
  }

  private chunks = new Map<string, { roads: RoadRec[]; areas: AreaRec[];
    bounds: ReturnType<typeof bboxOf>; lamps?: LampRec[]; baseLamps?: LampRec[];
    /** hřiště dlaždice s obalem: lampa dovnitř nepatří, stejně jako strom (planting.ts) */
    play: { a: AreaRec; b: ReturnType<typeof bboxOf> }[];
    collisions: Map<string, { minX: number; minZ: number; maxX: number; maxZ: number; hit: boolean }> }>();
  private baseIndex = new GridIndex<LampRec & { generatedBy: string }>(100);
  /** lampy vynechané pod mostovkou podle dlaždice: dál drží rozestup, aby se jinde žádná lampa nezměnila */
  private underDeck = new Map<string, LampRec[]>();
  private parkingQueue = new Set<string>();
  private parkingIndexes = new Map<string, { sources: (Float32Array | undefined)[]; index: ParkingView }>();
  private parkingParts = new WeakMap<Float32Array, ParkingPart>();
  private queue = new Set<string>();
  private initialQueue = new Set<string>();
  private deferredNeighbours: { key: string; lamps: LampRec[] }[] = [];
  /** `early` = první zveřejnění dlaždice u hráče dřív, než jsou hotoví sousedé; úplná fáze po něm proběhne znovu */
  private job: { key: string; phase: 'base' | 'parking'; early?: boolean; under?: LampRec[]; steps: Generator<void, LampRec[]> } | null = null;
  private waitingForPortals = false;
  /** lampy, pod kterými se mohl změnit povrch; `pump` je přesadí po dávkách v rozpočtu snímku */
  private reseatQueue: Lamp[] = [];

  /** První dlaždice mohou přijít dřív než silniční graf s vymezením nájezdů. */
  waitForPortals(settled: Promise<unknown>, ready: Promise<unknown> = settled): void {
    this.waitingForPortals = true;
    const resume = () => { this.waitingForPortals = false; };
    void settled.then((graph) => {
      resume();
      // graf po výpadku sítě: lampy mezitím stály bez zářezů u portálů
      if (graph === null) void ready.then((late) => { if (late) this.relayout(); });
    }, resume);
  }

  /** Rozmístí všechny dlaždice znovu; staré lampy svítí, dokud je nové nenahradí. */
  private relayout(): void {
    for (const [key, chunk] of this.chunks) {
      chunk.lamps = chunk.baseLamps = undefined; // i nezměněná poloha může mít novou výšku
      chunk.collisions.clear();
      this.enqueue(key);
      this.scheduleParking(key);
    }
  }

  /** roste s každou dlaždicí, které lampy přibyly nebo zmizely */
  layoutRevision = 0;
  /** stojí už v dlaždici skutečné lampy? */
  laidOut(key: string): boolean { return !!this.chunks.get(key)?.lamps; }
  /** Ultra z výšky: světla ulic mimo načtené dlaždice pro vzdálenou mapu (render/UltraFarLamps.ts) */
  farLights: ((x: number, z: number) => LightSource[]) | null = null;

  /** Zařadí rozmístění lamp dlaždice, výlohy vloží ihned. */
  addChunk(key: string, roads: RoadRec[], areas: AreaRec[], shops: ShopFront[] = []): void {
    const removedShops = this.shops.removeChunk(key);
    for (const s of shops) this.shops.add(key, s, (s.ax + s.bx) / 2, (s.az + s.bz) / 2);
    if (removedShops.length || shops.length) this.changed();
    const bounce = facadeBounce(areas);
    if (bounce.length) this.addMapLights('bounce:' + key, bounce.map((l) => ({ y: this.collision.terrain.heightAt(l.x, l.z), light: { ...l, fan: null } })));
    const bounds: ReturnType<typeof bboxOf> = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { p } of [...roads, ...areas.filter((a) => a.k === 'square')]) {
      const [x0, z0, x1, z1] = bboxOf(p);
      bounds[0] = Math.min(bounds[0], x0); bounds[1] = Math.min(bounds[1], z0);
      bounds[2] = Math.max(bounds[2], x1); bounds[3] = Math.max(bounds[3], z1);
    }
    const previous = this.chunks.get(key);
    this.chunks.set(key, { roads, areas, bounds, lamps: previous?.lamps, baseLamps: previous?.baseLamps, collisions: new Map(),
      play: areas.filter((a) => a.k.startsWith('pitch') || a.k === 'playground').map((a) => ({ a, b: bboxOf(a.p) })) });
    const canopy = ENTRANCE_LIGHTS.filter((l) => `${Math.floor(l.x / TILE_SIZE)},${Math.floor(l.z / TILE_SIZE)}` === key);
    if (canopy.length) this.addMapLights('vchod:' + key, canopy.map((l) => ({ y: this.collision.terrain.heightAt(l.x, l.z), first: true, light: { ...l, fan: null } })));
    if (key === TUNNEL_TILE) {
      this.addMapLights('vysehrad-tunel:' + key, tunnelCeilingLights.map((l) => ({
        y: l.y, ceiling: true, first: true,
        light: { x: l.x, z: l.z, h: 5.6, power: 0.18, color: [1.0, 0.85, 0.65], fan: null },
      })));
    }
    this.enqueue(key);
    this.scheduleParking(key);
    // Nová kolizní geometrie může změnit polohu i u sousední silnice.
    this.refreshNeighbours(key);
  }

  /** Počet čekajících dlaždic včetně rozpracované. */
  get pending(): number { return this.queue.size + this.parkingQueue.size + this.deferredNeighbours.length + this.reseatQueue.length; }

  /** Dlaždice do `r` m od bodu, které ještě žádné lampy nemají, od nejbližší. */
  private unlitTiles(at: { x: number; z: number }, r: number): string[] {
    const out: [string, number][] = [];
    for (const [key, chunk] of this.chunks) {
      if (chunk.lamps) continue;
      const d = tileDistance(key, at);
      if (d <= r) out.push([key, d]);
    }
    return out.sort((a, b) => a[1] - b[1]).map(([key]) => key);
  }

  /** Čeká u bodu načtená dlaždice na své první lampy? */
  missingNear(at: { x: number; z: number }): boolean { return this.unlitTiles(at, LAMPS_FIRST).length > 0; }

  private enqueue(key: string): void {
    if (!this.chunks.has(key)) return;
    this.queue.add(key);
    // A changed source invalidates only a parking pass that can use it.
    if (this.job?.phase === 'parking' &&
        (this.job.key === key || lampNeighbourKeys(this.job.key).includes(key))) this.job = null;
    if (!this.chunks.get(key)!.lamps) {
      this.initialQueue.add(key);
      // Nová dlaždice má přednost před již zahájeným přepočtem souseda.
      if (this.job?.phase === 'base' && !this.initialQueue.has(this.job.key)) this.job = null;
    }
    // Rozpracovaný výpočet mohl vidět starou geometrii nebo staré lampy.
    // Klíč zůstane na původním místě ve frontě.
    if (this.job?.key === key) this.job = null;
  }

  private refreshNeighbours(key: string, lamps?: LampRec[]): void {
    const [tx, tz] = key.split(',').map(Number);
    for (const neighbour of lampNeighbourKeys(key)) {
      const bounds = this.chunks.get(neighbour)?.bounds;
      if (!bounds) continue;
      const [x0, z0, x1, z1] = bounds;
      // Rezerva pokrývá odsazení od osy i největší rozestup kandidátů.
      const affects = lamps
        ? neighbour > key && lamps.some(({ x, z }) => x >= x0 - 35 && x <= x1 + 35 && z >= z0 - 35 && z <= z1 + 35)
        : x0 <= (tx + 1) * TILE_SIZE + 35 && x1 >= tx * TILE_SIZE - 35 &&
          z0 <= (tz + 1) * TILE_SIZE + 35 && z1 >= tz * TILE_SIZE - 35;
      if (!affects) continue;
      if (!lamps) {
        const cache = this.chunks.get(neighbour)!.collisions;
        // Rozpracovaný výpočet už má silnice sousedů přečtené, začne proto vždy znovu.
        let invalidated = this.job?.key === neighbour;
        for (const [id, b] of cache) {
          if (b.minX <= (tx + 1) * TILE_SIZE + LANE_REACH && b.maxX >= tx * TILE_SIZE - LANE_REACH &&
              b.minZ <= (tz + 1) * TILE_SIZE + LANE_REACH && b.maxZ >= tz * TILE_SIZE - LANE_REACH) {
            cache.delete(id);
            invalidated = true;
          }
        }
        if (!invalidated) continue;
      }
      this.enqueue(neighbour);
    }
  }

  private scheduleParking(key: string): void {
    if (!this.parking) return;
    for (const k of [key, ...lampNeighbourKeys(key)]) if (this.chunks.has(k)) this.parkingQueue.add(k);
  }

  private sameLamps(a: LampRec[] | undefined, b: LampRec[]): boolean {
    return !!a && a.length === b.length && a.every((lamp, i) => {
      const next = b[i];
      return lamp.x === next.x && lamp.z === next.z && lamp.style === next.style &&
        lamp.yaw === next.yaw && lamp.bridge === next.bridge;
    });
  }

  private startBase(key: string): void {
    const { roads, areas } = this.chunks.get(key)!;
    this.job = { key, phase: 'base', under: this.underDeck.get(key), steps: this.layoutSteps(key, roads, areas) };
  }

  /** Dlaždice u hráče bez lamp mají přednost před vším ostatním: po skoku by jinak ulice zůstala tmavá. */
  private startNearest(at: { x: number; z: number }): boolean {
    for (const key of this.unlitTiles(at, LAMPS_FIRST)) {
      if (this.queue.has(key)) { this.startBase(key); return true; }
      const lamps = this.chunks.get(key)!.baseLamps;
      if (!lamps || !this.parkingQueue.has(key)) continue;
      this.job = { key, phase: 'parking', early: true, steps: this.layoutParkingSteps(key, lamps) };
      return true;
    }
    return false;
  }

  /**
   * Základ a parkování dokončuje po dlaždicích s ohledem na místní závislosti. `at` = hráč: dlaždice do `LAMPS_FIRST`
   * od něj jdou první (pořadí nemění výsledné rozmístění).
   */
  pump(budgetMs: number, at?: { x: number; z: number }): void {
    if (this.waitingForPortals) return;
    const t0 = performance.now();
    const budget = Math.max(0.3, budgetMs);
    while (this.reseatQueue.length) {
      this.reseat(this.reseatQueue.splice(-RESEAT_BATCH));
      if (performance.now() - t0 >= budget) return;
    }
    do {
      if (this.deferredNeighbours.length) {
        const pending = this.deferredNeighbours;
        this.deferredNeighbours = [];
        for (const item of pending) this.refreshNeighbours(item.key, item.lamps);
      }
      if (!this.job && !(at && this.startNearest(at))) {
        // Vzdálená dlaždice nesmí bránit dokončení hotového sousedství.
        // Menší sousední klíče dokončí parkování nejdřív, aby se výsledek
        // nemusel po jejich pozdějším přesunu znovu zveřejňovat.
        const parkingKey = [...this.parkingQueue].sort().find(key => {
          if (!this.chunks.get(key)?.baseLamps || this.queue.has(key)) return false;
          return lampNeighbourKeys(key).every(neighbour => !this.queue.has(neighbour) &&
            (neighbour >= key || !this.parkingQueue.has(neighbour)));
        });
        if (parkingKey !== undefined) {
          const chunk = this.chunks.get(parkingKey)!;
          this.job = { key: parkingKey, phase: 'parking', steps: this.layoutParkingSteps(parkingKey, chunk.baseLamps!) };
        } else {
          const candidates = this.initialQueue.size ? this.initialQueue : this.queue;
          const key = budgetMs === Infinity ? [...candidates].sort()[0] : candidates.values().next().value;
          if (key === undefined) return;
          this.startBase(key);
        }
      }
      const r = this.job!.steps.next();
      if (!r.done) continue;
      const { key, phase, early, under: wasUnder } = this.job!;
      this.job = null;
      const chunk = this.chunks.get(key)!;
      if (early) { // klíč zůstává ve frontě parkování: polohy ověří znovu, až budou hotoví sousedé
        chunk.lamps = r.value;
        this.commit(key, r.value);
        continue;
      }
      if (phase === 'parking') {
        this.parkingQueue.delete(key);
        const old = chunk.lamps;
        // stejná místa: povrch pod nimi se mohl mezitím změnit
        if (this.sameLamps(old, r.value)) { this.reseatQueue.push(...this.index.itemsOf(key)); continue; }
        chunk.lamps = r.value;
        this.commit(key, r.value);
        // Přesuny nemění základní rozvržení. Jen následníci mohou potřebovat
        // znovu ověřit odstup od výsledných poloh menšího klíče.
        for (const neighbour of lampNeighbourKeys(key))
          if (neighbour > key && this.chunks.has(neighbour)) this.parkingQueue.add(neighbour);
        continue;
      }
      this.queue.delete(key);
      this.initialQueue.delete(key);
      const old = chunk.baseLamps;
      // Sousedé drží rozestup i od světel bez sloupu (underDeck): jejich změna se hlásí, i když sloupy zůstaly stejné.
      const positions = (lamps: LampRec[]) => new Set(lamps.map(({ x, z }) => `${x},${z}`));
      const was = [...old ?? [], ...wasUnder ?? []], now = [...r.value, ...this.underDeck.get(key) ?? []];
      const before = positions(was), after = positions(now);
      const changed = [
        ...was.filter(({ x, z }) => !after.has(`${x},${z}`)),
        ...now.filter(({ x, z }) => !before.has(`${x},${z}`)),
      ];
      if (changed.length) this.deferredNeighbours.push({ key, lamps: changed });
      if (this.sameLamps(old, r.value)) { this.reseatQueue.push(...this.index.itemsOf(key)); continue; }
      chunk.baseLamps = r.value;
      this.baseIndex.removeChunk(key);
      for (const lamp of r.value) this.baseIndex.add(key, { ...lamp, generatedBy: key }, lamp.x, lamp.z);
      // Nezobrazuj mezistav: při parkování zůstává stará poloha viditelná,
      // dokud není hotové celé nové rozvržení dané dlaždice.
      if (!this.parking) {
        chunk.lamps = r.value;
        this.commit(key, r.value);
      }
      this.scheduleParking(key);
    } while (performance.now() - t0 < budget);
  }

  private blockedFor(key: string) {
    const { collisions, play } = this.chunks.get(key)!;
    const col = this.collision;
    return (x: number, z: number, cx: number, cz: number, bridge = false, pastRamp = false) => {
      // na mostě stojí lampa na mostovce: voda pod ní nevadí a překážky se hledají ve výšce mostovky
      if (!bridge && (col.terrain.isWater(x, z) || col.terrain.isPortalCut(x, z)
          || col.insideBuildingPassage?.(x, z))) return true;
      // pod zastřešenou lodžií Valdštejnské saly terreny nemá stát pouliční lampa
      if (!bridge && inWallensteinLoggia(x, z)) return true;
      // vchody nahrazených památek zůstávají volné
      if (!bridge && inEntrance(x, z)) return true;
      // kluziště, pouť ani vánoční trh nesmějí mít lampu uvnitř; celý rok, aby se lampy po sezóně nestěhovaly
      if (!bridge && temporarySiteAt(x, z, 0.4)) return true;
      if (!bridge && play.some(({ a, b }) => x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && pointInArea(x, z, a))) return true;
      const id = `${x},${z},${cx},${cz},${bridge},${pastRamp}`, cached = collisions.get(id);
      if (cached) return cached.hit;
      const y = (bridge ? col.groundAt(cx, cz, Infinity).y : col.terrain.heightAt(x, z)) + 1, len = Math.hypot(x - cx, z - cz);
      let hit = false;
      if (len > 0.1) hit = col.rayDistance(cx, cz, x + (x - cx) / len * 0.5, z + (z - cz) / len * 0.5, y, true, y, -1, pastRamp) < len + 0.45;
      hit ||= col.resolve(x, z, 0.35, y, 2, undefined, false, true).hit || !!this.tramClear?.blocked(x, z, LAMP_R - 0.08, bridge, RAIL_OVERHANG)
        // mezi kolejemi pražské lampy nestojí, viz docs/visuals/lampy-u-koleji.md
        || !!this.tramClear?.between(x, z);
      collisions.set(id, { minX: Math.min(x, cx), minZ: Math.min(z, cz), maxX: Math.max(x, cx), maxZ: Math.max(z, cz), hit });
      return hit;
    };
  }

  /** Silnice sousedních dlaždic, za každou jedno pole. */
  private roadsAround(key: string): RoadRec[][] {
    return lampNeighbourKeys(key).flatMap((k) => { const c = this.chunks.get(k); return c ? [c.roads] : []; });
  }

  private *layoutSteps(key: string, roads: RoadRec[], areas: AreaRec[]): Generator<void, LampRec[]> {
    const { bounds: [x0, z0, x1, z1] } = this.chunks.get(key)!;
    const radius = Math.max(x1 - x0, z1 - z0) / 2 + 30;
    const existing = Number.isFinite(x0) ? [
      ...this.index.query((x0 + x1) / 2, (z0 + z1) / 2, radius)
        .filter(l => !l.ceiling && !l.temporary && l.generatedBy === undefined),
      ...this.baseIndex.query((x0 + x1) / 2, (z0 + z1) / 2, radius)
        .filter(l => l.generatedBy < key),
      ...[...this.underDeck].flatMap(([from, list]) => from < key ? list : []),
    ] : [];
    const tram = this.tramClear;
    const lamps = yield* layoutLampsSteps(roads, areas, {
      existing, blocked: this.blockedFor(key), around: this.roadsAround(key), unlit: this.darkPaths, deck: (x, z) => this.collision.bridges.deckAt(x, z) !== null,
      hitsRoad: (lamp, x, z, ground) => this.hitsRoad(lamp, x, z, ground),
      fit: tram ? (x, z, ox, oz, bridge) => tram.fit(x, z, ox, oz, LAMP_R, (px, pz) => !onRoad(roads, px, pz) && !tram.between(px, pz), bridge) : undefined,
    });
    const under: LampRec[] = [];
    const blocked = this.blockedFor(key), around = [roads, ...this.roadsAround(key)];
    // posun podél obruby běží až po rozmístění, rozestup proto musí ohlídat sám
    const taken = new Set<{ x: number; z: number }>([...existing, ...lamps]);
    const move = (from: LampRec, to: LampRec) => { taken.delete(from); taken.add(to); return [to]; };
    const standing = lamps.flatMap(l => {
      if (this.hitsRailDeck(l, l.x, l.z) || this.hitsStrakonickaDeck(l, l.x, l.z)) return [];
      const above = this.hitsDeckAbove(l, l.x, l.z);
      if (!this.collision.bridges?.noPoleAt?.(l.x, l.z)) {
        if (!above) return [l];
        // Zvednutá deska dřív ležela u země a stožár se jí vyhnul podél obruby; udělá to i teď.
        const moved = (this.collision.bridges?.underRaisedDeck?.(l.x, l.z) ? this.alongCurb(l, blocked, around, taken) : null)
          ?? this.besideRailDeck(l, blocked, around, taken);
        if (moved) return move(l, moved);
      } else {
        const moved = this.besideNarrowDeck(l, above, blocked, around, taken);
        if (moved) return move(l, moved);
      }
      under.push(l);
      return [];
    });
    this.underDeck.set(key, under);
    // Sloup pod mostovkou nestojí, ale ulice pod mostem nesmí potmět: jeho světlo na zemi zůstane.
    this.addMapLights('deck:' + key, under.map(l => ({ y: this.collision.groundAt(l.x, l.z, this.collision.standAt(l.x, l.z) + 0.5).y, light: lightOf(l) })));
    return standing;
  }

  /**
   * Lampa v půdorysu úzké lávky: pod dost vysokou deskou zůstane, na zemi v místě rampy nebo pod nízkou deskou se
   * posune těsně vedle. Lampy na samotné lávce (`bridge`) a místa bez volného boku lampu nedostanou.
   */
  private besideNarrowDeck(lamp: LampRec, above: boolean, blocked: NonNullable<Parameters<typeof layoutLampsSteps>[2]>['blocked'],
    around: readonly RoadRec[][], taken: ReadonlySet<{ x: number; z: number }>): LampRec | null {
    if (lamp.bridge) return null;
    const bridges = this.collision.bridges, deck = bridges.deckAt(lamp.x, lamp.z);
    if (!above && deck !== null && deck > this.footHeight(lamp).y + DECK_STEP) return lamp;
    for (const [x, z] of bridges.besideDeck?.(lamp.x, lamp.z) ?? []) {
      const moved = { ...lamp, x, z };
      if (this.spaced(moved, lamp, taken) && this.freeSpot(moved, blocked, around)) return moved;
    }
    return null;
  }

  /** Posunutá lampa drží rozestup od ostatních, i od těch posunutých před ní. */
  private spaced(moved: LampRec, from: LampRec, taken: ReadonlySet<{ x: number; z: number }>): boolean {
    for (const o of taken) if (o !== from && Math.hypot(o.x - moved.x, o.z - moved.z) < 10) return false;
    return true;
  }

  /** Nejbližší volné místo podél obruby (kolmo na vyložení ramene). */
  private alongCurb(lamp: LampRec, blocked: NonNullable<Parameters<typeof layoutLampsSteps>[2]>['blocked'],
    around: readonly RoadRec[][], taken: ReadonlySet<{ x: number; z: number }>): LampRec | null {
    const ux = Math.cos(lamp.yaw), uz = -Math.sin(lamp.yaw);
    for (let d = 2; d <= 20; d += 2) for (const s of [d, -d]) {
      const moved = { ...lamp, x: Math.round((lamp.x + ux * s) * 10) / 10, z: Math.round((lamp.z + uz * s) * 10) / 10 };
      if (this.spaced(moved, lamp, taken) && this.freeSpot(moved, blocked, around)) return moved;
    }
    return null;
  }

  /**
   * Lampa pod širokými mosty na Otakarově se na výšku nevejde: postaví se na nejbližší místo do 8 m, kde se vejde
   * celá i s ramenem. Dál se neposouvá, aby podjezd nezůstal bez světla.
   */
  private besideRailDeck(lamp: LampRec, blocked: NonNullable<Parameters<typeof layoutLampsSteps>[2]>['blocked'],
    around: readonly RoadRec[][], taken: ReadonlySet<{ x: number; z: number }>): LampRec | null {
    if (lamp.bridge || Math.abs(lamp.x - 1480) > 110 || Math.abs(lamp.z - 2362) > 110) return null;
    for (let distance = 1; distance <= 8; distance += .5) for (let turn = 0; turn < 16; turn++) {
      const x = lamp.x + Math.sin(turn * Math.PI / 8) * distance, z = lamp.z + Math.cos(turn * Math.PI / 8) * distance;
      const moved = { ...lamp, x, z };
      if (this.spaced(moved, lamp, taken) && this.freeSpot(moved, blocked, around)
        && this.reachable(lamp, moved, blocked, around)) return moved;
    }
    return null;
  }

  /** Z původní paty se na náhradní místo dojde bez přechodu vozovky a bez zdi v cestě. */
  private reachable(from: LampRec, to: LampRec, blocked: NonNullable<Parameters<typeof layoutLampsSteps>[2]>['blocked'],
    around: readonly RoadRec[][]): boolean {
    if (blocked?.(from.x, from.z, to.x, to.z)) return false;
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) * 2);
    return Array.from({ length: steps }, (_, i) => (i + 1) / steps).every((t) =>
      !around.some(roads => onRoad(roads, from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t)));
  }

  /** Smí stožár stát na náhradním místě? */
  private freeSpot(lamp: LampRec, blocked: NonNullable<Parameters<typeof layoutLampsSteps>[2]>['blocked'],
    around: readonly RoadRec[][]): boolean {
    const { x, z } = lamp;
    return !this.collision.bridges.noPoleAt?.(x, z) && !blocked?.(x, z, x, z) && !around.some(roads => onRoad(roads, x, z))
      && !this.hitsRoad(lamp, x, z) && !this.hitsDeckAbove(lamp, x, z) && !this.hitsRailDeck(lamp, x, z)
      && !this.hitsStrakonickaDeck(lamp, x, z) && !this.headInDeck(lamp);
  }

  /** Rameno a svítidlo (až 1,83 m od stožáru) by od přesunuté paty zasáhly do nízké desky vedle. */
  private headInDeck(lamp: LampRec): boolean {
    const bridges = this.collision.bridges, base = this.footHeight(lamp).y;
    const top = base + (lamp.style === LampStyle.Modern ? 8.15 : 5.16), dx = Math.sin(lamp.yaw), dz = Math.cos(lamp.yaw);
    return [0.6, 1.2, 1.83].some((distance) => {
      const x = lamp.x + dx * distance, z = lamp.z + dz * distance, deck = bridges.deckAt(x, z);
      return deck !== null && deck > base + DECK_STEP && (bridges.railSoffitAt?.(x, z) ?? deck - DECK_DEPTH) <= top;
    });
  }

  private hitsRoad(lamp: LampRec, x: number, z: number, groundLane = false): boolean {
    const col = this.collision;
    const road = col.bridges?.roadwayAt?.(x, z);
    if (road === undefined && !groundLane) return false;
    const base = col.groundAt(x, z, lamp.bridge ? Infinity : col.standAt(x, z) + 0.5).y;
    if (groundLane && Math.abs(base - col.terrain.heightAt(x, z)) < 1) return true;
    return road !== undefined && road >= base - 1 && road <= base + (lamp.style === LampStyle.Modern ? 8.15 : 5.16);
  }

  /**
   * Stožár by prošel mostovkou nad sebou: taková lampa se neosadí, u všech podjezdů stejně. Lampy na mostech se
   * nemění (stojí na horní desce) a deska v úrovni paty je nájezd nebo chodník, ne strop.
   */
  private hitsDeckAbove(lamp: LampRec, x: number, z: number): boolean {
    if (lamp.bridge) return false;
    const col = this.collision, deck = col.bridges?.deckAt?.(x, z);
    if (deck === undefined || deck === null) return false;
    const base = this.footHeight({ ...lamp, x, z }).y;
    if (deck <= base + DECK_STEP) return false;
    return (col.bridges.railSoffitAt?.(x, z) ?? deck - DECK_DEPTH) <= base + (lamp.style === LampStyle.Modern ? 8.15 : 5.16);
  }

  private hitsStrakonickaDeck(lamp: LampRec, x: number, z: number): boolean {
    if (lamp.bridge || !strakonickaLampArea(x, z)) return false;
    const col = this.collision;
    const base = this.footHeight({ ...lamp, x, z }).y;
    const top = base + (lamp.style === LampStyle.Modern ? 8.15 : 5.16);
    const dx = Math.sin(lamp.yaw), dz = Math.cos(lamp.yaw);
    // Patka i vyložené svítidlo musejí zůstat pod deskou.
    for (const distance of [0, 0.6, 1.2, 1.83]) {
      const px = x + dx * distance, pz = z + dz * distance;
      const deck = col.bridges.deckAt(px, pz);
      if (deck === null || deck <= base + 0.25) continue;
      if ((col.bridges.railSoffitAt(px, pz) ?? deck - slabDepth) <= top) return true;
    }
    return false;
  }

  /** Stejná zkouška pro původní polohu i případný posun při parkování. */
  private hitsRailDeck(lamp: LampRec, x: number, z: number): boolean {
    if (x < -883 || x > -147 || z < 2190 || z > 2400) return false;
    const col = this.collision, modern = lamp.style === LampStyle.Modern;
    const base = this.footHeight({ ...lamp, x, z }).y;
    const top = base + (modern ? 8.15 : 5.16);
    // Průmět celé hlavy (konec 1,83 m od osy), s rezervou pro šířku svítidla.
    const dx = Math.sin(lamp.yaw), dz = Math.cos(lamp.yaw);
    for (let i = modern ? -1 : -2; i <= (modern ? 10 : 2); i++) {
      for (const side of [-0.36, 0, 0.36]) {
        const px = x + dx * i * 0.19 + dz * side, pz = z + dz * i * 0.19 - dx * side;
        const under = col.bridges?.railSoffitAt?.(px, pz);
        if (under !== undefined && under <= top && (col.bridges.deckAt(px, pz) ?? -Infinity) > base) return true;
      }
    }
    return false;
  }

  /** Index každého zdrojového pole sdílejí všechny sousední dlaždice. */
  private parkingViewFor(key: string): ParkingView {
    const sources = [key, ...lampNeighbourKeys(key)].map(k => this.parking!(k));
    const cached = this.parkingIndexes.get(key);
    if (cached && cached.sources.every((source, i) => source === sources[i])) return cached.index;
    const parts: ParkingPart[] = [];
    for (const cars of new Set(sources)) {
      if (!cars?.length) continue;
      let part = this.parkingParts.get(cars);
      if (!part) {
        let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
        for (let i = 0; i + 2 < cars.length; i += 3) {
          minX = Math.min(minX, cars[i]); maxX = Math.max(maxX, cars[i]);
          minZ = Math.min(minZ, cars[i + 1]); maxZ = Math.max(maxZ, cars[i + 1]);
        }
        part = { index: new ParkingIndex([cars]), minX, minZ, maxX, maxZ };
        this.parkingParts.set(cars, part);
      }
      parts.push(part);
    }
    const near = (p: ParkingPart, x: number, z: number, range: number) =>
      x + range >= p.minX && x - range <= p.maxX && z + range >= p.minZ && z - range <= p.maxZ;
    const footprint = Math.hypot(PARKING_HALF_LENGTH, PARKING_HALF_WIDTH);
    const index: ParkingView = {
      nearby: (x, z, range) => {
        const found: ReturnType<ParkingIndex['nearby']> = [];
        for (const p of parts) if (near(p, x, z, range)) found.push(...p.index.nearby(x, z, range));
        return found;
      },
      hasConflict: (x, z, radius = 0) => {
        const range = footprint + radius;
        for (const p of parts) if (near(p, x, z, range) && p.index.hasConflict(x, z, radius)) return true;
        return false;
      },
      conflicts: (x, z, radius = 0) => {
        const range = footprint + radius, found = new Set<string>();
        for (const p of parts) if (near(p, x, z, range))
          for (const slot of p.index.conflicts(x, z, radius)) found.add(slot);
        return [...found];
      },
    };
    this.parkingIndexes.set(key, { sources, index });
    return index;
  }

  private *layoutParkingSteps(key: string, baseLamps: LampRec[]): Generator<void, LampRec[]> {
    const lamps = [...baseLamps];
    const parking = this.parkingViewFor(key);
    const blocked = this.blockedFor(key);
    const grid = new Map<number, LampRec[]>();
    const cellAt = (x: number, z: number) => (x + 32768) * 65536 + z + 32768;
    const cell = (x: number, z: number) => cellAt(Math.floor(x / 12), Math.floor(z / 12));
    const put = (l: LampRec) => { const k = cell(l.x, l.z); const a = grid.get(k) ?? []; a.push(l); grid.set(k, a); };
    let gridReady = false;
    const spaced = (x: number, z: number, current: LampRec) => {
      const gx = Math.floor(x / 12), gz = Math.floor(z / 12);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++)
        for (const other of grid.get(cellAt(gx + dx, gz + dz)) ?? [])
          if (other !== current && (other.x - x) ** 2 + (other.z - z) ** 2 < 144) return false;
      return true;
    };
    const excluded = new Set<string>();
    let lanesAt: ReturnType<typeof roadwaysAt> | null = null;
    for (let i = 0; i < lamps.length; i++) {
      const lamp = lamps[i];
      // Most lamps do not touch a parking footprint and need no extra step.
      if (lamp.bridge || !parking.hasConflict(lamp.x, lamp.z, 0.21)) continue;
      if (!gridReady) {
        const { bounds: [x0, z0, x1, z1] } = this.chunks.get(key)!;
        const existing = Number.isFinite(x0) ? this.index
          .query((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2 + 30)
          .filter(l => !l.ceiling && !l.temporary && (l.generatedBy === undefined || l.generatedBy < key)) : [];
        for (const l of [...existing, ...lamps]) put(l);
        gridReady = true;
      }
      const outward: [number, number] = [-Math.sin(lamp.yaw), -Math.cos(lamp.yaw)];
      lanesAt ??= roadwaysAt([this.chunks.get(key)!.roads, ...this.roadsAround(key)]);
      // Lampa u kraje úzké ulice může ve vlastní vozovce stát už teď, do jiné se posunout nesmí.
      const lanes = lanesAt, own = lanes(lamp.x, lamp.z);
      const result = relocateLampForParking(lamp, {
        parking, outward, tangent: [outward[1], -outward[0]],
        valid: (x, z) => spaced(x, z, lamp) && !this.hitsRoad(lamp, x, z) && !this.hitsRailDeck(lamp, x, z) && !this.hitsStrakonickaDeck(lamp, x, z) && !this.hitsDeckAbove(lamp, x, z)
          && !lanes(x, z, 0.5).length && lanes(x, z).every((id) => own.includes(id)) && !blocked(x, z, x - outward[0], z - outward[1]),
      });
      if (result.lamp !== lamp) {
        const bucket = grid.get(cell(lamp.x, lamp.z))!; bucket.splice(bucket.indexOf(lamp), 1);
        put(result.lamp);
      }
      lamps[i] = result.lamp;
      result.excluded.forEach(slot => excluded.add(slot));
      if (result.lamp !== lamp) yield;
    }
    this.excludeParking?.(key, excluded);
    return lamps;
  }

  /** Polohy světelných hlav v okolních buňkách pro noční hmyz. Svítidla průchodů mají výšku jen pro mapu světel, můry by u nich kroužily nízko nad dlažbou. */
  nearbyHeads(x: number, z: number) {
    return this.index.query(x, z, 30).filter(l => !l.ceiling).map(l => ({ x: l.light.x, y: l.y + l.light.h, z: l.light.z }));
  }

  /** Rozhoduje skutečná výška paty, ne příznak bridge (mají jej i pevné lampy na nábřeží).
   * U stožáru na samé hraně může být nad deskou jen vyložené svítidlo. */
  private setLightLayer(x: number, z: number, y: number, light: LightSource): void {
    const { bridges, terrain } = this.collision;
    const deck = bridges?.deckAt?.(x, z) ?? bridges?.deckAt?.(light.x, light.z);
    if (deck != null && Math.abs(y - deck) <= 1) {
      light.layer = y - terrain.heightAt(x, z) > 1 ? 'bridge' : 'both';
    }
  }

  /**
   * Výška paty na kreslené ploše. `groundAt` mimo ulice čte plynulou výšku mřížky, terén se ale kreslí po
   * trojúhelnících (na svahu o metr jinde) a chodník leží o `footLift` výš. Mostovka a lampy na mostech se nemění.
   */
  private footHeight(l: LampRec): { ground: number; y: number } {
    const col = this.collision, ground = col.groundAt(l.x, l.z, l.bridge ? Infinity : col.standAt(l.x, l.z) + 0.5);
    let y = ground.y;
    if (!l.bridge && !ground.bridge && !ground.water) {
      const lift = col.footLift?.(l.x, l.z, y);
      y = lift ? y + lift : col.terrain.drawnAt?.(l.x, l.z, y) ?? y;
    }
    return { ground: ground.y, y };
  }

  /** Pozdě dodaný chodník nebo deska v `rect`: paty lamp, které v něm stojí, ověří `pump`. */
  reseatIn(rect: { minX: number; minZ: number; maxX: number; maxZ: number }): void {
    // footing.at interpoluje mezi středy buněk, dosah tak přesahuje hranu dlaždice o buňku
    const minX = rect.minX - FOOTING_CELL, minZ = rect.minZ - FOOTING_CELL, maxX = rect.maxX + FOOTING_CELL, maxZ = rect.maxZ + FOOTING_CELL;
    for (const l of this.index.query((minX + maxX) / 2, (minZ + maxZ) / 2, Math.hypot(maxX - minX, maxZ - minZ) / 2))
      if (l.generatedBy && l.x >= minX && l.x <= maxX && l.z >= minZ && l.z <= maxZ) this.reseatQueue.push(l);
  }

  /** Lampám, kterým se změnila výška paty, upraví sloup, překážku a kužel; ostatní nechá i s vějíři. */
  private reseat(lamps: Lamp[]): void {
    const relayout = new Set<string>();
    let moved = false;
    for (const l of lamps) {
      // mezitím ji mohlo nahradit nové rozmístění
      if (l.bridge || !l.generatedBy || this.lampsById.get(l.id!) !== l) continue;
      const { ground, y } = this.footHeight(l);
      if (Math.abs(y - l.y) < 0.01) continue;
      l.y = y;
      l.light = lightOf(l);
      this.setLightLayer(l.x, l.z, ground, l.light);
      if (l.pole) { l.pole.base = y; l.pole.top = y + 2.2; }
      moved = true;
      // vyšší pata mohla dostat stožár do mostovky: takovou dlaždici rozmístí znovu
      if (this.hitsDeckAbove(l, l.x, l.z) || this.hitsStrakonickaDeck(l, l.x, l.z) || this.hitsRailDeck(l, l.x, l.z)) relayout.add(l.generatedBy);
    }
    if (!moved) return;
    for (const key of relayout) { this.enqueue(key); this.scheduleParking(key); }
    this.layoutRevision++;
    this.changed();
  }

  private commit(key: string, lamps: LampRec[]): void {
    this.layoutRevision++; // tady, ať ji zvedne i předběžné zveřejnění u hráče
    this.removeLamps(key, new Set(lamps.map((l) => lampId(l.x, l.z, l.style))));
    const col = this.collision;
    const vehiclePoles: { x: number; z: number; radius: number; base: number; top: number }[] = [];
    for (const l of lamps) {
      const { ground, y } = this.footHeight(l);
      const lamp: Lamp & { id: string } = { ...l, generatedBy: key, id: lampId(l.x, l.z, l.style), y, light: lightOf(l) };
      this.setLightLayer(l.x, l.z, ground, lamp.light); // vrstva mapy světel podle země, ne podle kreslené paty
      this.index.add(key, lamp, l.x, l.z);
      this.lampsById.set(lamp.id, lamp);
      const pole = { x: l.x, z: l.z, radius: l.style === LampStyle.Historic ? 0.21 : 0.13, base: y, top: y + 2.2 };
      vehiclePoles.push(pole);
      lamp.pole = pole;
      if (l.bridge) { this.riverLights.add(key, lamp, l.x, l.z); this.riverRevision++; }
    }
    this.collision.addVehicleObstacles(`lamps:${key}`, vehiclePoles);
    this.total += lamps.length;
    this.changed();
  }

  /** Pevná poloha a výška; `layerBaseY` je pata soklu pro přiřazení do mapy světel. `power` = podíl běžného jasu svítidla; `temporary` = dočasná stavba (kluziště): v řece se neodráží, nemá stožár, který by zastavil auto, a neposouvá pouliční lampy. Je-li zadáno `head`, elektrickou lucernu už kreslí model mostu; zde jen světlo a záře. */
  addFixed(key: string, lamps: { x: number; z: number; y: number; layerBaseY?: number; style?: LampStyle; yaw?: number; head?: number; power?: number; halo?: number; temporary?: true }[]): void {
    if (this.index.hasChunk(key)) this.removeChunk(key);
    const vehiclePoles: { x: number; z: number; radius: number; base: number; top: number }[] = [];
    for (const l of lamps) {
      const rec = { x: l.x, z: l.z, y: l.y, style: l.style ?? LampStyle.Historic, yaw: l.yaw ?? 0, bridge: true, head: l.head, halo: l.halo };
      const lamp = { ...rec, id: lampId(rec.x, rec.z, rec.style), light: { ...lightOf(rec), power: LIGHT[rec.style].power * (l.power ?? 1) }, ...(l.temporary && { temporary: true as const }) };
      this.setLightLayer(l.x, l.z, l.layerBaseY ?? lamp.y, lamp.light);
      this.index.add(key, lamp, l.x, l.z);
      this.lampsById.set(lamp.id, lamp);
      if (l.temporary) continue;
      vehiclePoles.push({ x: l.x, z: l.z, radius: rec.style === LampStyle.Historic ? 0.21 : 0.13, base: l.y, top: l.y + 2.2 });
      this.riverLights.add(key, lamp, l.x, l.z);
      this.riverRevision++;
    }
    this.collision.addVehicleObstacles(`lamps:${key}`, vehiclePoles);
    this.total += lamps.length;
    this.changed();
  }

  /** Svítidlo je součástí domu nebo mostu. Přidává jen světlo a volitelnou záři, bez stožáru a odlesku. */
  addPassageLights(key: string, lamps: { x: number; z: number; y: number; h?: number; power?: number; fan?: Float32Array; color?: LightSource['color']; halo?: number }[]): void {
    if (!lamps.length) return;
    if (this.index.hasChunk(key)) this.removeChunk(key);
    for (const { x, z, y, h = 2.3, power = 0.95, fan = null, color = [1, 0.81, 0.55] as const, halo } of lamps) {
      const light: LightSource = { x, z, h, power, color, fan };
      this.setLightLayer(x, z, y, light);
      this.index.add(key, { x, z, y, style: LampStyle.Historic, yaw: 0, bridge: false, ceiling: true, head: h, halo, light }, x, z);
    }
    this.total += lamps.length;
    this.changed();
  }

  removeChunk(key: string): void {
    this.layoutRevision++;
    this.parkingIndexes.delete(key);
    this.baseIndex.removeChunk(key);
    this.parkingQueue.delete(key);
    // Sousedé drželi od těchto poloh rozestup; vyřazený kandidát nemá záznam kolize, proto se hlásí polohy.
    const gone = [...this.chunks.get(key)?.baseLamps ?? [], ...this.underDeck.get(key) ?? []];
    if (this.chunks.delete(key)) {
      this.scheduleParking(key);
      this.excludeParking?.(key, new Set());
      this.queue.delete(key);
      this.initialQueue.delete(key);
      if (this.job?.key === key) this.job = null;
      this.refreshNeighbours(key);
      this.refreshNeighbours(key, gone);
    }
    this.removeLamps(key);
    this.removeMapLights('bounce:' + key);
    this.removeMapLights('deck:' + key);
    this.underDeck.delete(key);
    this.removeMapLights('vysehrad-tunel:' + key);
    this.removeMapLights('vchod:' + key);
    this.shops.removeChunk(key);
    this.changed();
  }

  private removeLamps(key: string, keepEffects?: ReadonlySet<string>): void {
    this.collision.removeVehicleObstacles(`lamps:${key}`);
    const removed = this.index.removeChunk(key);
    this.total -= removed.length;
    for (const lamp of removed) {
      if (!lamp.id || this.lampsById.get(lamp.id) !== lamp) continue;
      this.lampsById.delete(lamp.id);
      if (!keepEffects?.has(lamp.id)) {
        this.effects.delete(lamp.id);
        this.disabledUntil.delete(lamp.id);
      }
    }
    if (this.riverLights.removeChunk(key).length) this.riverRevision++;
  }

  private changed(): void {
    this.revision++;
    this.lastPos.set(1e9, 0, 0);
    this.unlit = null;
    this.light.invalidate();
  }

  /** A blink changes only the raster contribution; its precomputed ray fan stays valid. */
  private changedVisual(): void {
    this.lastPos.set(1e9, 0, 0);
    this.light.invalidate();
  }

  private lampOn(id: string | undefined, now = this.effectNow): boolean {
    if (!id) return true;
    const effect = this.effects.get(id);
    if (!effect || effect.until <= now) return true;
    return effect.action === 'off' ? false : effect.on;
  }

  /** Podhled: pouze zdroj pro mapu, bez stožáru, záře a vlivu na rozmístění lamp. */
  addMapLights(key: string, lamps: MapLight[]): void {
    this.mapLights.removeChunk(key);
    for (const l of lamps) this.mapLights.add(key, l, l.light.x, l.light.z);
    this.invalidateMapLights();
  }

  removeMapLights(key: string): void {
    if (this.mapLights.removeChunk(key).length) this.invalidateMapLights();
  }

  private allMapLights(x: number, z: number, r: number): MapLight[] {
    // Lampy jsou v indexu jako body, každá tedy jen v jedné buňce a hlídat opakování není potřeba.
    return this.mapLights.query(x, z, r, this.index.query(x, z, r, [], false), false);
  }

  private invalidateMapLights(): void {
    this.unlit = null;
    this.light.invalidate();
  }

  /**
   * Světlo na zemi: dopočítá vějíře paprsků lamp v okolí (od nejbližších, nejvýš `budgetMs`) a překreslí mapu.
   * `outdoors` = false v interiéru a metru, kde tytéž materiály postav světlo ulice nemají.
   */
  updateLight(renderer: THREE.WebGLRenderer, cam: THREE.Vector3, outdoors: boolean, budgetMs: number, fire: LightSource | null = null, work: LightSource | null = null): void {
    const lit = this.on.value > 0.02 && outdoors;
    // Mokré odlesky se kreslí jen uvnitř vodních map povrchu; mokro nesmí plošně přidávat jas lamp.
    lampUniforms.uLampK.value.set(lit ? this.on.value : 0, lit ? this.on.value * this.shopLit : 0, 0);
    if (!lit) {
      // jen ve dne (lampy úplně zhasnuté), v interiéru v noci mapy zůstanou
      if (this.on.value === 0) this.light.release(renderer);
      return;
    }
    if (!this.unlit || Math.hypot(cam.x - this.litAt.x, cam.z - this.litAt.y) > 60) {
      this.litAt.set(cam.x, cam.z);
      const d = ({ light: { x, z } }: MapLight) => (x - cam.x) ** 2 + (z - cam.z) ** 2;
      this.unlit = this.allMapLights(cam.x, cam.z, 460).filter((l) => !l.light.fan).sort((a, b) => d(b) - d(a));
    }
    if (this.unlit.length) {
      const t0 = performance.now(), near = (l: MapLight | undefined) => !!l && Math.hypot(l.light.x - cam.x, l.light.z - cam.z) < NEAR_FANS;
      const nearBefore = near(this.unlit[this.unlit.length - 1]);
      do {
        const l = this.unlit.pop()!, s = l.light;
        // paprsek ve výšce člověka: auta, ploty ani podloubí světlo nezastaví, domy ano
        s.fan = lampFan(s.x, s.z, s.h, (ex, ez) => this.collision.rayDistance(s.x, s.z, ex, ez, l.y + (l.ceiling ? 1.5 : 3.2)));
        if (!l.ceiling) lightApproach(s, l.y, this.collision);
      } while (this.unlit.length && performance.now() - t0 < budgetMs);
      // světlo u kamery nečeká na vějíře lamp celého okolí
      if (!this.unlit.length || this.unlit.length % 40 === 0 || nearBefore && !near(this.unlit[this.unlit.length - 1])) this.light.invalidate(0);
      if (!this.unlit.length) this.light.invalidate(1);
    }
    this.light.update(renderer, cam, (x, z, r) => {
      const all = this.allMapLights(x, z, r).filter((l) => this.lampOn(l.id));
      // v centru je lamp víc, než kolik blízká mapa pojme (MAX_LAMPS), trh by jinak zůstal bez světla
      if (all.some((l) => l.first)) all.sort((a, b) => Number(b.first ?? false) - Number(a.first ?? false));
      const lights = all.map((l) => l.light);
      for (const l of [work, fire]) if (l && Math.hypot(l.x - x, l.z - z) < r) lights.unshift(l);
      // skutečné lampy mají při zaplnění mapy přednost
      if (this.farLights && r > 1000) for (const l of this.farLights(x, z)) lights.push(l);
      return lights;
    }, (x, z, r) => {
      const fronts = this.shops.query(x, z, r, [], false), glow = this.shopGlow;
      return glow ? fronts.flatMap((f) => glow.open(f)) : fronts;
    });
  }

  /** stožáry kolem kamery, které mohou zakrýt postavu */
  *obstacles(cam: { x: number; z: number }): Generator<Obstacle> {
    for (const l of this.index.query(cam.x, cam.z, 12)) {
      if (!l.ceiling && l.head === undefined) yield { x: l.x, y: l.y, z: l.z, trunk: 0.15, height: HEAD[l.style][1] + 0.7 };
    }
  }

  setDetail(d: LampDetail | null): void {
    this.detail = d;
    this.lastPos.set(1e9, 0, 0);
  }

  /** přepočet viditelné sady podle kamery (průběžně, ne každý snímek) */
  update(camera: THREE.Camera): void {
    const cam = camera.position;
    const lit = this.on.value > 0.02;
    this.glow.visible = lit;
    this.gloss.visible = lit && this.wet.value >= GLOSS_WET;
    camera.getWorldDirection(this.fwd);
    const yaw = Math.atan2(this.fwd.x, this.fwd.z);
    let dy = Math.abs(yaw - this.lastYaw);
    if (dy > Math.PI) dy = Math.PI * 2 - dy;
    const moved = cam.distanceToSquared(this.lastPos) > 12 * 12 || dy > 0.3;
    const litChanged = lit !== (this.lastOn > 0.02);
    if (!moved && !litChanged) return;
    this.lastOn = this.on.value;
    this.lastPos.copy(cam);
    this.lastYaw = yaw;
    this.rebuild(cam, lit, Math.sin(yaw), Math.cos(yaw), Math.abs(this.fwd.y) > 0.8);
  }

  /** (fx, fz) = vodorovný směr pohledu; mimo výseč ±80° se lampy dál než 30 m nekreslí */
  private rebuild(cam: THREE.Vector3, lit: boolean, fx: number, fz: number, topDown: boolean): void {
    const q = QUALITY[this.quality];
    const high = Math.max(0, cam.y - 60);
    // stožáry (0,2 m široké) z výšky nad ~300 m pod pixel: kreslí se jen záře
    const poleR = high > 240 ? 0 : q.poles + Math.min(400, high * 0.6);
    const glowR = q.glow + Math.min(1600, high * 2.5);
    const glossR = q.gloss;
    const list = this.index.query(cam.x, cam.z, lit ? glowR : poleR, [], false);
    const m = new THREE.Matrix4(), quat = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    const counts = [0, 0];
    const g = this.glowGeo;
    const base = g.attributes.iBase as THREE.InstancedBufferAttribute, head = g.attributes.iHead as THREE.InstancedBufferAttribute;
    const par = g.attributes.iPar as THREE.InstancedBufferAttribute, colA = g.attributes.iCol as THREE.InstancedBufferAttribute;
    let gn = 0, glossN = 0;
    const pr2 = poleR * poleR, gr2 = glowR * glowR, gloss2 = glossR * glossR;
    const cosCone = Math.cos((80 * Math.PI) / 180);
    this.detail?.begin();
    for (const l of list) {
      if (l.ceiling && !l.halo) continue;
      const dx = l.x - cam.x, dz = l.z - cam.z;
      const d2 = dx * dx + dz * dz;
      if (!topDown && d2 > 900 && (dx * fx + dz * fz) < cosCone * Math.sqrt(d2)) continue;
      if (l.head === undefined && d2 < pr2 && this.lampOn(l.id) && this.detail?.take(l.style === LampStyle.Historic, l.x, l.y, l.z, l.yaw, d2)) {
        // stožár kreslí podrobný model
      } else if (l.head === undefined && d2 < pr2 && counts[l.style] < MAX_POLES) {
        quat.setFromAxisAngle(up, l.yaw);
        pos.set(l.x, l.y, l.z);
        m.compose(pos, quat, one);
        const index = counts[l.style]++;
        this.poles[l.style].setMatrixAt(index, m);
        this.poleEnabled[l.style].setX(index, this.lampOn(l.id) ? 1 : 0);
      }
      if (lit && d2 < gr2 && gn < MAX_GLOW) {
        const [hz, hy] = l.head === undefined ? HEAD[l.style] : [0, l.head];
        const hx = Math.sin(l.yaw) * hz, hzz = Math.cos(l.yaw) * hz;
        // lampy s odleskem drží na začátku: první z těch bez něj uhne na konec
        const near = !l.ceiling && d2 < gloss2, i = near ? glossN++ : gn;
        if (near && i < gn) for (const a of [base, head, par, colA]) a.copyAt(gn, a, i);
        base.setXYZ(i, l.x, l.y, l.z);
        head.setXYZ(i, hx, hy, hzz);
        const historic = l.style === LampStyle.Historic, [cr, cg, cb] = l.light.color;
        par.setXYZ(i, near ? 1 : 0, historic ? 0.55 : 0.7, this.lampOn(l.id) ? (historic ? 1 : 0.9) * (l.halo ?? 1) : 0);
        colA.setXYZ(i, cr, cg, cb);
        gn++;
      }
    }
    this.detail?.end();
    for (let s = 0; s < 2; s++) {
      this.poles[s].count = counts[s];
      this.poles[s].instanceMatrix.needsUpdate = true;
      this.poleEnabled[s].needsUpdate = true;
      this.poleEnabled[s].addUpdateRange(0, counts[s]);
    }
    g.instanceCount = gn;
    this.glossGeo.instanceCount = glossN;
    for (const a of [base, head, par, colA]) { a.needsUpdate = true; a.addUpdateRange(0, gn * a.itemSize); }
  }

  /** počty pro ladění a testy */
  get stats(): { total: number; historic: number; modern: number; glow: number; gloss: number } {
    return { total: this.total, historic: this.poles[0].count, modern: this.poles[1].count, glow: this.glowGeo.instanceCount, gloss: this.glossGeo.instanceCount };
  }
}

function lightOf(l: LampRec & { head?: number }): LightSource {
  const [arm, h] = l.head === undefined ? HEAD[l.style] : [0, l.head];
  return { x: l.x + Math.sin(l.yaw) * arm, z: l.z + Math.cos(l.yaw) * arm, h, ...LIGHT[l.style], ...(l.head === undefined && l.style === LampStyle.Historic && gasLit(l.x, l.z) && { color: GASLIGHT }), fan: null };
}
