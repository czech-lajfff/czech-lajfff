import { newYearZone } from '../attractions/newYearZone';
import { BoxGeometry, Color, Mesh, MeshStandardMaterial, type Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameCtx } from '../core/ctx';
import type { Waypoint } from '../activities/Activities';
import type { Ped, Pedestrians } from './Pedestrians';
import { PART, STATE } from '../people/rig';
import { toLocal } from '../geo/proj';
import { t, type TKey } from '../i18n';
import { distance2D } from '../core/util';
import { escortStatus, followStep, guideAvailable, lightClothes, recipient } from './favourLogic';

// Chodník před služebnou Bartolomějská 14, ulice Na Perštýně.
const [x, z] = toLocal(50.083292, 14.418017);
const police = { x, z };

import { applyLampLight } from '../world/lampLight';

function walletModel() {
  // Kožené desky, světlý okraj karet a pásek v jediné geometrii.
  const part = (w: number, h: number, d: number, x: number, y: number, color: number) => {
    const g = new BoxGeometry(w, h, d).translate(x, y, 0);
    const c = new Color(color), attr = g.attributes.normal.clone();
    for (let i = 0; i < attr.count; i++) attr.setXYZ(i, c.r, c.g, c.b);
    g.setAttribute('color', attr);
    return g;
  };
  const mat = new MeshStandardMaterial({vertexColors:true});
  applyLampLight(mat, 'object');
  return new Mesh(mergeGeometries([part(.17,.032,.105,0,.022,0x85472d),
    part(.16,.008,.102,.008,.023,0xd7c8a9), part(.038,.013,.11,.04,.039,0x542a20)]),
    mat);
}

type Job = { kind: 'guide' | 'ground' | 'carrying'; ped: Ped };

export class Favours {
  private job?: Job;
  private used = new WeakSet<Ped>();
  private prop?: ReturnType<typeof walletModel>;
  private marker?: Waypoint;
  private previous: Waypoint | null = null;
  private scanIn = 35 + Math.random()*45;
  private trusted = false;

  constructor(private g: GameCtx, private peds: Pedestrians, private maps: { waypoint: Waypoint | null },
    private orloj: Vector3) {}

  canGuide(p: Ped) {
    return !this.job && !p.group && !this.maps.waypoint?.ownMission && !this.used.has(p) && guideAvailable(p.seed, distance2D(p, this.orloj));
  }

  greet(p: Ped): boolean {
    if (this.job?.kind === 'carrying') {
      this.g.hud.notify(t('favour.wrong'), 'info'); p.talkLeft = 3; return true;
    }
    if (!this.canGuide(p)) {
      if (this.trusted && p.seed % 5 === 3) {
        this.g.hud.notify(t('favour.trust'), 'good'); p.talkLeft = 4; return true;
      }
      return false;
    }
    this.job = {kind:'guide', ped:p};
    this.used.add(p);
    p.favourStep = dt => this.follow(p, dt);
    this.mark(this.orloj, 'favour.orloj');
    this.g.hud.notify(t('favour.walk'), 'info');
    return true;
  }

  private follow(p: Ped, dt: number) {
    const pp = this.g.player.pos, gap = distance2D(p, pp), step = followStep(gap, p.speed, dt);
    p.vx = p.vz = 0; p.state = STATE.STAND;
    if (!step || !this.g.canTravel) return;
    const nx = (pp.x-p.x)/gap, nz = (pp.z-p.z)/gap;
    const next = this.g.collision.resolve(p.x+nx*step, p.z+nz*step, .26, p.y);
    const ground = this.g.collision.groundAt(next.x, next.z, p.y);
    if (ground.water || Math.abs(ground.y-p.y) > .6) return;
    p.vx = (next.x-p.x)/dt; p.vz = (next.z-p.z)/dt;
    p.h = Math.atan2(nx,nz); p.x = next.x; p.z = next.z; p.y = this.g.collision.feetAt(next.x, next.z, p.y); p.state = STATE.WALK;
  }

