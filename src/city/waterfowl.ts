import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { riverFlow } from '../world/waterDetail';
import type { FaunaActivity } from './faunaCalendar';

import { corvidSites, CORVID_COUNT, nearestFlock } from './corvidSites';

const gullColor = new THREE.Color('#c4c9cb'), darkFeathers = new THREE.Color('#292a30');
const species = ['swan', 'mallard', 'coot', 'gull', 'cormorant'] as const;
type Kind = typeof species[number];
export type WaterfowlKind = Kind;
export interface WaterfowlPhotoTarget { id: Kind; x: number; y: number; z: number }
type Point = { x: number; z: number };
/** `gulls` = právě zobrazený (neceločíselný) počet letících racků; bez hodnoty se nastaví rovnou na cíl */
type Site = Point & { population: number[]; perchY?: number; fx: number; fz: number; gulls?: number };
type Part = readonly [number, number, number, number, number, number, string, number?];
// Díly jedné společné geometrie: střed, poloměry, peří, sklon kolem x.
const models: Record<Kind, Part[]> = {
  swan: [[0, .16, 0, .32, .28, .66, '#ece8dc'], [0, .49, .32, .095, .34, .10, '#faf6e9', -.22],
  [0, .83, .31, .078, .19, .085, '#faf6e9', .27], [0, .97, .40, .10, .10, .15, '#faf6e9'],
  [0, .94, .56, .065, .052, .095, '#d58a45']],
  mallard: [[0, .09, 0, .15, .14, .31, '#827c71'], [0, .16, .15, .14, .13, .14, '#754632'],
  [0, .28, .20, .10, .11, .115, '#27604c'], [0, .26, .33, .072, .032, .09, '#dbad46']],
  coot: [[0, .10, 0, .15, .15, .26, '#383d40'], [0, .23, .17, .09, .11, .105, '#20272b'],
  [0, .24, .28, .048, .045, .068, '#e3dfce']],
  gull: [[0, 0, 0, .09, .10, .23, '#edeae1'], [0, .055, .20, .08, .08, .09, '#f8f6ea']],
  cormorant: [[0, .26, -.04, .17, .20, .40, '#303836', -.43], [0, .55, .16, .08, .22, .085, '#34403d'],
  [0, .74, .19, .09, .082, .14, '#333b37'], [0, .72, .34, .044, .035, .092, '#c7a568']],
};

/** Nejbližší bezpečné místo za hranicí lodního trupu, včetně přesného překrytí středů. */
export function avoidHull(p: Point, boat: Point, fx: number, fz: number) {
  const dx = p.x - boat.x, dz = p.z - boat.z, d2 = dx * dx + dz * dz;
  if (d2 >= 81) return;
  const d = Math.sqrt(d2);
  p.x = boat.x + 9 * (d > .001 ? dx / d : fz);
  p.z = boat.z + 9 * (d > .001 ? dz / d : -fx);
}

/** délka jezu přes všechny jeho díly (m) */
export const weirLength = (cuts: readonly { name: string; kind: string; p: readonly number[] }[], name: string): number =>
  cuts.reduce((sum, { name: n, kind, p }) => n === name && kind === 'weir' ? sum + Math.hypot(p[p.length - 2] - p[0], p[p.length - 1] - p[1]) : sum, 0);

/** blíž než tolik metrů od kamery se letící racek nekreslí (hranatý model by zakryl pohled), do druhé meze doroste */
const GULL_NEAR = 8, GULL_FULL = 12;
/** o kolik racků za sekundu se nejvýš mění zobrazený počet */
const GULL_RATE = .5;
/** velikost letícího racka 0–1: u kamery a při změně počtu (`flock` = plynulý počet v letu) mizí zmenšením, ne skokem */
export function gullSize(i: number, flock: number, dist2: number): number {
  const near = dist2 >= GULL_FULL ** 2 ? 1 : dist2 <= GULL_NEAR ** 2 ? 0 : (Math.sqrt(dist2) - GULL_NEAR) / (GULL_FULL - GULL_NEAR);
  return Math.min(1, flock - i) * near;
}

