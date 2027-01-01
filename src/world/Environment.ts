import * as THREE from 'three';
import type { AreaRec } from '../data/types';
import { bumpyEdge, hoverLevel, splitLong, STREAM_ABOVE, type WaterLevel } from './streamLevel';
import { mulberry32 } from '../core/util';
import { CLOUD_GLSL, DEEP_CLOUD_GLSL, CLOUD_SIZE, LIT_COVER, OVERCAST_EDGE, cloudNoise, cloudThreshold } from '../city/clouds';
import { surfaceUniforms } from './surfaceWeather';
import { DISPLAY_TO_SCENE, uHdrScene } from '../render/displaySpace';
import { shadeSlope } from './groundShade';
import { SUN_PEAK, SkyColors, moonDirect, shadowStrength, snapShadow, sunLight } from './skyLight';
import { moonLight, type MoonPos } from '../city/moon';
import { RiverLights } from './riverLights';
import { floodUniforms } from './floodlight';
import { starLimit, STARS_GLSL } from './stars';
import { BoatWakes, WAKE_POINTS } from './boatWake';
import { LOG_RANGE, riverFlow, riverSurfaceStyle, waterAtlas, type WaterSurvey } from './waterDetail';
import { LockWater } from './lockWater';
import type { LockSite } from './lockSites';
import type { Rect } from './groundPaint';
import { type RiverMask, cutSegments, splitByCuts, piecePool, weirGeometry } from './river';
import { houseEdges, ShoreWater, shoreWater, type ShoreWay } from './shoreWater';
import { SWIM_RIPPLES, swimUniforms } from './swimRipples';

/** strana opakované mřížky šumu vody (buňky); nejdelší vlny mají 6,7 m na buňku, vzor se tedy opakuje po 1,7 km */
const WATER_NOISE = 256;
function waterNoise(): THREE.DataTexture {
  const rnd = mulberry32(11), d = new Uint16Array(WATER_NOISE * WATER_NOISE);
  for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(rnd());
  const t = new THREE.DataTexture(d, WATER_NOISE, WATER_NOISE, THREE.RedFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** odsud dál jsou 2–12 m lemu u břehu pod rozlišením (m; z výšky o výšku víc) a po kolika metrech pohybu se výběr obnoví */
const SHORE_VIEW = 700, SHORE_STEP = 40;
/** nejvyšší povolené převýšení vzdálené hladiny rybníka nad jemnou (m); pod terén nesmí klesnout nikde (nejvýš o STREAM_ABOVE) */
const POND_FAR_OVER = 1.0;
/** pořadí jednotného dálkového dělení rybníka (m): celé trojúhelníky → 45 → 30 → 15 (před zálohou na jemné) */
const POND_FAR_STEPS = [Infinity, 45, 30, 15] as const;

/**
 * Změří převýšení (`maxOver`) a propad (`maxUnder`) kandidátních trojúhelníků `cand` vůči bodům `pts` [x, z, yFine].
 * Vrací `null`, pokud některý bod nespadá do žádného trojúhelníku.
 */
function measurePondFar(cand: number[][], yOf: (x: number, z: number) => number, pts: number[]): { maxOver: number; maxUnder: number } | null {
  const n = cand.length;
  let maxOver = -Infinity, maxUnder = -Infinity;
  if (n === 1) {
    const t = cand[0], ax = t[0], az = t[1], bx = t[2], bz = t[3], cx = t[4], cz = t[5];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) <= 1e-12) return null;
    const ya = yOf(ax, az), yb = yOf(bx, bz), yc = yOf(cx, cz);
    const dx1 = bz - cz, dz1 = cx - bx, dx2 = cz - az, dz2 = ax - cx;
    for (let p = 0; p < pts.length; p += 3) {
      const px = pts[p] - cx, pz = pts[p + 1] - cz, yf = pts[p + 2];
      const u = (dx1 * px + dz1 * pz) / d;
      const v = (dx2 * px + dz2 * pz) / d;
      const delta = u * ya + v * yb + (1 - u - v) * yc - yf;
      if (delta > maxOver) maxOver = delta;
      if (-delta > maxUnder) maxUnder = -delta;
    }
  } else {
    const inv = new Float64Array(n), ys = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      const t = cand[i], ax = t[0], az = t[1], bx = t[2], bz = t[3], cx = t[4], cz = t[5];
      inv[i] = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      ys[i * 3] = yOf(ax, az); ys[i * 3 + 1] = yOf(bx, bz); ys[i * 3 + 2] = yOf(cx, cz);
    }
    for (let p = 0; p < pts.length; p += 3) {
      const px = pts[p], pz = pts[p + 1], yf = pts[p + 2];
      let yHat = NaN;
      for (let i = 0; i < n; i++) {
        const t = cand[i], d = inv[i];
        if (Math.abs(d) <= 1e-12) continue;
        const u = ((t[3] - t[5]) * (px - t[4]) + (t[4] - t[2]) * (pz - t[5])) / d;
        const v = ((t[5] - t[1]) * (px - t[4]) + (t[0] - t[4]) * (pz - t[5])) / d;
        const w = 1 - u - v;
        if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) { yHat = u * ys[i * 3] + v * ys[i * 3 + 1] + w * ys[i * 3 + 2]; break; }
      }
      if (!Number.isFinite(yHat)) return null;
      const delta = yHat - yf;
      if (delta > maxOver) maxOver = delta;
      if (-delta > maxUnder) maxUnder = -delta;
    }
  }
  return { maxOver, maxUnder };
}

/**
 * Celý jez má jeden směr proudu. Osa řeky se láme hned vedle Šítkovského jezu, a kdyby se směr měnil uvnitř trojúhelníku,
 * pěna by se v něm rozpadla na zrnitý pruh. Staničení se počítá podél téhož směru.
 */
export function weirFlow(pos: ArrayLike<number>, first: number, names: readonly string[], flow: Float32Array): void {
  const axes = new Map<string, readonly [number, number, number]>();
  names.forEach((name, k) => {
    const i = first + k, x = pos[i * 3], z = pos[i * 3 + 2];
    let axis = axes.get(name);
    if (!axis) { const [station, east, south] = riverFlow(x, z); axes.set(name, axis = [station - x * east - z * south, east, south]); }
    flow.set([axis[0] + x * axis[1] + z * axis[2], axis[1], axis[2]], i * 3);
  });
}

/**
 * Vodní plochy s animovaným shaderem v jednom meshi (jeden draw call). Řeka po úsecích mezi jezy (#31):
 * trojúhelníky se rozříznou podél jezů a každý kus dostane hladinu svého úseku; u jezů přepad a pěna,
 * u vrat komor stěna (src/world/river.ts). Rybníky a tůně mimo řeku leží ve vlastní výšce (levelOf).
 */
