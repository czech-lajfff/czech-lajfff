import type { GameCtx } from '../core/ctx';
import type { Phone, PhoneApp } from '../ui/Phone';
import { LANDMARKS, isGameplayTarget } from '../data/landmarks';
import { toLocal } from '../geo/proj';
import type { Job } from './jobs/shift';
import { CAREERS, SEASONS, WALKING_JOBS, challengeProgress, createDailyBoard, emptyMilestones,
  readMilestones, recordCareer, recordOutdoorTravel, recordPhoto, recordShift, recordShiftStart,
  recordSport, recordVisit, seasonForMonth, seasonProgress, type Career, type MilestoneSave, type Season } from './milestoneLogic';
import { fmtDate, t, type TKey } from '../i18n';

const CAREER_TEXT: Record<Career, TKey> = {
  taxi: 'progress.career.taxi', courier: 'progress.career.courier', tram: 'progress.career.tram',
  bus: 'progress.career.bus', trolleybus: 'progress.career.trolleybus', ferry: 'progress.career.ferry',
  maintenance: 'progress.career.maintenance', waste: 'progress.career.waste', inspector: 'progress.career.inspector',
};
const SEASON_TEXT: Record<Season, TKey> = {
  winter: 'progress.season.winter', spring: 'progress.season.spring', summer: 'progress.season.summer', autumn: 'progress.season.autumn',
};
const LANDMARK_BY_ID = new Map(LANDMARKS.map(l => [l.id, l]));
// PhotoPass nevezme památky mimo hru (noGameplayTarget) do taken, takže je počítáme jen tam, kam dosáhne.
const GAMEPLAY_LANDMARKS = LANDMARKS.filter(isGameplayTarget);
// The daily visit target must be an un-gated public street, square or embankment, not a museum, park gate or ticketed venue.
const ALWAYS_PUBLIC_VISITS = new Set(['karluv-most', 'hus', 'vaclavak', 'tancici', 'lennon', 'naplavka']);
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const dayKey = (d: { y: number; m: number; d: number }) => `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;

/** Phone app for persisted milestones and no-reward, calendar-day challenges. */
export class Milestones implements PhoneApp {
  readonly id = 'milestones';
  readonly icon = '🏅';
  readonly first = true;
  private state: MilestoneSave = emptyMilestones();
  private lastPosition: { x: number; z: number } | null = null;
  private lastToastProgress = 0;

  get label() { return t('progress.app'); }

  constructor(private readonly ctx: GameCtx, phone: Phone, private readonly enabled = true,
    private readonly environment: () => { weather: string } = () => ({ weather: 'clear' })) {
    if (enabled) phone.extraApps.push(this);
  }

  load(raw: unknown, legacy: {
    careers?: readonly { kind: string; completed: number }[];
    sports?: readonly string[];
  } = {}): void {
    this.state = readMilestones(raw);
    for (const c of legacy.careers ?? []) if (c.completed > 0 && (CAREERS as readonly string[]).includes(c.kind))
      this.state = recordCareer(this.state, c.kind as Career);
    for (const sport of legacy.sports ?? []) this.state = recordSport(this.state, sport);
    this.ensureDaily();
    this.lastPosition = null;
  }

  serialize(): MilestoneSave { return this.state; }

  onShiftStart(job: Job): void {
    if (!this.enabled || this.ctx.player.godMode) return;
    this.updateState(recordShiftStart(this.state, job));
  }

  onShiftComplete(job: Job): void {
    if (!this.enabled || this.ctx.player.godMode) return;
    const first = !this.state.shifts.includes(job);
    this.updateState(recordShift(this.state, job));
    if (first) this.ctx.hud.notify(t('progress.unlocked', { name: t(`jobs.${job}` as TKey) }), 'good', 5000);
  }

  onCareerComplete(kind: string): void {
    if (kind === 'race') { this.onSportComplete('race'); return; }
    if (!this.enabled || this.ctx.player.godMode || !(CAREERS as readonly string[]).includes(kind)) return;
    const career = kind as Career, first = !this.state.careers.includes(career);
    this.updateState(recordCareer(this.state, career));
    if (first) this.ctx.hud.notify(t('progress.unlocked', { name: t(CAREER_TEXT[career]) }), 'good', 5000);
  }

  onSportComplete(kind: string): void {
    if (!this.enabled || this.ctx.player.godMode) return;
    const first = this.state.sports.length === 0;
    this.updateState(recordSport(this.state, kind));
    if (first && this.state.sports.length) this.ctx.hud.notify(t('progress.unlocked', { name: t('progress.badge.sports') }), 'good', 5000);
  }

  onPhoto(id: string): void {
    if (!this.enabled || this.ctx.player.godMode) return;
    const valid = new Set(GAMEPLAY_LANDMARKS.map(l => l.id));
    const before = this.photoCount() - Number(this.photoTaken.has(id));
    this.updateState(recordPhoto(this.state, id));
    if (before < valid.size && this.photoCount() === valid.size) this.ctx.hud.notify(t('progress.unlocked', { name: t('progress.badge.allPhotos') }), 'good', 6500);
  }

  /** Called from the regular game update; distance, season and sky come from the live Prague simulation. */
  update(dt: number, night: number): void {
    if (!this.enabled || this.ctx.player.godMode) { this.lastPosition = null; return; }
    this.ensureDaily();
    if (!this.ctx.canTravel || dt <= 0) { this.lastPosition = null; return; }
    const p = this.ctx.player.pos, prev = this.lastPosition;
    this.lastPosition = { x: p.x, z: p.z };
    if (!prev) return;
    const distance = Math.hypot(p.x - prev.x, p.z - prev.z);
    // A spawn/teleport or a paused frame is not a real outing; normal foot travel stays under five metres/frame.
    if (!(distance > 0.02) || distance > Math.max(2, this.ctx.player.speed * dt + 0.75) || distance > 5) return;
    const season = seasonForMonth(this.ctx.time.today.m);
    const previousSeasons = this.state.seasons, wasNight = this.state.night;
    this.state = recordOutdoorTravel(this.state, season, distance, night >= 0.55);
    if (!previousSeasons.includes(season) && this.state.seasons.includes(season))
      this.ctx.hud.notify(t('progress.unlocked', { name: t(SEASON_TEXT[season]) }), 'good', 5000);
    if (!wasNight && this.state.night)
      this.ctx.hud.notify(t('progress.unlocked', { name: t('progress.badge.night') }), 'good', 5000);
    for (const task of this.state.daily?.challenges ?? []) {
      if (task.kind !== 'visit' || task.done) continue;
      const target = LANDMARK_BY_ID.get(task.target);
      if (!target) continue;
      const [x, z] = toLocal(target.lat, target.lon);
      if (Math.hypot(p.x - x, p.z - z) <= 24) this.updateState(recordVisit(this.state, target.id));
    }
  }

  open(): [string, string] { return this.page(); }
  refresh(): [string, string] { return this.page(); }

  private updateState(next: MilestoneSave): void {
    if (next === this.state) return;
    const before = challengeProgress(this.state.daily), after = challengeProgress(next.daily);
    this.state = next;
    if (after.done > before.done) {
      this.ctx.hud.notify(t('progress.challengeDone', { done: after.done, total: after.total }), 'good', 4000);
      if (after.done === after.total && this.lastToastProgress !== after.done) {
        this.lastToastProgress = after.done;
        this.ctx.hud.notify(t('progress.allDailyDone'), 'good', 5500);
      }
    }
  }

  private photoCount(): number {
    const taken = this.ctxPhotoTaken();
    return GAMEPLAY_LANDMARKS.reduce((n, lm) => n + Number(taken.has(lm.id)), 0);
  }

  private ctxPhotoTaken(): ReadonlySet<string> {
    // PhotoPass owns the canonical set; Game attaches it through the small accessor below.
    return this.photoTaken;
  }
  private photoTaken: ReadonlySet<string> = new Set();
  setPhotoTaken(taken: ReadonlySet<string>): void { this.photoTaken = taken; }

  private ensureDaily(): void {
    const date = dayKey(this.ctx.time.today);
    if (this.state.daily?.date === date) return;
    this.lastToastProgress = 0;
    const { today, seconds } = this.ctx.time;
    const type = this.environment().weather;
    const publicLandmarks = LANDMARKS.filter(l => ['landmark', 'viewpoint', 'museum', 'church', 'park', 'activity', 'transport'].includes(l.kind));
    const photoLandmarks = publicLandmarks.filter(isGameplayTarget);
    const allPhotoTargets = photoLandmarks.map(l => l.id);
    const weatherSafePhotos = photoLandmarks.filter(l => l.kind !== 'viewpoint' && l.kind !== 'park' && l.kind !== 'activity').map(l => l.id);
    // Visit objectives use only free, public, open-air landmarks without a venue timetable; no closed door,
    // seasonal event or paid admission can make today's board impossible. Photo subjects remain exterior shots.
    const openVisitTargets = publicLandmarks.filter(l => ALWAYS_PUBLIC_VISITS.has(l.id));
    const winterSafeVisits = openVisitTargets.map(l => l.id);
    const visits = openVisitTargets.map(l => l.id);
    const board = createDailyBoard({ date, weekday: today.wd, seconds, month: today.m, weather: type,
      photos: [...this.photoTaken], photoTargets: allPhotoTargets, weatherSafePhotos,
      visitTargets: visits, winterSafeVisits });
    this.state = { ...this.state, daily: board };
  }

  private page(): [string, string] {
    this.ensureDaily();
    const state = this.state, progress = challengeProgress(state.daily);
    const boardDate = new Date(`${state.daily!.date}T12:00:00`);
    const tasks = state.daily!.challenges.map(task => {
      const lm = LANDMARK_BY_ID.get(task.target);
      const label = task.kind === 'shift'
        ? t('progress.daily.shift', { job: t(`jobs.${task.target}` as TKey) })
        : task.kind === 'photo'
          ? t('progress.daily.photo', { place: lm?.name ?? task.target })
          : t('progress.daily.visit', { place: lm?.name ?? task.target });
      const icon = task.kind === 'photo' ? '📸' : task.kind === 'shift' ? '🧰' : '📍';
      return `<article class="milestone-task${task.done ? ' done' : ''}" data-task="${esc(task.id)}"><span class="milestone-task__icon" aria-hidden="true">${icon}</span><span class="milestone-task__copy">${esc(label)}<small>${task.done ? t('progress.completed') : t('progress.dailyActive')}</small></span><span class="milestone-task__check" aria-label="${task.done ? t('progress.completed') : t('progress.notCompleted')}">${task.done ? '✓' : '○'}</span></article>`;
    }).join('');
    const shiftRows = [...CAREERS.map(kind => ({ id: kind, label: t(CAREER_TEXT[kind]), done: state.careers.includes(kind) })),
      ...WALKING_JOBS.map(job => ({ id: job, label: t(`jobs.${job}` as TKey), done: state.shifts.includes(job) }))]
      .map(row => this.badge(row.label, row.done, '💼')).join('');
    const photos = this.photoCount(), photoTotal = GAMEPLAY_LANDMARKS.length;
    const photoBadge = this.badge(t('progress.badge.allPhotos'), photos === photoTotal, '📸', `${photos}/${photoTotal}`);
    const sportDone = state.sports.length > 0;
    const sportBadge = this.badge(t('progress.badge.sports'), sportDone, '🏁', `${Math.min(1, state.sports.length)}/1`);
    const seasonRows = SEASONS.map(s => this.badge(t(SEASON_TEXT[s]), state.seasons.includes(s), '🍂', `${Math.round(seasonProgress(state, s) * 100)}%`)).join('');
    const seasonBadge = this.badge(t('progress.badge.seasons'), state.seasons.length === SEASONS.length, '🌍', `${state.seasons.length}/${SEASONS.length}`);
    const nightBadge = this.badge(t('progress.badge.night'), state.night, '🌙', `${Math.round(Math.min(1, state.nightMeters / 100) * 100)}%`);
    const body = `<section class="milestone-panel"><header class="milestone-daily__head"><div><h3>${t('progress.dailyTitle')}</h3><p>${esc(fmtDate(boardDate, { dateStyle: 'full' }))}</p></div><b>${progress.done}/${progress.total}</b></header>
      <div class="milestone-tasks">${tasks}</div><p class="milestone-note">${t('progress.noReward')}</p></section>
      <section class="milestone-panel"><h3>${t('progress.badgesTitle')}</h3><p class="milestone-subtitle">${t('progress.badgesHint')}</p>
        <div class="milestone-grid">${shiftRows}${photoBadge}${sportBadge}${seasonBadge}${seasonRows}${nightBadge}</div></section>`;
    return [t('progress.title'), body];
  }

  private badge(label: string, done: boolean, icon: string, value?: string): string {
    return `<article class="milestone-badge${done ? ' earned' : ''}"><span class="milestone-badge__icon" aria-hidden="true">${icon}</span><span class="milestone-badge__text">${esc(label)}<small>${done ? t('progress.earned') : value ?? t('progress.notEarned')}</small></span><span class="milestone-badge__seal" aria-label="${done ? t('progress.earned') : t('progress.notEarned')}">${done ? '✓' : '·'}</span></article>`;
  }
}
