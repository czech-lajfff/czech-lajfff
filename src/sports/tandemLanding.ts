import type * as THREE from 'three';
import type { Avatar } from '../player/Avatar';
import type { AvatarDims } from '../player/avatarPose';
import { canopyToggle, toggleTurn } from '../player/canopyPose';
import type { GripTurn } from '../player/crewPose';
import { angleDiff } from '../core/util';
import { PACK_TIMES, packPose, smooth, type PackPose } from './chutePacking';
import { SIT, type ParachuteMesh } from './parachuteMesh';
import type { SkydiveOutfit } from './skydiveGear';
import { legsUp, PILOT } from './tandemPilot';

// Instruktor po dosednutí tandemu v sedě: s cestujícím před sebou pustí řidičky, odepne cestujícího, dojde k vrchlíku a sbalí ho stejnými pohyby jako
// hráč po samostatném seskoku. S vakem na zádech pak počká, až hráč odejde.

type Vec3 = [number, number, number];
/** kdy pustí poutka, kdy je cestující odepnutý a vstává a kdy vstane instruktor (s po dosednutí) */
export const TANDEM_DOWN = { hold: 0.9, unhook: 3, stand: 3.3 } as const;
/** o kolik klesnou boky a ramena, když si sedne na zem (m) */
export const seatDrop = (d: AvatarDims): number => d.hipY - 0.06 * d.height;
/** o kolik sedí dál za cestujícím než v závěsu (m), rozevření nohou kolem cestujícího (rad); jak dlouho mu trvá dostat ruce z hrdla vaku k jeho bokům (s) */
export const BACK = 0.06, APART = 0.62;
const REACH = 0.4;
/** než vyrazí, narovná se (s) */
const RISE = 0.45;
/** ruce na bočních spojkách u boků cestujícího sedícího před ním (soustava instruktora) */
export const HOOKS: { readonly at: Vec3; readonly turn: readonly [GripTurn, GripTurn] } = { at: [0.23, 0.27, 0.2], turn: [{ fingers: [-0.25, -0.15, 0.95], palm: [-0.95, -0.1, -0.25], curl: 0.45 }, { fingers: [0.25, -0.15, 0.95], palm: [0.95, -0.1, -0.25], curl: 0.45 }] };
const mix = (a: Readonly<Vec3>, b: Readonly<Vec3>, w: number): Vec3 => [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];

export class TandemLanding {
  private t = 0;
  private heading: number;
  private speed = 0;
  /** odpracovaný čas balení; mezi zavřením a zvednutím vaku přesune ruce, přilbu nemá */
  private packed = 0;
  private shift = 0;
  private at: 'walk' | 'work' | 'done' = 'walk';
  private last: Pick<PackPose, 'left' | 'right'> | null = null;
  private readonly from: { x: number; y: number; z: number };

  constructor(private readonly avatar: Avatar, private readonly outfit: SkydiveOutfit, private readonly equipment: ParachuteMesh, private readonly ground: (x: number, z: number) => number) {
    const { x, y, z } = avatar.root.position;
    this.from = { x, y, z };
    this.heading = avatar.root.rotation.y;
    avatar.setToggles([0.9, 0.9]);
    avatar.animate(1, 0, 'canopy', undefined, legsUp(PILOT, 1));
    this.pose(0);
  }

  /** drží ještě poutka řidiček */
  get holding(): boolean { return this.t < TANDEM_DOWN.hold; }
  get unhooked(): boolean { return this.t >= TANDEM_DOWN.unhook; }
  get position(): THREE.Vector3 { return this.avatar.root.position; }
  /** vak má na zádech a vrchlík už neleží */
  get finished(): boolean { return this.at === 'done'; }

  update(dt: number): void {
    this.t += dt;
    const p = this.position;
    if (this.t < TANDEM_DOWN.stand) {
      const w = smooth(this.t / SIT), back = BACK * w, y = this.ground(p.x, p.z);
      p.set(this.from.x - Math.sin(this.heading) * back, this.from.y + (y - this.from.y) * w, this.from.z - Math.cos(this.heading) * back);
    } else if (this.at === 'walk') this.walk(dt);
    else if (this.at === 'work') this.work(dt);
    this.pose(dt);
  }

