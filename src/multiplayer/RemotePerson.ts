// Druhý člověk ve společné procházce (#1226): postava, vozidlo a jmenovka. Kreslí se zvlášť, nemá kolize a nejde s ním
// nic dělat; simulace města o něm neví, takže neovlivní chodce, provoz ani uložení.
import * as THREE from 'three';
import { Avatar } from '../player/Avatar';
import { avatarOpts } from '../player/Player';
import { sanitizeLook } from '../player/playerLook';
import type { AvatarState, RideRig } from '../player/avatarPose';
import { ultraCars } from '../vehicles/carUltra';
import { driverDrop } from '../vehicles/cockpit';
import { driverRig } from '../vehicles/driverRig';
import { Vehicle } from '../vehicles/Vehicles';
import { ROWBOAT_FREEBOARD } from '../vehicles/paddleCraftLogic';
import { centreOfGravityHeightM } from '../vehicles/roadPhysics';
import { groupLook } from './groupLook';
import { BODIES, FLAG, POSES, VEHICLES } from './localState';
import { RemoteTrack, type RemotePose } from './smoothing';

/** nejkratší doba mezi dvěma sestaveními vozidla nebo přestrojeními (ms): cizí klient by jinak změnami zaměstnal celý snímek */
const REBUILD_MS = 500;
const lookOpts = (look: unknown, id: number) => avatarOpts(groupLook(sanitizeLook(look), id));

const EMERGENCY = new Set<string>(['police', 'ambulance', 'responseVan', 'fire']);

/** vozidlo podle čísel z protokolu; neznámé číslo (novější klient) = obyčejné auto */
export function remoteVehicle(p: Pick<RemotePose, 'vehicle' | 'body' | 'paint' | 'flags'>): Vehicle {
  const kind = VEHICLES[p.vehicle] || 'car', body = BODIES[p.body] || undefined;
  const color = `#${p.paint.toString(16).padStart(6, '0')}`;
  // vozy IZS jinak kreslí dávka provozu; stejná karoserie jako osobní vůz má vlastní plný model
  const v = new Vehicle(EMERGENCY.has(kind) ? 'car' : kind, 0, 0, 0, color, false, body, undefined, !!(p.flags & FLAG.raft));
  v.setDetailed(true);
  return v;
}

function nameTag(): { sprite: THREE.Sprite; write(name: string): void; dispose(): void } {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 96;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, fog: false, toneMapped: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(1.6, 0.3, 1);
  return {
    sprite,
    write(name) {
      // kreslení v paměti procesoru: při zkoušce se jmenovka jednou z plátna na grafické kartě nahrála poškozená
      const g = canvas.getContext('2d', { willReadFrequently: true })!;
      g.clearRect(0, 0, 512, 96);
      g.font = '600 52px Signika, system-ui, sans-serif';
      const w = Math.min(500, g.measureText(name).width + 48);
      g.fillStyle = 'rgba(20, 24, 30, .82)';
      g.beginPath(); g.roundRect(256 - w / 2, 8, w, 80, 24); g.fill();
      g.fillStyle = '#f7f4ee';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(name, 256, 50, 470);
      texture.needsUpdate = true;
    },
    dispose() { texture.dispose(); material.dispose(); },
  };
}

export class RemotePerson {
  readonly root = new THREE.Group();
  readonly track = new RemoteTrack();
  readonly avatar: Avatar;
  private readonly tag = nameTag();
  private vehicle: Vehicle | null = null;
  private vehicleKey = '';
  private builtAt = -Infinity;
  /** vzhled, do kterého se člověk teprve přestrojí; platí poslední */
  private nextLook: { look: unknown } | null = null;
  private dressedAt = -Infinity;
  /** poslední zobrazená poloha; null = není venku nebo ještě nic neposlal */
  pose: RemotePose | null = null;

  constructor(readonly id: number, look: unknown, name: string) {
    this.root.name = `spolu:${id}`;
    this.avatar = new Avatar(lookOpts(look, id));
    this.root.add(this.avatar.root, this.tag.sprite);
    this.root.visible = false;
    this.tag.write(name);
  }

  rename(name: string): void { this.tag.write(name); }
  /** nové oblečení se projeví v některém z dalších snímků, ve kterých je člověk vidět */
  redress(look: unknown): void { this.nextLook = { look }; }

