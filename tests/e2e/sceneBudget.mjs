// Absolutní stropy scény pro tests/e2e/budget.mjs (kvalita medium, 1280 × 720). Zdroj: tabulka „Společné stropy“
// v docs/PLAN-F5.md; 600 m a průlet nad okolím mají jen stropy z CLAUDE.md (≤ 150 draw callů, ≤ 400k trojúhelníků).
// Čísla nezávisí na GPU (renderer.info), proto se kontrolují i v CI se SwiftShaderem.
// calls/tris = hlavní průchod, shadowCalls/shadowTris = stínový průchod (renderer.shadowMap.render).

/** @typedef {{ calls?: number, tris?: number, shadowCalls?: number, shadowTris?: number }} Caps */
/** @typedef {{ calls: number, tris: number, shadowCalls: number, shadowTris: number }} Measured */

/** stropy podle druhu měřeného bodu */
export const SCENE_CAPS = {
  /** centrum (a průjezd v perf.mjs) */
  center: { calls: 105, tris: 380_000, shadowCalls: 50, shadowTris: 100_000 },
  /** průlet 150 a 250 m */
  flight: { calls: 120, tris: 390_000, shadowCalls: 50, shadowTris: 100_000 },
  /** průlet 600 m a nad okolím (CLAUDE.md) */
  high: { calls: 150, tris: 400_000 },
  /** noc v centru (světla aut) */
  night: { calls: 108, tris: 380_000, shadowCalls: 50 },
  /** déšť v centru (deštníky) */
  rain: { calls: 108, tris: 385_000, shadowCalls: 50 },
  /** Silvestr na Staroměstském náměstí a na mostě (po #115 346–349k / 313–316k, dřív strop 395k) */
  newYear: { calls: 115, tris: 380_000, shadowCalls: 50 },
};

/**
 * Dočasné výjimky pro jednotlivé body (`id` bodu v budget.mjs → přepsané stropy a důvod). Smí sem jen hodnota,
 * kterou main při zavedení stropu nesplnil: naměřená hodnota + rezerva, s odkazem na issue, které ji má srazit.
 * @type {Record<string, Caps & { note: string }>}
 */
export const CAP_OVERRIDES = {
  'newYear:old-town': { tris: 400_000, note: 'Silvestr na Staroměstském nám. kolísá s pohybem davu 371–383k (CI 12/2026); rozptyl změřit a vrátit na 380k, #260' },
};

/** výsledné stropy bodu: druh + případná dočasná výjimka */
export function capsFor(kind, id, overrides = CAP_OVERRIDES) {
  const base = SCENE_CAPS[kind];
  if (!base) throw new Error(`neznámý druh bodu: ${kind}`);
  const o = overrides[id];
  if (!o) return { ...base };
  const { note: _note, ...rest } = o;
  return { ...base, ...rest };
}

const LABELS = { calls: 'draw', tris: 'tris', shadowCalls: 'stín draw', shadowTris: 'stín tris' };
const KEYS = /** @type {const} */ (['calls', 'tris', 'shadowCalls', 'shadowTris']);
const fmt = (key, v) => (key.endsWith('ris') ? `${(v / 1000).toFixed(0)}k` : String(v));

/**
 * porovná naměřené maximum se stropy; měřená veličina bez stropu se jen vypíše
 * @param {Measured} m
 * @param {Caps} caps
 */
export function checkScene(m, caps) {
  const items = KEYS.map((key) => {
    const cap = caps[key];
    return { key, value: m[key], cap, ok: cap === undefined || m[key] <= cap };
  });
  return { ok: items.every((i) => i.ok), items };
}

/** řádek výpisu: „draw 86 (≤ 105), tris 320k (≤ 380k), stín draw 38 (≤ 50), stín tris 70k“, ✗ u překročení */
export function formatCheck(res) {
  return res.items
    .map((i) => `${LABELS[i.key]} ${fmt(i.key, i.value)}${i.cap === undefined ? '' : ` (≤ ${fmt(i.key, i.cap)})`}${i.ok ? '' : ' ✗'}`)
    .join(', ');
}
