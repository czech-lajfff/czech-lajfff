import { trojaStreetRails } from '../world/trojaApproach';
import { vysehradWays } from '../world/vysehradStreet';
// Jedna trolej na kolej OSM (nikoli na každou linku GTFS). Dlaždice poskytují tvar
// koleje; polohy podpěr a fasádních kotev připraví tools/build-tram-supports.mjs.
import * as THREE from 'three';
import { ultraMode } from '../render/ultraMode';
import type { GameCtx } from '../core/ctx';
import type { stefanikApproaches } from '../world/stefanikApproaches';
import type { LoadedTile } from '../world/WorldStream';
import { initialTramSupports, loadTramSupports } from './tramSupportsLoader';
import { negrelliAnchorLid } from '../world/negrelliViaduct';
import { okruhMastTop, railDeckLid } from '../world/highDecks';
import { railAxis, type Axis, type RailHit, type SeatMemory } from './tramSeat';
import type { Polyline } from '../core/util';
import { TramWireContinuity } from './tramWireContinuity';
import { subdivideTerrainWire } from './tramWireSubdivision';
import { prubeznaTracks, inPrubezna } from '../world/prubezna';
import { belowVyton, contactHeight } from './tramWireHeight';
import { sampleHeight } from '../world/heightfield';
import { retryDelay } from '../world/tileRetry';

// Rozvětvení u Letenského tunelu a jeho přímé pokračování na obě strany.
// Vymezuje jen lokální výběr drátu, výšku desky vždy určuje ověřená osa.
const northJunction = (x: number, z: number, margin = 0) =>
  x >= 210 - margin && x <= 550 + margin && z >= -940 - margin && z <= -830 + margin;

/** manžeta na společném sloupu: od a do výšky konce stožáru, poloměr (m) */
const COLLAR = [[-0.14, 0.02, 0.165], [0.02, 0.12, 0.125], [0.12, 0.2, 0.09]] as const;

type Point = [number, number, number];
type Wire = { a: Point; b: Point };
// OSM © přispěvatelé OpenStreetMap (ODbL): most Legií i krátká pokračování
// obou kolejí k nábřežím. Ta nemají bridge, ale ještě vedou po nájezdu.
const legiiRails = new Set([476344654, 478225228, 1197761079, 1197761080, 478225227, 478225229]);
let mounts: Record<string, number[]> = initialTramSupports ?? {};
let mountsPromise: Promise<void> | null = null;
let mountsFails = 0;
function loadMounts(): Promise<void> {
  return loadTramSupports().then((loaded) => {
    mounts = loaded;
    mountsFails = 0;
  }, (err) => {
    const delay = retryDelay(++mountsFails);
    console.error(`tramSupports se nenačetly (další pokus za ${delay} ms):`, err);
    return new Promise<void>((resolve) => setTimeout(resolve, delay)).then(loadMounts);
  });
}
function ensureMounts(): Promise<void> {
  if (initialTramSupports) return Promise.resolve();
  mountsPromise ??= loadMounts();
  return mountsPromise;
}
const STEP = 10,
  WIRE_FAR = 138,
  POLE_FAR = 220,
  MOVE = 10;
const key = (x: number, z: number) => (Math.floor(x / 32) + 1024) * 4096 + Math.floor(z / 32) + 1024;

/** Patka a výložník jsou instance stejného šestibokého profilu; tenké části
 * závěsu a drát patří do jedné dávky čar. Nad městem se obě dávky úplně vypnou. */
export class TramOverhead {
  readonly group = new THREE.Group();
  readonly wire: THREE.LineSegments;
  private poles: THREE.InstancedMesh;
  private tiles = new Map<string, Wire[]>();
  private nearby = new Map<number, Wire[]>();
  private wirePos: THREE.BufferAttribute;
  private selector?: TramWireContinuity;
  private dirty = true;
  /** přechod společného sloupu do dříku lampy, jen v Ultra */
  private collars = false;
  /** pouliční lampy: stožár těsně u lampy stojí na jejím místě a nese ji (StreetLamps.mastLamp) */
  lamps?: { readonly revision: number; mastLamp(x: number, y: number, z: number): { x: number; z: number } | null };
  private lampsSeen = -1;
  private last = new THREE.Vector3(Infinity, Infinity, Infinity);
  private scratch = new THREE.Object3D();
  private up = new THREE.Vector3(0, 1, 0);
  private axis = new THREE.Vector3();
  private n = 0;
  private shaftColor = new THREE.Color('#636768');
  private armColor = new THREE.Color('#727674');
  private roseColor = new THREE.Color('#5b5249');