  /** `now` = místní hodiny (ms), `dt` = délka snímku (s), `visible` = pozorovatel je venku */
  update(now: number, dt: number, visible: boolean): void {
    const p = this.track.sample(now);
    this.pose = p && POSES[p.pose] ? p : null;
    this.root.visible = visible && !!this.pose;
    // koho není vidět, ten se přestrojí, až se objeví
    if (this.nextLook && this.root.visible && now - this.dressedAt >= REBUILD_MS) {
      this.avatar.setLook(lookOpts(this.nextLook.look, this.id));
      this.nextLook = null;
      this.dressedAt = now;
    }
    if (!this.pose) { this.setVehicle(null, now); return; }
    this.setVehicle(this.pose, now);
    if (this.vehicle) this.ride(this.vehicle, this.pose, dt);
    else {
      this.avatar.root.visible = true; // v člunu a letadle byl jezdec skrytý
      this.avatar.root.position.set(p!.x, p!.y, p!.z);
      this.avatar.root.rotation.set(0, p!.heading, 0);
      this.avatar.animate(dt, Math.abs(p!.speed), (POSES[p!.pose] || 'ground') as AvatarState);
    }
    const head = this.vehicle ? Math.max(2.1, (this.vehicle.carSpec?.height ?? 1.9) + 0.45) : 2.15;
    this.tag.sprite.position.set(p!.x, p!.y + head, p!.z);
  }

  private setVehicle(p: RemotePose | null, now: number): void {
    const key = p?.vehicle ? `${p.vehicle}|${p.body}|${p.paint}|${p.flags & FLAG.raft}` : '';
    if (key === this.vehicleKey || (key && now - this.builtAt < REBUILD_MS)) return;
    if (key) this.builtAt = now;
    this.vehicleKey = key;
    this.vehicle?.model.root.removeFromParent();
    this.vehicle?.dispose();
    this.vehicle = key ? remoteVehicle(p!) : null;
    if (this.vehicle) this.root.add(this.vehicle.model.root);
  }

  /** stejné usazení vozu a jezdce jako u vlastního vozidla (`Vehicles.place` a `drive`), jen bez fyziky */
  private ride(v: Vehicle, p: RemotePose, dt: number): void {
    const root = v.model.root, spec = v.carSpec, s = v.spec;
    root.position.set(p.x, p.y + (v.kind === 'rowboat' ? ROWBOAT_FREEBOARD : 0), p.z);
    root.rotation.set(p.pitch, p.heading, p.roll, 'YXZ');
    if (spec) {
      // karoserie se naklání kolem těžiště
      const pivot = centreOfGravityHeightM(spec);
      root.position.y += pivot;
      root.position.sub(new THREE.Vector3(0, pivot, 0).applyQuaternion(root.quaternion));
    }
    for (const w of v.model.wheels) w.rotation.x += (p.speed * dt) / (w.userData.radius ?? v.model.wheelRadius ?? 0.34);
    if (spec && v.model.wheels.length >= 2) v.model.wheels[0].rotation.y = v.model.wheels[1].rotation.y = p.steer;
    if (v.model.prop) v.model.prop.rotation.z += dt * 30;
    v.model.updateLamps?.(!!(p.flags & FLAG.night), !!(p.flags & FLAG.braking),
      p.flags & FLAG.left ? 1 : p.flags & FLAG.right ? -1 : 0, p.speed < -0.05, !!(p.flags & FLAG.hazards));

    // v motorovém člunu a letadle není jezdec vidět ani u vlastního vozidla
    const rider = this.avatar.root;
    rider.visible = !!spec || !!s.rider;
    if (!rider.visible) return;
    const cockpit = spec?.cockpit;
    const seatY = s.seatY - (spec ? driverDrop(spec, this.avatar.height) : 0);
    const state: AvatarState = v.kind === 'paddleboard' ? p.flags & FLAG.kneeling ? 'paddleboardKneel' : 'paddleboard' : s.rider ?? 'sit';
    if (v.paddling) rider.position.fromArray(v.paddling.place);
    else rider.position.set(cockpit?.driverX ?? s.seatX ?? 0, seatY, s.seatZ ?? 0);
    if (spec) {
      rider.quaternion.copy(root.quaternion);
      rider.position.applyQuaternion(rider.quaternion).add(root.position);
    } else {
      rider.rotation.set(0, v.kind === 'rowboat' ? p.heading + Math.PI : p.heading, p.roll, 'YXZ');
      rider.position.applyEuler(rider.rotation);
      rider.position.x += p.x; rider.position.y += p.y; rider.position.z += p.z;
    }
    const rig: RideRig | undefined = spec ? driverRig(spec, seatY, p.steer, !!ultraCars()?.has(spec.body)) : v.paddling ? { crank: null, crankR: 0, grip: null, paddle: v.paddling.rig() } : undefined;
    this.avatar.animate(dt, Math.abs(p.speed), state, rig);
  }

  dispose(): void {
    this.setVehicle(null, 0);
    this.avatar.dispose();
    this.tag.dispose();
    this.root.removeFromParent();
  }
}
