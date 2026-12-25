// Krátká focení po obřadu; nejde o rezervační kalendář matriky (zdroje v docs/visuals/svatby-fronty.md).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { weekday, type Day } from '../attractions/calendar';
import type { GameCtx } from '../core/ctx';
import { toLocal } from '../geo/proj';
import { PeopleGroup, type PlacedPerson } from '../people/PlacePeople';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import { PART, STATE } from '../people/rig';
import { sunTimes } from './sun';

export const WEDDINGS = {
  bridge: [-824, 94],
  townHall: [-47, 74],
  castle: [-1742, -251],
  garden: toLocal(50.08574, 14.40251),
} as const;
type Site = keyof typeof WEDDINGS;

export function weddingActive(site: Site, day: Day, hour: number): boolean {
  if (day.m < 5 || day.m > 9) return false;
  const wd = weekday(day);
  if (site === 'townHall') return (wd === 4 || wd === 5) && hour >= 11 && hour < 11.5;
  if (wd !== 5 && wd !== 6) return false;
  if (site === 'bridge') {
    const { rise } = sunTimes(day.y, day.m - 1, day.d);
    return hour >= rise - 0.25 && hour < rise + 1.25;
  }
  const start = site === 'castle' ? 10 : 14;
  return hour >= start && hour < start + 0.5;
}

/** jak vysoko drží fotograf fotoaparát v čase `t` (s): 0 u hrudi, 1 u oka; fotí asi 4 s z každých 9 */
export function aimAt(t: number): number {
  const u = t % 9, ease = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
  return ease((u - 2) / 0.7) * (1 - ease((u - 6.6) / 0.8));
}

export class Weddings {
  readonly group: PeopleGroup;
  private site: Site | null = null;
  private readonly camera: THREE.Mesh;
  private photographer: PlacedPerson | null = null;
  private time = 0;
  private readonly left = new THREE.Vector3();
  private next = 0;
  constructor(private ctx: GameCtx, people: PeopleRenderer) {
    // Pevné seedy a formální oděv: vzhled dvojice se nemění s teplotou.
    this.group = new PeopleGroup(people, () => ({ temp: 22 }), (x, z) => ctx.collision.feetAt(x, z));
    const lens = new THREE.CylinderGeometry(.045, .05, .09, 8).rotateX(Math.PI / 2).translate(0, 0, .07);
    this.camera = new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(.16, .11, .08), lens]), new THREE.MeshStandardMaterial({ color: 0x292a30 }));
    this.camera.visible = false;
    ctx.scene.add(this.camera);
  }
  update(dt: number) {
    const g = this.ctx;
    this.aim(dt);
    this.next -= dt;
    if (this.next > 0 && (g.outdoors || !this.site)) return;
    this.next = .4;
    const pos = g.player.pos, day = g.time.today;
    const site = g.outdoors ? (Object.keys(WEDDINGS) as Site[]).find(k => {
      const [x, z] = WEDDINGS[k];
      return Math.hypot(pos.x - x, pos.z - z) < 70 && Math.abs(pos.y - g.collision.groundAt(x, z).y) < 35 && weddingActive(k, day, g.time.hours);
    }) ?? null : null;
    if (site === this.site) return;
    this.group.clear(); this.photographer = null; this.site = site; this.camera.visible = !!site;
    if (!site) return;
    const [x, z] = WEDDINGS[site];
    // Fotograf míří na dvojici ze strany podél mostovky; hosté neruší osu záběru.
    const marks = [[-.15, -.4], [.12, .48], [3.4, .45], [-1.25, -1.05], [-1.25, .75]];
    // Při 22 °C: dospělá žena v šatech a dospělý muž v košili a kalhotách.
    const seeds = [18, 49, 1, 21, 54];
    marks.forEach(([dx, dz], i) => {
      const heading = i === 2 ? Math.atan2(-dx, -dz) : Math.atan2(3.4 - dx, .45 - dz);
      const p = this.group.spawn({ x: x + dx, z: z + dz, heading, seed: seeds[i], state: i === 2 ? STATE.PHOTO : i === 3 ? STATE.POINT : STATE.STAND });
      if (i < 2) {
        const c = i ? 0x252731 : 0xfff8ec, pal = p.look.palette;
        pal[PART.TOP] = pal[PART.BOTTOM] = c;
        if (i) pal[PART.SHIN] = c;
        if (pal[PART.SLEEVE] !== pal[PART.SKIN]) pal[PART.SLEEVE] = c;
        this.group.people.setLook(p.id, p.look);
      }
      if (i === 2) {
        this.photographer = p; this.time = 0;
        this.camera.rotation.y = heading;
        this.aim(0);
      }
    });
  }

  /** fotograf střídavě zvedá fotoaparát k oku; přístroj je mezi jeho dlaněmi */
  private aim(dt: number) {
    const p = this.photographer, people = this.group.people;
    if (!p) return;
    this.time += dt;
    people.setGait(p.id, 0, aimAt(this.time));
    people.posedHandPoint(p.id, this.camera.position); people.posedHandPoint(p.id, this.left, true);
    this.camera.position.lerp(this.left, 0.5);
  }
}