  constructor(private ctx: GameCtx, private approaches?: ReturnType<typeof stefanikApproaches>) {
    // Pozvolný útlum jednoho pixelu podle skutečné vzdálenosti fragmentu (i nad
    // hlavou); žádné vzdálené rovnoběžné čáry na horizontu nebo při průletu.
    const mat = new THREE.LineBasicMaterial({ color: '#484647', transparent: true, depthWrite: false });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vWireD;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWireD = length(mvPosition.xyz);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vWireD;')
        .replace(
          '#include <opaque_fragment>',
          `diffuseColor.a *= 0.88 * (1.0 - smoothstep(32., ${WIRE_FAR}., vWireD));\n#include <opaque_fragment>`,
        );
    };
    this.wirePos = new THREE.BufferAttribute(new Float32Array(4096 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.BufferGeometry().setAttribute('position', this.wirePos);
    this.wire = new THREE.LineSegments(geo, mat);
    this.poles = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.85, 1, 1, 6, 1, true),
      new THREE.MeshStandardMaterial({ roughness: 0.88 }),
      512,
    );
    this.poles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.poles.count = 0;
    // barva instancí hned (ostatní zůstávají bílé): příprava přeloží stejný program jako první kreslení
    this.poles.setColorAt(0, new THREE.Color(1, 1, 1));
    geo.setDrawRange(0, 0);
    this.wire.name = 'tram-contact-wires';
    this.poles.name = 'tram-wire-supports';
    this.group.name = 'tram-overhead';
    for (const obj of [this.wire, this.poles]) {
      obj.frustumCulled = false;
      obj.matrixAutoUpdate = false;
      this.group.add(obj);
    }
    ctx.world.onTileLoaded.push((t) => this.addTile(t));
    ctx.world.onTileUnloaded.push((t) => {
      this.tiles.delete(t.key);
      this.dirty = true;
    });
    ctx.world.forEachTile((t) => this.addTile(t));
    if (!initialTramSupports) void ensureMounts().then(() => { this.dirty = true; });
  }

  private height(x: number, z: number, bridge: boolean): number {
    return this.ctx.collision?.bridges?.cech?.deckAt(x, z)
      ?? (bridge ? this.ctx.collision.groundAt(x, z).y : this.ctx.collision?.standAt?.(x, z) ?? this.ctx.terrain.heightAt(x, z));
  }

  /** Zem pod drátem. U Štefánikova mostu ulice z mřížky, na které se drát dělí: nezávisí na pořadí dlaždic, takže konce drátů na švu sedí. */
  private wireGround(x: number, z: number, bridge: boolean): number {
    const grid = !bridge && this.approaches && northJunction(x, z, STEP) && this.ctx.terrain.stefanikGrid;
    return grid ? sampleHeight(grid, x, z) : this.height(x, z, bridge);
  }

  private addTile(t: LoadedTile): void {
    const lines: Wire[] = [];
    const grid = this.approaches && this.ctx.terrain.stefanikGrid;
    for (const rail of t.data.rails)
      if (rail.t === 'tram' && (!rail.tunnel || vysehradWays.has(rail.id) || prubeznaTracks.has(rail.id))) {
        const p = rail.p,
          troja = trojaStreetRails.get(rail.id),
          legii = legiiRails.has(rail.id),
          deck = troja ? (x: number, z: number) => this.ctx.collision.bridges.trojaTramAt(x, z) : this.approaches?.rail(rail),
          height = (x: number, z: number) => (deck?.(x, z) ?? this.wireGround(x, z, legii || !!rail.bridge)) + contactHeight(x,z);
        let a: Point = [p[0], height(p[0], p[1]), p[1]];
        for (let i = 2; i < p.length; i += 2) {
          const x = p[i - 2],
            z = p[i - 1],
            dx = p[i] - x,
            dz = p[i + 1] - z,
            // Tětiva dlouhá 10 m by přetáhla tramvaj přes zlom u mýtnice.
            short = (troja === 'start' && i === 2) || (troja === 'end' && i === p.length - 2) ||
              inPrubezna(x,z) || (Math.abs(x + 440) < 90 && Math.abs(z - 2256) < 90) || legii && (x < -930 || p[i] < -930 || x > -640 || p[i] > -640),
            steps = Math.ceil(Math.hypot(dx, dz) / (short ? 1 : STEP));
          for (let j = 1; j <= steps; j++) {
            const bx = x + (dx * j) / steps,
              bz = z + (dz * j) / steps,
              b: Point = [bx, height(bx, bz), bz];
            const wire = { a, b };
            // Pouze mimo most i přechod na něj, na výškách ulic (#646).
            if (grid && !rail.bridge && northJunction(a[0], a[2]) &&
                this.ctx.collision.bridges.stefanikDeckAt(a[0], a[2]) === null &&
                this.ctx.collision.bridges.stefanikDeckAt(bx, bz) === null) {
              const split = subdivideTerrainWire(grid, wire);
              if (!split) console.warn('Štefánikův most – neověřené dělení troleje', rail.id);
              lines.push(...(split?.wires ?? [wire]));
            } else lines.push(wire);
            a = b;
          }
        }
      }
    if (lines.length || mounts[t.key]) {
      this.tiles.set(t.key, lines);
      this.dirty = true;
    }
  }

  /** souběžné koleje do 3 m od bodu trasy ve výšce blízko `y` */
  private rails(x: number, y: number, z: number, h: number): RailHit[] {
    const out: RailHit[] = [], sx = Math.sin(h), sz = Math.cos(h);
    for (const { a, b } of this.nearby.get(key(x, z)) ?? []) {
      const dx = b[0] - a[0], dz = b[2] - a[2], l2 = dx * dx + dz * dz;
      if (!l2 || (dx * sx + dz * sz) ** 2 < 0.7 * l2) continue;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / l2));
      const px = a[0] + t * dx, pz = a[2] + t * dz;
      const hit = { x: px, z: pz, y: a[1] + (b[1] - a[1]) * t - contactHeight(px,pz) };
      if ((hit.x - x) ** 2 + (hit.z - z) ** 2 < 9 && Math.abs(hit.y - y) < 2.5) out.push(hit);
    }
    return out;
  }

  /** Osa koleje pod vozem se středem v `s`: u kamery koleje z OSM, dál trasa. U severní křižovatky
   * Štefánikova mostu vybírá kolej pod středem návazné vedení (`part` = stálý objekt vozu). */
  trackAxis(part: object, track: Polyline, s: number, half: number, p: THREE.Vector3, h: number): Axis {
    const on = this.group.visible;
    let anchor: RailHit | undefined;
    if (on && this.selector && northJunction(p.x, p.z)) {
      const at = this.anchor.copy(p);
      if (this.selector.align(part, track, s, this.ctx.time.abs, at, h)) anchor = at;
    }
    let memory = this.memory.get(part);
    if (!memory) this.memory.set(part, memory = { track, rev: this.rev, clock: this.clock });
    memory.dt = this.clock - memory.clock;
    memory.track = track; memory.rev = this.rev; memory.clock = this.clock;
    return railAxis(t => track.sample(t), track.length, s, half, (x, z, dir) => on ? this.rails(x, p.y, z, dir) : [], anchor, memory);
  }
  /** vůz od minulého usazení nepopojel, přechod dokončil a koleje kolem se nezměnily: platí minulá poloha */
  still(part: object, track: Polyline, s: number, p: THREE.Vector3): boolean {
    const m = this.memory.get(part);
    return !!m?.axis && m.track === track && m.rev === this.rev && m.axis.at === s && m.axis.left < 0.002 && this.group.visible && !(this.selector && northJunction(p.x, p.z));
  }
  private memory = new WeakMap<object, SeatMemory & { track: Polyline; rev: number; clock: number }>();
  /** čas simulace (s) pro dokončení přechodů a číslo přestavby kolejí v okolí */
  clock = 0;
  private rev = 0;
  private anchor = new THREE.Vector3();

  private rod(a: Point, b: Point, r: number, color: THREE.Color): void {
    if (this.n === this.poles.instanceMatrix.count) return;
    const o = this.scratch,
      d = this.axis.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      len = d.length();
    if (!len) return;
    o.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    o.quaternion.setFromUnitVectors(this.up, d.multiplyScalar(1 / len));
    o.scale.set(r, len, r);
    o.updateMatrix();
    this.poles.setMatrixAt(this.n, o.matrix);
    this.poles.setColorAt(this.n++, color);
  }

  update(cam: THREE.Vector3): void {
    this.group.visible = cam.y - this.ctx.terrain.heightAt(cam.x, cam.z) < 100;
    if (this.lamps && this.lamps.revision !== this.lampsSeen) { this.lampsSeen = this.lamps.revision; this.dirty = true; }
    if (this.collars !== ultraMode.active) { this.collars = ultraMode.active; this.dirty = true; }
    if (!this.group.visible || (!this.dirty && this.last.distanceToSquared(cam) < MOVE * MOVE)) return;
    this.last.copy(cam);
    this.dirty = false;
    this.rev++;
    this.nearby.clear();
    this.n = 0;
    const pos: number[] = [];
    const line = (a: Point, b: Point) => pos.push(...a, ...b);
    const d2 = (p: Point) => (p[0] - cam.x) ** 2 + (p[1] - cam.y) ** 2 + (p[2] - cam.z) ** 2;
    for (const t of this.ctx.world.tilesNear(cam.x, cam.z, POLE_FAR + 32)) {
      for (const w of this.tiles.get(t.key) ?? []) {
        if (d2(w.a) > (WIRE_FAR + MOVE + STEP) ** 2) continue;
        line(w.a, w.b);
        const { a, b } = w;
        for (let i = Math.floor((Math.min(a[0], b[0]) - 3) / 32); i <= Math.floor((Math.max(a[0], b[0]) + 3) / 32); i++)
          for (let j = Math.floor((Math.min(a[2], b[2]) - 3) / 32); j <= Math.floor((Math.max(a[2], b[2]) + 3) / 32); j++) {
            const k = key(i * 32, j * 32),
              q = this.nearby.get(k);
            if (q) q.push(w);
            else this.nearby.set(k, [w]);
          }
      }
      const m = mounts[t.key];
      if (!m) continue;
      const bx = t.tx * 500,
        bz = t.tz * 500;
      for (let i = 0; i < m.length; i += 9) {
        const x = bx + m[i] / 10,
          z = bz + m[i + 1] / 10;
        if ((x - cam.x) ** 2 + (z - cam.z) ** 2 > (POLE_FAR + MOVE) ** 2) continue;
        const f = m[i + 8],
          bridge = !!(f & 8),
          deck = this.approaches?.support(t, m, i) ?? (this.ctx.collision?.bridges?.trojaTramAt?.(x, z) != null
            ? (px: number, pz: number) => this.ctx.collision.bridges.trojaTramAt(px, pz) : undefined),
          y = deck?.(x, z) ?? this.wireGround(x, z, bridge),
          top = y + contactHeight(x, z);
        if (belowVyton(x,z)) continue;
        if (inPrubezna(x,z) && this.ctx.collision.bridges?.prubezna?.underside(x,z) != null) continue;
        const near = (x - cam.x) ** 2 + (top - cam.y) ** 2 + (z - cam.z) ** 2 < (WIRE_FAR + MOVE) ** 2;
        const ox = bx + m[i + 2] / 10,
          oz = bz + m[i + 3] / 10;
        const a: Point = [bx + m[i + 4] / 10, top + 1.15, bz + m[i + 5] / 10],
          b: Point = [bx + m[i + 6] / 10, top + 1.15, bz + m[i + 7] / 10];
        const lid = railDeckLid([[a[0], a[2]], [b[0], b[2]], [x, z], [ox, oz]],
          (px, pz, id) => this.ctx.collision?.bridges?.deckAt?.(px, pz, undefined, id) ?? null);
        for (const p of [a, b]) p[1] = Math.min(lid, negrelliAnchorLid(p[0], p[2], this.ctx.collision?.bridges?.railSoffitAt?.(p[0], p[2]), p[1]));
        const anchor = (p: Point, wall: boolean) => {
          if (!wall) {
            let foot = deck?.(p[0], p[2]) ?? (bridge ? y : this.height(p[0], p[2], false));
            const lamp = this.lamps?.mastLamp(p[0], foot, p[2]);
            if (lamp) {
              p[0] = lamp.x; p[2] = lamp.z;
              if (!deck && !bridge) foot = this.height(p[0], p[2], false);
            }
            // První příčník Mánesova mostu stojí oběma konci mimo desku,
            // na svazích podchodu. Zapustit celou patku, výšku drátu ponechat.
            if (bridge && x === -704.5 && z === -251.9) {
              for (const dx of [-0.15, 0, 0.15]) for (const dz of [-0.15, 0, 0.15])
                foot = Math.min(foot, this.ctx.terrain.drawnHeightAt(p[0] + dx, p[2] + dz) - 0.05);
            }
            const deckAt = (id: number) => this.ctx.collision?.bridges?.deckAt?.(p[0], p[2], undefined, id);
            p[1] = okruhMastTop(deckAt, foot, p[1]);
            const collarTop = p[1] + COLLAR[COLLAR.length - 1][1];
            this.rod([p[0], foot, p[2]], p, lamp ? 0.15 : 0.13, this.shaftColor); // společný sloup obalí tenčí dřík lampy
            // jen Ultra: objímka na konci stožáru a dva odstupňované kusy, kterými přechází do tenčího dříku lampy;
            // pod mostem ji nemá stožár, u kterého by zasahovala do desky
            if (lamp && near && this.collars && okruhMastTop(deckAt, foot, collarTop) === collarTop) for (const [from, to, r] of COLLAR) this.rod([p[0], p[1] + from, p[2]], [p[0], p[1] + to, p[2]], r, this.shaftColor);
          } else if (near) {
            // litinová rozeta v rovině průčelí, čelo směrem do ulice
            const dx = x - p[0],
              dz = z - p[2],
              l = Math.hypot(dx, dz) || 1;
            this.rod(p, [p[0] + (0.1 * dx) / l, p[1], p[2] + (0.1 * dz) / l], 0.17, this.roseColor);
          }
        };
        anchor(a, !!(f & 1));
        if (!(f & 4)) anchor(b, !!(f & 2));
        if (!near) continue;
        let c: Point = [x, top + 0.24, z],
          o: Point = [ox, (deck?.(ox, oz) ?? this.wireGround(ox, oz, bridge)) + contactHeight(ox,oz) + 0.24, oz];
        // Pod železniční deskou se převěs sníží, závěsy končí u troleje jako jinde.
        const cWire = c[1] - 0.24, oWire = o[1] - 0.24;
        c[1] = Math.min(c[1], lid); o[1] = Math.min(o[1], lid);
        if ((a[0] - o[0]) ** 2 + (a[2] - o[2]) ** 2 < (a[0] - x) ** 2 + (a[2] - z) ** 2) [c, o] = [o, c];
        if (f & 4) {
          // pod mostem končí stožár níž, rameno nesmí vyjít nad jeho špičku
          const base: Point = [a[0], Math.min(c[1], a[1] - 0.06), a[2]];
          this.rod(base, o, 0.052, this.armColor);
          line(a, o); // táhlo nad výložníkem
        } else {
          line(a, c);
          if (ox !== x || oz !== z) line(c, o);
          line(o, b);
        }
        line(c, [c[0], c[0] === x && c[2] === z ? cWire : oWire, c[2]]);
        if (ox !== x || oz !== z) line(o, [o[0], o[0] === x && o[2] === z ? cWire : oWire, o[2]]);
      }
    }
    // Po odebrání dlaždice zneplatnit i historii konkrétního článku.
    if (this.approaches && northJunction(cam.x, cam.z, WIRE_FAR + MOVE + STEP)) {
      this.selector ??= new TramWireContinuity();
      this.selector.rebuild(this.nearby.values());
    } else this.selector = undefined;
    if (pos.length > this.wirePos.array.length) {
      this.wire.geometry.dispose();
      this.wirePos = new THREE.BufferAttribute(new Float32Array(pos.length * 2), 3).setUsage(THREE.DynamicDrawUsage);
      this.wire.geometry.setAttribute('position', this.wirePos);
    }
    this.wirePos.array.set(pos);
    this.wirePos.clearUpdateRanges();
    if (pos.length) {
      this.wirePos.addUpdateRange(0, pos.length);
      this.wirePos.needsUpdate = true;
    }
    this.wire.geometry.setDrawRange(0, pos.length / 3);
    this.wire.visible = pos.length > 0;
    this.poles.count = this.n;
    this.poles.visible = this.n > 0;
    this.poles.instanceMatrix.needsUpdate = true;
    if (this.poles.instanceColor) this.poles.instanceColor.needsUpdate = true;
  }
}
