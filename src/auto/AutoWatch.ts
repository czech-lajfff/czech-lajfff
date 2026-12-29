// Sledování samostatného života naživo (#259). O čase, penězích a energii rozhoduje stejný výpočet jako při návratu
// po nepřítomnosti (autoDay.ts), tady se podle něj jen vede postava: jde, čeká, jede vozem MHD, vejde domů.
import type { GameCtx } from '../core/ctx';
import type { SaveData } from '../save/Save';
import type { Transit } from '../transit/Transit';
import { fmtDate, t } from '../i18n';
import { waitForTravel } from '../world/waitForTravel';
import type { SavedStay } from '../activities/lodgingLogic';
import { runAuto, stopAuto, type AutoEntry, type AutoPlan, type AutoPrefs, type AutoRun } from './autoDay';
import { autoLabel } from './autoDiary';
import { DOOR_METERS, LOST_METERS, runLoop, steer, tripGoal, type Goal } from './autoGuide';
import { autoBlocked, beginAuto, joinEntries, personFacts, settleAuto, summarize, SUMMARY_FROM_MS, type AutoStart, type AutoWorld } from './autoReturn';
import type { AutoDiaryEntry, AutoSaveState } from './autoSave';
import type { Spot, Trip } from './autoTravel';
import { decodeFetchJson, fetchIdleBytes } from '../data/idleFetch';
import { graphWalk, readFoodPlaces } from './autoWorld';

/** Lhůta nečinnosti při stahování food-places.json (včetně čtení těla). */
export const FOOD_IDLE_MS = 10_000;

export async function fetchFoodPlaces(url: string, idleMs = FOOD_IDLE_MS, fetchImpl?: typeof fetch): Promise<ReturnType<typeof readFoodPlaces>> {
  try {
    const res = await fetchIdleBytes(url, { idleMs, label: 'food-places.json', fetchImpl });
    return res.ok && res.bytes ? readFoodPlaces(decodeFetchJson<unknown>(res.bytes)) : null;
  } catch {
    return null;
  }
}

/** Jak často se účtuje čas; plán se mění jen na hranici bloků. */
const STEP_MS = 1000;
/** Po nepovedeném přesunu nebo vstupu se zkouší znovu až za chvíli. */
const RETRY_MS = 8000;

export interface WatchDeps {
  ctx: GameCtx;
  transit: Transit;
  /** uloží a vrátí čerstvé uložení, ze kterého se vychází */ snapshot(): SaveData | null;
  world(): Promise<AutoWorld | null>;
  prefs(): AutoPrefs;
  /** člověk mezitím začal něco vlastního */ busy(): boolean;
  /** postava je doma nebo v pokoji */ atHome(): boolean;
  enterHome(): void;
  leaveRoom(): Promise<void>;
  /** úvazek, byt a pití, ze kterých plán vychází */ person(): Parameters<typeof personFacts>[1];
  lodging: { serialize(): unknown; load(raw: unknown): void };
  /** konec sledování; záznam jen u delšího */ onStop(diary: AutoDiaryEntry | undefined, memory: Pick<AutoSaveState, 'decision' | 'spentCents' | 'day'>): void;
}

export class AutoWatch {
  private start?: AutoStart & { fromMs: number; before: number; missed?: string; world: AutoWorld };
  private entries: AutoEntry[] = [];
  private points: number[] = [];
  private loop: { key: number; trip: Pick<Trip, 'legs'> | null } | null = null;
  private starting = false;
  private moving = false;
  private retryAt = 0;
  private rode = '';
  private hidden = false;
  private stuck = { ms: 0, side: 1 };
  private stay = '';
  private life = '';
  private flat = '';
  private el: HTMLElement | null = null;
  private shown = '';

  constructor(private d: WatchDeps) {}

  get active(): boolean { return !!this.start; }
  get energy(): number { return this.start?.run.checkpoint.energy.level ?? 0; }

