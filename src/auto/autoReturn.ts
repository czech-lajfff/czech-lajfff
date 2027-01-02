// Dopočet života za nepřítomnost (#259): z uložení a času návratu složí nové uložení a záznam do deníku.
// Běží před načtením okolí, proto se svět připraví rovnou na místě, kde postava skončila. Původní uložení zůstává
// v úložišti, dokud simulace neuloží nové; při selhání zápisu se příště počítá znovu ze stejného stavu.
import { pragueOffset, resumeUntil } from '../core/GameTime';
import { readStay } from '../activities/lodgingLogic';
import type { Employment } from '../activities/workPlan';
import { readTowSave } from '../missions/towLogic';
import { AREA, FLATS, nextAnniversary, type FlatSave } from '../activities/flatLogic';
import { resumeEnergy } from '../player/energy';
import { readAlcohol } from '../player/alcohol';
import type { SaveData } from '../save/Save';
import { autoHome, newAutoDay, RESERVE_CENTS, runAuto, stopAuto, type AutoDayState, type AutoEntry, type AutoFacts, type AutoRun } from './autoDay';
import { appendAutoDiary, MAX_TRACK, type AutoDiaryEntry, type AutoSaveState } from './autoSave';
import { autoFacts } from './autoWorld';

const DAY_MS = 86_400_000;
/** Dál než dva týdny od posledního uložení jen plyne čas, postava nic nedělá a neutrácí. */
export const ABSENCE_LIMIT_MS = 14 * DAY_MS;
/** Kratší nepřítomnost se dopočítá, ale souhrn neotevírá. */
export const SUMMARY_FROM_MS = 15 * 60_000;
const NIGHT_MS = 8 * 3_600_000;

export type AutoWorld = Parameters<typeof autoFacts>[0];
export interface AutoReturn { save: SaveData; summary?: AutoDiaryEntry }

/** Rozdělaná činnost, zadržení i vězení mají vlastní polohu a pravidla; postava v ní počká na člověka. */
export const autoBlocked = (s: SaveData) => !!(s.tunnel || s.balloon || s.walkingShift || s.municipal || s.fantaHall || s.law?.active ||
  // jen rozdělané práce; statistiky, průkazy a poslední výsledky v `jobs` a `tow` zůstávají i po nich
  s.jobs?.inspector || s.jobs?.courierRun || s.jobs?.taxiRide || s.jobs?.duty || s.jobs?.guide?.active || s.jobs?.maintenance?.shift ||
  readTowSave(s.tow).job);

function flatFacts(flat: FlatSave | undefined, moneyCents: number): { flat?: AutoFacts['flat']; reserveCents: number } {
  const place = FLATS.find((f) => f.id === flat?.id);
  if (!flat || !place) return { reserveCents: RESERVE_CENTS };
  const home = { x: place.x, z: place.z };
  if (flat.tenure === 'owned') return { flat: home, reserveCents: RESERVE_CENTS };
  // nájem strhne simulace při načtení; postava ho nesmí utratit, a když na něj nemá, byt výročím končí
  const rent = AREA * place.rate * 100, local = nextAnniversary(flat);
  return moneyCents >= rent + RESERVE_CENTS ? { flat: home, reserveCents: rent + RESERVE_CENTS }
    : { flat: { ...home, untilMs: local - pragueOffset(local) }, reserveCents: RESERVE_CENTS };
}

/** Trasa posledního dne pro mapku, zředěná na body aspoň 40 m od sebe. */
function track(points: number[]): number[] {
  let gap = 40, out: number[] = [];
  do {
    out = [];
    for (let i = 0; i < points.length; i += 2) {
      const n = out.length;
      if (!n || Math.hypot(points[i] - out[n - 2], points[i + 1] - out[n - 1]) >= gap) out.push(Math.round(points[i]), Math.round(points[i + 1]));
    }
    gap *= 1.5;
  } while (out.length > MAX_TRACK);
  return out;
}

