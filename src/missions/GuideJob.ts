import type { Waypoint } from '../activities/Activities';
import type { Jobs } from '../save/jobs';
import type { GameCtx } from '../core/ctx';
import { fmtDist, fmtMoney, t } from '../i18n';
import { angleDiff, distance2D } from '../core/util';
import { arcSpots, GuidedGroup, pairGlance, partnerOf, sightPoint, type GroupSpace } from '../city/guidedGroup';
import { PeopleGroup } from '../people/PlacePeople';
import type { DressWeather } from '../people/generator';
import type { PhoneApp } from '../ui/Phone';
import { CulturalWalk } from './CulturalWalk';
import { entranceWaypoint } from './entranceAccess';
import { MissionRunner, type Mission, type Point } from './MissionRunner';
import {
  GROUP_SIZE, GUIDE_BASE, GUIDE_STOPS, guideFacing, MEET_RADIUS, STOP_SECONDS, TOUR_LIMIT, inStop,
  offerTour, paceSample, pruneTrail, recordTrail, resumeTour, showsStop, touristSeeds, type GuideSave,
} from './guideLogic';

export class GuideJob {
  readonly app: PhoneApp;
  readonly group: PeopleGroup;
  mission: Mission = offerTour();
  private stats = { completed: 0, best: 0 };
  private waiting = false;
  private trail: Point[] = [];
  private readonly space: GroupSpace;
  private readonly walk: GuidedGroup;
  private last: Point = GUIDE_STOPS[0];
  private meeting: Waypoint | null = null;
  private readonly culturalWalk: CulturalWalk;

  constructor(private ctx: GameCtx, people: PeopleGroup['people'], private dress: () => DressWeather, private deps: {
    getWaypoint: () => Waypoint | null;
    setWaypoint: (w: Waypoint | null) => void;
    setMissionPoint: (w: Waypoint | null) => void;
    busy: () => boolean;
    sharedGeometry: boolean;
    closePhone: () => void;
    save: () => void;
    onCompleted?: () => void;
  }) {
    this.group = new PeopleGroup(people, dress, (x, z) => ctx.collision.feetAt(x, z));
    this.space = this.groupSpace();
    this.walk = new GuidedGroup(this.space);
    this.culturalWalk = new CulturalWalk(ctx, deps);
    this.app = {
      id: 'guide', icon: '🚶', get label() { return t('guide.title'); },
      open: () => this.page(),
      act: a => {
        if (a === 'guide-kampa-go') {
          if (!this.active && this.onFoot() && !this.deps.getWaypoint()?.ownMission) {
            this.culturalWalk.guide();
            this.deps.closePhone();
          } else this.ctx.hud.notify(t('guide.kampa.unavailable'));
          return this.page();
        }
        if (a === 'guide-kampa-pause') {
          this.culturalWalk.pause();
          return this.page();
        }
        if (a === 'guide-meet' && !this.active && !this.deps.busy() && !this.deps.getWaypoint()?.ownMission) {
          const { x, z } = GUIDE_STOPS[0];
          this.meeting = { x, z, get label() { return t('guide.meet'); } };
          this.deps.setWaypoint(this.meeting);
          this.deps.closePhone();
        } else if (a === 'guide-cancel' && this.active) this.end(MissionRunner.cancel(this.mission), 'guide.cancelled');
        else if (a !== 'guide-meet' && a !== 'guide-cancel') return;
        return this.page();
      },
    };
  }

  get active(): boolean { return this.mission.state === 'active'; }

  private page(): [string, string] {
    const action = this.active ? 'guide-cancel' : 'guide-meet';
    return [t('guide.title'), `<p>${t('guide.offer', { pay: fmtMoney(GUIDE_BASE) })}</p>
      <ol>${GUIDE_STOPS.map(s => `<li>${s.name}</li>`).join('')}</ol>
      <p>${t('guide.stats', this.stats)}</p>
      ${this.active ? `<p>${this.panel()}</p>` : ''}<button data-a="${action}">${t(this.active ? 'guide.cancel' : 'guide.meet')}</button>
      ${this.culturalWalk.page()}`];
  }

  private onFoot(): boolean {
    const p = this.ctx.player;
    return this.ctx.canTravel && !p.swimming && !p.skating && !this.deps.busy();
  }

