// Rozvrh novoročního ohňostroje z Letné (čistá logika, testy v tests/unit/fireworkShow.test.ts). Čas `t` jsou sekundy
// od půlnoci 1. 1.; rozvrh má pevné semínko, takže stejný čas dá vždy stejný obraz a jde ho přehrát i od prostředka.
import { mulberry32 } from '../core/util';
import { toLocal } from '../geo/proj';

export const SHOW_SECONDS = 600;
/** o kolik dřív před půlnocí efekt vznikne (s): programy se stihnou přeložit a dřív se nepřekládají vůbec */
export const SHOW_PREPARE_SECONDS = 120;
/** poslední minuta je nejhustší */
export const FINALE_FROM = SHOW_SECONDS - 60;
/** nejvíc pum najednou na obloze (velikost polí v shaderu) */
export const MAX_SHELLS = 40;

export const SHELL = { peony: 0, comet: 1, willow: 2, ring: 3, twoColor: 4, crackle: 5 } as const;
/** jak dlouho hoří jiskry po výbuchu (s), podle druhu */
export const SHELL_LIFE = [2.4, 3.2, 4.8, 2.4, 2.6, 2.6] as const;
export const SHELL_COLORS = 8;

export interface Shell {
  /** start rakety, výbuch a konec jisker (s od půlnoci) */
  launch: number;
  burst: number;
  end: number;
  /** odpal na Letné a místo výbuchu; `y` výbuchu je výška nad hladinou */
  from: [number, number];
  at: [number, number, number];
  type: number;
  /** poloměr koule (m) */
  radius: number;
  colors: [number, number];
  seed: number;
  cityDetail?: { height: number; radius: number };
}

/** odpaliště podél západní části Letenských sadů kolem Hanavského pavilonu, aby byl z Karlova mostu v jednom záběru s Hradem */
const WEST = toLocal(50.09455, 14.4064), EAST = toLocal(50.09495, 14.4150);
/** podíl druhů pum v pořadí `SHELL`; prstence jsou vzácné */
const SHARE = [0.3, 0.16, 0.19, 0.06, 0.19, 0.1];

export function buildShow(seed = 2027): Shell[] {
  const rnd = mulberry32(seed);
  const shells: Shell[] = [];
  const add = (burst: number, rise: number) => {
    const k = rnd(), x = WEST[0] + (EAST[0] - WEST[0]) * k, z = WEST[1] + (EAST[1] - WEST[1]) * k;
    let pick = rnd(), type = 0;
    while (type < SHARE.length - 1 && pick >= SHARE[type]) pick -= SHARE[type++];
    const color = Math.floor(rnd() * SHELL_COLORS);
    const gold = type === SHELL.willow;
    shells.push({
      launch: burst - rise, burst, end: burst + SHELL_LIFE[type],
      from: [x, z],
      // nad hladinou a jižně od odpaliště, tedy nad Vltavou
      at: [x + (rnd() - 0.5) * 120, 130 + rnd() * 140, z + 60 + rnd() * 110],
      // většina koulí je menší, občas velká
      type, radius: type === SHELL.ring ? 55 + rnd() * 30 : 75 + rnd() * rnd() * 95,
      colors: [gold ? 0 : color, gold ? 0 : (color + 1 + Math.floor(rnd() * (SHELL_COLORS - 1))) % SHELL_COLORS],
      seed: rnd(),
    });
  };
  // o půlnoci úvodní salva: rakety vzlétnou těsně před ní a vybuchnou hned
  for (let i = 0; i < 9; i++) add(0.15 + i * 0.12, 2.4);
  let t = 2.2;
  while (t < FINALE_FROM) {
    const waveEnd = Math.min(FINALE_FROM, t + 22 + rnd() * 26), pace = 0.55 + rnd() * 0.7;
    while (t < waveEnd) {
      add(t + 1, 2.4 + rnd());
      if (rnd() < 0.2) add(t + 1.12, 2.6);
      t += pace * (0.6 + rnd() * 0.8);
    }
    t += 3 + rnd() * 4;
  }
  // finále
  for (t = FINALE_FROM; t < SHOW_SECONDS - 4; t += 0.17 + rnd() * 0.14) add(t, 2 + rnd());
  return shells.sort((a, b) => a.launch - b.launch);
}

/** nejsilnější přisvícení okolí (z 1) */
export const FLASH_MAX = 0.3;

/**
 * Přisvícení okolí v čase `t`. Jeden výbuch přidá pomalu (0,5 s) a pomalu ubere (do 2,4 s), takže se při hustém
 * programu příspěvky sejdou v téměř stálé světlo: celý obraz neblikne víc než několikrát za půl minuty (fotosenzitivita).
 */
export function showFlash(shells: readonly Shell[], t: number, active: Int16Array, count: number): number {
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const age = t - shells[active[i]].burst;
    if (age <= 0 || age >= 2.4) continue;
    const up = Math.min(1, age / 0.5), down = Math.max(0, (age - 0.5) / 1.9);
    sum += up * up * (3 - 2 * up) * (1 - down * down * (3 - 2 * down));
  }
  return FLASH_MAX * (1 - Math.exp(-sum * 0.55));
}

/** kdy se začíná a přestává kreslit */
export const showStart = (shells: readonly Shell[]): number => shells[0].launch;
export const showEnd = (shells: readonly Shell[]): number => shells.reduce((m, s) => Math.max(m, s.end), 0);

/** sekundy od půlnoci 1. 1.; mimo 31. 12. a 1. 1. `null` */
export function showTime(month: number, day: number, seconds: number): number | null {
  if (month === 1 && day === 1) return seconds;
  if (month === 12 && day === 31) return seconds - 86400;
  return null;
}

/** indexy pum, které jsou v čase `t` na obloze; nejstarší nad kapacitu vypadnou. Vrací jejich počet. */
export function activeShells(shells: readonly Shell[], t: number, out: Int16Array, burstsFirst = false): number {
  let lo = 0, hi = shells.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (shells[mid].launch <= t) lo = mid + 1; else hi = mid; }
  let n = 0;
  // raketa i jiskry dohromady netrvají déle než 9 s
  let first = lo;
  if (burstsFirst) {
    for (; first > 0 && t - shells[first - 1].launch < 9; first--) {
      const i = first - 1, s = shells[i];
      if (s.burst <= t && s.end > t && n < out.length) out[n++] = i;
    }
  }
  for (let i = lo - 1; i >= first && n < out.length; i--) {
    if (shells[i].burst > t) out[n++] = i;
  }
  if (!burstsFirst) {
    for (let i = lo - 1; i >= 0 && n < out.length && t - shells[i].launch < 9; i--) {
      if (shells[i].end > t) out[n++] = i;
    }
  }
  return n;
}