  private mark(place: {x:number; z:number}, label: TKey) {
    this.previous = this.maps.waypoint;
    this.maps.waypoint = this.marker = {x:place.x, z:place.z, get label() { return t(label); }, keep:true};
  }

  private finish(message?: TKey) {
    const job = this.job;
    if (job?.ped.favourStep) this.peds.releaseFavour(job.ped, job.kind === 'guide');
    if (this.marker && this.maps.waypoint === this.marker) this.maps.waypoint = this.previous;
    if (this.prop) this.prop.visible = false;
    this.job = this.marker = undefined;
    this.previous = null;
    this.scanIn = 60 + Math.random()*90;
    if (message) this.g.hud.notify(t(message), 'info');
  }

  update(dt: number, camera: boolean, deferInvitation = false) {
    const g = this.g, pp = g.player.pos, job = this.job;
    if (job?.kind === 'ground' && newYearZone(g.time, this.prop!.position)) { this.finish(); return; }
    if (!job) {
      if (!g.canTravel || camera || g.input.uiOpen || (this.scanIn -= dt) > 0 || deferInvitation) return;
      this.scanIn = 8;
      if (this.maps.waypoint?.ownMission) return;
      const owner = this.peds.list.find(p => !p.xing && !p.talkLeft && !p.favourStep && !p.group && distance2D(p,pp) < 14 && distance2D(p,pp) > 4);
      if (!owner || newYearZone(g.time, owner)) return;
      if (!this.prop) { this.prop = walletModel(); g.scene.add(this.prop); }
      this.prop.position.set(owner.x, owner.y+.012, owner.z); this.prop.visible = true;
      this.job = {kind:'ground', ped:owner};
      g.hud.notify(t('favour.dropped'), 'info');
      return;
    }
    const p = job.ped, near = this.peds.list.includes(p);
    if (job.kind === 'guide') {
      const status = escortStatus(distance2D(pp,p), distance2D(p,this.orloj), distance2D(pp,this.orloj));
      if (!near || !g.canTravel || status === 'lost') this.finish('favour.lost');
      else if (status === 'arrived') this.finish('favour.thanks');
      return;
    }
    if (job.kind === 'ground' && (!near || !g.outdoors || distance2D(p,this.prop!.position)>45 || distance2D(pp,this.prop!.position)>55)) {
      this.finish(); return;
    }
    if (!g.canTravel || camera || g.input.uiOpen) return;
    if (job.kind === 'ground') {
      const at = this.prop!.position, d = pp.distanceTo(at);
      if (d < 3 && !p.xing && !p.talkLeft && !this.maps.waypoint?.ownMission) g.offerInteraction({ key:'KeyE', dist:d, label:t('favour.pick'), action:() => {
        job.kind = 'carrying'; this.prop!.visible = false;
        p.favourStep = () => { p.vx = p.vz = 0; p.state = STATE.WAIT; };
        this.mark(police, 'favour.station');
        g.hud.notify(t(lightClothes(p.look.palette[PART.TOP]) ? 'favour.light' : 'favour.dark'), 'info', 8500);
      }});
      return;
    }
    const d = near ? Math.hypot(pp.x-p.x, pp.y-p.y, pp.z-p.z) : Infinity;
    const stationDistance = distance2D(pp, police);
    const who = recipient(d, d < 3 && g.collision.rayDistance(pp.x,pp.z,p.x,p.z,p.y+1)+.05 >= distance2D(pp,p),
      stationDistance, stationDistance < 12 ? pp.y-g.terrain.heightAt(pp.x,pp.z) : Infinity);
    const atStation = who === 'police';
    if (who)
      g.offerInteraction({ key:'KeyE', dist:atStation ? 0 : d, label:t(atStation ? 'favour.handIn' : 'favour.return'), action:() => {
        this.trusted = true; this.finish(atStation ? 'favour.filed' : 'favour.returned');
      }});
  }
}
