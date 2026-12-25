// Lidé na zastávkách MHD (C2c #66), čistá logika bez three.js: kolik lidí čeká podle hodiny, kolik vystoupí,
// kdo nastoupí, kde má vůz dveře a kde se na nástupišti stojí. Systém `StopPeople.ts` ji používá pro zastávky
// v okolí hráče.

/** druh vozu, u jehož zastávek lidé čekají */
export type StopKind = 'tram' | 'bus' | 'trolleybus';

/**
 * Poptávka podle hodiny (0–1): ranní a odpolední špička, sedlo přes poledne, večer a v noci málo. Pražská MHD jezdí
 * denní provoz zhruba 4:30–24:00, v noci jen noční linky (počty dál krátí `activeLines`).
 */
export const STOP_DAY: readonly number[] = [
  0.18, 0.1, 0.06, 0.05, 0.1, 0.35, 0.7, 1, 0.95, 0.62, 0.5, 0.5,
  0.55, 0.55, 0.62, 0.8, 0.95, 1, 0.82, 0.62, 0.48, 0.4, 0.34, 0.26,
];

/** nejvýš tolik čekajících na jednom nástupišti */
export const MAX_WAIT: Record<StopKind, number> = { tram: 8, trolleybus: 6, bus: 6 };
/** nejvýš tolik vystupujících z jednoho vozu (v okolí hráče; skutečné počty jsou vyšší, ale postavy něco stojí) */
export const MAX_ALIGHT: Record<StopKind, number> = { tram: 5, trolleybus: 4, bus: 3 };

/** poptávka 0–1 v čase `hours` (desetinné hodiny, lineárně mezi celými hodinami) */
export function stopDemand(hours: number): number {
  const x = ((hours % 24) + 24) % 24, i = Math.floor(x), f = x - i;
  return STOP_DAY[i] + (STOP_DAY[(i + 1) % 24] - STOP_DAY[i]) * f;
}

/**
 * Cílový počet čekajících na nástupišti: poptávka podle hodiny × strop druhu × váha podle počtu linek, které tu
 * právě jezdí (bez jedoucí linky nikdo nečeká). `weather` 0–1 (déšť a mráz lidi z ulic ubírají, viz chodci).
 */
export function waitingTarget(hours: number, kind: StopKind, activeLines: number, weather = 1): number {
  if (activeLines <= 0) return 0;
  const lines = Math.min(1, 0.55 + 0.15 * activeLines);
  const w = Math.max(0.5, Math.min(1, weather));
  return Math.round(MAX_WAIT[kind] * stopDemand(hours) * lines * w);
}

/** počet vystupujících z vozu, který právě zastavil (`r` = náhodné číslo 0–1) */
export function alightCount(hours: number, kind: StopKind, r: number): number {
  const d = stopDemand(hours);
  return Math.min(MAX_ALIGHT[kind], Math.floor(MAX_ALIGHT[kind] * d * (0.35 + r * 0.9)));
}

/**
 * Linky, kterými čekající člověk může jet: bitová maska indexů linek nástupiště (nejvýš 31). Vybírá se jen z linek,
 * které právě jezdí (`active`, ve dne ne noční), jedna až tři (víc linek často vede stejným směrem). `r1`, `r2` = 0–1.
 */
export function pickRoutes(active: readonly number[], r1: number, r2: number): number {
  if (!active.length) return 0;
  const n = Math.min(active.length, 1 + Math.floor(r2 * 2.6));
  const start = Math.min(active.length - 1, Math.floor(r1 * active.length));
  let mask = 0;
  for (let k = 0; k < n; k++) mask |= 1 << (active[(start + k) % active.length] & 31);
  return mask;
}

/**
 * Kdo z čekajících nastoupí do vozu linky `route` (index linky nástupiště): všichni, kdo tou linkou můžou jet
 * (maska `routes`, viz `pickRoutes`). Ostatní zůstanou, kdo už nastupuje, se nepočítá znovu. Vrací indexy do `waiting`.
 */
export function boarders(waiting: readonly { routes: number; boarding?: boolean }[], route: number): number[] {
  const out: number[] = [];
  if (route < 0) return out;
  const bit = 1 << (route & 31);
  for (let i = 0; i < waiting.length; i++) if (!waiting[i].boarding && waiting[i].routes & bit) out.push(i);
  return out;
}

/**
 * Dveře vozu jako vzdálenosti za čelem soupravy (m). Souprava = `parts` vozů délky `partLen` s mezerou `gap`.
 * Tramvaj a trolejbus mají dveře zhruba po 6–7 m, autobus troje (přední, prostřední, zadní).
 */
export function doorOffsets(kind: StopKind, partLen: number, parts = 1, gap = 0): number[] {
  const out: number[] = [];
  for (let k = 0; k < parts; k++) {
    const front = k * (partLen + gap);
    if (kind === 'bus' || partLen < 13) {
      for (const f of [0.17, 0.52, 0.86]) out.push(front + f * partLen);
    } else {
      const n = Math.max(3, Math.round(partLen / 6.5));
      for (let i = 0; i < n; i++) out.push(front + 2.2 + (i * (partLen - 4.4)) / (n - 1));
    }
  }
  return out;
}

/** index nejbližších dveří k bodu `s` podél vozu (dveře `doors` jako vzdálenosti za čelem) */
export function nearestDoor(doors: readonly number[], along: number): number {
  let best = 0, bd = Infinity;
  for (let i = 0; i < doors.length; i++) { const d = Math.abs(doors[i] - along); if (d < bd) { bd = d; best = i; } }
  return best;
}

/**
 * Místo čekání `i` na nástupišti: vzdálenost za označníkem (podél koleje proti směru jízdy, kde zastaví vůz)
 * a odstup od osy koleje. Místa se střídají podél celé délky vozu, aby lidé nestáli v hloučku u označníku.
 */
export function waitSlot(i: number, kind: StopKind, r: number): { along: number; side: number } {
  const len = kind === 'tram' ? 26 : kind === 'trolleybus' ? 15 : 11;
  const golden = (i * 0.618034) % 1;
  return { along: 1.5 + golden * len + (r - 0.5) * 1.2, side: 2.6 + r * 0.9 };
}

/** prodleva do příchodu dalšího čekajícího (s): čím víc chybí do cíle, tím dřív */
export function arrivalDelay(target: number, current: number, r: number): number {
  if (current >= target) return Infinity;
  return 2 + r * 6 + 6 / Math.max(1, target - current);
}
