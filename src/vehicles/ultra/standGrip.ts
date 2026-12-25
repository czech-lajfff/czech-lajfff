// Čeho se stojící cestující drží: svislá tyč u dveří, nebo podélné madlo pod stropem. Jen čísla, bez three.js.
/** úchop v soustavě stojícího (m): x doleva, z dopředu, y nad podlahou; `bar` = směr vodorovného madla, bez něj svislá tyč; `span` = kam až se po něm dá od bodu posunout; `box` = výška skříňky na tyči (od, do), přes kterou se chytit nedá */
export interface StandGrip { x: number; z: number; y?: number; bar?: readonly [number, number]; span?: number; box?: readonly [number, number] }
/** svislá tyč a výška skříňky na ní */
export interface GripPole { x: number; z: number; box?: readonly [number, number] }
/** skříňky na tyčích u dveří: střed nad podlahou a výška (m) */
export const POLE_BOX = { ticket: { y: 1.12, h: 0.2 }, button: { y: 1.12, h: 0.09 } } as const;

/** madlo pod stropem metra: vzdálenost od osy a výška, shodně s metroCar.ts */
export const METRO_RAIL = { x: 0.6, y: 1.94 };

/** posun v soustavě vozu → soustava stojícího natočeného o `turn` */
export const turned = (dx: number, dz: number, turn: number): [number, number] => {
  const c = Math.cos(turn), s = Math.sin(turn);
  return [c * dx - s * dz, s * dx + c * dz];
};

/** nejbližší tyč 0,2–0,55 m od středu těla a ne za zády */
export function poleGrip(poles: readonly GripPole[], x: number, z: number, turn: number): StandGrip | null {
  let best: StandGrip | null = null, near = 0.55;
  for (const p of poles) {
    const d = Math.hypot(p.x - x, p.z - z), [px, pz] = turned(p.x - x, p.z - z, turn);
    if (d < 0.2 || d >= near || pz < -0.05) continue;
    near = d; best = p.box ? { x: px, z: pz, box: p.box } : { x: px, z: pz };
  }
  return best;
}

/** madlo podél vozu ve vzdálenosti `rail` od osy a výšce `y`; příliš daleko do strany nebo za zády se nepočítá */
export function railGrip(rail: number, y: number, x: number, turn: number): StandGrip | null {
  const dx = (x < 0 ? -rail : rail) - x, [px, pz] = turned(dx, 0, turn);
  return Math.abs(dx) > 0.5 ? null : { x: px, z: pz, y, bar: turned(0, 1, turn) };
}

/** nejbližší krátké madlo (závěsné držadlo, opěradlo sedadla) do 0,5 m od středu těla a ne za zády; `along` = jeho směr v soustavě vozu */
export function shortGrip(bars: readonly { x: number; z: number }[], y: number, along: readonly [number, number], span: number, x: number, z: number, turn: number): StandGrip | null {
  let best: StandGrip | null = null, near = 0.5;
  for (const p of bars) {
    const dx = p.x - x, dz = p.z - z, t = Math.min(span, Math.max(-span, -dx * along[0] - dz * along[1])), d = Math.hypot(dx + along[0] * t, dz + along[1] * t);
    const [px, pz] = turned(dx, dz, turn), [bx, bz] = turned(along[0], along[1], turn);
    if (d >= near || pz + bz * t < -0.1) continue;
    near = d; best = { x: px, z: pz, y, bar: [bx, bz], span };
  }
  return best;
}

/** týž úchop po otočení stojícího o `by` na místě; tyče za zády se pustí */
export function gripAfterTurn(grip: StandGrip, by: number): StandGrip | null {
  const [x, z] = turned(grip.x, grip.z, by);
  if (!grip.bar) return z < -0.05 ? null : { ...grip, x, z };
  return { ...grip, x, z, bar: turned(grip.bar[0], grip.bar[1], by) };
}

/** míry postavy, na kterých závisí dosah (m) */
export interface HoldDims { height: number; shoulderX: number; shoulderY: number }
type Vec = readonly [number, number, number];
const unit = (x: number, y: number, z: number): Vec => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
/** od zápěstí k úchopu v dlani: podél prstů a ven z dlaně (m postavy vysoké 1,75 m) */
export const GRIP = [0.082, 0.032] as const;

/** Držení vodorovného madla v soustavě postavy: která ruka (`i`, 0 = levá), zápěstí `w`, směr prstů `f` a dlaně `n`. `k` = měřítko postavy. */
export function barHold(grip: StandGrip, d: HoldDims, k: number): { i: 0 | 1; over: boolean; w: Vec; f: Vec; n: Vec } {
  const size = d.height / 1.75, y = grip.y! / k, [bx, bz] = grip.bar!, span = (grip.span ?? 0.22) / k;
  let gx = grip.x / k, gz = grip.z / k;
  const away = (sx: number) => { const t = Math.min(span, Math.max(-span, (sx - gx) * bx - gz * bz)); return { t, d: Math.hypot(gx + bx * t - sx, gz + bz * t) }; };
  const l = away(d.shoulderX), r = away(-d.shoulderX), i = l.d <= r.d ? 0 : 1, { t } = i ? r : l, over = y > d.shoulderY;
  gx += bx * t; gz += bz * t;
  // dlaň k madlu od těla; nad hlavou jdou prsty zdola nahoru přes ně, na opěradlo sedadla shora
  const side = bz * (gx - (i ? -1 : 1) * d.shoulderX) - bx * gz < 0 ? -1 : 1, nx = side * bz, nz = -side * bx;
  const f = over ? unit(nx * 0.3, 1, nz * 0.3) : unit(nx, -0.25, nz), n = over ? unit(nx, -0.3, nz) : unit(f[0] * -0.25, -1, f[2] * -0.25);
  const at = (g: number, j: 0 | 1 | 2) => g - f[j] * GRIP[0] * size - n[j] * (GRIP[1] + 0.014) * size;
  return { i, over, w: [at(gx, 0), at(y, 1), at(gz, 2)], f, n };
}

/** Dosáhne na madlo ruka dlouhá `arm` (rameno–zápěstí) bez úplného natažení? Svislé tyče se chytí každý. */
export function reaches(grip: StandGrip, d: HoldDims, arm: number, k: number, slack = 0.98): boolean {
  if (!grip.bar) return true;
  const { i, w } = barHold(grip, d, k);
  return w[2] >= -0.2 && Math.hypot(w[0] - (i ? -1 : 1) * d.shoulderX, w[1] - d.shoulderY, w[2]) <= arm * slack;
}