/** Spojí bloky rozdělené hranicí výpočtu: pořád je to jedna činnost. */
export function joinEntries(all: AutoEntry[], next: readonly AutoEntry[]): void {
  for (const e of next) {
    const last = all[all.length - 1];
    if (last && last.toMs === e.fromMs && last.what === e.what && last.place === e.place && (!last.complete || e.what === 'rest')) {
      const money = (last.moneyCents ?? 0) + (e.moneyCents ?? 0), meters = (last.meters ?? 0) + (e.meters ?? 0);
      all[all.length - 1] = { ...last, toMs: e.toMs, complete: e.complete, interrupted: e.interrupted, ...(money ? { moneyCents: money } : {}), ...(meters ? { meters } : {}) };
    } else all.push(e);
  }
}

/** Fakta podle úvazku a bydlení; při sledování se obnoví, když je člověk změní. */
export const personFacts = (world: AutoWorld, save: { employment?: Employment | null; flat?: FlatSave; alcohol?: unknown }, moneyCents: number): AutoFacts =>
  autoFacts(world, { employment: save.employment ?? null, alcohol: readAlcohol(save.alcohol), ...flatFacts(save.flat, moneyCents) });

export interface AutoStart { run: AutoRun; facts: AutoFacts }

/** Z uložení připraví postavu a svět pro samostatný život od fromMs. */
export function beginAuto(save: SaveData, auto: AutoSaveState, fromMs: number, world: AutoWorld): AutoStart {
  const moneyCents = Math.max(0, Math.round(save.money * 100));
  const [x, z] = save.pos, stay = readStay(save.lodging);
  if (stay?.inside && !stay.entrance) stay.entrance = { x, z };
  const same = auto.day && Math.hypot(auto.day.x - x, auto.day.z - z) < 5;
  const day: AutoDayState = newAutoDay({ x, z }, { ...auto.day, x, z, at: same ? auto.day!.at : '', stay });
  day.ticketUntilMs = Math.max(0, ...save.tickets.map((tk) => Math.round(resumeUntil(tk.until, save.time, fromMs / 1000) * 1000)));
  const facts = personFacts(world, { employment: save.jobs.employment, flat: save.flat, alcohol: save.alcohol }, moneyCents);
  if (save.flat?.inside || stay?.inside) {
    const home = autoHome(day, facts, fromMs);
    if (home) Object.assign(day, { x: home.x, z: home.z, at: 'home' });
    if (home && save.energy.rest === 'sleep') { const at = Math.max(fromMs, Math.ceil(save.energy.at)); day.bed = { fromMs: at, toMs: at + NIGHT_MS }; }
  }
  return { facts, run: {
    checkpoint: { atMs: fromMs, energy: { level: save.energy.level, at: fromMs, rest: 'awake' }, fitnessPoints: Math.max(0, save.skills?.fitness || 0),
      moneyCents, spentCents: auto.spentCents, seed: auto.seed, decision: auto.decision, usedOpportunityIds: [], active: null },
    day, plan: null, entries: [], limited: false,
  } };
}

/** Uložení se stavem postavy po zastaveném běhu. Dluh zůstává dluhem, postava jen nemá co utratit. */
export function settleAuto<T extends Omit<SaveData, 'v' | 'savedAt'>>(save: T, auto: AutoSaveState, run: AutoRun, facts: AutoFacts, nowMs: number, ticketKnownMs: number): T {
  const { checkpoint } = run, { stay, bed: _, ...day } = run.day;
  const debtCents = Math.min(0, Math.round(save.money * 100)), [x, z] = save.pos;
  const inside = !!autoHome(run.day, facts, nowMs) && run.day.at === 'home';
  const tickets = run.day.ticketUntilMs > nowMs && run.day.ticketUntilMs > ticketKnownMs
    ? [...save.tickets, { kind: '90' as const, until: run.day.ticketUntilMs / 1000 }] : save.tickets;
  const moved = Math.hypot(run.day.x - x, run.day.z - z) >= 1;
  return {
    ...save, tickets, money: (checkpoint.moneyCents + debtCents) / 100,
    energy: resumeEnergy({ ...checkpoint.energy, at: checkpoint.atMs, rest: 'awake' }, nowMs),
    auto: { ...auto, cursorMs: nowMs, decision: checkpoint.decision, spentCents: checkpoint.spentCents, usedOpportunityIds: [], active: null, day },
    ...(moved ? { pos: [run.day.x, run.day.z] as [number, number], height: undefined } : {}),
    ...(stay ? { lodging: { ...stay, inside: inside && !facts.flat } } : {}),
    ...(save.flat ? { flat: { ...save.flat, inside: inside && !!facts.flat } } : {}),
  };
}

