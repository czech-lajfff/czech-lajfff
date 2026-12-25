import { cleanDrive, settleRating, type DrivingLoss } from './rating';
// Jediným zdrojem času a pozorování světa je vstup adaptéru. Žádné účinky na hru.
export interface Point { readonly x: number; readonly z: number }
interface Zone extends Point { readonly radius: number }
export type Objective =
  | { kind: 'confirm' } // jednorázová akce ověřená adaptérem
  | { kind: 'coverage'; minimum: number; maxSpeed: number }
  | { kind: 'goTo'; at: Zone; maxSpeed?: number }
  | { kind: 'interactHold'; at: Zone; seconds: number; /** přerušená práce se neztratí */ keep?: boolean }
  | { kind: 'carry'; from: Zone; to: Zone }
  | { kind: 'escort'; at: Zone; radius: number; seconds: number; count: number } // hráč v zóně, doprovod v dosahu hráče
  | { kind: 'follow'; targetId: string; radius: number; seconds: number };

export interface Offer {
  readonly id: string;
  readonly kind: string;
  readonly objectives: readonly Objective[];
  readonly limit: number; // simulační sekundy
  readonly base: number; // Kč
  readonly vehicleId?: string;
  /** kroky vázané na vozidlo, při nichž lze bezpečně pokračovat pěšky (např. kontrola pacienta) */
  readonly footSteps?: readonly number[];
  readonly footOnly?: boolean;
}
export interface Rating {
  stars: number; pay: number; tip: number;
  /** Zaručená část odměny (např. odpracovaná mzda), kterou škoda nesníží; do výsledku se nepřenáší. */
  protectedPay?: number;
  /** Zákazník zakázku zrušil: hodnotí ji, ale za splněnou se nepočítá. */
  cancelled?: true;
}
export interface Mission extends Offer, Readonly<DrivingLoss> {
  readonly state: 'offered' | 'active' | 'done' | 'failed';
  readonly step: number;
  readonly clock: number;
  /** odpracované sekundy podle hodin, základ hodinové mzdy; `clock` jde krokem simulace a hlídá lhůtu jízdy */
  readonly worked: number;
  readonly progress: number; // souvislé sekundy aktuálního kroku
  readonly carrying: boolean;
  readonly damage: number; // součet škod v Kč
  readonly rating: Rating | null;
  readonly failure?: 'mode' | 'timeout' | 'cancelled';
}
export type Mode = { kind: 'vehicle'; id: string } |
  { kind: 'foot' | 'interior' | 'metro' | 'transitPassenger' | 'plane' | 'sunk' };

export interface Sample extends Partial<DrivingLoss> {
  mode: Mode;
  dt: number;
  /** kolik mezitím ušly hodiny, když se liší od kroku simulace; podle nich jdou odpočty na místě */
  work?: number;
  position: Point;
  speed?: number;
  holding?: boolean;
  confirmed?: boolean;
  handleCargo?: boolean; // hrana stisku, nikoli stav držené klávesy
  escorts?: readonly Point[];
  target?: { id: string; position: Point };
  damage?: number; // starší adaptér: nerozlišená škoda na vozidle
  coverage?: number; // podíl z unikátní délky trasy (měří adaptér)
  submitCoverage?: boolean;
}

function allowed(m: Mission, mode: Mode): boolean {
  if (m.vehicleId !== undefined) return (mode.kind === 'vehicle' && mode.id === m.vehicleId) ||
    (mode.kind === 'foot' && m.footSteps?.includes(m.step) === true);
  return mode.kind === 'foot' || (!m.footOnly && mode.kind === 'vehicle');
}

const near = (a: Point, b: Point, radius: number) => Math.hypot(a.x - b.x, a.z - b.z) <= radius;
const inside = (p: Point, z: Zone) => near(p, z, z.radius);
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const nonnegative = (n: number) => Number.isFinite(n) && n >= 0;

function offer(o: Offer): Mission {
  if (o.footSteps && (!Array.isArray(o.footSteps) || o.footSteps.some(s => !Number.isSafeInteger(s) || s < 0 || s >= o.objectives.length) ||
      new Set(o.footSteps).size !== o.footSteps.length)) throw new RangeError('Neplatné pěší kroky');
  if (o.objectives.some(goal => goal.kind === 'coverage' &&
      (!(goal.minimum > 0 && goal.minimum <= 1) || !nonnegative(goal.maxSpeed))))
    throw new RangeError('Neplatný cíl pokrytí');
  if (!o.objectives.length || !nonnegative(o.base) || !Number.isFinite(o.limit) || o.limit <= 0)
    throw new RangeError('Neplatné parametry nabídky');
  for (const goal of o.objectives) {
    const zones = goal.kind === 'carry' ? [goal.from, goal.to] : 'at' in goal ? [goal.at] : [];
    if (zones.some(z => !Number.isFinite(z.x) || !Number.isFinite(z.z) || !nonnegative(z.radius)) ||
        (goal.kind === 'goTo' && goal.maxSpeed !== undefined && !nonnegative(goal.maxSpeed)) ||
        ('seconds' in goal && (!Number.isFinite(goal.seconds) || goal.seconds <= 0)) ||
        ((goal.kind === 'follow' || goal.kind === 'escort') && !nonnegative(goal.radius))) throw new RangeError('Neplatný cíl');
    if (goal.kind === 'escort' && (!Number.isSafeInteger(goal.count) || goal.count < 1)) throw new RangeError('Neplatný doprovod');
  }
  return { ...o, state: 'offered', step: 0, clock: 0, worked: 0, progress: 0, carrying: false, ...cleanDrive(), damage: 0, rating: null };
}

