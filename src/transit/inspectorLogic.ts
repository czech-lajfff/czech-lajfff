// Přepravní kontrola PID: doklady cestujících, jejich platnost, mzda a hodnocení směny. Podklady: docs/REVIZOR.md.
const MIN = 60_000, DAY = 86_400_000;

/** Hrubá hodinová mzda (Kč): medián 44 610 Kč (2025, celá ČR) / 174 h. Podíl z přirážek se nevyplácí. */
export const INSPECTOR_HOURLY = 256;
/** přirážka zaplacená na místě a do 15 dnů (Praha, od 1. 1. 2026) */
export const SURCHARGE = { onSpot: 1200, within15: 1500 } as const;
/** podíl udělených přirážek na zkontrolovaných, DPP 2025: 253 334 z 8 070 580 */
export const FARE_DODGE_RATE = 253_334 / 8_070_580;
/** po této době bez kontroly se další čas do mzdy nepočítá (s) */
export const IDLE_LIMIT = 600;
/** nejméně tolik lidí a vozů, aby směna platila do kariéry */
export const SHIFT_MIN = { checked: 20, vehicles: 3 } as const;
/** platnost končí nebo začíná nejméně tak daleko od kontroly, aby se během ní nezměnila */
const MARGIN = 5;

export type FareGroup = 'adult' | 'senior' | 'teen' | 'child';
/** Časy jsou „naivní“ milisekundy pražského času (Date.UTC z místního data a hodin). */
export type FareDoc =
  | { kind: 'coupon'; from: number; to: number }
  | { kind: 'paper'; at: number; minutes: number }
  | { kind: 'unstamped'; minutes: number }
  | { kind: 'mobile'; from: number; to: number }
  | { kind: 'age'; born: number }
  | { kind: 'child'; age: number }
  | { kind: 'noProof' }
  | { kind: 'none' };

export const naiveTime = (d: { y: number; m: number; d: number }, seconds: number): number =>
  Date.UTC(d.y, d.m - 1, d.d) + Math.floor(seconds) * 1000;

/** celé roky k danému dni */
export function ageOn(born: number, now: number): number {
  const b = new Date(born), n = new Date(now);
  const before = n.getUTCMonth() < b.getUTCMonth() || (n.getUTCMonth() === b.getUTCMonth() && n.getUTCDate() < b.getUTCDate());
  return n.getUTCFullYear() - b.getUTCFullYear() - Number(before);
}

/** Platí doklad v Praze v čase `now`? Kupon platí celé dny, dítě do 10 let nic neprokazuje. */
export function docValid(doc: FareDoc, now: number): boolean {
  switch (doc.kind) {
    case 'coupon': return now >= doc.from && now < doc.to + DAY;
    case 'paper': return now >= doc.at && now <= doc.at + doc.minutes * MIN;
    case 'mobile': return now >= doc.from && now <= doc.to;
    case 'age': { const age = ageOn(doc.born, now); return age < 15 || age >= 65; }
    case 'child': return doc.age < 10;
    default: return false;
  }
}

/** Skupina podle postavy: dítě do 136 cm bereme jako mladší 10 let. */
export function fareGroup(kind: 'adult' | 'child' | 'senior', height: number): FareGroup {
  return kind === 'child' ? (height < 1.36 ? 'child' : 'teen') : kind;
}

/** Věk dítěte podle výšky postavy, zhruba medián českých dětí: 116 cm v 6 letech, 144 cm v 11 (odhad). */
export const childAge = (height: number): number => Math.max(5, Math.min(11, Math.round(6 + (height - 1.16) / 0.056)));

/** Doklad cestujícího; věk dítěte odpovídá výšce postavy. Podíl neplatných odpovídá statistice DPP, poměr druhů jízdenek je odhad. */
export function makeDoc(group: FareGroup, now: number, rnd: () => number, height: number): FareDoc {
  const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const today = Math.floor(now / DAY) * DAY;
  if (group === 'child') return { kind: 'child', age: Math.min(9, childAge(height)) };
  const bad = rnd() < FARE_DODGE_RATE;
  if (group !== 'adult') {
    // dětské postavy jsou nejvýš jedenáctileté, na patnáct nevypadá žádná; senior může být těsně mimo nárok
    if (bad && (group === 'teen' || rnd() < 0.5)) return { kind: 'noProof' };
    const age = group === 'teen' ? Math.max(10, childAge(height)) : bad ? 64 : int(65, 84), d = new Date(today);
    return { kind: 'age', born: Date.UTC(d.getUTCFullYear() - age, d.getUTCMonth(), d.getUTCDate()) - int(1, 360) * DAY };
  }
  const minutes = [30, 90, 90, 1440][int(0, 3)], pick = rnd();
  if (bad) {
    if (pick < 0.35) return { kind: 'none' };
    if (pick < 0.5) return { kind: 'unstamped', minutes };
    if (pick < 0.7) { const to = today - int(1, 20) * DAY; return { kind: 'coupon', from: to - 29 * DAY, to }; }
    if (pick < 0.85) return { kind: 'paper', at: now - (minutes + int(MARGIN, 50)) * MIN, minutes };
    // jízdenka v telefonu koupená až při kontrole začne platit později
    const from = now + int(MARGIN, 20) * MIN;
    return { kind: 'mobile', from, to: from + minutes * MIN };
  }
  if (pick < 0.7) {
    const days = [30, 90, 365][int(0, 2)], from = today - int(0, days - 1) * DAY;
    return { kind: 'coupon', from, to: from + (days - 1) * DAY };
  }
  const at = now - int(1, minutes - MARGIN) * MIN;
  return pick < 0.85 ? { kind: 'mobile', from: at, to: at + minutes * MIN } : { kind: 'paper', at, minutes };
}

