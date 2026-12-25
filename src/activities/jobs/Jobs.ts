import type { GameCtx } from '../../core/ctx';
import type { Phone, PhoneApp } from '../../ui/Phone';
import type { Waypoint } from '../Activities';
import { fmtNum, t } from '../../i18n';
import { wageLine } from '../wage';
import { IDLE_LIMIT, JOBS, duration, remainingShift, isJob, readShift, settlement, type Job, type Shift } from './shift';

const COUNTER_STEPS = ['jobs.takeOrder', 'jobs.packOrder', 'jobs.takePayment', 'jobs.handOver'] as const;
function actionLabel(s: Shift) {
  return s.job === 'stall' ? t(COUNTER_STEPS[s.done]) : t(`jobs.${s.job}Action`);
}

export class Jobs implements PhoneApp {
  readonly id = 'jobs';
  readonly icon = '🧹';
  get label() { return t('jobs.title'); }
  shift: Shift | null = null;
  onStarted?: (job: Job) => void;
  onCompleted?: (job: Job) => void;
  private marker: Waypoint | null = null;
  onCommunityServiceComplete?: () => void;
  /** jak dlouho se na směně nic neudělalo (s) */
  private idle = 0;
  constructor(private ctx: GameCtx, private phone: Phone, private map: { waypoint: Waypoint | null },
    /** běží mise nebo služba; důvod hráči oznámí sama */ private refuse: () => boolean) {
    phone.extraApps.push(this);
  }
  private remaining(job: Job) {
    const time = this.ctx.time;
    return remainingShift(job, time.today.wd, time.seconds);
  }
  open(): [string, string] {
    const s = this.shift;
    const body = s ? (s.communityService ? '<p>' + t('jobs.communityService') + '</p>' : '') +
      '<p>' + this.goal(s) + '</p><button data-a="jobs-end">' + t('jobs.end') + '</button>' :
      (Object.keys(JOBS) as Job[]).map(job => {
        const { rate, hours } = JOBS[job], when = job === 'stall' || job === 'windows' ? `${t(`jobs.when.${job}`)}<br>` : '';
        return `<div class="row"><span>${t(`jobs.${job}`)}<br><small>${when}${t('jobs.terms', { rate, hours: fmtNum(hours, 1) })}</small></span><button data-a="jobs-start" data-v="${job}" ${this.remaining(job) > 0 ? '' : 'disabled'}>${t('jobs.start')}</button></div>`;
      }).join('');
    return [this.label, '<p>' + t('jobs.hint') + '</p>' + body];
  }
  /** OPP-like game obligation, fulfilled on the existing Kampa path-sweeping route without wages. */
  startCommunityService(): boolean {
    if (this.shift || !this.ctx.canTravel) return false;
    this.load({ job: 'upkeep', done: 0, elapsed: 0, work: null, until: Number.MAX_SAFE_INTEGER, communityService: true });
    return true;
  }
  act(action: string, value?: string) {
    if (action === 'jobs-end' && this.shift) this.finish();
    else if (action === 'jobs-start' && !this.shift && isJob(value)) {
      if (!this.ctx.canTravel || this.map.waypoint) {
        this.ctx.hud.notify(t(this.ctx.canTravel ? 'jobs.busy' : 'phone.outsideOnly'), 'info');
        return this.open();
      }
      if (this.refuse()) return this.open();
      const remaining = this.remaining(value);
      if (!remaining) return this.open();
      this.load({ job: value, done: 0, elapsed: 0, work: null, until: this.ctx.time.abs + remaining });
      this.onStarted?.(value);
    } else return;
    this.phone.toggle(false);
  }
  load(raw: unknown) {
    this.shift = readShift(raw);
    this.mark();
  }
  private goal(s: Shift) {
    if (s.work !== null) return t('jobs.working', { action: actionLabel(s), s: Math.ceil(JOBS[s.job].seconds - s.work) });
    return t('jobs.goal', { action: actionLabel(s), n: s.done + 1, total: JOBS[s.job].route.length });
  }
  private mark() {
    const s = this.shift;
    if (this.marker && this.map.waypoint === this.marker) this.map.waypoint = null;
    this.marker = null;
    if (!s) return;
    const [x, z] = JOBS[s.job].route[s.done];
    const goal = () => this.goal(s), here = () => Math.hypot(this.ctx.player.pos.x - x, this.ctx.player.pos.z - z) <= 12;
    this.idle = 0;
    this.marker = { x, z, keep: true, get label() { return goal(); }, get quiet() { return here(); } };
    if (!this.map.waypoint) this.map.waypoint = this.marker;
  }
  /** `step` = kolik ušly hodiny (`time.step`); kroky simulace se při pomalém vykreslování opožďují. */
  update(step: number) {
    const s = this.shift, m = this.marker;
    if (!s || !m) return;
    if (this.ctx.time.abs >= s.until) { this.finish(false); return; }
    if (!this.ctx.canTravel) return;
    if (!this.map.waypoint) this.map.waypoint = m;
    if (this.map.waypoint !== m) return;
    const p = this.ctx.player.pos;
    const dist = Math.hypot(p.x - m.x, p.z - m.z);
    // Platí se od příchodu na první pracoviště včetně chůze mezi zastávkami. Kdo odejde jinam, vejde dovnitř, otevře si
    // jiný cíl nebo dlouho nic nedělá, tomu placený čas stojí. Úkon lze přerušit a dochodit později.
    const working = s.work !== null && dist <= 12;
    this.idle = working ? 0 : this.idle + step;
    if ((s.elapsed || dist <= 12) && dist < 150 && this.idle < IDLE_LIMIT) s.elapsed = Math.min(duration(s.job), s.elapsed + step);
    if (s.work !== null && working) {
      s.work += step;
      if (s.work >= JOBS[s.job].seconds) {
        s.work = null;
        if (++s.done === JOBS[s.job].route.length) this.finish(true);
        else this.mark();
      }
      return;
    }
    if (dist <= 12) this.ctx.offerInteraction({
      key: 'KeyE', dist, label: actionLabel(s),
      action: () => {
        if (this.shift === s && this.marker === m && s.work === null && this.ctx.canTravel) s.work = 0;
      },
    });
  }
  private finish(completed = false) {
    const s = this.shift!;
    const completedService = s.communityService === true && s.done === JOBS.upkeep.route.length;
    const { amount, coverage } = settlement(s);
    this.load(null);
    if (s.communityService) {
      if (completedService) {
        this.onCommunityServiceComplete?.();
        this.ctx.hud.notify(t('jobs.communityServiceComplete'), 'good');
      }
      return;
    }
    if (completed) this.onCompleted?.(s.job);
    if (!s.done) { this.ctx.hud.notify(t('jobs.unpaid'), 'info'); return; }
    const label = t('jobs.result', { name: t(`jobs.${s.job}`), coverage, wage: wageLine(s.elapsed, JOBS[s.job].rate, amount) });
    if (amount) this.ctx.economy.earn(amount, label);
    else this.ctx.hud.notify(label, 'info');
  }
}
