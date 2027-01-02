// Jedna dávka bez stínů. Index obsahuje jen stanoviště; body na zemi hledáme až zblízka.
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameCtx } from '../core/ctx';
import { mulberry32 } from '../core/util';
import type { AreaRec, RoadRec } from '../data/types';
import { toLocal } from '../geo/proj';
import { pointInArea } from '../world/Terrain';
import { applyLampLight } from '../world/lampLight';
import { bboxOf, GridIndex } from './spatial';
import { squareWeight, polyArea } from './pedLogic';
import { inHistoricCore } from './lampLayout';
import { flightClearance, flightHeading, flightPoint, planFlight, type Flight, type Point } from './birdFlight';
import { nearestFaunaThreat, type FaunaPosition } from './faunaEscape';

import { CORVID_COUNT, corvidSites } from './corvidSites';
import type { FaunaActivity } from './faunaCalendar';

const SIZE = [1, .72, .46, .42, 1.55, 1.15]; // holub, kos, vrabec, sýkora, havran, kavka
const CAP = 96, RANGE = 80;
/** aktivní postavy venku (`PeopleRenderer.slots`) */
export interface PeopleSpots { readonly n: number; readonly ids: ArrayLike<number>; readonly x: ArrayLike<number>; readonly y: ArrayLike<number>; readonly z: ArrayLike<number> }
/** jak daleko od místa hejna se berou lidé: rozptyl hejna, přelet a 8 m kolem */
const PEOPLE_RANGE = 20;
/** kdy se za letu ověří, že do zbytku cesty mezitím nikdo nevešel */
const RECHECK = [.35, .6, .8];
interface Bird {
  pads: Point[]; to: number; progress: number; phase: number; heading: number;
  flight?: Flight; /** kolikátá kontrola za letu následuje */ check: number; /** kolikrát let navázal ve vzduchu */ aloft: number; /** před čím pták utekl */ fled: { x: number; z: number };
}
interface Site {
  x: number; z: number; count: number; seed: number; corvid?: boolean; area?: AreaRec; bridge?: boolean; axis?: number; park?: boolean; birds?: Bird[];
}

function pigeonMesh() {
  const parts: T.BufferGeometry[] = [];
  function part(x: number, y: number, z: number, w: number, h: number, l: number, color: number, mask = 0, round = false) {
    const g = round ? new T.SphereGeometry(1, 6, 3).toNonIndexed() : new T.OctahedronGeometry(1);
    g.deleteAttribute('uv');
    g.scale(w, h, l).translate(x, y, z);
    const n = g.getAttribute('position').count, rgb = new Float32Array(n * 3), c = new T.Color(color);
    for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
    g.setAttribute('color', new T.BufferAttribute(rgb, 3));
    g.setAttribute('partId', new T.BufferAttribute(new Float32Array(n).fill(mask), 1));
    parts.push(g);
  }
  part(0, .12, 0, .071, .085, .141, 0x9398a4, 0, true);
  part(0, .195, .078, .050, .072, .054, 0x546963, 1, true);
  part(0, .247, .089, .047, .045, .047, 0x677381, 1, true);
  part(0, .24, .14, .017, .013, .028, 0x535055, 1);
  part(0, .105, -.145, .052, .017, .075, 0x434956);
  for (const s of [-1, 1]) {
    part(s * .040, .252, .106, .007, .008, .008, 0x28272a, 1);
    part(s * .055, .146, -.027, .023, .045, .121, 0x626979, 2);
    part(s * .028, .026, .008, .009, .025, .018, 0xa26667);
  }
  const geo = mergeGeometries(parts)!;
  const pose = new T.InstancedBufferAttribute(new Float32Array(CAP * 3), 3).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('aPose', pose);
  const clock = { value: 0 };
  const mat = new T.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uBirdTime = clock;
    sh.vertexShader = 'uniform float uBirdTime; attribute vec3 aPose; attribute float partId;\n' + sh.vertexShader;
    sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      if (aPose.z == 1.0) vColor.xyz = position.z > .138 ? vec3(.83,.38,.024) : vColor.xyz * .14;
      else if (aPose.z == 2.0) vColor.xyz *= vec3(1.25,.78,.46);
      else if (aPose.z == 3.0) vColor.xyz = partId == 0.0 && position.y > .05 && position.z > -.10
        ? vec3(.55,.48,.06) : vColor.xyz * (partId == 1.0 ? .19 : .82);
      else if (aPose.z > 3.5) {
        vColor.xyz = vec3(.022,.024,.030);
        if (partId == 1.0 && position.z > .137) vColor.xyz = aPose.z < 4.5 ? vec3(.25,.23,.21) : vec3(.032);
        else if (partId == 1.0 && aPose.z > 4.5) vColor.xyz = vec3(.082,.085,.09);
      }`);
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      if (aPose.z > 3.5 && partId == 1.0) transformed.z += max(0.,position.z-.12)*.85;
      float flight = aPose.x, t = uBirdTime + aPose.y;
      if (partId == 1.0) {
        float peck = pow(max(0.0, sin(t*3.3)), 4.0) * (1.0-flight);
        transformed.y -= peck*(position.y-.11)*.85;
        transformed.z += peck*.058;
      } else if (partId == 2.0) {
        float tip = clamp((.085-position.z)*4.5, 0.0, 1.0)*flight;
        transformed.x += sign(position.x)*tip*.25;
        transformed.z += tip*.14;
        transformed.y += tip*.16*sin(t*24.0);
      }`);
  };
  applyLampLight(mat, 'object');
  const mesh = new T.InstancedMesh(geo, mat, CAP);
  mesh.name = 'Holubi'; mesh.frustumCulled = false; mesh.count = 0;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  return { mesh, clock, pose };
}