/** Nahradí nedokončené cíle (např. po rozhodnutí na místě); hotové kroky musí zůstat stejné. */
function replan(m: Mission, objectives: readonly Objective[], footSteps = m.footSteps, limit = m.limit): Mission {
  if (m.state !== 'active') return m;
  if (objectives.length <= m.step || m.objectives.slice(0, m.step).some((goal, i) => goal !== objectives[i]))
    throw new RangeError('Změna hotových kroků');
  offer({ id: m.id, kind: m.kind, objectives, limit, base: m.base, vehicleId: m.vehicleId, footSteps });
  return { ...m, objectives, footSteps, limit, progress: 0 };
}

function accept(m: Mission, mode: Mode): Mission {
  return m.state === 'offered' && allowed(m, mode) ? { ...m, state: 'active' } : m;
}

function fail(m: Mission, failure: NonNullable<Mission['failure']>): Mission {
  return { ...m, state: 'failed', failure, carrying: false, progress: 0 };
}

// Výchozí sazba nových výjezdů: náhrada škod nejvýše do základní odměny;
// časová rezerva, prudké manévry a poškození rozhodují o hvězdách a spropitném.
function evaluate(m: Mission): Rating {
  const stars = m.clock <= m.limit * 0.8 ? 5 : 4;
  return { stars, pay: Math.round(m.base), tip: Math.round(m.base * (stars === 5 ? 0.2 : 0.1)) };
}

function advance(m: Mission, s: Sample, rate: (m: Mission) => Rating = evaluate): Mission {
  if (m.state !== 'active') return m;
  if (!allowed(m, s.mode)) return fail(m, 'mode');
  const rough = s.roughEvents ?? 0, vehicleDamage = s.vehicleDamage ?? 0, propertyDamage = s.propertyDamage ?? 0,
    impacts = s.impacts ?? 0, redLights = s.redLights ?? 0, legacy = s.damage ?? 0, work = s.work ?? s.dt;
  if (!nonnegative(s.dt) || !nonnegative(work) || !nonnegative(vehicleDamage) || !nonnegative(propertyDamage) || !nonnegative(legacy) ||
      !count(rough) || !count(impacts) || !count(redLights))
    throw new RangeError('Neplatný krok simulace');
  const clock = m.clock + s.dt;
  if (clock > m.limit) return fail({ ...m, clock: m.limit }, 'timeout');

  const next = { ...m, clock, worked: m.worked + work, roughEvents: m.roughEvents + rough, impacts: m.impacts + impacts, redLights: m.redLights + redLights,
    vehicleDamage: m.vehicleDamage + vehicleDamage + legacy, propertyDamage: m.propertyDamage + propertyDamage,
    damage: m.damage + legacy + vehicleDamage + propertyDamage };
  const g = m.objectives[m.step];
  let complete: boolean;
  switch (g.kind) {
    case 'confirm': complete = s.confirmed === true; break;
    case 'coverage': {
      const covered = s.coverage ?? 0;
      complete = !!s.submitCoverage && covered >= g.minimum && covered <= 1 && (s.speed ?? Infinity) < g.maxSpeed;
      break;
    }
    case 'goTo': complete = inside(s.position, g.at) && (g.maxSpeed === undefined || (s.speed ?? Infinity) < g.maxSpeed); break;
    case 'carry':
      complete = m.carrying && !!s.handleCargo && inside(s.position, g.to);
      if (s.handleCargo && inside(s.position, g.from)) next.carrying = true;
      break;
    case 'interactHold':
    case 'escort':
    case 'follow': {
      const inContact = g.kind === 'interactHold' ? s.holding && inside(s.position, g.at)
        : g.kind === 'escort' ? inside(s.position, g.at) && s.escorts?.length === g.count &&
          s.escorts.every(p => near(s.position, p, g.radius))
        : s.target && s.target.id === g.targetId && near(s.position, s.target.position, g.radius);
      next.progress = inContact ? m.progress + work : g.kind === 'interactHold' && g.keep ? m.progress : 0;
      complete = next.progress >= g.seconds;
      break;
    }
  }
  if (!complete) return next;
  next.step++;
  next.progress = 0;
  next.carrying = false;
  return next.step === m.objectives.length ? { ...next, state: 'done', rating: settleRating(rate(next), next) } : next;
}

/** Výplata je účinkem přechodu, nikoli každého čtení hotové mise. */
function payout(before: Mission, after: Mission): number {
  return before.id === after.id && before.state === 'active' && after.state === 'done' && after.rating
    ? after.rating.pay + after.rating.tip : 0;
}

export const MissionRunner = { offer, accept, advance, payout, replan,
  expire: (m: Mission): Mission => m.state === 'active' ? fail(m, 'timeout') : m,
  cancel: (m: Mission): Mission => m.state === 'active' || m.state === 'offered' ? fail(m, 'cancelled') : m,
};
