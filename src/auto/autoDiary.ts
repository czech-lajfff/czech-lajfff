import { fmtDate, fmtDist, fmtMoney, fmtNum, fmtPct, t, type TKey } from '../i18n';
import { careerNames } from '../ui/phoneCareer';
import { LANDMARKS } from '../data/landmarks';
import { pragueClock } from '../core/GameTime';
import type { AutoEntry } from './autoDay';
import type { AutoDiaryEntry } from './autoSave';

const HOUR_MS = 3_600_000, DAY_MS = 24 * HOUR_MS;
/** Kratší přesun pěšky je součást činnosti, časová osa by se jím jen zaplnila. */
const SHORT_WALK_MS = 6 * 60_000;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function autoDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.round(ms / 60_000));
  return t('auto.duration', { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 });
}

const clock = (ms: number) => fmtDate(new Date(ms), { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' });
const sightName = (id: string) => LANDMARKS.find((l) => l.id === id)?.name;

/** Co postava dělá nebo dělala, v jazyce rozhraní; stejný text má deník i řádek při sledování. */
export function autoLabel(e: Pick<AutoEntry, 'what' | 'place' | 'dish' | 'lines' | 'stops'>, job?: string): string {
  const [group, kind] = e.place.split(':');
  switch (e.what) {
    case 'work': return job && Object.hasOwn(careerNames, job) ? t('auto.now.work', { job: t(careerNames[job as keyof typeof careerNames]) }) : t('auto.now.workPlain');
    case 'meal': return t('auto.now.meal', { venue: t(`auto.venue.${kind}` as TKey), dish: e.dish ? t(e.dish) : '' });
    case 'visit': return t('auto.now.visit', { place: sightName(kind) ?? '' });
    case 'trip': {
      if (e.lines && e.stops) return t('auto.now.ride', { lines: t('auto.lines', { count: e.lines.length, lines: e.lines.join(', ') }), from: e.stops[0], to: e.stops[1] });
      const place = group === 'sight' ? sightName(kind) ?? t('auto.place.sight') : t(`auto.place.${group || 'home'}` as TKey);
      return t('auto.now.walk', { place });
    }
    default: return t(`auto.now.${e.what}` as TKey);
  }
}

function row(e: AutoEntry): string {
  let what = autoLabel(e);
  if (e.moneyCents) what = t('auto.row.money', { what, amount: (e.moneyCents > 0 ? '+' : '') + fmtMoney(e.moneyCents / 100) });
  if (e.interrupted) what = t('auto.row.interrupted', { what });
  return `<li>${esc(t('auto.row', { from: clock(e.fromMs), to: clock(e.toMs), what }))}</li>`;
}

const worthShowing = (e: AutoEntry) => e.what !== 'rest' && !(e.what === 'trip' && !e.lines && e.toMs - e.fromMs < SHORT_WALK_MS);

function timeline(entry: AutoDiaryEntry): string {
  const events = entry.events.filter(worthShowing);
  if (!events.length) return entry.events.length ? `<p class="auto-empty">${t('auto.summary.quiet')}</p>` : '';
  // poslední den a půl podrobně, dřívější dny na rozbalení
  const recent = entry.simulatedUntilMs - 1.5 * DAY_MS;
  const days = new Map<number, AutoEntry[]>();
  for (const e of events) { const day = pragueClock(e.fromMs).day; days.set(day, [...days.get(day) ?? [], e]); }
  const list = [...days].map(([, items]) => ({ late: items[items.length - 1].toMs > recent,
    html: `<h4>${fmtDate(new Date(items[0].fromMs), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Prague' })}</h4><ol class="auto-timeline">${items.map(row).join('')}</ol>` }));
  const early = list.filter((d) => !d.late), late = list.filter((d) => d.late);
  return late.map((d) => d.html).join('') + (early.length ? `<details class="auto-earlier"><summary>${t('auto.summary.earlier')}</summary>${early.map((d) => d.html).join('')}</details>` : '');
}

/** Uložený deník drží jen kódy a čísla, texty vznikají až při zobrazení. */
export function autoDiaryHtml(entry: AutoDiaryEntry): string {
  const stat = (value: string, label: TKey) => `<div><strong>${value}</strong><span>${t(label)}</span></div>`;
  const hours = (ms: number) => `${fmtNum(ms / HOUR_MS, 1)} h`;
  const meals = entry.events.filter((e) => (e.what === 'meal' || e.what === 'breakfast') && e.complete).length;
  const stats = [
    stat(hours(entry.sleepMs), 'auto.summary.sleep'),
    ...(entry.workMs ? [stat(hours(entry.workMs), 'auto.summary.work')] : []),
    stat(`${fmtPct(entry.energyBefore / 100)} → ${fmtPct(entry.energyAfter / 100)}`, 'auto.summary.energy'),
    ...(entry.earnedCents ? [stat(fmtMoney(Math.round(entry.earnedCents / 100)), 'auto.summary.earned')] : []),
    ...(entry.spentCents ? [stat(fmtMoney(Math.round(entry.spentCents / 100)), 'auto.summary.spent')] : []),
    ...(entry.meters ? [stat(fmtDist(entry.meters), 'auto.summary.walked')] : []),
    ...(entry.rides ? [stat(fmtNum(entry.rides), 'auto.summary.rides')] : []),
    ...(meals ? [stat(fmtNum(meals), 'auto.summary.meals')] : []),
  ];
  return `<section class="auto-summary">
    <p class="auto-elapsed">${t('auto.summary.elapsed', { duration: autoDuration(entry.toMs - entry.fromMs) })}</p>
    <div class="auto-stats">${stats.join('')}</div>
    ${entry.missedShift ? `<p class="auto-boundary">${t('auto.summary.missed')}</p>` : ''}
    ${entry.simulatedUntilMs < entry.toMs ? `<p class="auto-boundary">${t('auto.summary.passive', { at: clock(entry.simulatedUntilMs), duration: autoDuration(entry.toMs - entry.simulatedUntilMs) })}</p>` : ''}
    ${timeline(entry)}
  </section>`;
}

export function autoDiaryPhoneHtml(entries: readonly AutoDiaryEntry[]): string {
  if (!entries.length) return `<p class="auto-empty">${t('auto.diary.empty')}</p>`;
  return entries.slice(-5).reverse().map((entry) => `<article class="auto-card">
    <h3>${t('auto.diary.period', { from: fmtDate(new Date(entry.fromMs), { dateStyle: 'medium', timeZone: 'Europe/Prague' }),
      to: fmtDate(new Date(entry.toMs), { dateStyle: 'medium', timeZone: 'Europe/Prague' }) })}</h3>
    ${autoDiaryHtml(entry)}
  </article>`).join('');
}