  async begin(): Promise<boolean> {
    const { ctx } = this.d;
    if (this.active || this.starting) return false;
    this.starting = true;
    try {
      const world = await this.d.world();
      if (!world) { ctx.hud.notify(t('auto.dataFailed'), 'bad'); return false; }
      const now = Date.now(), save = this.ready() ? this.d.snapshot() : null;
      if (!save?.auto || autoBlocked(save)) { ctx.hud.notify(t('auto.watch.notNow'), 'bad'); return false; }
      const start = beginAuto(save, save.auto, now, world);
      this.start = { ...start, fromMs: now, before: save.energy.level, missed: start.run.day.missed, world };
      this.entries = []; this.points = []; this.loop = null; this.rode = ''; this.retryAt = 0;
      this.stay = JSON.stringify(start.run.day.stay ?? null);
      this.life = this.lifeKey();
      this.flat = this.flatKey();
      ctx.input.pilot = true;
      ctx.rig.setMode(6, 1.7, true);
      this.advance(now + 1);
      return this.active;
    } catch (error) {
      console.error('sledování:', error);
      if (this.start) this.release();
      ctx.hud.notify(t('auto.watch.failed'), 'bad');
      return false;
    } finally { this.starting = false; }
  }

  private ready(): boolean {
    const { ctx } = this.d;
    return !this.d.busy() && ctx.time.live && (ctx.canTravel || this.d.atHome()) && !ctx.player.swimming && !ctx.player.godMode;
  }

  /** jen to, co mění plán; zaplacený nájem ani vstup do bytu rozdělanou činnost nepřeruší */
  private lifeKey(): string { const { employment, flat } = this.d.person(); return JSON.stringify([employment ?? null, flat?.id, flat?.tenure]); }
  private flatKey(): string { return JSON.stringify({ ...this.d.person().flat, inside: false }); }

  /** Ukončí rozdělaný blok a vyplatí odpracovanou část směny. */
  private cut(): AutoRun {
    const before = this.start!.run, run = stopAuto(before), pay = run.entries[run.entries.length - 1];
    const paid = run.checkpoint.moneyCents - before.checkpoint.moneyCents;
    if (paid > 0 && pay) this.d.ctx.economy.earn(paid / 100, autoLabel(pay));
    const last = this.entries[this.entries.length - 1];
    if (last && !last.complete) this.entries[this.entries.length - 1] = { ...last, interrupted: true, ...(paid > 0 ? { moneyCents: (last.moneyCents ?? 0) + paid } : {}) };
    return run;
  }

  /** vstup a postava patří zase člověku */
  private release(): void {
    const { ctx } = this.d;
    this.start = undefined;
    ctx.input.pilot = false;
    ctx.player.lead = null;
    this.hide(false);
    if (ctx.player.mode === 'foot') ctx.rig.setMode(6, 1.7, false);
    this.el?.remove(); this.el = null; this.shown = '';
  }

  /** Převzetí řízení: postava zůstane, kde je, a rozdělaná činnost končí. */
  stop(): void {
    if (!this.start) return;
    this.advance(Date.now());
    this.finish(Date.now());
  }

  private finish(now: number): void {
    const s = this.start;
    if (!s) return;
    const run = this.cut();
    const diary = now - s.fromMs >= SUMMARY_FROM_MS ? summarize(this.entries, { seed: run.checkpoint.seed, fromMs: s.fromMs, toMs: now, untilMs: run.checkpoint.atMs,
      before: s.before, after: run.checkpoint.energy.level, missed: !!run.day.missed && run.day.missed !== s.missed, points: this.points }) : undefined;
    this.release();
    const { stay: _, bed: _bed, ...day } = run.day;
    this.d.onStop(diary, { decision: run.checkpoint.decision, spentCents: run.checkpoint.spentCents, day });
  }

  /** Průběžné uložení: jako by člověk převzal řízení právě teď. Samotné sledování běží dál. */
  settle<T extends Omit<SaveData, 'v' | 'savedAt'>>(save: T): T {
    const s = this.start;
    if (!s || !save.auto) return save;
    const now = Math.max(Date.now(), s.run.checkpoint.atMs);
    const run = stopAuto(s.run), paid = run.checkpoint.moneyCents - s.run.checkpoint.moneyCents;
    run.checkpoint = { ...run.checkpoint, moneyCents: Math.max(0, Math.round(save.money * 100)) + paid };
    return settleAuto(save, save.auto, run, s.facts, now, s.run.day.ticketUntilMs);
  }