// Pořadí kapacit: labuť, kachna, lyska, racek, kormorán.
export class Waterfowl {
  readonly mesh: THREE.InstancedMesh;
  readonly wings: THREE.InstancedMesh;
  corvidLevel = 0;
  readonly counts = { swan: 0, mallard: 0, coot: 0, gull: 0, cormorant: 0 };
  private readonly photoTargetPool: WaterfowlPhotoTarget[] = [];
  private photoTargetCount = 0;
  /** Current, actually rendered birds within camera range; snapshot allocation happens only on a shutter press. */
  get photoTargets(): readonly WaterfowlPhotoTarget[] { return this.photoTargetPool.slice(0, this.photoTargetCount); }
  private sites: Site[] = [];
  private transform = new THREE.Object3D();
  private palette = new Map(Object.values(models).flat().map(p => [p[6], new THREE.Color(p[6])]));
  private swimPos = { x: 0, z: 0 };
  private hulls: readonly Point[] = [];
  private hullAge = Infinity;
  private timer = { value: 0 };
  private motion: THREE.InstancedBufferAttribute;
  private activity?: FaunaActivity;
  private age = Infinity;
  private month = -1;
  constructor(private ctx: GameCtx, private boats: () => readonly Point[]) {
    const site = (x: number, z: number, population: number[], perchY?: number) => {
      const [, fx, fz] = riverFlow(x, z);
      this.sites.push({ x, z, fx, fz, population, perchY });
    };
    site(-706, 78, [4, 8, 5, 0, 0]); // klidná voda pod Karlovým mostem
    site(-605, 1720, [3, 6, 3, 0, 0]); // Palackého most
    site(-654, -217, [2, 5, 3, 0, 0]); // Mánesův most
    site(-544, 2090, [6, 12, 6, 0, 0]); // Výtoň nad Vyšehradským železničním mostem
    // Středy kruhů nad osami mostovek z world/base.bin.
    site(-712, 112, [0, 0, 0, 4, 0]);
    site(-618, 1629, [0, 0, 0, 3, 0]);
    site(-648, -237, [0, 0, 0, 3, 0]);
    // Kormorán sedí na okapu krytu nad břitem pilíře, ne na hladině pod mostem.
    const tip = ctx.collision.bridges.walls.filter(w => Math.hypot(w.ax + 706, w.az - 114) < 45
      && ctx.terrain.isWater(w.ax, w.az)).sort((a, b) => a.az - b.az)[0];
    if (tip) site(tip.ax, tip.az, [0, 0, 0, 0, 1], tip.top);
    const used = new Set<string>();
    for (const cut of ctx.terrain.water.cuts) {
      if (cut.kind !== 'weir' || used.has(cut.name)) continue;
      const p = cut.p;
      // na krátký jez v úzkém korytě (Čertovka pod můstkem) si kormorán nesedne
      if (weirLength(ctx.terrain.water.cuts, cut.name) < 45) continue;
      used.add(cut.name);
      const i = 2 * Math.floor((p.length / 2 - 1) / 2);
      site((p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2, [0, 0, 0, 0, 1]);
    }
    const geo = new THREE.SphereGeometry(1, 8, 4);
    // Kapacita pokryje i současné zobrazení všech stanovišť (nezávisí na cullingu).
    const cap = this.sites.reduce((n, s) => n + species.reduce((m, k, i) => m + models[k].length * s.population[i], 0), 0);
    this.motion = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    geo.setAttribute('birdMotion', this.motion);
    const material = new THREE.MeshLambertMaterial({ flatShading: true });
    material.onBeforeCompile = shader => {
      shader.uniforms.birdTime = this.timer;
      shader.vertexShader = 'uniform float birdTime; attribute float birdMotion;\n' + shader.vertexShader
        .replace('#include <project_vertex>', `vec4 birdPos = instanceMatrix * vec4(transformed,1.);
          birdPos.y += .021*sin(2.*birdTime+birdMotion);
          vec4 mvPosition = modelViewMatrix * birdPos;
          gl_Position = projectionMatrix * mvPosition;`);
    };
    this.mesh = new THREE.InstancedMesh(geo, material, cap);
    this.mesh.name = 'Vodní ptáci'; this.mesh.count = 0; this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const wings = new THREE.BufferGeometry();
    wings.setAttribute('position', new THREE.Float32BufferAttribute([
      0,0,.12, 0,0,-.17, -.68,.09,-.13, 0,0,-.17, 0,0,.12, .68,.09,-.13,
    ],3));
    wings.computeVertexNormals();
    const feathers = new THREE.MeshLambertMaterial({side: THREE.DoubleSide});
    feathers.onBeforeCompile = shader => {
      shader.uniforms.birdTime = this.timer;
      shader.vertexShader = 'uniform float birdTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>
        transformed.y += abs(position.x)*.46*sin(5.*birdTime+float(gl_InstanceID)*2.4);`);
    };
    this.wings = new THREE.InstancedMesh(wings,feathers,this.sites.reduce((n,s)=>n+s.population[3],corvidSites.length * CORVID_COUNT));
    this.wings.setColorAt(0, gullColor);
    this.wings.name = 'Letící ptáci'; this.wings.frustumCulled=false; this.wings.count=0;
    ctx.scene.add(this.mesh,this.wings);
  }

  update(dt: number, activity: FaunaActivity, inside: boolean) {
    const { mesh, ctx } = this, camera = ctx.camera.position, t = this.timer.value += dt;
    this.corvidLevel = 0;
    this.photoTargetCount = 0;
    mesh.count = this.wings.count = 0;
    this.wings.visible = false;
    for (const k of species) this.counts[k] = 0;
    mesh.visible = false;
    if (inside) {
      for (const s of this.sites) s.gulls = undefined;
      return;
    }
    this.age += dt; this.hullAge += dt;
    const month = ctx.time.date.getMonth();
    for (const s of this.sites) {
      if ((s.x - camera.x) ** 2 + (s.z - camera.z) ** 2 > 180 ** 2 || Math.abs(camera.y) > 180) {
        s.gulls = undefined;
        continue;
      }
      if (!this.activity || this.age > 1 || this.month !== month) {
        this.activity = activity; this.age = 0; this.month = month;
      }
      for (const [j, k] of species.entries()) {
        if ((k === 'gull' || k === 'cormorant') && month > 2 && month < 10) continue;
        // racci berou čerstvý podíl: po návratu by sekundová mezipaměť nastavila zastaralý počet (plynulost drží `gulls`)
        let flock = Math.round(s.population[j] * (k === 'gull' ? activity : this.activity)[k]);
        if (k === 'gull') {
          // ustálený počet je `round(kapacita × gull)` (za soumraku krát podíl v letu), každá změna cíle je plynulá
          const target = flock * activity.gullFlight, step = GULL_RATE * dt, shown = s.gulls ?? target;
          flock = s.gulls = shown + Math.max(-step, Math.min(step, target - shown));
        }
        const n = Math.ceil(flock);
        for (let i = 0; i < n; i++) {
          const phase = i * 2.4 + j * 1.7, a = t * (k === 'gull' ? .23 : .085) + phase;
          let x = s.x, z = s.z, y: number, heading = 0;
          if (k === 'gull') {
            x += (15 + i) * Math.cos(a); z += 10 * Math.sin(a);
            y = ctx.terrain.waterLevelAt(s.x, s.z) + 19 + i; heading = Math.atan2(-(15 + i) * Math.sin(a), 10 * Math.cos(a));
          } else if (k === 'cormorant') {
            y = s.perchY ?? ctx.terrain.waterLevelAt(x, z) + .12;
          } else {
            // Uzavřená podlouhlá dráha: splutí, oblouk napříč proudem a návrat.
            const along = 5 * Math.sin(a), cross = 1.3 * Math.cos(a);
            x += Math.sin(phase) * Math.sqrt(i + j + 1) * 1.8 + s.fx * along - s.fz * cross;
            z += Math.cos(phase) * Math.sqrt(i + j + 1) * 1.8 + s.fz * along + s.fx * cross;
            heading = Math.atan2(s.fx * 5 * Math.cos(a) + s.fz * 1.3 * Math.sin(a), s.fz * 5 * Math.cos(a) - s.fx * 1.3 * Math.sin(a));
            // Seznam stačí obnovovat zřídka; body jsou živé polohy vozidel.
            if (this.hullAge > .5) { this.hulls = this.boats(); this.hullAge = 0; }
            this.swimPos.x = x; this.swimPos.z = z;
            for (const b of this.hulls) avoidHull(this.swimPos, b, s.fx, s.fz);
            x = this.swimPos.x; z = this.swimPos.z;
            if (!ctx.terrain.isWater(x, z)) continue;
            y = ctx.terrain.waterLevelAt(x, z);
          }
          const dist2 = (x-camera.x)**2 + (y-camera.y)**2 + (z-camera.z)**2;
          const size = k === 'gull' ? gullSize(i, flock, dist2) : 1;
          if (dist2 > 150**2 || size <= 0) continue;
          this.counts[k]++;
          if (dist2 <= 60**2) {
            const target = this.photoTargetPool[this.photoTargetCount] ??= { id: k, x, y, z };
            target.id = k; target.x = x; target.y = y + (k === 'gull' ? 0.1 : 0.42); target.z = z;
            this.photoTargetCount++;
          }
          if (k === 'gull') {
            const o = this.transform;
            o.position.set(x,y+.03,z); o.rotation.set(0,heading,0); o.scale.setScalar(size); o.updateMatrix();
            this.wings.setColorAt(this.wings.count,gullColor);
            this.wings.setMatrixAt(this.wings.count++,o.matrix);
            if (dist2 > 60**2) continue; // vzdálená silueta má pouze dva trojúhelníky
          }
          const sn = Math.sin(heading), cs = Math.cos(heading);
          for (const [px, py, pz, rx, ry, rz, color, tilt = 0] of models[k]) {
            const o = this.transform, slot = mesh.count++;
            o.position.set(x + (px * cs + pz * sn) * size, y + py * size, z + (pz * cs - px * sn) * size);
            o.rotation.set(tilt, heading, 0, 'YXZ'); o.scale.set(rx * size, ry * size, rz * size); o.updateMatrix();
            mesh.setMatrixAt(slot, o.matrix); mesh.setColorAt(slot, this.palette.get(color)!);
            this.motion.setX(slot, phase);
          }
        }
      }
    }
    // Blízký výsek trasy z krmiště k dejvickému nocovišti.
    if (activity.corvidFlying > 0) for (const s of corvidSites) {
      const projected = (camera.x - s.x) * s.dx + (camera.z - s.z) * s.dz;
      const along = nearestFlock(t, projected, s.seed);
      if (along < -60 || along > s.distance) continue;
      const cx = s.x + s.dx * along, cz = s.z + s.dz * along;
      if ((cx-camera.x)**2 + (cz-camera.z)**2 > 180**2) continue;
      const base = ctx.terrain.heightAt(cx,cz) + 34;
      const count = Math.round(activity.corvidFlying * CORVID_COUNT);
      for (let i = 0; i < count; i++) {
        const phase = i * 2.4, x = cx + Math.sin(phase)*12, z = cz + Math.cos(phase)*9;
        const y = base + Math.sin(phase+t*.4)*2;
        const dist2 = (x-camera.x)**2 + (y-camera.y)**2 + (z-camera.z)**2;
        if (dist2 > 145**2) continue;
        this.corvidLevel = Math.max(this.corvidLevel, 1 - Math.sqrt(dist2)/80);
        const o = this.transform;
        o.position.set(x,y,z); o.rotation.set(0, Math.atan2(s.dx,s.dz), .08*Math.sin(phase+t));
        o.scale.setScalar(i%3 === 0 ? .50 : .70); o.updateMatrix();
        this.wings.setColorAt(this.wings.count,darkFeathers);
        this.wings.setMatrixAt(this.wings.count++,o.matrix);
      }
    }
    if (this.wings.count) this.wings.instanceColor!.needsUpdate = true;
    if ((this.wings.visible = this.wings.count > 0)) this.wings.instanceMatrix.needsUpdate = true;
    if ((mesh.visible = mesh.count > 0)) {
      mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; this.motion.needsUpdate = true;
    }
  }
}