  private start(): void {
    const pos = this.ctx.player.pos, meet = GUIDE_STOPS[0];
    if (this.active || !this.onFoot() || distance2D(pos, meet) > MEET_RADIUS || this.deps.getWaypoint()?.ownMission) return;
    this.mission = MissionRunner.accept(offerTour(), { kind: 'foot' });
    this.waiting = false;
    this.last = { x: pos.x, z: pos.z };
    this.trail = [{ ...this.last }];
    // čekají na srazu v půlkruhu čelem k průvodci
    const spots = arcSpots(pos, meet.x - pos.x, meet.z - pos.z, GROUP_SIZE, this.space);
    this.spawnGroup(spots.map((p, i) => p ?? this.ctx.collision.freeSpot(pos.x + 1 + i * 0.7, pos.z, 0.3, 6) ?? this.last), []);
    this.markStop();
  }

  /** Kam skupina smí: mimo zdi, sloupky, vodu, ostatní chodce a vozovku, pokud v ní nejde i průvodce. */
  private groupSpace(): GroupSpace {
    const { collision, terrain, peds, player } = this.ctx;
    const level = (x: number, z: number) => collision.groundAt(x, z, player.pos.y + 1).y;
    return {
      clear: (x, z, people) => {
        const { y, water } = collision.groundAt(x, z, player.pos.y + 1);
        return !water && Math.abs(y - terrain.heightAt(x, z)) < 3 && !collision.inside(x, z, y + 0.5) && !collision.resolve(x, z, 0.25, y).hit
          && !(people && peds.someoneAt(x, z, 0.45)) && (!peds.onRoadway(x, z) || peds.onRoadway(player.pos.x, player.pos.z));
      },
      open: (ax, az, bx, bz) => collision.rayDistance(ax, az, bx, bz, level(ax, az) + 0.5) >= Math.hypot(bx - ax, bz - az) - 0.01,
      settle: (x, z) => { const p = collision.resolve(x, z, 0.25, level(x, z)); return { x: p.x, z: p.z }; },
    };
  }

  private spawnGroup(positions: readonly Point[], cursors: readonly number[]): void {
    const seeds = touristSeeds(this.dress(), this.deps.sharedGeometry, this.stats.completed);
    positions.forEach((p, i) => this.group.spawn({ seed: seeds[i], origin: 'centre', x: p.x, z: p.z, heading: Math.atan2(this.last.x - p.x, this.last.z - p.z) }));
    // každý vykročí jindy, dvojice by jinak šla jako jeden muž
    this.group.list.forEach((p, i) => { p.phase = (i * 2.4) % (Math.PI * 2); });
    this.walk.start(positions, this.trail, positions.map((_, i) => cursors[i] ?? 0));
  }

  private markStop(): void {
    if (this.meeting && this.deps.getWaypoint() === this.meeting) this.deps.setWaypoint(null);
    this.meeting = null;
    const stop = GUIDE_STOPS[this.mission.step];
    this.deps.setMissionPoint((stop.id === 'tyn' && entranceWaypoint(stop.id)) ||
      { x: stop.x, z: stop.z, get label() { return stop.name; }, keep: true });
  }

  private end(next: Mission, reason?: 'guide.cancelled' | 'guide.lost' | 'guide.mode' | 'guide.timeout'): void {
    const pay = MissionRunner.payout(this.mission, next);
    this.mission = next;
    this.group.clear();
    this.trail = [];
    this.deps.setMissionPoint(null);
    if (pay && next.rating) {
      this.stats.completed = Math.min(this.stats.completed + 1, Number.MAX_SAFE_INTEGER);
      this.stats.best = Math.max(this.stats.best, next.rating.stars);
      this.ctx.economy.earn(pay, t('guide.title'));
      this.deps.onCompleted?.();
      this.ctx.hud.notify(t('guide.done', { stars: next.rating.stars }), 'good', 6500);
    } else if (reason) this.ctx.hud.notify(t(reason), reason === 'guide.cancelled' ? 'info' : 'bad');
    this.deps.save();
  }

