import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { hash01, pointInRing } from '../core/util';
import type { AreaRec } from '../data/types';
import type { StreetLamps } from './StreetLamps';
import type { faunaCalendar } from './faunaCalendar';
import { GridIndex, bboxOf } from './spatial';
import { FURN } from './furnitureModels';

type Activity = ReturnType<typeof faunaCalendar>;
type Site = { x: number; z: number };
type WaspSite = Site & { kind: 'cafe' | 'bin' };
const MAX = 96;
/** Spacing of firefly sites in undergrowth (m). */
const FIREFLY_GRID = 11;

/** Jedna dávka bodů. Výběr stanovišť neběží ve snímkové smyčce. */
export class Insects {
  readonly mesh: THREE.Points;
  private flowers = new GridIndex<Site>(32);
  private waspSites = new GridIndex<WaspSite>(32);
  private fireflySites = new GridIndex<Site>(32);
  private clock = { value: 0 };
  private age = Infinity;
  private positions = new THREE.Float32BufferAttribute(new Float32Array(MAX * 3), 3);
  private kinds = new THREE.Float32BufferAttribute(new Float32Array(MAX), 1);

  constructor(
    private ctx: GameCtx,
    private lamps: StreetLamps,
  ) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.positions);
    geo.setAttribute('kind', this.kinds);
    geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { clock: this.clock },
      vertexShader: `
      uniform float clock; attribute float kind; varying float k; varying float pulse;
      void main(){
        k=kind;
        float phase=position.x*2.7+position.z, t=clock*(1.5+kind*.3)+phase;
        vec3 p=position;
        if(k==4.){
          pulse=smoothstep(-.55,.72,sin(clock*1.7+phase*.31));
          p+=.012*vec3(sin(t),.25*cos(t*1.6),cos(t*1.2));
        }else{
          pulse=1.;
          p+=.32*vec3(sin(t),.55*cos(t*1.6),cos(t*1.2));
        }
        vec4 mv=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mv;
        if(distance(cameraPosition,p)>30.) gl_Position=vec4(2.,2.,2.,1.);
        gl_PointSize=clamp((k==0.?22.:k==2.?4.:k==4.?36.:k==5.?28.:11.)/max(.2,-mv.z),1.,18.);
      }`,
      fragmentShader: `
      varying float k; varying float pulse;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        if(dot(p,p)>.95 || ((k==0. || k==3.) && abs(p.y)>.25+abs(p.x)*.8)) discard;
        if(k==4.){
          float halo=1.-smoothstep(.02,.95,dot(p,p));
          float core=1.-smoothstep(0.,.3,length(p));
          if(pulse<.025) discard;
          gl_FragColor=vec4(vec3(.48,1.3,.18)*(1.1+1.5*halo+1.2*core),pulse*(.76+.24*halo));
          #include <display_color>
          return;
        }
        vec3 c=k==0.?vec3(.95,.50,.12):k==1.?vec3(.72,.49,.10):k==2.?vec3(.39,.34,.23):k==5.?vec3(.94,.69,.08):vec3(.82,.77,.60);
        if(k==5. && abs(p.y)<.22) c=vec3(.14,.11,.08);
        gl_FragColor=vec4(c,1.);
        #include <display_color>
      }`,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Points(geo, mat);
    this.mesh.name = 'Hmyz';
    this.mesh.frustumCulled = false;
    ctx.scene.add(this.mesh);
  }

  addChunk(key: string, areas: AreaRec[], furn?: Float32Array) {
    this.removeChunk(key);
    for (const a of areas) {
      const [x0, z0, x1, z1] = bboxOf(a.p);
      if (a.k === 'flowerbed' || a.k === 'grass') {
        const n = Math.min(24, Math.max(1, Math.ceil(((x1 - x0) * (z1 - z0)) / 350)));
        for (let i = 0; i < n; i++) {
          const x = x0 + (x1 - x0) * ((0.5 + i * 0.618034) % 1),
            z = z0 + (z1 - z0) * ((0.5 + i * 0.414214) % 1);
          if (pointInRing(x, z, a.p) && !a.holes?.some((h) => pointInRing(x, z, h)))
            this.flowers.add(key, { x, z }, x, z);
        }
      }
      // Fireflies favor dark undergrowth: add sites only in forest, scrub, and wooded parks.
      if (a.k === 'forest' || a.k === 'scrub' || (a.k === 'park' && a.wooded)) {
        // A jittered world grid keeps the density constant in small groves and large parks alike.
        for (let gx = Math.floor(x0 / FIREFLY_GRID); gx * FIREFLY_GRID < x1; gx++)
          for (let gz = Math.floor(z0 / FIREFLY_GRID); gz * FIREFLY_GRID < z1; gz++) {
            const seed = Math.imul(gx, 0x45d9f3b) ^ Math.imul(gz, 0x27d4eb2d);
            const x = (gx + hash01(seed)) * FIREFLY_GRID, z = (gz + hash01(seed ^ 0x68bc21eb)) * FIREFLY_GRID;
            if (pointInRing(x, z, a.p) && !a.holes?.some((h) => pointInRing(x, z, h)))
              this.fireflySites.add(key, { x, z }, x, z);
          }
      }
    }
    if (furn) {
      for (let i = 0; i < furn.length; i += 4) {
        const kind = FURN[furn[i + 2]];
        if (kind !== 'cafe_table' && kind !== 'waste_basket') continue;
        const x = furn[i], z = furn[i + 1];
        this.waspSites.add(key, { x, z, kind: kind === 'cafe_table' ? 'cafe' : 'bin' }, x, z);
      }
    }
  }
  removeChunk(key: string) {
    this.flowers.removeChunk(key);
    this.waspSites.removeChunk(key);
    this.fireflySites.removeChunk(key);
  }

  update(dt: number, a: Activity, inside: boolean) {
    this.clock.value += dt;
    this.age += dt;
    if (inside || !(a.bee || a.butterfly || a.midge || a.moth || a.wasp || a.firefly)) {
      this.mesh.visible = false;
      this.age = Infinity;
      return;
    }
    if (this.age < 0.2) return;
    this.age = 0;
    const c = this.ctx.camera.position,
      terrain = this.ctx.terrain;
    let n = 0;
    const cluster = (x: number, y: number, z: number, kind: number, count: number, spread: number) => {
      if (Math.hypot(x - c.x, y - c.y, z - c.z) > 30) return;
      for (let i = 0; i < Math.round(count) && n < MAX; i++) {
        const phase = i * 2.4 + x + kind,
          r = spread * (0.2 + 0.8 * ((i * 0.618) % 1)),
          px = x + r * Math.cos(phase), py = y + (kind === 4 ? 0.015 : 0.23) * Math.sin(phase * 3), pz = z + r * Math.sin(phase);
        if (Math.hypot(px - c.x, py - c.y, pz - c.z) > 30) continue;
        this.positions.setXYZ(n, px, py, pz);
        this.kinds.setX(n++, kind);
      }
    };
    if (a.bee)
      for (const { x, z } of this.flowers.query(c.x, c.z, 30)) {
        const y = terrain.heightAt(x, z);
        cluster(x, y + 0.9, z, 0, 3 * a.butterfly, 1.8);
        cluster(x, y + 0.65, z, 1, 6 * a.bee, 1.2);
      }
    // Pevné buňky u hladiny: roj necestuje spolu s kamerou.
    if (a.midge)
      for (let x = Math.floor((c.x - 30) / 10) * 10; x <= c.x + 30; x += 10)
        for (let z = Math.floor((c.z - 30) / 10) * 10; z <= c.z + 30; z += 10) {
          if (terrain.isWater(x, z) && (!terrain.isWater(x - 10, z) || !terrain.isWater(x + 10, z)))
            cluster(x, terrain.waterLevelAt(x, z) + 1.2, z, 2, 18 * a.midge, 1);
        }
    if (a.moth && this.lamps.on.value > 0.2)
      for (const { x, y, z } of this.lamps.nearbyHeads(c.x, c.z)) cluster(x, y, z, 3, 5 * a.moth, 0.65);
    if (a.wasp)
      for (const site of this.waspSites.query(c.x, c.z, 30)) {
        const y = terrain.heightAt(site.x, site.z) + (site.kind === 'cafe' ? 1.95 : 1.65);
        cluster(site.x, y, site.z, 5, 3 * a.wasp, site.kind === 'cafe' ? 0.92 : 0.68);
      }
    if (a.firefly) {
      const heads = this.lamps.nearbyHeads(c.x, c.z);
      for (const { x, z } of this.fireflySites.query(c.x, c.z, 30)) {
        if (heads.some((l) => Math.hypot(l.x - x, l.z - z) < 14)) continue;
        cluster(x, terrain.heightAt(x, z) + 0.16, z, 4, 2.2 * a.firefly, 0.28);
      }
    }
    this.positions.needsUpdate = this.kinds.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, n);
    this.mesh.visible = n > 0;
  }
}