export class Pigeons {
  private batch = pigeonMesh();
  readonly mesh = this.batch.mesh;
  corvidLevel = 0;
  /** poloměr modelu na zemi při měřítku 1 (průměr půlky délky a šířky) */
  readonly footprint = this.measure();
  private tick = 0;
  /** 0 = pták stojí nebo chodí, jinak letí */
  readonly flight = (i: number): number => this.batch.pose.getX(i);
  private sites = new GridIndex<Site>(100);
  private near: Site[] = [];
  private nearbyCars: Point[] = [];
  private nearbyDogs: Point[] = [];
  private nearbyPeople: Point[] = [];
  private readonly at: Point = { x: 0, y: 0, z: 0 };
  private dummy = new T.Object3D();

  constructor(private ctx: GameCtx, private people: PeopleSpots | null = null) {
    ctx.scene.add(this.mesh);
    for (const site of corvidSites) this.add('fixed', { ...site, corvid: true, count: CORVID_COUNT });
    // Volná dlažba u Husova pomníku a střed Karlova mostu.
    this.add('fixed', { x: -17, z: 8, count: 10, seed: 226 });
    const [x, z] = toLocal(50.08648, 14.41135);
    this.add('fixed', { x, z, count: 9, seed: 463, bridge: true });
  }
  private measure(): number {
    const { geometry } = this.mesh; geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!; return (max.x - min.x + max.z - min.z) / 4;
  }
  private add(key: string, site: Site) { this.sites.add(key, site, site.x, site.z); }