export function createWater(areas: AreaRec[], levelOf: (a: AreaRec) => WaterLevel = () => 0, river?: RiverMask, survey?: WaterSurvey, sites: readonly LockSite[] = []):
  { mesh: THREE.Mesh; wakes: BoatWakes; lights: RiverLights; uniforms: Record<string, THREE.IUniform>; lockWater: LockWater; setRiverLevels: (levels: Float32Array) => void;
    /** hladina u břehu ustoupí cestám načtené dlaždice (world/shoreWater.ts) */ trimShore: (rect: Rect, ways: Iterable<ShoreWay>, houses: Iterable<{ p: ArrayLike<number> }>) => void;
    /** lem u břehu jen v okolí kamery */ cullShore: (eye: THREE.Vector3) => void } {
  const lockWater = new LockWater(sites);
  if (river && sites.length) river.lockLevelAt = lockWater.levelAt;
  const pos: number[] = [], foam: number[] = [], pools: number[] = [], idx: number[] = [];
  // Ležící rybníky ve svahu (`lie`): plné dělení (`bumpyEdge`) v dohledu kamery, dál nejhrubší varianta (celý trojúhelník -> 15 m -> jemný),
  // která splní převýšení <= 1 m a neklesne pod terén (pod jemnou <= STREAM_ABOVE); vše v jednom meshi `water`.
  type PondRange = { cx: number; cz: number; rad: number; fineStart: number; fineCount: number; coarseStart: number; coarseCount: number };
  const ponds: PondRange[] = [], pondFine: number[] = [], pondCoarse: number[] = [];
  const segs = river ? cutSegments(river.cuts) : [];
  const segBox = segs.map(([ax, az, bx, bz]) => [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)]);
  const pieces: number[][] = [];
  for (const a of areas) {
    if (a.k !== 'water') continue;
    const contour: THREE.Vector2[] = [], flat = levelOf(a);
    // ležící voda kopíruje kreslený terén; plynulá výška se od jeho trojúhelníků liší o desítky centimetrů
    const ground = survey?.drawnHeightAt ?? survey?.floorAt;
    const lie = river && ground && typeof flat === 'number' ? hoverLevel(a.p, flat, ground, (x, z) => river.pool(x, z)) : null;
    const own = lie ?? flat, need = lie ? bumpyEdge(ground!) : undefined;
    for (let i = 0; i < a.p.length; i += 2) contour.push(new THREE.Vector2(a.p[i], a.p[i + 1]));
    const holes = (a.holes ?? []).map((h) => { const o: THREE.Vector2[] = []; for (let i = 0; i < h.length; i += 2) o.push(new THREE.Vector2(h[i], h[i + 1])); return o; });
    let tris: number[][];
    try { tris = THREE.ShapeUtils.triangulateShape(contour, holes); } catch { continue; }
    const verts = [...contour, ...holes.flat()];
    const fineStart = pondFine.length, coarseStart = pondCoarse.length;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    // pro ležící rybník shromáždíme všechny původní trojúhelníky, abychom zvolili JEDNO dělení a JEDNO zvednutí pro celý rybník
    const lieSubs: number[][] = [], lieFine: number[][][] = [], liePts: number[][] = [];
    for (const t of tris) {
      const tri = [verts[t[0]].x, verts[t[0]].y, verts[t[1]].x, verts[t[1]].y, verts[t[2]].x, verts[t[2]].y];
      pieces.length = 0;
      if (river) {
        const x0 = Math.min(tri[0], tri[2], tri[4]), x1 = Math.max(tri[0], tri[2], tri[4]);
        const z0 = Math.min(tri[1], tri[3], tri[5]), z1 = Math.max(tri[1], tri[3], tri[5]);
        const near = segs.filter((_, k) => segBox[k][0] <= x1 && segBox[k][2] >= x0 && segBox[k][1] <= z1 && segBox[k][3] >= z0);
        if (near.length) splitByCuts(tri, near, pieces); else pieces.push(tri);
      } else pieces.push(tri);
      for (const pc of pieces) {
        const pool = river ? piecePool(river, pc, segs) : 0;
        if (pool || typeof own === 'number') lockWater.append(pc, pool ? river!.levels[pool] : own as number, pool ? 0 : -2, pos, foam, idx, pool, pools);
        // potok ve svahu: kusy po rozříznutí mohou mít víc než tři vrcholy
        else if (lie) {
          for (let k = 4; k < pc.length; k += 2) {
            const sub = [pc[0], pc[1], pc[k - 2], pc[k - 1], pc[k], pc[k + 1]];
            for (let i = 0; i < 6; i += 2) {
              const x = sub[i], z = sub[i + 1];
              if (x < minX) minX = x; if (x > maxX) maxX = x;
              if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
            }
            const fineTris = splitLong(sub, [], need);
            const pts: number[] = [];
            for (const s of fineTris) {
              for (let i = 0; i < 6; i += 2) {
                const x = s[i], z = s[i + 1], y = lie(x, z);
                pondFine.push(pos.length / 3); pos.push(x, y, z); foam.push(-2); pools.push(0);
                if (fineTris.length > 1) pts.push(x, z, y);
              }
              if (fineTris.length > 1) {
                for (let i = 0; i < 6; i += 2) {
                  const j = (i + 2) % 6, mx = (s[i] + s[j]) / 2, mz = (s[i + 1] + s[j + 1]) / 2;
                  pts.push(mx, mz, lie(mx, mz));
                }
                const cx = (s[0] + s[2] + s[4]) / 3, cz = (s[1] + s[3] + s[5]) / 3;
                pts.push(cx, cz, lie(cx, cz));
              }
            }
            lieSubs.push(sub); lieFine.push(fineTris); liePts.push(pts);
          }
        } else for (let k = 4; k < pc.length; k += 2) for (const s of splitLong([pc[0], pc[1], pc[k - 2], pc[k - 1], pc[k], pc[k + 1]], [], need)) for (let i = 0; i < 6; i += 2) {
          idx.push(pos.length / 3); pos.push(s[i], own(s[i], s[i + 1]), s[i + 1]); foam.push(-2); pools.push(0);
        }
      }
    }
    if (lie && lieSubs.length) {
      // Jednotný režim a jednotné zvednutí pro celý rybník: sousední trojúhelníky mají totožné dělení i výšku na sdílených hranách.
      let farTris: number[][][] | null = null, farLift = 0;
      for (const step of POND_FAR_STEPS) {
        const edgeNeed = step === Infinity ? null : (ax: number, az: number, bx: number, bz: number) => Math.hypot(bx - ax, bz - az) > step;
        let ok = true, maxOver = -Infinity, maxUnder = -Infinity;
        const cands: number[][][] = new Array(lieSubs.length);
        for (let k = 0; k < lieSubs.length; k++) {
          const cand = !edgeNeed || lieFine[k].length === 1 ? [lieSubs[k]] : splitLong(lieSubs[k], [], edgeNeed);
          cands[k] = cand;
          if (lieFine[k].length === 1) { if (maxOver < 0) maxOver = 0; if (maxUnder < 0) maxUnder = 0; continue; }
          const st = measurePondFar(cand, lie, liePts[k]);
          if (!st) { ok = false; break; }
          if (st.maxOver > maxOver) maxOver = st.maxOver;
          if (st.maxUnder > maxUnder) maxUnder = st.maxUnder;
        }
        const lift = Math.max(0, maxUnder - STREAM_ABOVE);
        if (ok && maxOver + lift <= POND_FAR_OVER) { farTris = cands; farLift = lift; break; }
      }
      if (!farTris) {
        for (let i = fineStart; i < pondFine.length; i++) pondCoarse.push(pondFine[i]);
      } else if (farLift === 0 && farTris.every((c, k) => c.length === lieFine[k].length && c.length === 1)) {
        for (let i = fineStart; i < pondFine.length; i++) pondCoarse.push(pondFine[i]);
      } else {
        for (const c of farTris) for (const s of c) for (let i = 0; i < 6; i += 2) {
          const x = s[i], z = s[i + 1];
          pondCoarse.push(pos.length / 3); pos.push(x, lie(x, z) + farLift, z); foam.push(-2); pools.push(0);
        }
      }
    }
    if (lie && pondFine.length > fineStart) {
      ponds.push({
        cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, rad: Math.hypot(maxX - minX, maxZ - minZ) / 2,
        fineStart, fineCount: pondFine.length - fineStart,
        coarseStart, coarseCount: pondCoarse.length - coarseStart,
      });
    }
  }
  const pondFineArr = Uint32Array.from(pondFine), pondCoarseArr = Uint32Array.from(pondCoarse);
  const shore = new ShoreWater(), rim = new ShoreWater(), shoreFirst: number[] = [];
  if (river && survey) {
    shoreWater(areas, river, survey.floorAt, (quad, pool) => {
      // v komorách a rejdách stojí voda mezi zdmi
      for (let i = 0; i < 8; i += 2) if (river.lockLevelAt?.(quad[i], quad[i + 1]) !== undefined) return;
      const first = pos.length / 3;
      for (let i = 0; i < 8; i += 2) { pos.push(quad[i], river.levels[pool], quad[i + 1]); foam.push(0); pools.push(pool); }
      shoreFirst[shore.add(quad, pool)] = first;
    }, survey.walledAt, (quad, pool) => { rim.add(quad, pool); }, survey.drawnHeightAt);
    river.shoreAt = shore.pool;
    river.rimAt = rim.pool;
  }
  // přepady jezů a vrata komor (stejný materiál, atribut aFoam)
  const weirAt = pos.length / 3, weirNames: string[] = [], weirWay: number[] = [];
  if (river) {
    const w = weirGeometry(river, lockWater.skipFace, weirNames, weirWay);
    for (let i = 0; i < w.length; i += 4) { idx.push(pos.length / 3); pos.push(w[i], w[i + 1], w[i + 2]); foam.push(w[i + 3]); pools.push(0); }
  }
  const geo = new THREE.BufferGeometry();
  const position = new THREE.Float32BufferAttribute(pos, 3);
  if (sites.length) { position.setUsage(THREE.DynamicDrawUsage); lockWater.bind(position); }
  geo.setAttribute('position', position);
  geo.setAttribute('aFoam', new THREE.Float32BufferAttribute(foam, 1));
  geo.setAttribute('aPool', new THREE.Float32BufferAttribute(pools, 1));
  const flow = new Float32Array(foam.length * 3);
  for (let i = 0; i < foam.length; i++) flow.set(riverFlow(pos[i * 3], pos[i * 3 + 2]), i * 3);
  weirFlow(pos, weirAt, weirNames, flow);
  geo.setAttribute('aFlow', new THREE.BufferAttribute(flow, 3));
  // metry podél hrany jezu a po spádu, čte je jen voda v Ultra
  const way = new Float32Array(foam.length * 2);
  way.set(weirWay, weirAt * 2);
  geo.setAttribute('aWeir', new THREE.BufferAttribute(way, 2));
  // dynamický konec indexu: ležící rybníky (jemné / hrubé) a lem u břehu poblíž kamery (cullShore), bez dalšího draw callu
  const maxPondIdx = ponds.reduce((s, p) => s + Math.max(p.fineCount, p.coarseCount), 0);
  const index = new THREE.BufferAttribute(new Uint32Array(idx.length + maxPondIdx + shoreFirst.length * 6), 1);
  index.set(idx);
  // před prvním voláním cullShore vykreslíme všechny ležící rybníky v plném dělení
  let initN = idx.length;
  for (let k = 0; k < pondFineArr.length; k++) index.array[initN++] = pondFineArr[k];
  index.setUsage(THREE.DynamicDrawUsage);
  geo.setIndex(index); geo.setDrawRange(0, initN);
  geo.computeBoundingSphere();
  const shoreEye = new THREE.Vector3(Infinity, 0, 0);
  const cullShore = (eye: THREE.Vector3) => {
    if ((!shoreFirst.length && !ponds.length) || eye.distanceToSquared(shoreEye) < SHORE_STEP * SHORE_STEP) return;
    shoreEye.copy(eye);
    let n = idx.length;
    const reach = SHORE_VIEW + Math.max(0, eye.y);
    for (let i = 0; i < ponds.length; i++) {
      const p = ponds[i];
      const near = Math.hypot(p.cx - eye.x, p.cz - eye.z) <= reach + p.rad;
      const src = near ? pondFineArr : pondCoarseArr;
      const start = near ? p.fineStart : p.coarseStart;
      const end = start + (near ? p.fineCount : p.coarseCount);
      for (let k = start; k < end; k++) index.array[n++] = src[k];
    }
    shoreFirst.forEach((first, id) => {
      const q = shore.quad(id);
      if (Math.hypot((q[0] + q[2]) / 2 - eye.x, (q[1] + q[3]) / 2 - eye.z) > reach) return;
      for (const k of [0, 1, 2, 0, 2, 3]) index.array[n++] = first + k;
    });
    geo.setDrawRange(0, n);
    index.clearUpdateRanges(); index.addUpdateRange(idx.length, n - idx.length);
    index.needsUpdate = true;
  };
  const atlas = waterAtlas(river, survey);
  const detail = new THREE.DataTexture(atlas.data, atlas.width, atlas.height, THREE.RGFormat);
  detail.minFilter = detail.magFilter = THREE.LinearFilter;
  detail.needsUpdate = true;
  const wakes = new BoatWakes();
  const lights = new RiverLights((x, z) => survey?.floorAt(x, z) ?? 0);
  const uniforms = {
    uWakeA: { value: wakes.player.points }, uWakeB: { value: wakes.ferry.points },
    uRectA: { value: wakes.player.bounds }, uRectB: { value: wakes.ferry.bounds }, ...swimUniforms,
    uRiverLights: { value: lights.texture },
    uFloodNight: floodUniforms.uFloodNight, uRiverLamp: { value: 0 },
    uDetail: { value: detail },
    uAtlas: { value: new THREE.Vector4(atlas.x, atlas.z, 1 / (atlas.cell * atlas.width), 1 / (atlas.cell * atlas.height)) },
    uTime: { value: 0 },
    /** obloha u obzoru (barva mlhy) a v zenitu (kopule po úpravě počasím) */
    uSky: { value: new THREE.Color('#8fb4d8') },
    uTop: { value: new THREE.Color('#3f78c4') },
    /** vlastní barva vody (Vltava je zelenohnědá, kalná), osvětlená oblohou a Sluncem */
    uDeep: { value: new THREE.Color('#2f4034') },
    uSun: { value: new THREE.Vector3(0.3, 0.8, 0.2) },
    uSunCol: { value: new THREE.Color('#ffffff') },
    /** nezakryté Slunce 0–1 (odlesky) */
    uSunVis: { value: 1 },
    /** vítr: posun vln v metrech (x, z), síla vln, bílé čepičky 0–1 */
    uWave: { value: new THREE.Vector4(0, 0, 0.3, 0) },
    uWaveDir: { value: new THREE.Vector2(1, 0) },
    uNoise: { value: waterNoise() },
    ...THREE.UniformsLib.fog,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    transparent: true,
    forceSinglePass: true,
    side: THREE.DoubleSide,
    vertexShader: `
      attribute float aFoam; attribute vec3 aFlow;
      varying vec3 vW;
      varying float vFoam; varying vec3 vFlow;
      #include <fog_pars_vertex>
      void main(){
        vec4 w = modelMatrix * vec4(position,1.0);
        vW = w.xyz;
        vFoam = aFoam; vFlow = aFlow;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uSky; uniform vec3 uTop; uniform vec3 uDeep; uniform vec3 uSun; uniform vec3 uSunCol; uniform float uSunVis; uniform vec4 uWave; uniform vec2 uWaveDir;
      varying vec3 vW;
      varying float vFoam; varying vec3 vFlow;
      #include <fog_pars_fragment>
      uniform sampler2D uRiverLights;
      uniform vec4 uWakeA[${WAKE_POINTS}], uWakeB[${WAKE_POINTS}], uRectA, uRectB;
      uniform float uRiverLamp;
      uniform float uFloodNight;
      ${SWIM_RIPPLES}
      float trail(vec4 nodes[${WAKE_POINTS}], vec4 rect, vec2 p) {
        if (any(lessThan(p,rect.xy)) || any(greaterThan(p,rect.zw))) return 0.0;
        float peak = 0.0;
        for (int i=1; i<${WAKE_POINTS}; ++i) {
          vec4 a=nodes[i-1], b=nodes[i];
          if (b.w < 0.0) break;
          vec2 axis=b.xy-a.xy, q=p-a.xy;
          float len2=dot(axis,axis), u=dot(q,axis)/max(0.001,len2);
          float k=clamp(u,0.0,1.0), endFade=max(0.0,1.0-(u-k)*(u-k)*len2);
          vec2 state=mix(a.zw,b.zw,k);
          float d=length(q-u*axis), arm=1.0+state.x*state.y*0.28;
          float ridge=1.0-smoothstep(0.15,1.5,abs(d-arm));
          float churn=(1.0-smoothstep(0.0,2.0,d))*0.65;
          peak=max(peak,endFade*max(ridge,churn)*(1.0-state.x/6.0)*min(1.0,state.y/2.5));
        }
        return peak;
      }
      uniform sampler2D uNoise, uDetail; uniform vec4 uAtlas;
      ${riverSurfaceStyle}
      // hodnotový šum: mřížka náhodných čísel z textury, prolnutí sousedů dělá lineární filtr (místo 4 hashů se sin)
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return texture2D(uNoise, (i+f+0.5)/${WATER_NOISE}.0).r; }
      void main(){
        vec2 p = vW.xz;
        float t = uTime;
        vec2 uv = (p - uAtlas.xy) * uAtlas.zw;
        vec2 detail = vFoam < -1.5 ? vec2(0.0) : texture2D(uDetail, uv).rg;
        // Přibližná projekce mostovky 8 m nad řekou směrem ke světlu, krátká penumbra z filtru atlasu.
        float shade = detail.g * 0.30;
        if (vFoam >= -1.5 && uSunVis > 0.01)
          shade += texture2D(uDetail, uv + uSun.xz * (8.0 / max(0.28, uSun.y)) * uAtlas.zw).g * 0.55 * uSunVis;
        vec3 style = riverStyle(vFoam, uFloodNight, detail.g, shade, uWave.z);
        shade = mix(shade, 1.0, style.y);
        float windWave = uWave.z * style.x;
        vec2 q = p - uWave.xy;
        // oktávy v pootočených souřadnicích a s nesoudělnými měřítky: vzor šumu (1,7 km) se z výšky neopakuje
        vec2 q1 = mat2(0.8, -0.6, 0.6, 0.8) * q, q2 = mat2(0.28, 0.96, -0.96, 0.28) * q;
        float hx = n(q*0.15 + vec2(t*0.25, t*0.1)) - n(q1*0.137 + vec2(-t*0.2, t*0.3) + 7.0);
        float hz = n(q2*0.31 + vec2(t*0.4, -t*0.2) + 3.0) - n(q1*0.27 + vec2(t*0.1, t*0.45) + 11.0);
        // drobné vlnky napříč větru, zblízka (dál by blikaly)
        vec2 wq = vec2(dot(q, uWaveDir), dot(q, vec2(-uWaveDir.y, uWaveDir.x)));
        float dist = distance(cameraPosition, vW), rip = 0.0;
        if (dist < 260.0) {
          float near = (1.0 - smoothstep(160.0, 260.0, dist)) / (1.0 + dist * 0.03);
          rip = (n(wq * vec2(1.7, 0.6) - vec2(t * 0.9, 0.0)) + n(wq * vec2(3.1, 1.3) + vec2(-t * 1.3, 5.0)) - 1.0) * near * windWave * 1.6;
        }
        // Fáze postupuje po staničení řeky, nikoli pevně na sever. Pod jezem se krátké vlny lámou.
        vec2 current = vec2(0.0);
        float wake = vFoam > 1.0 ? max(0.0, 1.0 - abs(vFoam - 2.0)) : 0.0;
        if (vFoam >= 0.0 && dist < 260.0) {
          float wave = sin(vFlow.x * 2.3 - t * 2.0 + hx * 4.0 + hz * 2.0);
          current = vFlow.yz * wave * (0.055 + wake * 0.30) * (1.0 - smoothstep(45.0, 260.0, dist));
        }
        // poryvy: velké skvrny hladší a zčeřené vody (perioda přes 20 km), dál od kamery vlny slábnou (jinak šum)
        float gust = n(q1 * 0.0113 + vec2(t * 0.004, 31.0)) * 0.7 + n(q2 * 0.041 + 17.0) * 0.3;
        float rough = windWave * (0.45 + 1.1 * smoothstep(0.25, 0.75, gust)) / (1.0 + dist * 0.0012);
        float crest = 0.0;
        if (vFoam == 0.0 && dist < 410.0) {
          vec2 wp = p + vec2(hx,hz)*0.65;
          crest = max(trail(uWakeA,uRectA,wp),trail(uWakeB,uRectB,wp));
          current += vec2(hx,hz)*crest*0.38;
          if (dist < 60.0) { vec3 swim = swimRipples(p) * (1.0 - smoothstep(35.0, 60.0, dist)); current -= swim.xy; crest = max(crest, swim.z); }
        }
        // drobné čeření jen u kamery: bez něj jsou odlesk Měsíce i odraz oblohy zblízka velké rozmazané skvrny
        vec2 tiny = vec2(0.0);
        if (vFoam >= -1.5 && dist < 40.0) {
          float close = (1.0 - smoothstep(12.0, 40.0, dist)) * (0.35 + 0.65 * min(rough, 1.0));
          vec2 a = q1 * 4.3 + vec2(t * 0.9, -t * 0.7), b = q2 * 9.7 + vec2(-t * 1.3, t * 1.1);
          tiny = (vec2(n(a), n(a.yx + 13.0)) - 0.5) * 0.34 * close + (vec2(n(b), n(b.yx + 29.0)) - 0.5) * 0.28 * close * (1.0 - smoothstep(5.0, 20.0, dist));
        }
        vec3 N = normalize(vec3(hx*rough + rip*uWaveDir.x + current.x + tiny.x, 1.0, hz*rough + rip*uWaveDir.y + current.y + tiny.y));
        // přepad je svah: s vodorovnou normálou by zdola odrážel jen břeh a kreslil šedé fleky s ostrým okrajem
        if (vFoam > 1.0 && vFoam < 2.0) N = normalize(N + vec3(vFlow.y, 0.0, vFlow.z) * 0.8);
        vec3 V = normalize(cameraPosition - vW);
        // jas pěny, zdí a vlastní barvy vody podle oblohy a přímého světla (v noci nesvítí)
        float amb = min(1.0, 0.06 + 0.75 * max(uSky.r, uSky.b) + 0.25 * uSunCol.r);
        // odraz: obloha podle sklonu odraženého paprsku (obzor → zenit); téměř vodorovné paprsky míří na protější
        // břeh (domy, stromy, nábřežní zeď), ten je tmavší než obloha
        vec3 R = reflect(-V, N);
        float ry = max(R.y, 0.0);
        vec3 refl = mix(uSky, uTop, pow(ry, 0.6));
        vec3 bank = mix(vec3(0.33, 0.32, 0.28) * (0.04 + 0.55 * max(uSky.r, uSky.b) + 0.3 * uSunCol.r), uSky, 0.3);
        // Sloupce z reálných zdrojů. Vlnky přerušují stopu napříč paprskem,
        // ale neroztahují světlo do stran podél celého obzoru.
        vec3 cityLight = vec3(0.0);
        if (vFoam == 0.0 && uFloodNight + uRiverLamp > 0.01) {
          vec2 off = p - cameraPosition.xz; // od skutečné kamery: atlas se přepočítá až po metru pohybu a pruhy by se nakláněly
          float d = length(off);
          float angle = atan(off.y, off.x + 0.00001) * 0.15915494;
          vec2 uvLight = vec2(angle + hx * 0.0009, log2(1.0 + d) / ${LOG_RANGE}.0);
          vec2 light = texture2D(uRiverLights, uvLight).rg;
          float glint = n(vec2(d * 0.85 - t * 0.75, dot(p, vec2(0.07, 0.12)))) * 0.7 + 0.3 * hz;
          cityLight = (vec3(0.78, 0.54, 0.27) * light.r * uRiverLamp
                     + vec3(0.30, 0.21, 0.13) * light.g * uFloodNight)
                     * smoothstep(0.25, 0.68, glint);
        }
        refl = mix(bank, refl, smoothstep(0.01, 0.1, ry));
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 body = uDeep * (0.08 + 1.6 * max(uSky.r, max(uSky.g, uSky.b)) + 0.5 * uSunCol.g * max(uSun.y, 0.0));
        vec3 col = mix(body, refl, fres) * (1.0 - detail.r * 0.32);
        vec3 H = normalize(V + normalize(uSun));
        float nh = max(dot(N, H), 0.0);
        // třpyt Slunce: ostrý odlesek a slabší široký lesk, obojí slábne, když je Slunce za mraky
        float spec = (pow(nh, 220.0) * 2.2 + pow(nh, 28.0) * 0.06 * (0.3 + fres)) * step(0.0, uSun.y);
        col += uSunCol * spec * uSunVis;
        col += cityLight * (0.32 + 0.68 * fres);
        col *= 1.0 - shade;
        if (crest > 0.0) col = mix(col, vec3(0.65, 0.78, 0.77) * amb, crest * (0.22 + 0.58 * n(p * 1.6 + vec2(t * 0.4, hz))));
        if (uWave.w > 0.0) {
          // zpěněné hřebeny: krátké úzké pruhy napříč větru, jen místy
          float ridge = 1.0 - abs(2.0 * n(wq * vec2(0.5, 0.16) + vec2(-t * 0.15, 2.0)) - 1.0);
          float patchy = n(wq * vec2(0.21, 0.33) + 9.0) * 0.7 + n(wq * 1.9) * 0.3;
          float foam = smoothstep(0.86, 0.97, ridge) * smoothstep(0.62 - 0.14 * uWave.w, 0.78 - 0.14 * uWave.w, patchy);
          col = mix(col, vec3(0.75, 0.8, 0.83) * (0.25 + 0.75 * max(uSky.r, uSky.b)), foam * uWave.w * style.z * 0.85);
        }
        // přepad přes jez (1–2 shora dolů) a pěna pod ním (2–3, doznívá); vrata plavební komory (−1)
        float foamAlpha = 1.0;
        if (vFoam > 0.5) {
          // Pokrytí pěnou: hladký ohyb vody u hrany, nejvíc v úzkém pásu u paty (f = 1), po proudu se trhá do vody.
          float f = vFoam - 1.0, tail = clamp(f - 1.0, 0.0, 1.0);
          // na spádu prameny po proudu, dole krajka unášená proudem (vFlow = staničení a směr řeky)
          float across = dot(p, vec2(-vFlow.z, vFlow.y));
          // každé místo jezu se pění jinak vysoko a prameny jsou různě široké
          float high = n(vec2(across * 0.45 + 3.0, t * 0.12)) * 0.65 + n(vec2(across * 1.7, 9.0 - t * 0.2)) * 0.35;
          float cover = f < 1.0 ? 0.26 + 0.5 * pow(max(f, 0.001), 0.6 + 5.0 * high * high) : 0.8 * (1.0 - tail) * (1.0 - tail);
          // pata přepadu: zvlněná pěna z obou stran zakryje rovnou čáru, kde spád naráží na dolní vodu
          float splash = n(vec2(across * 0.9, t * 0.3)) * 0.6 + n(vec2(across * 2.7 + 5.0, t * 0.55)) * 0.4;
          cover = max(cover, 0.76 * (f < 1.0 ? smoothstep(0.85 - 0.3 * splash, 1.0, f) : 1.0 - smoothstep(0.0, 0.08 + 0.3 * splash, tail)));
          // zblízka má pěna ostrý okraj a jemné prameny, z dálky by jemný vzor blikal, proto splyne
          float fine = 1.0 - smoothstep(25.0, 80.0, dist);
          float bent = across + 0.5 * n(vec2(across * 0.8, 21.0)), low = smoothstep(0.7, 1.1, f), soft = mix(0.3 - 0.13 * low, 0.13, fine);
          float strand = n(vec2(bent * 2.3, vFlow.x * 0.45 - t * 1.4)) * 0.42 + n(vec2(bent * 5.9, vFlow.x * 1.1 - t * 2.2)) * 0.33
            + mix(0.5, n(vec2(bent * 14.0, vFlow.x * 2.2 - t * 4.0)), fine) * 0.25;
          float lace = n(vec2(across * 1.2, vFlow.x * 0.8 - t * 0.7)) * 0.40 + n(p * 3.3 + vec2(t * 0.5, -t * 0.4)) * 0.30
            + mix(0.5, n(p.yx * 8.3 - vec2(t * 0.6, -t * 0.5)), fine) * 0.30;
          // v patě kryje úplně: spád a hladina pod pěnou jsou jinak tmavé a jejich hrana by prosvítala jako rovná linka
          float foot = f < 1.0 ? smoothstep(0.72, 0.96, f) : 1.0 - smoothstep(0.04, 0.3, tail);
          float amt = mix(0.88, 1.0, foot) * smoothstep(0.93 - soft - cover * 0.8, 0.93 + soft - cover * 0.8, mix(strand, lace, low));
          vec3 light = mix(vec3(0.75, 0.8, 0.83), vec3(0.95, 0.97, 0.98), clamp(uSunCol.r, 0.0, 1.0)) * (1.0 - 0.3 * (1.0 - smoothstep(0.34, 0.62, lace)) * low);
          // pod patou leží jen pěna, voda pod ní je hladina sama (jinak by konec pásu kreslil rovnou hranu)
          if (f > 1.0) { col = light * amb; foamAlpha = amt; } else col = mix(col, light * amb, amt);
        } else if (vFoam > -1.5 && vFoam < -0.5) {
          col = vec3(0.22, 0.21, 0.2) * amb;
        }
        // Dno je namalované tmavě (#2f5d70). Průhledná mělčina z něj u břehu dělala skvrny jiné vody.
        gl_FragColor = vec4(col, foamAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -1; // před ostatními průhlednými povrchy, po neprůhledném dně
  mesh.name = 'water';
  const setRiverLevels = (levels: Float32Array) => {
    if (!river) return;
    for (let i = 0; i < levels.length; i++) river.levels[i] = levels[i] ?? river.levels[i];
    const position = geo.getAttribute('position') as THREE.BufferAttribute;
    const aPool = geo.getAttribute('aPool') as THREE.BufferAttribute;
    let dirty = false;
    for (let i = 0; i < aPool.count; i++) {
      const pool = Math.round(aPool.getX(i));
      if (!pool) continue;
      const y = river.levels[pool];
      if (Math.abs(position.getY(i) - y) < 1e-4) continue;
      position.setY(i, y);
      dirty = true;
    }
    if (dirty) {
      position.clearUpdateRanges();
      position.addUpdateRange(0, position.count * 3);
      position.needsUpdate = true;
      geo.computeBoundingSphere();
    }
  };
  const trimShore: ReturnType<typeof createWater>['trimShore'] = (rect, ways, houses) => {
    if (!river || !survey || !shore.near(rect)) return;
    const changed = shore.trim([...ways, ...houseEdges(houses, (x, z) => river.isWater(x, z))],
      survey.shoreSurfaceAt ?? survey.floorAt, river.baseLevels, survey.keepShoreAt, survey.stairDeckAt);
    if (!changed.length) return;
    for (const id of changed) shore.quad(id).forEach((v, i) => { position.array[(shoreFirst[id] + (i >> 1)) * 3 + (i & 1) * 2] = v; });
    position.clearUpdateRanges();
    position.addUpdateRange(0, position.count * 3);
    position.needsUpdate = true;
  };
  return { mesh, uniforms, wakes, lights, lockWater, setRiverLevels, trimShore, cullShore };
}

/** šum mraků (src/city/clouds.ts), opakovaný přes celou oblohu */
export const CLOUD_NOISE = cloudNoise();
export function cloudTexture(data: Uint8Array = CLOUD_NOISE, format: THREE.PixelFormat = THREE.RedFormat): THREE.DataTexture {
  const t = new THREE.DataTexture(data, CLOUD_SIZE, CLOUD_SIZE, format);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** dohled stínové mapy v m (polovina strany čtverce kolem hráče), výchozí hodnota nastavení `shadowRange` */
const SHADOW_HALF = 90;

/** Obloha, slunce, mlha, den a noc. */
export class Sky {
  /** Auto na slabém stroji: stíny schované bez vypnutí castShadow (to by přeložilo programy všech materiálů) */
  private hidden = false;
  get shadowsHidden(): boolean { return this.hidden; }
  set shadowsHidden(on: boolean) {
    this.hidden = on;
    // skrytá mapa se uvolní (Game.applyGraphics), dřívější požadavek na překreslení ji nesmí založit znovu
    if (on) this.sun.shadow.autoUpdate = this.sun.shadow.needsUpdate = false;
  }
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  /** krátké rozsvícení okolí (0..1) od novoročního ohňostroje; mění jen sílu světla, programy se nepřekládají */
  flash = 0;
  readonly dome: THREE.Mesh;
  readonly sunDir = new THREE.Vector3();
  /** směr k hlavnímu světlu: Slunce, po setmění Měsíc */
  readonly lightDir = new THREE.Vector3(0, 1, 0);
  /** uniformy kopule (počasí je po update() dobarvuje) */
  readonly skyUniforms: Record<string, THREE.IUniform>;
  /** 0 = den, 1 = noc */
  night = 0;
  /** barva a síla přímého světla 0–1 pro vodu (odlesky, pěna), bez vlivu mraků */
  readonly direct = new THREE.Color();
  private colors = new SkyColors();
  /** střed stínové kamery, posouvá se po celých texelech */
  private shadowCenter = new THREE.Vector3(1e6, 0, 0);
  private shadowRange = 0;

  /** stínová mapa pokryje čtverec `half` metrů na každou stranu; delší dohled má při stejné velikosti mapy hrubší hranu */
  setShadowRange(half: number): void {
    if (half === this.shadowRange) return;
    this.shadowRange = half;
    const { shadow } = this.sun, c = shadow.camera;
    c.left = c.bottom = -half; c.right = c.top = half;
    c.updateProjectionMatrix();
    // odsazení roste s velikostí texelu, jinak by se plochy zastínily samy
    shadow.normalBias = 0.08 * Math.max(1, half / SHADOW_HALF);
    c.userData.lift = shadow.normalBias; // postavy o tolik zvedne render/groundedShadow.ts
    this.shadowCenter.set(1e6, 0, 0);
  }

  constructor(private scene: THREE.Scene) {
    this.hemi = new THREE.HemisphereLight('#bcd6ff', '#5b5246', 0.9);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff3dc', 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 600;
    this.setShadowRange(SHADOW_HALF);
    // do stínové mapy se kreslí odvrácené stěny (výchozí shadowSide), osvětlené plochy se tedy samy nezastíní
    // a stačí odsazení v centimetrech; větší by stín odlepilo od paty objektu
    this.sun.shadow.bias = -0.00005;
    // PCF v Three r188 má při výchozím poloměru ostřejší hranu než dřívější PCFSoft.
    this.sun.shadow.radius = 1.5;
    scene.add(this.sun, this.sun.target);
    this.skyUniforms = {
      uTop: { value: new THREE.Color('#3f78c4') },
      uHorizon: { value: new THREE.Color('#bcd4ea') },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uNight: { value: 0 },
      uSunCol: { value: new THREE.Color('#fff3dc') },
      /** záře oblohy nad Sluncem u obzoru (barva, síla) */
      uGlow: { value: new THREE.Color('#ffb46c') },
      uGlowK: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
      uMoonCol: { value: new THREE.Color('#fff8ea') },
      uMoonLit: { value: 0 },
      // mraky a blesk (nastavuje Weather.apply)
      uCloudTex: { value: cloudTexture() },
      uCover: { value: cloudThreshold(0) },
      uCloudCam: { value: new THREE.Vector3(0, 1800, 0) },
      uCloudLit: { value: new THREE.Color('#ffffff') },
      uCloudShade: { value: new THREE.Color('#9aa1a8') },
      uHaze: { value: 0 },
      // jen Ultra: modrá hodina 0–1 a záře města na zasněžených mracích (nastavuje render/UltraWorld)
      uBlue: { value: 0 },
      uBlueLate: { value: 0 },
      uCityGlow: { value: 0 },
      // 1 = mraky s výškou, 0 = ploché jako v ostatních úrovních (prvek „clouds“)
      uDeepClouds: { value: 1 },
      uCloudIsles: { value: null },
      uFlash: { value: 0 },
      uBolt: { value: new THREE.Vector4(1, 0, 0, 0) },
      uStarLimit: { value: starLimit(0) },
      uHdrScene,
    };
    const geo = new THREE.SphereGeometry(4500, 32, 16);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uGlow; uniform float uGlowK; uniform float uNight; uniform vec3 uMoonDir; uniform vec3 uMoonCol; uniform float uMoonLit; varying vec3 vD;
        uniform vec3 uCloudLit; uniform vec3 uCloudShade; uniform float uHaze; uniform float uFlash; uniform vec4 uBolt;
        ${CLOUD_GLSL}
        ${DISPLAY_TO_SCENE}
        #ifdef ULTRA_SKY
        uniform float uBlue, uBlueLate, uCityGlow, uDeepClouds;
        ${DEEP_CLOUD_GLSL}
        #endif
        uniform float uStarLimit;
        ${STARS_GLSL}
        void main(){
          vec3 d = normalize(vD);
          float t = clamp(vD.y*1.6, 0.0, 1.0);
          // záře města sedí v noci nízko nad obzorem, výš je obloha tmavá
          vec3 c = mix(uHorizon, uTop, pow(t, 0.7 - 0.25 * uNight));
          float sd = max(dot(d, normalize(uSunDir)), 0.0);
          vec2 cl = cloudAt(d);
          #ifdef ULTRA_SKY
          vec3 deep = vec3(0.0);
          if (uHdrScene > 0.5) {
            deep = uDeepClouds > 0.5 ? deepClouds(d, uSunDir.y > -0.1 ? normalize(uSunDir) : uMoonDir) : vec3(1.0 - cl.y, 0.0, cl.x);
            cl.x = deep.z;
            // vysoké řasy ve směru větru, jen za jasna až polojasna
            vec2 q = d.xz / (max(d.y, 0.0) + 0.12) * 0.55 + uCloudCam.xz * 0.00002;
            float veil = texture2D(uCloudTex, q * vec2(0.16, 0.62)).r * 0.65 + texture2D(uCloudTex, q * vec2(0.7, 2.3) + 0.37).r * 0.35;
            veil = smoothstep(0.5, 0.95, veil) * 0.34 * smoothstep(0.04, 0.3, d.y) * smoothstep(0.35, 0.75, uCover) * (1.0 - uHaze) * (1.0 - 0.85 * uNight);
            c = mix(c, uCloudLit, veil);
          }
          #endif
          // u obzoru mraky splývají s oparem, v mlze nejsou vidět
          float cover = cl.x * smoothstep(0.0, 0.14, d.y) * (1.0 - uHaze);
          #ifdef ULTRA_SKY
          // modrá hodina: tenčí mraky s měkkým okrajem, bez přímého světla se od oblohy skoro neliší
          if (uHdrScene > 0.5) cover = mix(cover, 0.6 * cover * cover, uBlue * uBlueLate * smoothstep(0.02, 0.3, uCover));
          #endif
          float open = (1.0 - cover) * (1.0 - uHaze);
          float disc0 = 1.0; // kotouč Slunce a Měsíce
          #ifdef ULTRA_SKY
          if (uHdrScene > 0.5) {
            // mlha a souvislá oblačnost kotouč úplně schovají, zbude jen světlejší skvrna; v polojasnu ho kryje mrak před ním
            disc0 = (1.0 - smoothstep(0.35, 0.95, cl.x)) * smoothstep(0.1, 0.3, uCover) * (1.0 - smoothstep(0.1, 0.45, uHaze));
            open *= mix(0.12, 1.0, smoothstep(0.02, 0.3, uCover));
          }
          #endif
          // kotouč o poloměru ~0,9° (skutečný má 0,27°, ten by ve hře zanikl) a záře kolem
          c += uSunCol * vec3(1.0,0.93,0.8) * (smoothstep(0.99984, 0.99991, sd) * 3.0 * disc0 + pow(sd, 1500.0) * 0.7 * disc0 + pow(sd, 90.0) * 0.22) * smoothstep(-0.07, -0.02, uSunDir.y) * open;
          // červánky: pás nad obzorem, nejsilnější na straně Slunce
          float toSun = 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz + 1e-5));
          float band = exp(-max(d.y, 0.0) * 5.5) * (0.1 + 0.9 * pow(toSun, 3.0));
          c = mix(c, uGlow, clamp(band * 0.85 * uGlowK, 0.0, 1.0) * (0.15 + 0.85 * open));
          #ifdef ULTRA_SKY
          // za soumraku se teplý pás táhne kolem celého obzoru, naproti Slunci slabší
          if (uHdrScene > 0.5) c = mix(c, uGlow, 0.42 * (1.0 - uBlue) * uGlowK * exp(-max(d.y, 0.0) * 7.0) * (0.4 + 0.6 * toSun) * (1.0 - uNight) * open);
          #endif
          // hvězdy: za soumraku nejdřív ty nejjasnější, všechny až při Slunci 16° pod obzorem; u obzoru je zakryje opar a záře
          // města, Měsíc nad obzorem přezáří ty slabé
          float st = 0.0, dark = smoothstep(0.02, 0.28, -uSunDir.y);
          float starsTo = uStarLimit - 6.0 * (1.0 - dark) - 1.8 * (1.0 - smoothstep(0.05, 0.6, d.y)) - 0.8 * uMoonLit * smoothstep(0.0, 0.3, uMoonDir.y);
          float star = starLight(d, starsTo);
          if (d.y > 0.0 && dark > 0.0) st = star;
          // Měsíc: koule osvětlená ze skutečného směru Slunce (fáze i sklon srpku vyjdou samy), kotouč ~0,9° jako Slunce
          float md = dot(d, uMoonDir), up = step(-0.02, uMoonDir.y);
          if (md > 0.9 && up > 0.0) {
            vec3 o = (d - uMoonDir * md) / (uHdrScene > 0.5 ? 0.0075 : 0.016); // v Ultra průměr asi 0,85°, skutečný je 0,5°
            float r2 = dot(o, o), disc = 1.0 - smoothstep(0.86, 1.0, r2);
            if (disc > 0.0) {
              vec3 n = o - uMoonDir * sqrt(max(0.0, 1.0 - r2));
              vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir));
              float maria = texture2D(uCloudTex, vec2(dot(o, right), dot(o, cross(uMoonDir, right))) * 0.11 + 0.31).r;
              float lit = smoothstep(-0.04, 0.22, dot(n, normalize(uSunDir)));
              c = mix(c, uMoonCol * (0.6 + 0.34 * smoothstep(0.3, 0.55, maria)), disc * lit * (0.4 + 0.6 * uNight) * open * disc0);
              st *= 1.0 - disc0;
            }
            c += uMoonCol * vec3(0.72, 0.82, 1.0) * (pow(md, 2500.0) * 0.16 * disc0 + pow(md, 150.0) * 0.05) * uMoonLit * uNight * open;
          }
          #ifdef ULTRA_SKY
          // bod hvězdy je mnohem jasnější než obloha kolem, na měkkém okraji mraku proto musí zhasnout dřív než ona
          if (uHdrScene > 0.5) st *= 1.0 - smoothstep(0.03, 0.3, cover);
          #endif
          c += vec3(st) * open;
          // mrak: světlý okraj (u Slunce prosvícený), tmavší střed
          vec3 cc = mix(uCloudLit, uCloudShade, cl.y) + uCloudLit * pow(sd, 10.0) * 0.35 * (1.0 - cl.y);
          #ifdef ULTRA_SKY
          if (uHdrScene > 0.5) cc = mix(uCloudShade * mix(vec3(1.0), uTop * 1.6 + 0.35, 0.35 * (1.0 - uNight)), uCloudLit * 0.97, smoothstep(0.08, 0.95, deep.x)) + uCloudLit * deep.y * (0.03 + 0.8 * pow(sd, 6.0));
          #endif
          #ifdef ULTRA_SKY
          // zataženo: Slunce na mraky nesvítí, okraj není světlejší než spodek (jinak měly mezery ve sněhové obloze bílý obrys jako blesk);
          // před modrou hodinou, kdy má mrak barvu oblohy a strop by ho ztmavil pod ni
          if (uHdrScene > 0.5) cc = mix(min(cc, uCloudShade * ${OVERCAST_EDGE.toFixed(2)}), cc, smoothstep(${LIT_COVER.map((v) => v.toFixed(2)).join(', ')}, uCover));
          #endif
          #ifdef ULTRA_SKY
          if (uHdrScene > 0.5) cc = mix(cc, c * 1.06 + vec3(0.03, 0.024, 0.024), 0.85 * uBlue * uBlueLate);
          #endif
          c = mix(c, cc, cover);
          #ifdef ULTRA_SKY
          if (uHdrScene > 0.5) {
            // souvislá oblačnost, déšť a mlha: potrhaná spodní vrstva místo jednolité šedi
            vec2 low = d.xz / (max(d.y, 0.0) + 0.2) * 0.1 + uCloudCam.xz * 0.00005;
            float ragged = texture2D(uCloudTex, low).r * 0.62 + texture2D(uCloudTex, low * 3.1 + 0.21).r * 0.38;
            c *= 1.0 + (ragged - 0.5) * 0.9 * smoothstep(0.0, 0.22, d.y) * max(0.6 * uHaze, 1.0 - smoothstep(-0.1, 0.35, uCover));
          }
          #endif
          #ifdef ULTRA_SKY
          if (uHdrScene > 0.5) {
            // modrá hodina: tmavší modř, teplý pruh nad místem západu; později tlumenější modř a růžový obzor jako na jejím začátku
            float e = max(d.y, 0.0);
            vec3 early = mix(vec3(0.42, 0.6, 0.95), vec3(0.85, 0.8, 0.85), exp(-e * 9.0) * toSun * toSun);
            c = mix(c, c * mix(early, mix(vec3(1.05, 0.93, 0.76), vec3(1.05, 1.02, 0.97), exp(-e * 4.5)), uBlueLate), uBlue);
            c = mix(c, vec3(0.6, 0.47, 0.54), 0.5 * uBlue * uBlueLate * exp(-e * 7.0) * (0.45 + 0.55 * toSun) * open);
            // sníh vrací světlo lamp k nebi a nízká oblačnost ho odráží zpátky: zasněžená noc není černá
            c += vec3(0.050, 0.037, 0.034) * uCityGlow * (0.45 + 0.55 * exp(-max(d.y, 0.0) * 2.5));
          }
          #endif
          if (uFlash > 0.0) {
            // blesk: záře v mracích kolem místa úderu a klikatá čára až k obzoru
            vec2 a = normalize(d.xz + 1e-5);
            float front = max(dot(a, uBolt.xy), 0.0), side = a.x * uBolt.y - a.y * uBolt.x;
            c += vec3(0.75, 0.8, 1.0) * uFlash * (0.25 + 0.75 * pow(front, 6.0)) * (0.35 + 0.65 * cl.x);
            float bend = (texture2D(uCloudTex, vec2(d.y * 0.35 + uBolt.w, uBolt.w)).r - 0.5) * 0.22 + (texture2D(uCloudTex, vec2(d.y * 2.1, uBolt.w + 0.3)).r - 0.5) * 0.05;
            float w = abs(side - bend * d.y * 2.5);
            c += vec3(0.9, 0.93, 1.0) * step(0.5, front) * uBolt.z * (exp(-w * 420.0) * 2.5 + exp(-w * 40.0) * 0.35) * (1.0 - smoothstep(0.25, 0.5, d.y)) * (1.0 - uHaze);
          }
          gl_FragColor = vec4(displayToScene(c), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(geo, mat);
    // až po neprůhledné scéně (hloubka = nejdál): mraky se počítají jen tam, kde je obloha vidět
    this.dome.renderOrder = 2;
    this.dome.frustumCulled = false;
    scene.add(this.dome);
    scene.fog = new THREE.Fog('#bcd4ea', 300, 3200);
  }

  /** objemné mraky úrovně Ultra; bez nich je shader oblohy bez jejich kódu, ať se nepřekládá v ostatních úrovních */
  setUltra(on: boolean): void {
    const mat = this.dome.material as THREE.ShaderMaterial;
    if (on === 'ULTRA_SKY' in mat.defines) return;
    if (on) mat.defines.ULTRA_SKY = 1; else delete mat.defines.ULTRA_SKY;
    mat.needsUpdate = true;
  }

  /** solar = skutečná poloha Slunce (src/city/sun.ts); bez ní zjednodušený model kolem 11:45; height = výška hráče nad zemí (m) */
  update(dayFraction: number, focus: THREE.Vector3, camPos: THREE.Vector3, solar?: { elevation: number; azimuth: number }, moon?: MoonPos, height = 0): void {
    let elev: number;
    if (solar) {
      // azimut od severu po směru hodinových ručiček; x = východ, z = jih
      elev = Math.sin(solar.elevation);
      const ce = Math.cos(solar.elevation);
      this.sunDir.set(Math.sin(solar.azimuth) * ce, elev, -Math.cos(solar.azimuth) * ce).normalize();
    } else {
      const ang = ((dayFraction - 0.49) / 0.36) * (Math.PI / 2);
      elev = Math.cos(ang) * 0.55 - 0.18;
      const az = ang * 1.1 + Math.PI; // jih
      this.sunDir.set(Math.sin(az) * Math.cos(Math.asin(Math.max(-1, Math.min(1, elev)))), elev, Math.cos(az) * 0.8).normalize();
    }
    this.night = 1 - THREE.MathUtils.smoothstep(elev, -0.12, 0.12);
    const deg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(this.sunDir.y, -1, 1)));
    const c = this.colors.at(deg), u = this.skyUniforms;
    (u.uTop.value as THREE.Color).copy(c.top);
    (u.uHorizon.value as THREE.Color).copy(c.horizon);
    (u.uGlow.value as THREE.Color).copy(c.glow);
    u.uGlowK.value = c.glowK;
    (u.uSunDir.value as THREE.Vector3).copy(this.sunDir);
    u.uNight.value = this.night;
    (this.scene.fog as THREE.Fog).color.copy(c.horizon);
    this.sun.intensity = sunLight(deg, this.sun.color);
    (u.uSunCol.value as THREE.Color).copy(this.sun.color);
    this.lightDir.copy(this.sunDir);
    if (moon) {
      const m = u.uMoonDir.value as THREE.Vector3, ce = Math.cos(moon.elevation), md = THREE.MathUtils.radToDeg(moon.elevation);
      m.set(Math.sin(moon.azimuth) * ce, Math.sin(moon.elevation), -Math.cos(moon.azimuth) * ce);
      // u obzoru zoranžoví stejně jako Slunce
      sunLight(Math.max(1, md), u.uMoonCol.value as THREE.Color);
      u.uMoonLit.value = moon.lit;
      if (this.sun.intensity === 0) {
        this.sun.intensity = moonDirect(deg, moonLight(moon), this.sun.color);
        if (this.sun.intensity > 0) this.lightDir.copy(m);
      }
    }
    surfaceUniforms.uShadeK.value = shadeSlope(this.lightDir.y);
    this.direct.copy(this.sun.color).multiplyScalar(Math.sqrt(this.sun.intensity / SUN_PEAK));
    // okolní světlo: obloha a odraz od osluněné dlažby a protějších fasád (ten na vodorovnou zem nepůsobí)
    this.hemi.intensity = c.ambient + this.flash * 0.7;
    this.hemi.color.copy(c.sky);
    this.hemi.groundColor.copy(c.bounce);
    // stínová kamera sleduje hráče
    snapShadow(this.shadowCenter, focus, this.lightDir, (2 * this.shadowRange) / this.sun.shadow.mapSize.x);
    // bez přímého světla (noc bez Měsíce) stínový průchod odpadá; castShadow se nepřepíná, změnilo by to programy všech materiálů
    // stejně tak vysoko nad městem, kde stíny z 90 m kolem letadla nahradí zastínění země (groundShade.ts)
    this.sun.shadow.intensity = this.shadowsHidden ? 0 : shadowStrength(height);
    this.sun.shadow.autoUpdate = !this.shadowsHidden && ((this.sun.intensity > 0 && this.sun.shadow.intensity > 0) || !this.sun.shadow.map);
    this.sun.position.copy(this.shadowCenter).addScaledVector(this.lightDir, 300);
    this.sun.target.position.copy(this.shadowCenter);
    this.dome.position.copy(camPos);
    u.uStarLimit.value = starLimit(Math.hypot(camPos.x, camPos.z));
  }
}

/** Skryje vzdálené chunky (stromy) — levný LOD. */
export function distanceCull(group: THREE.Object3D, cam: THREE.Vector3, maxDist: number): void {
  for (const ch of group.children) {
    const inst = (ch.children[1] ?? ch.children[0]) as THREE.InstancedMesh | undefined;
    const sph = inst?.isInstancedMesh ? inst.boundingSphere : (ch as THREE.Mesh).geometry?.boundingSphere;
    if (!sph) continue;
    const d = Math.hypot(sph.center.x - cam.x, sph.center.z - cam.z) - sph.radius;
    ch.visible = d < maxDist;
  }
}
