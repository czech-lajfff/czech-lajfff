// Přestavba jedné části světa (tools/build-part.mjs): výběr surových prvků, které na ni mají vliv, a vložení jejích
// výsledků do hotových souborů. Samotnou stavbu dělá nezměněný build-world.mjs nad menším vstupem.
import { TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { pointInRing } from './outline.mjs';
import { toLocal } from './proj.mjs';

/** Okolí prvků části (m), které může ovlivnit jejich podobu: zdi u zahrádek, zastávky, napojení ulic, adresy. */
export const CONTEXT = 200;
const CELL = 100;

/** Obal prvku v lokálních metrech, null bez geometrie. */
export function elementBox(el) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  const add = ({ lat, lon }) => {
    const [x, z] = toLocal(lat, lon);
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
  };
  if (el.type === 'node') add(el);
  for (const g of el.geometry ?? []) if (g) add(g);
  for (const m of el.members ?? []) for (const g of m.geometry ?? []) if (g) add(g);
  return x0 === Infinity ? null : [x0, z0, x1, z1];
}
const polygonBox = (polygons) => elementBox({ geometry: polygons.flat(2).map(([lon, lat]) => ({ lat, lon })) });

/** Obdélník dlaždic [tx0, tz0, tx1, tz1] (včetně) v metrech. */
export const tilesRect = ([tx0, tz0, tx1, tz1]) => [tx0 * TILE_SIZE, tz0 * TILE_SIZE, (tx1 + 1) * TILE_SIZE, (tz1 + 1) * TILE_SIZE];
export const touches = (a, b, margin = 0) => a[0] <= b[2] + margin && a[2] >= b[0] - margin && a[1] <= b[3] + margin && a[3] >= b[1] - margin;
export const inTiles = ([tx0, tz0, tx1, tz1], tx, tz) => tx >= tx0 && tx <= tx1 && tz >= tz0 && tz <= tz1;

/** Množina čtverců CELL s rychlým dotazem „zasahuje obdélník do některého z nich?“. */
class CellMask {
  constructor(limit) {
    this.x = Math.floor(limit[0] / CELL); this.z = Math.floor(limit[1] / CELL);
    this.w = Math.floor(limit[2] / CELL) - this.x + 1; this.h = Math.floor(limit[3] / CELL) - this.z + 1;
    this.on = new Uint8Array(this.w * this.h);
  }
  range(box, margin = 0) {
    return [Math.max(0, Math.floor((box[0] - margin) / CELL) - this.x), Math.max(0, Math.floor((box[1] - margin) / CELL) - this.z),
      Math.min(this.w - 1, Math.floor((box[2] + margin) / CELL) - this.x), Math.min(this.h - 1, Math.floor((box[3] + margin) / CELL) - this.z)];
  }
  add(box, margin) {
    const [x0, z0, x1, z1] = this.range(box, margin);
    for (let z = z0; z <= z1; z++) if (x1 >= x0) this.on.fill(1, z * this.w + x0, z * this.w + x1 + 1);
  }
  seal() {
    const s = this.sum = new Int32Array((this.w + 1) * (this.h + 1)), W = this.w + 1;
    for (let z = 0; z < this.h; z++) for (let x = 0, row = 0; x < this.w; x++) { row += this.on[z * this.w + x]; s[(z + 1) * W + x + 1] = s[z * W + x + 1] + row; }
    return this;
  }
  hits(box) {
    const [x0, z0, x1, z1] = this.range(box), W = this.w + 1, s = this.sum;
    return x1 >= x0 && z1 >= z0 && s[(z1 + 1) * W + x1 + 1] - s[z0 * W + x1 + 1] - s[(z1 + 1) * W + x0] + s[z0 * W + x0] > 0;
  }
}

/**
 * Vstupy pro stavbu části: prvky, které do ní zasahují, a jejich okolí. Prvky zůstávají celé (řežou se až stejným
 * oknem jako v plné stavbě), proto se z nich složí stejné záznamy.
 * raw = { osm, green, street, addr, pitches, fuel: pole prvků, surfaces: záznamy ploch }
 */