/** Hvězdy podle přesnosti. Neoprávněná přirážka váží dvakrát víc než přehlédnutý černý pasažér. */
export function inspectorStars(checked: number, missed: number, wronged: number): number {
  const ok = checked > 0 ? 1 - (missed + 2 * wronged) / checked : 0;
  return ok >= 0.98 ? 5 : ok >= 0.95 ? 4 : ok >= 0.9 ? 3 : ok >= 0.8 ? 2 : 1;
}

export const inspectorPay = (seconds: number): number => Math.round(INSPECTOR_HOURLY * seconds / 3600);

/** Které vozy smí revizor kontrolovat: tramvaje hned, od II. stupně i autobusy a trolejbusy. */
export const inspectorMode = (kind: string, rank: number): boolean =>
  kind === 'tram' || (rank >= 2 && (kind === 'bus' || kind === 'trolleybus'));

/** odstupy revizora od cestujícího (m) podle pořadí: z dálky je v záběru celá postava i vůz kolem ní */
const REACH = { standing: [1.7, 1.35, 1.1], seated: [1.35, 1.1] };
/** bližší postavu kamera skrývá */
const NEAREST = 0.85;
/** postavu takhle blízko u kamery vůz nekreslí, nemůže tedy nic zakrýt */
const HIDDEN = 0.55;

interface Spot { readonly x: number; readonly z: number }
/** Stojí člověk v místě `p` mezi revizorem a kontrolovaným? */
export function blocksView(p: Spot, from: Spot, to: Spot): boolean {
  const dx = to.x - from.x, dz = to.z - from.z, len2 = dx * dx + dz * dz || 1, f = ((p.x - from.x) * dx + (p.z - from.z) * dz) / len2;
  return f > 0 && f < 1 && Math.hypot(p.x - from.x, p.z - from.z) > HIDDEN && Math.hypot(p.x - from.x - f * dx, p.z - from.z - f * dz) < 0.4;
}

/**
 * Kde stojí revizor: v uličce před obličejem cestujícího. Vstup i výstup v souřadnicích článku vozu, `half` = polovina
 * délky, `turn` = kam se cestující dívá, `others` = stojící kolem. Ke stojícímu může revizor i zezadu, otočí se k němu;
 * sedící zůstává čelem dopředu, proto u něj revizor před čelní stěnou jen přistoupí blíž. Stojí-li někdo mezi nimi,
 * přejde na druhou stranu nebo před něj.
 */
export function besidePassenger(x: number, z: number, turn: number, half: number, standing: boolean, others: readonly Spot[] = []): { x: number; z: number; turn: number } {
  const along = (r: number) => Math.sqrt(Math.max(0, r * r - x * x));
  const ahead = Math.cos(turn) < -0.01 ? -1 : 1, near = along(NEAREST), at = { x, z };
  const spot = (dz: number) => ({ x: 0, z: z + dz, turn: Math.atan2(x, -dz) });
  for (const r of standing ? REACH.standing : REACH.seated) for (const dir of standing ? [ahead, -ahead] : [ahead]) {
    const dz = Math.max(near, along(r));
    if (dz > half - 1 - dir * z) continue;
    const s = spot(dir * dz);
    if (!others.some((o) => blocksView(o, s, at))) return s;
  }
  const back = standing && half - 1 - ahead * z < near;
  return spot((back ? -ahead : ahead) * near);
}

/** Směr kontrolovaného: stojící se otočí k revizorovi celý, sedící jen natočí trup. */
export function facingInspector(facing: number, dx: number, dz: number, standing: boolean): number {
  const to = Math.atan2(dx, dz);
  if (standing) return to;
  const off = Math.atan2(Math.sin(to - facing), Math.cos(to - facing));
  return facing + Math.max(-0.5, Math.min(0.5, off));
}

export interface InspectorShift {
  /** placený čas (s) */ paid: number;
  checked: number; missed: number; wronged: number;
  /** udělené přirážky */ fined: number;
  vehicles: number;
}
export const newShift = (): InspectorShift => ({ paid: 0, checked: 0, missed: 0, wronged: 0, fined: 0, vehicles: 0 });

/** Rozdělaná směna z uložené pozice; poškozený záznam se zahodí. */
export function readShift(raw: unknown): InspectorShift | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  const r = raw as Record<string, unknown>, out = newShift();
  if (typeof r.paid !== 'number' || !(r.paid >= 0 && r.paid <= 86_400)) return;
  out.paid = r.paid;
  for (const k of ['checked', 'missed', 'wronged', 'fined', 'vehicles'] as const) {
    const v = r[k];
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) return;
    out[k] = v;
  }
  return out.missed + out.wronged + out.fined <= out.checked && out.vehicles <= out.checked ? out : undefined;
}
