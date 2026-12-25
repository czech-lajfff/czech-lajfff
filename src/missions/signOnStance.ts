// Kde hráč stojí po nástupu do služby: kousek od zdi, čelem k vozu nebo do volna, s místem pro kameru za zády.
interface Point { x: number; z: number }
/** `yaw` je směr postavy, `view` směr kamery */
export interface Stance extends Point { yaw: number; view: number }

export interface StanceProbe {
  /** postava se sem mimo vozovku vejde a zem je skoro stejně vysoko jako u `near` */
  stands(p: Point, near: Point): boolean;
  /** od bodu k bodu nic nestojí; `eye` = ve výšce kamery, jinak ve výšce pasu */
  clear(from: Point, to: Point, eye: boolean): boolean;
}

/** nejvýš tak daleko od místa, kde hráč nastoupil (m) */
const REACH = 10;
/** odstup od vozu, ke kterému hráč vyjde, když na něj ode dveří není vidět (m) */
export const BESIDE = [8, 9, 10, 11, 12, 13, 7, 6];
/** kamera za zády včetně rezervy (m) */
const BEHIND = 6.5;
/** Kamera se u zdi zkracuje podle celé šířky obrazu, proto je volno i stranou od ní (m). */
const WIDE = 1.3;
/** kolik volna má být před postavou (m) */
const AHEAD = 12;
/** směry jsou po této odchylce od směru k vozu (rad) */
const TURN = Math.PI / 8;
/** pohled mimo vůz stojí víc než krok navíc: metry za radián */
const TURN_COST = 2.5;
/** kamera stojí mírně stranou, ať postava vůz před sebou nezakryje (rad) */
const ASIDE = 0.24;

const around = (c: Point, r: number, a: number): Point => ({ x: c.x + Math.sin(a) * r, z: c.z + Math.cos(a) * r });
/** směr kamery, pro který je za zády místo */
const viewFrom = (p: Point, yaw: number, probe: StanceProbe) =>
  [ASIDE, -ASIDE].map(d => yaw + d).find(v => [0, WIDE, -WIDE].every(w => probe.clear(p, around(around(p, -BEHIND, v), w, v + Math.PI / 2), true)));

/** Postoj čelem k vozu, na který je z bodu vidět. */
function facing(p: Point, vehicle: Point, probe: StanceProbe): Stance | null {
  const distance = Math.hypot(vehicle.x - p.x, vehicle.z - p.z), yaw = Math.atan2(vehicle.x - p.x, vehicle.z - p.z);
  if (distance < 4 || !probe.clear(p, around(p, distance - 3, yaw), true)) return null;
  const view = viewFrom(p, yaw, probe);
  return view === undefined ? null : { ...p, yaw, view };
}

/** null = v okolí není místo s volným záběrem, hráč zůstane, jak je */
export function signOnStance(from: Point, vehicle: Point, probe: StanceProbe): Stance | null {
  // Vchod může ležet v půdorysu domu; z místa ve zdi by všechno vypadalo volné.
  const spots: Point[] = probe.stands(from, from) ? [from] : [];
  for (let r = 1; r <= REACH; r++) for (let a = 0; a < 12; a++) {
    const p = around(from, r, a * Math.PI / 6);
    if (probe.stands(p, from) && probe.clear(from, p, false)) spots.push(p);
  }
  for (const p of spots) { const s = facing(p, vehicle, probe); if (s) return s; }
  // Vůz stojí za rohem: hráč po převlečení vyjde až k němu.
  for (const r of BESIDE) for (let a = 0; a < 16; a++) {
    const p = around(vehicle, r, a * Math.PI / 8), s = probe.stands(p, vehicle) ? facing(p, vehicle, probe) : null;
    if (s) return s;
  }
  let best: Stance | null = null, cost = Infinity;
  for (const p of spots) for (let k = 0; k < 16; k++) {
    const turn = Math.min(k, 16 - k) * TURN, yaw = Math.atan2(vehicle.x - p.x, vehicle.z - p.z) + k * TURN;
    const c = Math.hypot(p.x - from.x, p.z - from.z) + turn * TURN_COST;
    if (c >= cost || !probe.clear(p, around(p, AHEAD, yaw), true)) continue;
    const view = viewFrom(p, yaw, probe);
    if (view !== undefined) { best = { ...p, yaw, view }; cost = c; }
  }
  return best;
}