export function selectPart(raw, tiles) {
  const rect = tilesRect(tiles), boxes = {};
  let limit = [...rect];
  for (const [name, list] of Object.entries(raw)) {
    boxes[name] = list.map((el) => (name === 'surfaces' ? polygonBox(el.polygons) : elementBox(el)));
    for (const b of boxes[name]) if (b && touches(b, rect)) limit = [Math.min(limit[0], b[0]), Math.min(limit[1], b[1]), Math.max(limit[2], b[2]), Math.max(limit[3], b[3])];
  }
  const mask = new CellMask([limit[0] - CONTEXT, limit[1] - CONTEXT, limit[2] + CONTEXT, limit[3] + CONTEXT]);
  mask.add(rect, CONTEXT);
  // Ulice a budovy na hranici části mají příznaky z celé své délky (parkování, průchody), proto i s jejich okolím.
  raw.osm.forEach((el, i) => {
    const box = boxes.osm[i];
    if (!box || el.type === 'node' || !touches(box, rect)) return;
    const t = el.tags ?? {};
    if (t.building || t['building:part']) mask.add(box, CONTEXT);
    else if (t.highway && el.geometry) for (let k = 1; k < el.geometry.length; k++) {
      const seg = elementBox({ geometry: [el.geometry[k - 1], el.geometry[k]] });
      if (seg) mask.add(seg, CONTEXT);
    }
  });
  mask.seal();
  const picked = {}, inside = new Map();
  for (const [name, list] of Object.entries(raw)) {
    picked[name] = list.filter((el, i) => boxes[name][i] && mask.hits(boxes[name][i]));
    inside.set(name, new Set(list.filter((el, i) => boxes[name][i] && touches(boxes[name][i], rect))));
  }
  return { picked, inside, rect };
}

// ---------- pořadí záznamů ve sloučených souborech ----------
const TYPE = { node: 0, relation: 1, way: 2 };
const compareKeys = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };

/** Pořadí prvků, jak je prochází build-world.mjs: osm + hřiště, chybějící povrchy, zeleň, ulice; vždy typ a id. */
export class SourceOrder {
  constructor(raws, insides) {
    this.byId = new Map();
    /** klíče prvků, které zasahují do části a mají proto úplné okolí */
    this.inside = new Set();
    raws.forEach((raw, r) => {
      const add = (name, rank) => raw[name].forEach((el, i) => {
        const key = [rank, name === 'surfaces' ? 0 : TYPE[el.type], name === 'surfaces' ? i : el.id];
        const list = this.byId.get(el.id) ?? [];
        if (!list.some((k) => compareKeys(k, key) === 0)) { list.push(key); list.sort(compareKeys); this.byId.set(el.id, list); }
        if (insides[r].get(name).has(el)) this.inside.add(key.join());
      });
      add('osm', 0); add('pitches', 0); add('surfaces', 1); add('green', 2); add('street', 3); add('fuel', 4);
    });
  }
  /** Klíče ploch, cest a kolejí (nikdy z uzlu). Totéž id v dalším zdroji nebo druhu prvku rozliší rostoucí pořadí. */
  keys(list, idOf = (r) => r.id) {
    let last = [-1, 0, 0];
    return list.map((r) => {
      const all = this.byId.get(idOf(r));
      if (!all) throw new Error(`Záznam ${idOf(r)} není v surových datech; hotová data vznikla z jiného snímku.`);
      const key = all.find((k) => (k[0] === 1 || k[1] !== TYPE.node) && compareKeys(k, last) >= 0);
      if (!key) throw new Error(`Záznam ${idOf(r)} porušuje pořadí stavby.`);
      // Cesta i relace se stejným id, z nichž jen jedna zasahuje do části: raději skončit než vyměnit cizí záznam.
      const twins = all.filter((k) => k[0] === key[0] && k[1] !== TYPE.node);
      if (key[0] !== 1 && twins.some((k) => this.inside.has(k.join()) !== this.inside.has(twins[0].join())))
        throw new Error(`Záznam ${idOf(r)}: cesta a relace se stejným id nejdou rozlišit, přestav celý svět.`);
      return last = key;
    });
  }
  /** Seznam s vyměněnými záznamy prvků části; ostatní zůstanou na místě. */
  merge(current, part, idOf) {
    const tag = (list) => { const keys = this.keys(list, idOf); return list.map((r, i) => ({ r, key: keys[i], in: this.inside.has(keys[i].join()) })); };
    return [...tag(current).filter((e) => !e.in), ...tag(part).filter((e) => e.in)]
      .map((e, i) => ({ ...e, i })).sort((a, b) => compareKeys(a.key, b.key) || a.i - b.i).map((e) => e.r);
  }
  /** Tabulka podle id prvku. JavaScript řadí malá celá čísla sám, na pořadí záleží jen u id nad 2^32. */
  mergeMap(current = {}, part = {}) {
    const entries = (map) => Object.entries(map).map(([id, value]) => {
      const key = this.byId.get(Number(id))?.[0];
      if (!key) throw new Error(`Záznam ${id} není v surových datech; hotová data vznikla z jiného snímku.`);
      return { id, value, key, in: this.byId.get(Number(id)).some((k) => this.inside.has(k.join())) };
    });
    return Object.fromEntries([...entries(current).filter((e) => !e.in), ...entries(part).filter((e) => e.in)]
      .sort((a, b) => compareKeys(a.key, b.key)).map((e) => [e.id, e.value]));
  }
}

