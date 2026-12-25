// Zprávy společné procházky (#1226): sdílí je prohlížeč (src/multiplayer) i místní server (server/spolu).
// Řídicí zprávy jsou krátké JSON texty, stav postav a vozidel binární rozdíly. Bez závislostí, bez DOM i Node API.
//
// Stav jedné osoby je pole celých čísel (FIELDS). Rozdíl = maska změněných polí a u každého pole přírůstek
// v proměnné délce (zigzag + varint). Plný stav je rozdíl proti ZERO_STATE, proto stačí jeden kodek.
// Přenos musí být spolehlivý a v pořadí (WebSocket); jinak by se rozdíly rozešly.

export const PROTOCOL_VERSION = 3;
/** krok odesílání klienta i rozesílání serveru (ms) */
export const TICK_MS = 50;
/** stojící člověk posílá jen známku života (ms) */
export const KEEPALIVE_MS = 1000;
export const MAX_PEOPLE = 8;
export const MAX_NAME = 20;
/** největší přijatá binární zpráva klienta a největší řídicí zpráva (bajty) */
export const MAX_STATE_BYTES = 96;
export const MAX_CONTROL_BYTES = 1024;
/** jediná větší zpráva: společné počasí (řada po hodinách, asi 5 kB) */
export const MAX_WEATHER_BYTES = 16 * 1024;

/** pořadí polí = pořadí bitů masky; nové pole patří na konec a zvyšuje PROTOCOL_VERSION */
export const FIELDS = ['t', 'x', 'y', 'z', 'heading', 'speed', 'pose', 'vehicle', 'body', 'paint', 'pitch', 'roll', 'steer', 'flags', 'still',
  'space', 'place', 'unit', 'seat'];
/** index pole podle jména */
export const F = Object.freeze(Object.fromEntries(FIELDS.map((name, i) => [name, i])));

/**
 * V jakém prostoru stav platí (pole `space`); pořadí je součást protokolu, nové položky jen na konec.
 * `place` prostor blíže určuje (0 = nesdílí se): interiér = číslo z `placeId(id interiéru)`, vozidlo = `vehicleId(id řidiče, unit)`,
 * spoj MHD = `placeId(den, číslo spoje)`. `unit` = pořadové číslo vozidla, které člověk právě řídí, `seat` = sedadlo.
 * Poloha uvnitř vozidla a spoje je vůči němu, v interiéru v jeho souřadnicích. Zatím se posílá jen '' a 'city'.
 */
export const SPACES = Object.freeze(['', 'city', 'interior', 'vehicle', 'transit', 'metro']);
/** stálé 32bitové číslo místa z jeho textového označení (FNV-1a); všem vyjde stejně bez domluvy se serverem */
export function placeId(...parts) {
  let h = 0x811c9dc5;
  for (const c of new TextEncoder().encode(parts.join('|'))) h = Math.imul(h ^ c, 0x01000193) >>> 0;
  return h || 1;
}
/** vozidlo se jmenuje podle toho, kdo ho přivedl, takže platí i po výměně řidiče */
export const vehicleId = (person, unit) => person * 0x10000 + unit;

/** dílků na celou otáčku */
export const TURN = 4096;
const TIME = 2 ** 40;
// [nejmenší, největší] povolená hodnota; poloha v cm sahá přes celé Česko, náklony v miliradiánech
const LIMITS = [
  [0, TIME], [-60_000_000, 60_000_000], [-100_000, 1_000_000], [-60_000_000, 60_000_000], [0, TURN - 1],
  [-20_000, 20_000], [0, 31], [0, 31], [0, 31], [0, 0xffffff], [-3142, 3142], [-3142, 3142], [-3142, 3142], [0, 0xffff], [0, TIME],
  [0, 15], [0, TIME], [0, 0xffff], [0, 63],
];

export const ZERO_STATE = Object.freeze(new Array(FIELDS.length).fill(0));

/** zaokrouhlí a ořízne pole do povolených mezí; nečíslo se změní na 0 */
export function clampState(raw) {
  return LIMITS.map(([min, max], i) => {
    const v = Math.round(raw[i]);
    return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) + 0 : 0;
  });
}

/** úhel v radiánech → dílky otáčky 0..TURN−1 */
export function packAngle(rad) {
  const n = Math.round((rad / (2 * Math.PI)) * TURN) % TURN;
  return n < 0 ? n + TURN : n + 0;
}
export const unpackAngle = (n) => (n / TURN) * 2 * Math.PI;

function delta(i, from, to) {
  let d = to - from;
  // směr se posílá kratší cestou přes sever
  if (i === F.heading) d = ((d + TURN * 1.5) % TURN) - TURN / 2;
  return d;
}

function writeVarint(out, n) {
  // aritmeticky, ne bitově: čas v ms přesahuje 32 bitů
  while (n >= 128) { out.push((n % 128) + 128); n = Math.floor(n / 128); }
  out.push(n);
}

/** čtečka binární zprávy; každé přečtení mimo data vyhodí RangeError */
export class Reader {
  constructor(bytes) { this.bytes = bytes; this.at = 0; }
  get done() { return this.at >= this.bytes.length; }
  byte() {
    if (this.done) throw new RangeError('zpráva je useknutá');
    return this.bytes[this.at++];
  }
  varint() {
    let n = 0, scale = 1;
    for (let k = 0; k < 7; k++) {
      const b = this.byte();
      n += (b & 127) * scale;
      if (b < 128) return n;
      scale *= 128;
    }
    throw new RangeError('příliš dlouhé číslo');
  }
}