  private advance(now: number): void {
    const s = this.start!, { ctx } = this.d;
    if (now <= s.run.checkpoint.atMs) return;
    // nájem nebo pokutu mohla mezitím strhnout simulace, prodloužit pobyt člověk v telefonu
    s.run.checkpoint.moneyCents = Math.max(0, Math.round(ctx.economy.money * 100));
    const stay = this.d.lodging.serialize() as SavedStay | undefined;
    if (JSON.stringify(stay ?? null) !== this.stay) s.run.day.stay = stay;
    const life = this.lifeKey(), cut = life !== this.life;
    if (cut) {
      // výpověď nebo nový byt: rozdělaná činnost končí a plán vychází z nového stavu
      this.life = life;
      s.run = this.cut();
    }
    // i jen zaplacený nájem mění rezervu a konec nájmu
    const flat = this.flatKey();
    if (cut || flat !== this.flat) { this.flat = flat; s.facts = personFacts(s.world, this.d.person(), s.run.checkpoint.moneyCents); }
    const ticket = s.run.day.ticketUntilMs, known = s.run.day.stay;
    const run = runAuto(s.run, now, s.facts, this.d.prefs(), 512, (plan) => { if (plan.trip) for (const leg of plan.trip.legs) this.points = this.points.concat(leg.points).slice(-20_000); });
    s.run = run;
    for (const e of run.entries) {
      if (e.moneyCents && e.moneyCents > 0) ctx.economy.earn(e.moneyCents / 100, autoLabel(e));
      else if (e.moneyCents) ctx.economy.spend(-e.moneyCents / 100, autoLabel(e));
    }
    joinEntries(this.entries, run.entries);
    if (run.day.ticketUntilMs > ticket) ctx.economy.tickets.push({ kind: '90', until: run.day.ticketUntilMs / 1000 });
    if (run.day.stay !== known) this.d.lodging.load(run.day.stay);
    this.stay = JSON.stringify(this.d.lodging.serialize() ?? null);
    if (run.limited) { ctx.hud.notify(t('auto.watch.lost'), 'bad'); this.finish(now); }
  }

  /** jednou za snímek, před pohybem postavy */
  update(dt: number): void {
    const s = this.start;
    if (!s) return;
    const { ctx, transit } = this.d, p = ctx.player, now = Date.now();
    if (ctx.input.pressed('Enter') || ctx.input.pressed('NumpadEnter')) { this.stop(); return; }
    if (now - s.run.checkpoint.atMs >= STEP_MS) this.advance(now);
    if (!this.start) return;
    if (this.d.busy() || !ctx.time.live || (p.mode !== 'foot' && p.mode !== 'transit' && !this.moving)) { this.stop(); return; }
    const plan = s.run.plan;
    if (!plan) return;
    this.strip(plan);
    p.lead = { yaw: p.heading, pace: 0 };
    if (this.moving || transit.riding) { this.stuck.ms = 0; return; }

    const goal = this.goal(plan, now), home = plan.place === 'home' && !plan.trip, inRoom = this.d.atHome();
    if (inRoom) {
      this.hide(plan.what === 'sleep');
      if (!home) this.move(() => this.d.leaveRoom());
      return;
    }
    if (!ctx.outdoors) { this.stop(); return; }
    const inside = plan.what === 'meal' || plan.what === 'work' || plan.what === 'lodging' || plan.what === 'breakfast';
    const gap = Math.hypot(goal.at.x - p.pos.x, goal.at.z - p.pos.z);
    const key = goal.kind === 'ride' ? `${plan.opportunity.availableFromMs}:${goal.index}` : '';
    // vůz dojel dřív než podle jízdního řádu, nebo jede metro: na další úsek se čeká na místě
    if (key && this.rode === key) return;
    if (gap > (goal.kind === 'walk' ? LOST_METERS : DOOR_METERS)) { this.place(plan); return; }
    if (home && gap < 12) { if (now >= this.retryAt) { this.retryAt = now + RETRY_MS; this.d.enterHome(); } return; }
    if (goal.kind === 'ride') {
      const { leg } = goal, line = transit.scheduledLine(leg.route, leg.dir, leg.fromStop, leg.toStop);
      // metro a spoje bez vozu na mapě: postava zmizí ve vstupu a objeví se u výstupu
      this.rode = key;
      this.hide(!line);
      if (line) { transit.rideScheduled(line); ctx.rig.follow = true; }
      return;
    }
    // jídlo a práce jsou uvnitř budovy, kterou simulace zvenku neotevírá
    const arrived = goal.kind === 'stay' && gap < DOOR_METERS && (gap < 3 || this.stuck.ms > 1500);
    this.hide(inside && (this.hidden || arrived));
    if (this.hidden) return;
    const { yaw, pace } = steer(p.pos, goal);
    this.stuck.ms = pace > 0.8 && p.speed < 0.3 ? this.stuck.ms + dt * 1000 : Math.max(0, this.stuck.ms - dt * 500);
    if (this.stuck.ms > 4000) { this.stuck.ms = 2000; this.stuck.side *= -1; }
    // překážku v cestě obejít šikmo
    p.lead = { yaw: yaw + (goal.kind === 'walk' && this.stuck.ms > 1500 ? this.stuck.side : 0), pace };
    ctx.rig.follow = pace > 0;
  }