  update(dt: number): void {
    const pos = this.ctx.player.pos, onFoot = this.onFoot();
    this.culturalWalk.update(onFoot && !this.active);
    if (!this.active) {
      if (!onFoot || this.deps.getWaypoint()?.ownMission) return;
      const dist = distance2D(pos, GUIDE_STOPS[0]);
      if (dist <= MEET_RADIUS) this.ctx.offerInteraction({
        key: 'KeyF', label: t('guide.start'), dist, action: () => this.start(),
      });
      return;
    }

    const before = this.mission;
    if (!onFoot || this.deps.getWaypoint()?.ownMission) {
      this.end(MissionRunner.advance(before, { mode: { kind: 'interior' }, dt, position: pos }), 'guide.mode');
      return;
    }
    if (!recordTrail(this.trail, this.last, pos)) {
      this.end(MissionRunner.cancel(before), 'guide.lost');
      return;
    }
    const speed = dt > 0 ? distance2D(this.last, pos) / dt : 0;
    this.last = { x: pos.x, z: pos.z };
    this.walk.update(dt, this.last, speed, this.trail);
    const { list, people } = this.group, { walkers } = this.walk;
    const { look } = GUIDE_STOPS[before.step], talking = before.progress > 0 && this.walk.standing, shows = talking && showsStop(before.progress);
    const sight = shows ? sightPoint(pos, pos.y, look) : null;
    list.forEach((p, i) => {
      const w = walkers[i];
      this.group.follow(p, w.x, w.z, w.heading, w.speed > 0.15);
      people.lookAt(p.id, pairGlance(i, list.length, before.clock) ? list[partnerOf(i, list.length)].id : null);
      people.lookAtPoint(p.id, sight);
    });
    this.group.update(dt);
    if (talking && speed < 0.05) this.faceGroup(dt, look, shows);
    // Několik bodů za posledním člověkem zůstává kvůli plynulému směru v zatáčce.
    const length = this.trail.length;
    pruneTrail(this.trail, this.walk.cursors(length).map(n => Math.max(0, n - 3)));
    this.walk.dropped(length - this.trail.length);

    const gap = Math.max(...this.group.list.map(p => distance2D(p, pos)));
    const pace = paceSample(this.waiting, gap);
    this.waiting = pace.waiting;
    const next = MissionRunner.advance(before, {
      mode: { kind: 'foot' }, position: pos, escorts: this.group.list, dt,
      roughEvents: before.roughEvents < 2 ? pace.roughEvents : 0,
    });
    if (next.state !== 'active') this.end(next, next.failure === 'timeout' ? 'guide.timeout' : undefined);
    else {
      this.mission = next;
      if (before.step !== next.step) this.markStop();
    }
  }

  /** Při výkladu se stojící hráč otočí čelem ke skupině. Kameru neotáčí a sebemenší pohyb má přednost. */
  private faceGroup(dt: number, look: Point, shows: boolean): void {
    const { input, player } = this.ctx;
    if (player.lead || player.moveState !== 'idle' || input.axis('KeyA', 'KeyD') || input.axis('KeyS', 'KeyW') || input.isDown('Space')) return;
    const turn = angleDiff(player.heading, guideFacing(player.pos, this.group.list, look, shows));
    player.heading += Math.sign(turn) * Math.min(Math.abs(turn), Math.abs(turn) * dt * 5, dt * 3);
  }

  panel(): string | null {
    if (!this.active) return null;
    const m = this.mission, stop = GUIDE_STOPS[m.step], pos = this.ctx.player.pos;
    const time = Math.ceil(TOUR_LIMIT - m.clock);
    const step = m.step + 1, total = GUIDE_STOPS.length;
    if (m.progress > 0) return t('guide.talk', {
      step, total, time, secs: Math.ceil(STOP_SECONDS - m.progress), text: t(`guide.talk.${stop.id}`),
    });
    if (this.waiting || inStop(pos, stop)) return t('guide.wait', { step, total, time });
    return t('guide.walk', { step, total, time, stop: this.deps.getWaypoint()?.label ?? stop.name, dist: fmtDist(distance2D(pos, stop)) });
  }

  serialize(): GuideSave {
    const m = this.mission;
    if (!this.active || !this.onFoot()) return { ...this.stats };
    return { ...this.stats, active: {
      step: m.step, clock: m.clock, progress: m.progress, roughEvents: m.roughEvents, waiting: this.waiting,
      trail: this.trail, cursors: this.walk.cursors(this.trail.length),
      people: this.group.list.map(({ x, z }) => ({ x, z })),
    } };
  }

  saveJob(): Pick<Jobs, 'guide'> { return { guide: this.serialize() }; }

  loadJob(jobs?: Jobs): void {
    const data = jobs?.guide;
    if (!data) return;
    this.stats = { completed: data.completed, best: data.best };
    const a = data.active;
    if (!a || distance2D(a.trail[a.trail.length - 1], this.ctx.player.pos) > 8) return;
    this.mission = resumeTour(a);
    this.trail = a.trail;
    this.waiting = a.waiting;
    const { x, z } = this.ctx.player.pos;
    this.last = { x, z };
    this.spawnGroup(a.people, a.cursors);
    this.markStop();
  }
}
