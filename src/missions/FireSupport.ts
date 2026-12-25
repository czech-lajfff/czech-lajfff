import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { trajectory } from '../effects/hose';
import { HoseLine, nozzleGrip, nozzleMouth, truckOutlet } from '../effects/hoseLine';
import { plume, water } from '../effects/particles';
import { t } from '../i18n';
import { ARCHETYPES } from '../people/archetypes';
import { Avatar } from '../player/Avatar';
import type { Vehicle } from '../vehicles/Vehicles';
import type { FacadeFirePlan } from '../world/facade';
import { distance2D } from '../core/util';

const ENTRY_SECONDS = 3;
const ESCORT_SPEED = 1.65;
const RESIDENT_LOOKS = [
  { id: 'man-broad/jacket', shirt: '#886545', along: -2.2 },
  { id: 'woman-bob/jacket', shirt: '#537487', along: -1.05 },
  { id: 'senior-woman/coat', shirt: '#835368', along: 0.1 },
];
type Site = { x: number; z: number };

export class FireSupport {
  readonly root = new THREE.Group();
  readonly entry: Site;
  readonly meeting: Site;
  private readonly crewPosition: Site;
  private readonly residents: Avatar[] = [];
  private readonly colleague = new Avatar({ skin: '#bd8f6e' });
  private readonly jet = water();
  private readonly smoke = plume();
  private readonly supply = new HoseLine('C');
  private readonly hoseFrom = new THREE.Vector3();
  private readonly hand = new THREE.Vector3();
  private readonly markerGeometry = new THREE.RingGeometry(0.57, 0.66, 24).rotateX(-Math.PI / 2);
  private readonly markerMaterial = new THREE.MeshBasicMaterial({ color: '#f5bc63', transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
  private readonly marker = new THREE.Mesh(this.markerGeometry, this.markerMaterial);
  private evacuee: Avatar | null = null;
  private readonly trail: Site[] = [];
  private searchTime: number | null = null;
  private delivered = 0;

  get evacuated(): number { return this.delivered; }
  get complete(): boolean { return this.delivered === 1; }

  constructor(private ctx: GameCtx, plan: FacadeFirePlan, private exposure: THREE.Vector3 | null,
    private beginSearch: () => void) {
    const door = plan.entry ?? plan.anchor;
    this.entry = { x: door.x + plan.normal.x * 0.85, z: door.z + plan.normal.z * 0.85 };
    this.meeting = this.outside(this.entry, plan, 1.15, 11);
    // Kolega stojí tam, odkud na ohrožené místo dostříkne; roh sousedního domu nebo podloubí by proud zastavily.
    const posts = [-2.8, -1.4, -4.2, 2.8, 4.2].map(along => this.outside(plan.approach, plan, 0, along));
    this.crewPosition = posts.find(p => !exposure || this.clearShot(p, exposure)) ?? posts[0];
    this.root.name = 'house-fire-support';
    this.root.add(this.colleague.root, this.jet.mesh, this.smoke.mesh, this.marker);
    this.place(this.colleague, this.crewPosition, this.exposure ?? plan.anchor);
    this.colleague.setDuty('firefighter-ba');
    for (const look of RESIDENT_LOOKS) {
      const resident = new Avatar({ arch: ARCHETYPES.findIndex(a => a.id === look.id), shirt: look.shirt, pants: '#303947' });
      const position = this.outside(this.meeting, plan, -0.78, look.along);
      this.place(resident, position, this.entry);
      this.residents.push(resident);
      this.root.add(resident.root);
    }
    this.root.add(this.supply.mesh);
    this.smoke.mesh.geometry.instanceCount = 28;
    this.smoke.u.power.value = 0.13;
    this.smoke.u.radius.value = 0.33;
    this.smoke.mesh.scale.setScalar(0.22);
    this.smoke.mesh.position.set(this.entry.x, this.ground(this.entry) + 0.6, this.entry.z);
    ctx.scene.add(this.root);
  }

  private ground(p: Site): number { return this.ctx.collision.streetAt(p.x, p.z).y; }

  private outside(base: Site, plan: FacadeFirePlan, outward: number, along: number): Site {
    const intended = {
      x: base.x + plan.normal.x * outward + plan.tangent.x * along,
      z: base.z + plan.normal.z * outward + plan.tangent.z * along,
    };
    const ground = this.ground(intended);
    const resolved = this.ctx.collision.resolve(intended.x, intended.z, 0.38, ground, 1.8);
    return { x: resolved.x, z: resolved.z };
  }

  private clearShot(from: Site, to: THREE.Vector3): boolean {
    const clear = this.ctx.collision.cameraClearFraction({ x: from.x, y: this.ground(from) + 1.3, z: from.z }, to);
    return (1 - clear) * distance2D(from, to) < 1;
  }

  private place(avatar: Avatar, p: Site, toward: Site): void {
    avatar.root.position.set(p.x, this.ground(p), p.z);
    avatar.root.rotation.y = Math.atan2(toward.x - p.x, toward.z - p.z);
  }

  update(dt: number, arrived: boolean, truck: Vehicle, flowing: boolean, waterAvailable: number): number {
    this.root.visible = arrived;
    if (!arrived) return 0;
    this.updateEscort(dt, truck);
    const marker = this.evacuee ? this.meeting : this.entry;
    this.marker.position.set(marker.x, this.ground(marker) + 0.09, marker.z);
    this.marker.visible = !this.complete;
    this.smoke.mesh.visible = this.searchTime !== null;
    this.smoke.u.time.value += dt;
    for (const resident of this.residents) resident.animate(dt, 0);
    const aim = this.exposure;
    const spray = !!aim && !flowing && waterAvailable > 0 && distance2D(this.crewPosition, truck.pos) <= 25;
    this.jet.mesh.visible = spray;
    this.supply.mesh.visible = distance2D(this.crewPosition, truck.pos) <= 25;
    const working = !!aim && this.supply.mesh.visible, at = this.colleague.root.position;
    // Se zavřenou proudnicí ji drží skloněnou k zemi, jinak by mířil na dům a voda by z ní netekla.
    const pitch = !spray ? -0.4 : Math.atan2(aim.y - at.y - 1.1, Math.hypot(aim.x - at.x, aim.z - at.z));
    if (working) this.colleague.setWork({ pitch, ...nozzleGrip(pitch) });
    this.colleague.animate(dt, 0, working ? 'hose' : 'ground');
    if (!aim || !working) return 0;
    const yaw = this.colleague.root.rotation.y, from = nozzleMouth(this.colleague.palmPoint(0, this.hand), yaw, pitch, this.hand);
    const a = this.hoseFrom, via = truckOutlet(truck, at, a);
    this.supply.hold(a, from, (x, z) => this.ground({ x, z }), yaw, pitch, via);
    if (!spray) return 0;
    const shot = trajectory(from, aim, (x, z) => this.ground({ x, z }), true);
    const u = this.jet.u;
    u.origin.value.copy(from);
    u.velocity.value.copy(shot.velocity);
    u.flight.value = shot.flight;
    u.spotNormal.value.set(from.x - aim.x, 0, from.z - aim.z);
    u.time.value += dt;
    u.stream.value = 1;
    return dt;
  }

  private updateEscort(dt: number, truck: Vehicle): void {
    const player = this.ctx.player;
    const ready = this.ctx.outdoors && player.mode === 'foot' && !this.ctx.input.uiOpen;
    if (this.searchTime !== null) {
      if (!ready || distance2D(player.pos, this.entry) > 2.4) {
        this.searchTime = null;
        return;
      }
      this.searchTime -= dt;
      if (this.searchTime > 0) return;
      this.searchTime = null;
      this.evacuee = new Avatar({ shirt: '#8b6557', pants: '#36404d' });
      this.place(this.evacuee, this.entry, this.meeting);
      this.root.add(this.evacuee.root);
      this.ctx.hud.notify(t('fire.escort'), 'info');
      return;
    }
    if (this.complete) return;
    if (!this.evacuee) {
      if (ready && distance2D(player.pos, this.entry) < 1.7) this.ctx.offerInteraction({
        key: 'KeyE', dist: 0, priority: true, label: t('fire.searchEntry'),
        action: () => {
          this.beginSearch();
          player.avatar.setDuty('firefighter-ba');
          this.searchTime = ENTRY_SECONDS;
          this.ctx.hud.notify(t('fire.searching'), 'info');
        },
      });
      return;
    }
    const p = this.evacuee.root.position;
    const atMeeting = distance2D(player.pos, this.meeting) < 3;
    if (ready && atMeeting && distance2D(p, this.meeting) < 1.35) {
      this.delivered = 1;
      this.ctx.hud.notify(t('fire.evacuated'), 'good');
      return;
    }
    const follow = ready && distance2D(p, player.pos) < 16;
    if (follow && distance2D(p, player.pos) < 1.05) this.trail.length = 0;
    const last = this.trail.at(-1);
    if (follow && this.trail.length < 24 && (!last || distance2D(last, player.pos) > 0.65)) {
      this.trail.push({ x: player.pos.x, z: player.pos.z });
    }
    while (this.trail.length && distance2D(p, this.trail[0]) < 0.45) this.trail.shift();
    const target = this.trail[0] ?? (atMeeting ? this.meeting : player.pos);
    const gap = distance2D(p, target);
    const step = follow && (atMeeting || distance2D(p, player.pos) > 1.3)
      ? Math.min(ESCORT_SPEED * dt, gap) : 0;
    if (step > 0) {
      const x = p.x + (target.x - p.x) * step / gap, z = p.z + (target.z - p.z) * step / gap;
      const next = this.ctx.collision.resolve(x, z, 0.28, p.y, 1.72);
      if (this.truckBlocks(next, truck)) {
        this.evacuee.animate(dt, 0);
        return;
      }
      const speed = dt > 0 ? distance2D(p, next) / dt : 0;
      this.place(this.evacuee, next, target);
      this.evacuee.animate(dt, speed);
    } else this.evacuee.animate(dt, 0);
  }

  private truckBlocks(p: Site, truck: Vehicle): boolean {
    const spec = truck.carSpec;
    if (!spec) return false;
    const fx = Math.sin(truck.heading), fz = Math.cos(truck.heading);
    const dx = p.x - truck.pos.x, dz = p.z - truck.pos.z;
    const along = THREE.MathUtils.clamp(dx * fx + dz * fz, -spec.capsuleHalf, spec.capsuleHalf);
    return Math.hypot(dx - along * fx, dz - along * fz) < spec.capsuleRadius + 0.28;
  }

  stop(): void {
    this.jet.mesh.visible = false;
    this.supply.mesh.visible = false;
    this.smoke.mesh.visible = false;
    this.marker.visible = false;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const avatar of [this.colleague, ...this.residents, this.evacuee]) avatar?.dispose();
    this.markerGeometry.dispose();
    this.markerMaterial.dispose();
    this.supply.dispose();
    for (const mesh of [this.jet.mesh, this.smoke.mesh]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