/** Seznam bodů bez id (vstupy metra): poloha rozhodne o příslušnosti, pořadí se bere ze surových uzlů. */
export function mergeEntrances(current, part, osmLists, rect) {
  const round = (v) => Math.round(v * 10) / 10, order = new Map();
  for (const osm of osmLists) for (const el of osm) if (el.type === 'node' && el.tags?.railway === 'subway_entrance') {
    const [x, z] = toLocal(el.lat, el.lon);
    order.set(`${round(x)},${round(z)}`, el.id);
  }
  const inside = (e) => e.x >= rect[0] && e.x < rect[2] && e.z >= rect[1] && e.z < rect[3];
  const id = (e) => { const v = order.get(`${round(e.x)},${round(e.z)}`); if (v === undefined) throw new Error('Vstup metra není v surových datech.'); return v; };
  return [...current.filter((e) => !inside(e)), ...part.filter(inside)].sort((a, b) => id(a) - id(b));
}

/** Čerpací stanice: pořadí areálů a potom samostatných uzlů, jako v layoutFuelStations. */
export function mergeStations(current, part, fuelLists, rect) {
  const sites = new Map(), nodes = new Map();
  for (const fuel of fuelLists) for (const el of fuel) {
    if (el.tags?.amenity !== 'fuel') continue;
    if (el.type === 'node') nodes.set(el.id, toLocal(el.lat, el.lon));
    else for (const g of el.geometry ? [el.geometry] : (el.members ?? []).map((m) => m.geometry))
      sites.set(`${el.type}${el.id}`, { key: [0, TYPE[el.type], el.id], ring: g.flatMap((p) => toLocal(p.lat, p.lon)) });
  }
  const areas = [...sites.values()].sort((a, b) => compareKeys(a.key, b.key));
  const keyOf = (s) => {
    const site = areas.find((a) => pointInRing(s.x, s.z, a.ring));
    if (site) return site.key;
    let best = null, d = Infinity;
    for (const [id, [x, z]] of nodes) { const e = Math.hypot(x - s.x, z - s.z); if (e < d) { d = e; best = id; } }
    return [1, 0, best];
  };
  const inside = (s) => s.x >= rect[0] && s.x < rect[2] && s.z >= rect[1] && s.z < rect[3];
  return [...current.filter((s) => !inside(s)), ...part.filter(inside)].map((s, i) => ({ s, i, key: keyOf(s) }))
    .sort((a, b) => compareKeys(a.key, b.key) || a.i - b.i).map((e) => e.s);
}
