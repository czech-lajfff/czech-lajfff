// Stálý úvazek v aplikaci „Práce“ (#201): podpis, nejbližší směna a výpověď. Směny odpracuje samostatný život postavy (#257).
import type { GameCtx } from '../core/ctx';
import { fmtDate, fmtMoney, t } from '../i18n';
import type { ResumableJob } from '../missions/RoadMissions';
import type { RatingBook } from '../missions/rating';
import type { Jobs } from '../save/jobs';
import { careerNames } from '../ui/phoneCareer';
import { EMPLOYED_KINDS, PAID_HOURS, nextShifts, type EmployedKind, type Employment } from './workPlan';

interface EmploymentDeps {
  ratings(): RatingBook;
  nearestStop(x: number, z: number): { name: string; x: number; z: number };
  save(): void;
}

export class EmploymentDesk implements ResumableJob {
  current: Employment | null = null;
  /** úvazek sám o sobě nebrání jiné práci */
  readonly active = false;

  constructor(private ctx: GameCtx, private deps: EmploymentDeps) {}

  panel(): null { return null; }
  saveJob(): Pick<Jobs, 'employment'> { return this.current ? { employment: this.current } : {}; }
  loadJob(jobs?: Jobs): void { this.current = jobs?.employment ?? null; }

  /** zaměstnavatel chce aspoň jednu dokončenou směnu v oboru */
  private canSign(kind: EmployedKind): boolean { return (this.deps.ratings()[kind]?.completed ?? 0) > 0; }

  sign(kind: EmployedKind): boolean {
    if (this.current || !this.canSign(kind)) return false;
    const p = this.ctx.cityPos, { x, z } = this.deps.nearestStop(p.x, p.z);
    this.current = { kind, since: this.ctx.time.abs * 1000, place: { x, z } };
    this.deps.save();
    return true;
  }
  quit(): void { this.current = null; this.deps.save(); }

  act(value: string): void {
    if (value === 'quit') this.quit();
    else if ((EMPLOYED_KINDS as readonly string[]).includes(value)) this.sign(value as EmployedKind);
  }

  phoneSection(): string {
    const job = this.current, button = (value: string, label: string) => `<button data-a="jobs:employment" data-v="${value}">${label}</button>`;
    const head = `<h3>${t('employment.title')}</h3>`;
    if (!job) {
      const open = EMPLOYED_KINDS.filter((k) => this.canSign(k));
      return `${head}<p>${t(open.length ? 'employment.offer' : 'employment.locked')}</p>${open.map((k) => button(k, t('employment.sign', { job: t(careerNames[k]) }))).join('')}`;
    }
    const [next] = nextShifts(job, this.ctx.time.abs * 1000, 1);
    const at = (ms: number, day = false) => fmtDate(new Date(ms), { ...(day ? { weekday: 'long', day: 'numeric', month: 'numeric' } : {}), hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' });
    return `${head}<p><b>${t(careerNames[job.kind])}</b><br>${t('employment.next', { from: at(next.fromMs, true), to: at(next.toMs), stop: this.deps.nearestStop(job.place.x, job.place.z).name })}<br>
      <small>${t('employment.terms', { hours: PAID_HOURS, pay: fmtMoney(next.payCents / 100) })}</small></p>${button('quit', t('employment.quit'))}`;
  }
}