  private goal(plan: AutoPlan, now: number): Goal {
    const from = plan.opportunity.availableFromMs, stand: Goal = { kind: 'stay', at: plan.to, ahead: plan.to };
    if (plan.trip) return tripGoal(plan.trip, now - from, plan.from);
    if (plan.what !== 'run') return stand;
    if (this.loop?.key !== from) this.loop = { key: from, trip: this.route(plan) };
    return this.loop.trip ? tripGoal(this.loop.trip, now - from, plan.from) : stand;
  }

  /** Kudy poběží: první směr, kterým se dá po síti doběhnout dost daleko. */
  private route(plan: AutoPlan): Pick<Trip, 'legs'> | null {
    const walk = graphWalk(this.start!.world.graph), { durationMs, distanceMeters = 0 } = plan.opportunity, { x, z } = plan.from;
    for (let k = 0; k < 8; k++) {
      const a = (k * 3 + Math.floor(plan.opportunity.availableFromMs / 86_400_000)) * Math.PI / 4;
      const path = walk(plan.from, { x: x + Math.sin(a) * distanceMeters * 0.4, z: z + Math.cos(a) * distanceMeters * 0.4 });
      if (path && path.meters >= distanceMeters / 2) return runLoop(path, distanceMeters, durationMs);
    }
    return null;
  }

  private move(action: () => Promise<void>): void {
    if (this.moving || Date.now() < this.retryAt) return;
    this.moving = true;
    this.retryAt = Date.now() + RETRY_MS;
    void action().catch((error) => console.error('sledování:', error)).finally(() => { this.moving = false; });
  }

  /** Přesun za ztracenou postavou: po jízdě metrem, po uspané kartě nebo když ji v cestě něco zastavilo. */
  private place(plan: AutoPlan): void {
    const { ctx } = this.d;
    const spot = (): Spot => this.start?.run.plan === plan ? this.goal(plan, Date.now()).at : this.start?.run.day ?? plan.to;
    this.move(() => ctx.fade(async () => {
      const { x, z } = spot(), release = ctx.world.pinFocus(x, z);
      try { await waitForTravel(ctx.world, x, z, 80); } finally { release(); }
      if (!this.start || !ctx.world.travelReady(x, z, 80) || !ctx.outdoors || ctx.player.mode !== 'foot') return;
      const at = spot(), free = ctx.collision.freeSpot(at.x, at.z, 0.4, 40);
      if (!free) return;
      ctx.player.spawn(free.x, free.z, ctx.player.heading);
      ctx.rig.target.copy(ctx.player.pos);
      ctx.rig.snap();
      this.stuck.ms = 0;
    }));
  }

  private hide(on: boolean): void {
    if (this.hidden === on) return;
    this.hidden = on;
    this.d.ctx.player.setVisible(!on);
  }

  /** řádek s činností a převzetím řízení; přepisuje se jen při změně */
  private strip(plan: AutoPlan): void {
    const rides = plan.trip?.legs.filter((l) => l.mode !== 'walk') ?? [];
    const what = autoLabel({ what: plan.what, place: plan.place, dish: plan.dish, ...(rides.length ? { lines: rides.map((l) => l.line), stops: [rides[0].from, rides[rides.length - 1].to] as [string, string] } : {}) }, plan.shift?.split(':')[0]);
    const until = fmtDate(new Date(plan.opportunity.availableUntilMs), { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' });
    const text = t('auto.watch.now', { what, until }), take = t('auto.watch.take');
    if (this.shown === text + take) return;
    this.shown = text + take;
    if (!this.el) {
      this.el = document.createElement('div');
      this.el.id = 'hud-auto';
      this.el.innerHTML = '<span role="status"></span><button type="button"><kbd>Enter</kbd><span></span></button>';
      this.el.querySelector('button')!.onclick = () => this.stop();
      document.getElementById('hud')!.append(this.el);
    }
    this.el.querySelector('[role=status]')!.textContent = text;
    this.el.querySelector('button span')!.textContent = take;
  }
}