  private walk(dt: number): void {
    this.outfit.remove(this.avatar); // prázdný obal i postroj odloží, vrchlík nese ve vaku
    const before = this.speed;
    this.speed = 0;
    if (this.t < TANDEM_DOWN.stand + RISE) return;
    const spot = this.equipment.packSpot(), p = this.position;
    if (!spot) return;
    const dx = spot.x - p.x, dz = spot.z - p.z, dist = Math.hypot(dx, dz), near = dist < 0.05, turn = angleDiff(this.heading, near ? spot.yaw : Math.atan2(dx, dz));
    this.heading += Math.sign(turn) * Math.min(Math.abs(turn), dt * 3.2);
    if (near) { if (Math.abs(turn) < 0.05) this.at = 'work'; return; }
    if (Math.abs(turn) > 0.6) return;
    this.speed = Math.min(1.2, 0.25 + dist * 1.6, before + dt * 2.5);
    const step = Math.min(dist, this.speed * dt);
    p.x += dx / dist * step; p.z += dz / dist * step; p.y = this.ground(p.x, p.z);
  }

  private work(dt: number): void {
    if (this.packed >= PACK_TIMES.closed && this.packed < PACK_TIMES.lift) {
      this.shift += dt;
      if (this.shift >= REACH) this.packed = PACK_TIMES.lift;
    } else this.packed = this.packed < PACK_TIMES.closed ? Math.min(PACK_TIMES.closed, this.packed + dt) : this.packed + dt;
    if (this.packed >= PACK_TIMES.done) {
      this.at = 'done';
      this.avatar.setWork(null);
      this.equipment.hide();
      this.outfit.wear(this.avatar, 'bag', true, false);
    }
  }

  private pose(dt: number): void {
    const a = this.avatar, d = a.dims;
    a.root.rotation.set(0, this.heading, 0);
    if (this.t < TANDEM_DOWN.stand) {
      // poutka zůstávají na místě, i když si sedá kousek dozadu
      const pull = 0.9, down = smooth(this.t / SIT), low = seatDrop(d) * down, hip = (side: 0 | 1): Vec3 => { const [x, y, z] = canopyToggle(d, side, pull); return [x, y - low, z + BACK * down]; };
      if (this.holding) {
        a.setWork({ leftHand: hip(0), rightHand: hip(1), turn: [toggleTurn(0, pull), toggleTurn(1, pull)], apart: APART });
        this.equipment.toggles(a, [pull, pull]);
      } else {
        // od poutek dlaně přesune na spojky u boků cestujícího a prsty na nich chvíli pracují
        const u = this.t - TANDEM_DOWN.hold, w = smooth(u / 0.5), h = mix(hip(0), HOOKS.at, w), busy = 0.012 * w * Math.sin(u * 9);
        a.setWork({ leftHand: [h[0], h[1] + busy, h[2]], rightHand: [-h[0], h[1] - busy, h[2]], turn: HOOKS.turn, apart: APART });
      }
      a.animate(dt, 0, 'sitSupport');
      return;
    }
    if (this.at !== 'work') { a.setWork(null); a.animate(dt, this.speed, 'ground'); return; }
    const lifting = this.packed >= PACK_TIMES.closed, next = packPose(lifting ? Math.max(this.packed, PACK_TIMES.lift) : this.packed), w = lifting ? smooth(this.shift / REACH) : 1;
    if (!lifting) this.last = next;
    const left = this.last && w < 1 ? mix(this.last.left, next.left, w) : next.left, right = this.last && w < 1 ? mix(this.last.right, next.right, w) : next.right;
    a.setWork({ leftHand: left, rightHand: right, knees: 1, turn: next.turn });
    a.animate(dt, 0, next.work ?? 'ground');
    const p = this.position, c = Math.cos(this.heading), n = Math.sin(this.heading), at = next.sack && { x: p.x + next.sack[0] * c + next.sack[2] * n, y: p.y + next.sack[1], z: p.z - next.sack[0] * n + next.sack[2] * c };
    if (at && next.sack![1] === 0) at.y = this.ground(at.x, at.z);
    if (this.packed >= PACK_TIMES.slung) this.outfit.wear(a, this.packed < PACK_TIMES.worn ? 'straps' : 'bag', true, false);
    this.equipment.pack(next.packed, at, this.heading, next.inside, next.snug ? this.outfit.worn(a) : null, next.snug);
  }

  dispose(): void { this.outfit.remove(this.avatar); this.avatar.dispose(); }
}