/** připíše do `out` rozdíl mezi dvěma stavy */
export function writeDelta(out, from, to) {
  let mask = 0;
  const parts = [];
  for (let i = 0; i < FIELDS.length; i++) {
    const d = delta(i, from[i], to[i]);
    if (!d) continue;
    mask |= 1 << i;
    writeVarint(parts, d > 0 ? d * 2 : -d * 2 - 1);
  }
  writeVarint(out, mask);
  for (const b of parts) out.push(b);
}

/** nový stav z předchozího a rozdílu; hodnoty mimo meze a neznámá pole odmítne */
export function readDelta(reader, from) {
  const mask = reader.varint();
  if (mask >= 2 ** FIELDS.length) throw new RangeError('neznámé pole stavu');
  const to = from.slice();
  for (let i = 0; i < FIELDS.length; i++) {
    if (!(mask & (1 << i))) continue;
    const z = reader.varint();
    let v = from[i] + (z % 2 ? -(z + 1) / 2 : z / 2);
    if (i === F.heading) v = ((v % TURN) + TURN) % TURN;
    if (v < LIMITS[i][0] || v > LIMITS[i][1]) throw new RangeError(`${FIELDS[i]} mimo meze`);
    to[i] = v;
  }
  return to;
}

/** liší se dva stavy v něčem jiném než v časových údajích? */
export function stateChanged(a, b) {
  for (let i = 0; i < FIELDS.length; i++) if (i !== F.t && i !== F.still && a[i] !== b[i]) return true;
  return false;
}

/** první bajt binární zprávy */
export const MSG = Object.freeze({ state: 1, changes: 2, full: 3 });

/** klient → server */
export function encodeState(from, to) {
  const out = [MSG.state];
  writeDelta(out, from, to);
  return Uint8Array.from(out);
}
export function decodeState(bytes, from) {
  const r = new Reader(bytes);
  if (r.byte() !== MSG.state) throw new RangeError('neznámá zpráva');
  const to = readDelta(r, from);
  if (!r.done) throw new RangeError('přebytečná data');
  return to;
}

/** jedna osoba v rozesílce: číslo a rozdíl jejího stavu */
export function encodePerson(id, from, to) {
  const out = [];
  writeVarint(out, id);
  writeDelta(out, from, to);
  return out;
}
/** server → klient: `full` = rozdíly proti nule (nový účastník nebo účastník po vynechané rozesílce) */
export function encodeSnapshot(full, people) {
  return Uint8Array.from([full ? MSG.full : MSG.changes, ...people.flat()]);
}
/** promítne rozesílku do mapy id → stav a vrátí čísla osob, kterým přišel nový stav */
export function applySnapshot(bytes, states) {
  const r = new Reader(bytes), kind = r.byte(), ids = [];
  if (kind !== MSG.changes && kind !== MSG.full) throw new RangeError('neznámá zpráva');
  while (!r.done) {
    const id = r.varint();
    states.set(id, readDelta(r, kind === MSG.full ? ZERO_STATE : states.get(id) ?? ZERO_STATE));
    ids.push(id);
  }
  return ids;
}

/** přezdívka bez řídicích a směr obracejících znaků, nejvýš MAX_NAME znaků; prázdná = bez jména */
export function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  const text = raw.slice(0, 200).normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...text].slice(0, MAX_NAME).join('').trim();
}

/** kód skupiny: 4–32 malých písmen, číslic a spojovníků; jinak null */
export function cleanRoom(raw) {
  const text = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return /^[a-z0-9-]{4,32}$/.test(text) ? text : null;
}

/** náhodný 128bitový údaj v zápisu hex: klíč správce i kód skutečné skupiny */
const SECRET = /^[0-9a-f]{32}$/;
/** klíč správce; kód skupiny je jeho otisk, takže z odkazu se klíč zjistit nedá */
export const cleanKey = (raw) => (typeof raw === 'string' && SECRET.test(raw) ? raw : null);
/** skupina se správcem (krátké kódy jsou jen pro místní zkoušení a správce nemají) */
export const isPrivateRoom = (code) => SECRET.test(code);

const WEATHER = ['t', 'temp', 'cloud', 'rain', 'snow', 'depth', 'vis', 'wind', 'gust', 'dir', 'code'];
const WEATHER_LIMITS = [[0, 1e11], [-60, 60], [0, 1], [0, 500], [0, 100], [0, 1000], [0, 1e6], [0, 120], [0, 150], [0, 360], [0, 99]];
/** skutečné počasí (`RealWeather`) → krátké řádky čísel */
export const packWeather = (real) => ({ at: real.fetchedAt, rows: real.samples.map((s) => WEATHER.map((k) => Math.round(s[k] * 1000) / 1000)) });
/** řádky → `RealWeather`; neúplná, neuspořádaná nebo nesmyslná data = null */
export function readWeather(raw) {
  const rows = raw?.rows;
  if (!Number.isFinite(raw?.at) || !Array.isArray(rows) || rows.length < 2 || rows.length > 200) return null;
  const ok = rows.every((r, i) => Array.isArray(r) && r.length === WEATHER.length && (i === 0 || r[0] > rows[i - 1][0])
    && r.every((v, k) => Number.isFinite(v) && v >= WEATHER_LIMITS[k][0] && v <= WEATHER_LIMITS[k][1]));
  return ok ? { fetchedAt: raw.at, samples: rows.map((r) => Object.fromEntries(WEATHER.map((k, i) => [k, r[i]]))) } : null;
}

/** řídicí zpráva z textu; nic jiného než objekt s textovým `type` neprojde */
export function parseControl(text) {
  if (typeof text !== 'string' || text.length > MAX_WEATHER_BYTES) return null;
  try {
    const m = JSON.parse(text);
    return m && typeof m === 'object' && !Array.isArray(m) && typeof m.type === 'string' ? m : null;
  } catch { return null; }
}
