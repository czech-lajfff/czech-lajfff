// Dvory a neurčené parcely podle ortofota (#1404, docs/ZAHRADY.md): rozhodnutí tráva, nebo dlažba, a obrysy souvislé zeleně.
import { simplify } from './gardens.mjs';
import { measureGreen } from './orthoGreen.mjs';
import { ringArea } from './ruianParcels.mjs';

/** Podíl zelené na osvětlené ploše: nad LAWN je celá parcela trávník, pod PAVED dlažba, mezi tím jen souvislé zelené kusy. */
export const LAWN = 0.6, PAVED = 0.25;
/** nejmenší nezastavěná plocha a nejmenší kus zeleně v m² */
export const MIN_OPEN = 30, MIN_PIECE = 30;
/** na ostatních plochách (parkoviště, manipulační plochy) jen větší kusy: menších jsou tisíce */
export const MIN_OPEN_PIECE = 300;
/** Malá ostatní plocha a malý dvůr (m²) se nedělí: kus zeleně by na nich zmizel, rozhoduje, čeho je víc. */
export const SMALL_OPEN = 500, SMALL_COURT = 200, HALF = 0.36;
/** Pod tímto podílem osvětlené plochy se nerozhoduje: dvůr je celý ve stínu domu. */
export const MIN_LIT = 0.3;
/** obrys zeleně ze snímku smí uhnout nejvýš o tolik m, vyhladí se tím schody bodů */
export const PIECE_TOLERANCE = 2.2;

/** 'lawn', 'paved', 'mixed', nebo null (malá nebo zastíněná parcela) */
export function courtKind({ d, open, lit, green }, cell) {
  if (open * cell * cell < MIN_OPEN || lit < open * MIN_LIT) return null;
  const share = green / lit;
  if (open * cell * cell < (d === 14 ? SMALL_OPEN : SMALL_COURT)) return share >= HALF ? 'lawn' : 'paved';
  return share > LAWN ? 'lawn' : share < PAVED ? 'paved' : 'mixed';
}

/** Obrysy souvislého kusu `id` v mřížce šířky w: [vnější, díry…], body v mřížce. Kusy se drží jen za strany bodů. */
function trace(at, w, id, cells) {
  // Hrany mají kus po levé ruce (y dolů), klíčem je začátek; v rohu, kde se body jen dotýkají, vychází dvě.
  const from = new Map(), add = (a, b) => { const l = from.get(a); if (l) l.push(b); else from.set(a, [b]); };
  for (const c of cells) {
    if (at[c - w] !== id) add(c + 1, c);
    if (at[c + w] !== id) add(c + w, c + w + 1);
    if (at[c - 1] !== id) add(c, c + w);
    if (at[c + 1] !== id) add(c + w + 1, c + 1);
  }
  const rings = [];
  for (const [start] of from) while (from.get(start)?.length) {
    const p = [];
    let a = start, step = 0;
    do {
      const l = from.get(a);
      // na dotyku zahni doleva, zůstane u svého bodu
      const left = { [1]: -w, [-w]: -1, [-1]: w, [w]: 1 }[step], k = Math.max(0, l.findIndex((b) => b - a === left)), b = l.splice(k, 1)[0];
      if (b - a !== step) p.push(a % w, Math.floor(a / w));
      step = b - a; a = b;
    } while (a !== start);
    rings.push(p);
  }
  const size = rings.map(ringArea), big = size.indexOf(Math.max(...size));
  return [rings[big], ...rings.filter((_, i) => i !== big)];
}

/** Souvislé kusy zelených bodů ([x, y, …] v mřížce, y dolů) aspoň MIN_PIECE m² jako obrysy v S-JTSK. */
export function greenPieces(cells, cell) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < cells.length; i += 2) { x0 = Math.min(x0, cells[i]); x1 = Math.max(x1, cells[i]); y0 = Math.min(y0, cells[i + 1]); y1 = Math.max(y1, cells[i + 1]); }
  if (x0 > x1) return [];
  const w = x1 - x0 + 4, h = y1 - y0 + 4, raw = new Uint8Array(w * h), at = new Int32Array(w * h), out = [];
  for (let i = 0; i < cells.length; i += 2) raw[(cells[i + 1] - y0 + 1) * w + cells[i] - x0 + 1] = 1;
  // Osamělé body a výběžky široké jeden bod pryč, ojedinělé díry vyplnit: rozhoduje většina z devíti bodů.
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    let n = 0;
    for (let a = -w; a <= w; a += w) for (let b = -1; b <= 1; b++) n += raw[y * w + x + a + b];
    if (n >= 5) at[y * w + x] = -1;
  }
  for (let i = 0, id = 0; i < at.length; i++) {
    if (at[i] !== -1) continue;
    const piece = [i];
    at[i] = ++id;
    for (let k = 0; k < piece.length; k++) for (const j of [piece[k] + 1, piece[k] - 1, piece[k] + w, piece[k] - w]) if (at[j] === -1) { at[j] = id; piece.push(j); }
    if (piece.length * cell * cell < MIN_PIECE) continue;
    const rings = trace(at, w, id, piece).map((p) => p.map((v, k) => (k % 2 ? -(v + y0 - 1) : v + x0 - 1) * cell))
      .filter((p, k) => !k || ringArea(p) >= MIN_PIECE / 2).map((p) => simplify(p, PIECE_TOLERANCE)).filter((p) => p.length >= 6);
    if (rings.length && ringArea(rings[0]) >= MIN_PIECE / 2) out.push(rings);
  }
  return out;
}

/** manipulační plocha, jiná plocha, neplodná půda */
const OPEN = new Set([23, 26, 27]);

/** Parcelám s dvorem a neurčeným ostatním plochám doplní `court` a vrátí kusy zeleně uvnitř nich. */
export function measureCourts(parcels, buildings, dir) {
  const list = parcels.filter((p) => p.d === 13 || p.d === 14 && OPEN.has(p.use)), { missing, cell } = measureGreen(list, buildings, dir), pieces = [];
  for (const p of list) {
    const kind = courtKind(p, cell);
    if (kind) p.court = kind;
    if (kind === 'mixed') pieces.push(...greenPieces(p.cells, cell).filter((r) => p.d === 13 || ringArea(r[0]) >= MIN_OPEN_PIECE));
    delete p.cells;
  }
  console.log(`Ortofoto: ${list.length} parcel, ${pieces.length} kusů zeleně, bez snímku ${missing.length} dlaždic (mimo mapu)`);
  return pieces;
}