  addChunk(key: string, areas: AreaRec[], roads: RoadRec[]) {
    this.removeChunk(key);
    for (const r of roads) {
      if (!r.bridge || (r.t !== 'footway' && r.t !== 'pedestrian') || r.name === 'Karlův most') continue;
      // Lávky: jen dost dlouhý přímý úsek. Plochy pro dosednutí tvoří úzký pás podél osy.
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const [ax, az, bx, bz] = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]];
        if (Math.hypot(bx - ax, bz - az) < 22) continue;
        this.add(key, { x: (ax + bx) / 2, z: (az + bz) / 2, seed: r.id, count: 5, bridge: true, axis: Math.atan2(bz - az, bx - ax) });
        break;
      }
    }
    for (const a of areas) {
      const park = a.k === 'park';
      if (a.k !== 'park' && a.k !== 'square' && a.k !== 'plaza') continue;
      const [x0, z0, x1, z1] = bboxOf(a.p), x = (x0 + x1) / 2, z = (z0 + z1) / 2;
      const weight = a.k === 'park' ? 1 : squareWeight(a.k, polyArea(a.p), inHistoricCore(x, z));
      if (!park && weight < 1) continue;
      // I pro konkávní půdorys vyber střed hejna skutečně v ploše.
      const rnd = mulberry32(a.id);
      for (let i = 0; i < 16; i++) {
        const sx = i ? x0 + rnd() * (x1 - x0) : x, sz = i ? z0 + rnd() * (z1 - z0) : z;
        if (!pointInArea(sx, sz, a)) continue;
        this.add(key, { x: sx, z: sz, park, count: park ? 4 : Math.min(20, Math.ceil(2 * Math.sqrt(weight))), seed: a.id, area: a });
        break;
      }
    }
  }
  removeChunk(key: string) { this.sites.removeChunk(key); }

  private populate(s: Site) {
    const birds: Bird[] = [], rnd = mulberry32(s.seed);
    for (let i = 0; i < s.count; i++) {
      const pads: Point[] = [];
      for (let k = 0; k < 18 && pads.length < 3; k++) {
        const u = (rnd() - .5) * 12, v = (rnd() - .5) * (s.bridge ? 2 : 12), axis = s.axis ?? 0;
        const x = s.x + u * Math.cos(axis) - v * Math.sin(axis), z = s.z + u * Math.sin(axis) + v * Math.cos(axis);
        if (s.area && !pointInArea(x, z, s.area)) continue;
        // lávka pod vyšším mostem: hejno sedá na vlastní desku, ne na cizí nad ní
        const own = s.bridge ? this.ctx.collision.bridges?.deckAt(x, z, undefined, s.seed) ?? null : null;
        const g = own === null ? this.ctx.collision.groundAt(x, z) : { y: own, bridge: true, water: false };
        // U známé volné dlažby a ověřené mostovky netestuj paritu vzdálených stěn:
        // neúplný obrys za hranou načteného okolí by vyřadil i celé volné náměstí.
        if (g.water || (s.bridge && !g.bridge) || (s.area && this.ctx.collision.inside(x, z, g.y + .2))) continue;
        if (this.ctx.collision.resolve(x, z, .15, g.y).hit) continue;
        if (pads.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < 9)) continue;
        let y = (g.bridge ? g.y : this.ctx.collision.feetAt(x, z)) + .008; // nohy na nakresleném povrchu jako lidé a psi
        if (s.park && !g.bridge) {
          // Pěvec měří sotva decimetr: bilineární kolize na svahu může být pod trojúhelníkem
          // povrchu. Počítej skutečnou výšku jemné 10m clipmapy jen při zakládání stanoviště.
          const cell = 10, x0 = Math.floor(x / cell) * cell, z0 = Math.floor(z / cell) * cell;
          const u = (x - x0) / cell, v = (z - z0) / cell;
          const terrain = this.ctx.terrain, a = terrain.heightAt(x0, z0), c = terrain.heightAt(x0 + cell, z0 + cell);
          const surface = u > v ? a * (1 - u) + terrain.heightAt(x0 + cell, z0) * (u - v) + c * v
            : a * (1 - v) + terrain.heightAt(x0, z0 + cell) * (v - u) + c * u;
          y = Math.max(y, surface + .008);
        }
        pads.push({ x, y, z });
      }
      if (pads.length >= 2) birds.push({ pads, to: 0, progress: 1, check: 0, aloft: 0, fled: pads[0], phase: rnd() * 16, heading: rnd() * Math.PI * 2 });
    }
    return birds;
  }

  /** Lidé a hráč v dosahu hejna; hledají se jen ve snímku, kdy některý pták vzlétá nebo kontroluje let. */
  private peopleAround(s: Site): Point[] {
    const out = this.nearbyPeople, q = this.people, p = this.ctx.player.pos;
    out.length = 0;
    if (Math.hypot(p.x - s.x, p.z - s.z) < PEOPLE_RANGE) out.push(p);
    if (q) for (let i = 0; i < q.n; i++) {
      const id = q.ids[i], x = q.x[id], z = q.z[id];
      if (Math.abs(x - s.x) < PEOPLE_RANGE && Math.abs(z - s.z) < PEOPLE_RANGE) out.push({ x, y: q.y[id], z });
    }
    return out;
  }

  /** Let z `a` na místo co nejdál od toho, před čím pták utekl. */
  private fly(b: Bird, a: Point, pads: Point[], people: readonly Point[], aloft: number): void {
    const { collision } = this.ctx, far = (q: Point) => (q.x - b.fled.x) ** 2 + (q.z - b.fled.z) ** 2;
    pads.sort((q, r) => far(r) - far(q));
    b.flight = planFlight(a, pads, 1.9 + b.phase * .06, 1.6 + b.phase * .04, people, aloft > 0, (x, z, y) => collision.inside(x, z, y));
    b.to = b.pads.indexOf(b.flight.c);
    b.progress = 0; b.check = 0; b.aloft = aloft;
  }

  update(
    dt: number,
    activity: Pick<FaunaActivity, 'pigeon' | 'parkBirds' | 'corvidFeeding'>,
    cars: readonly Point[],
    dogs: readonly FaunaPosition[] = [],
  ) {
    const { mesh, pose, clock } = this.batch, cam = this.ctx.camera.position, player = this.ctx.player.pos;
    const t = clock.value += dt;
    this.tick++;
    this.corvidLevel = 0;
    this.near.length = 0;
    this.sites.query(cam.x, cam.z, RANGE + 10, this.near, false);
    let n = 0;
    for (const s of this.near) {
      const range = s.park ? 18 : RANGE;
      if ((cam.x - s.x) ** 2 + (cam.z - s.z) ** 2 > (range + 10) ** 2) continue;
      const fraction = s.park ? activity.parkBirds : s.corvid ? activity.corvidFeeding : activity.pigeon;
      if (fraction === 0 || (!s.birds && !this.ctx.world.isAreaLoaded(s.x, s.z, 10))) continue;
      const birds = s.birds ??= this.populate(s);
      const count = Math.round(birds.length * fraction);
      this.nearbyCars.length = 0;
      for (const car of cars) if (Math.abs(car.x - s.x) < 14 && Math.abs(car.z - s.z) < 14) this.nearbyCars.push(car);
      this.nearbyDogs.length = 0;
      for (const dog of dogs) if (Math.abs(dog.x - s.x) < 14 && Math.abs(dog.z - s.z) < 14) this.nearbyDogs.push(dog);
      let people: Point[] | null = null;
      for (let i = 0; i < count && n < CAP; i++) {
        const b = birds[i], p = b.pads[b.to];
        if ((cam.x - p.x) ** 2 + (cam.y - p.y) ** 2 + (cam.z - p.z) ** 2 > (RANGE + 14) ** 2) continue;
        if (b.progress === 1) {
          const threat = nearestFaunaThreat(p, player, this.nearbyDogs, this.nearbyCars);
          if (threat) {
            b.fled = { x: threat.x, z: threat.z };
            this.fly(b, p, b.pads.filter((_, j) => j !== b.to), people ??= this.peopleAround(s), 0);
          }
        }
        b.progress = Math.min(1, b.progress + dt / (b.flight?.time ?? 1));
        if (b.flight && b.progress < 1 && b.aloft < 3 && b.progress > RECHECK[b.check]) {
          b.check++;
          if (flightClearance(b.flight, people ??= this.peopleAround(s), b.progress) < 0) this.fly(b, flightPoint(b.flight, b.progress, { x: 0, y: 0, z: 0 }), b.pads.slice(), people, b.aloft + 1);
        }
        const u = b.progress, f = b.flight, c = b.pads[b.to], arc = 4 * u * (1 - u);
        if (f && u < 1) { flightPoint(f, u, this.at); b.heading = flightHeading(f, u); }
        else {
          // Pás chodníku může dorazit až po založení hejna: stojící pták si výšku občas obnoví, vždy jiný v jiném snímku.
          if (!s.bridge && (this.tick + i) % 60 === 0) c.y = Math.max(c.y, this.ctx.collision.feetAt(c.x, c.z, c.y + .5) + .008);
          this.at.x = c.x; this.at.y = c.y; this.at.z = c.z;
        }
        // Krátké kroky mezi zobáním; při obratu tělo sleduje směr kroku.
        const step = u === 1 ? (s.park ? .025 : .35) * Math.sin(t * .75 + b.phase) : 0;
        const x = this.at.x + Math.sin(b.heading) * step, z = this.at.z + Math.cos(b.heading) * step, y = this.at.y;
        if ((cam.x - x) ** 2 + (cam.y - y) ** 2 + (cam.z - z) ** 2 > range ** 2) continue;
        const d = this.dummy;
        d.position.set(x, y, z);
        d.rotation.y = b.heading + (u === 1 ? Math.PI * (.5 - .5 * T.MathUtils.clamp(5 * Math.cos(t * .75 + b.phase), -1, 1)) : 0);
        const species = s.corvid ? (i % 3 === 0 ? 5 : 4) : s.park ? 1 + (Math.abs(s.seed) + i) % 3 : 0;
        d.scale.setScalar((.91 + b.phase * .012) * SIZE[species]);
        if (s.corvid) this.corvidLevel = Math.max(this.corvidLevel, 1 - Math.hypot(x-cam.x,y-cam.y,z-cam.z)/RANGE);
        d.updateMatrix(); mesh.setMatrixAt(n, d.matrix);
        pose.setXYZ(n++, b.aloft && u < .5 ? 1 : Math.min(1, arc * 4), b.phase, species);
      }
    }
    mesh.count = n; mesh.visible = n > 0;
    if (n) { mesh.instanceMatrix.needsUpdate = true; pose.needsUpdate = true; }
  }
}