/** Záznam do deníku ze seznamu činností. */
export function summarize(entries: AutoEntry[], o: { seed: number; fromMs: number; toMs: number; untilMs: number; before: number; after: number; missed: boolean; points: number[] }): AutoDiaryEntry {
  const sum = (pick: (e: AutoEntry) => number) => entries.reduce((n, e) => n + pick(e), 0);
  const span = (...whats: string[]) => sum((e) => whats.includes(e.what) ? e.toMs - e.fromMs : 0);
  return {
    id: `auto-${o.fromMs.toString(36)}-${o.toMs.toString(36)}-${o.seed.toString(36)}`, fromMs: o.fromMs, toMs: o.toMs, simulatedUntilMs: o.untilMs,
    energyBefore: o.before, energyAfter: o.after, sleepMs: span('sleep', 'nap'), workMs: span('work'),
    earnedCents: sum((e) => Math.max(0, e.moneyCents ?? 0)), spentCents: -sum((e) => Math.min(0, e.moneyCents ?? 0)),
    meters: sum((e) => e.meters ?? 0), rides: sum((e) => e.lines?.length ?? 0),
    ...(o.missed ? { missedShift: true as const } : {}), events: entries, ...(o.points.length ? { track: track(o.points) } : {}),
  };
}

/** null = není co počítat (vypnuto, rozdělaná činnost nebo hodiny posunuté zpět). `pause` pustí mezi dny ke slovu prohlížeč. */
export async function returnFromAbsence(save: SaveData, nowMs: number, world: AutoWorld, pause: () => Promise<void> = async () => {}): Promise<AutoReturn | null> {
  const auto = save.auto;
  if (!auto?.enabled || !auto.prefs || !Number.isSafeInteger(nowMs) || nowMs <= auto.cursorMs || autoBlocked(save)) return null;
  const fromMs = auto.cursorMs, limitMs = Math.min(nowMs, fromMs + ABSENCE_LIMIT_MS);
  const { facts, run: first } = beginAuto(save, auto, fromMs, world);
  const entries: AutoEntry[] = [], ticketKnownMs = first.day.ticketUntilMs;
  let run = first, points: number[] = [];
  while (run.checkpoint.atMs < limitMs && !run.limited) {
    const until = Math.min(limitMs, run.checkpoint.atMs + DAY_MS / 4);
    run = runAuto(run, until, facts, auto.prefs, 256, (plan) => {
      if (plan.trip && plan.opportunity.availableFromMs >= limitMs - DAY_MS) for (const leg of plan.trip.legs) points = points.concat(leg.points);
    });
    if (until === limitMs) run = stopAuto(run);
    joinEntries(entries, run.entries);
    await pause();
  }
  const next = settleAuto(save, auto, run, facts, nowMs, ticketKnownMs);
  if (nowMs - fromMs < SUMMARY_FROM_MS) return { save: next };
  const summary = summarize(entries, { seed: auto.seed, fromMs, toMs: nowMs, untilMs: run.checkpoint.atMs, before: save.energy.level, after: next.energy.level,
    missed: !!run.day.missed && run.day.missed !== auto.day?.missed, points });
  return { save: { ...next, auto: appendAutoDiary(next.auto!, summary) }, summary };
}
