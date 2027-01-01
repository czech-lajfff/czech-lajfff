// Postavy těsně u kamery: než člověka začne řezat blízká rovina záběru, celý se rozplyne (tečkovaná maska v materiálu, stín
// zůstává). Měří se mezera mezi tělem a jehlanem oko – blízký obdélník kamery; dokud do něj tělo nezasahuje, rovina ho neřízne.
import type { PerspectiveCamera } from 'three';
import { BONE, type AvatarDims } from '../player/avatarPose';

/** mezera (m), při které je postava už úplně pryč, a mezera, od které je celá */
export const NEAR_FADE = {
  walk: [0.02, 0.24],
  /** sedící a cestující ve voze: mizí, jen když by je rovina opravdu řízla, ne proto, že sedí vedle */
  seat: [0, 0.02],
} as const;
/** jak rychle se postava vrací (1/s); mizí hned, jak se přiblíží */
export const NEAR_RETURN = 4;
/** dál od oka (vodorovně, m) na jehlan nedosáhne ani natažená paže; ležící tělo je delší */
export const NEAR_REACH = { up: 1.25, lying: 2.5 } as const;

/** Kolemjdoucí mezi okem a tím, na co kamera míří: blíž než `hide` z meze se schová, znovu se ukáže až za `show`. Mez je `max` m, nejvýš `share` vzdálenosti k cíli. */
export const LENS_FADE = { max: 2.4, share: 0.55, hide: 0.75, show: 0.9 } as const;

/**
 * Cílová plnost postavy před objektivem: 0, nebo 1. Mezistupeň by u stojícího člověka zůstal natrvalo jako bílé tečky po
 * oblečení a vlasech, tečkovaná maska proto slouží jen k plynulému přechodu v čase (`nearStep`). `ahead` = o kolik je před okem
 * ve směru k cíli (vodorovně), `dist` = jak daleko od oka (i na výšku), `focus` = vodorovná vzdálenost oka od cíle, `hidden` =
 * postava už mizí nebo je pryč. Z očí a ve fotoaparátu je cíl u oka, takže se nerozplývá nikdo, a kdo stojí vedle hráče,
 * zůstává celý i s kamerou přitaženou ke zdi.
 */
export function lensSolid(ahead: number, dist: number, focus: number, hidden = false): number {
  const limit = Math.min(LENS_FADE.max, LENS_FADE.share * focus);
  return ahead > 0 && dist < limit * (hidden ? LENS_FADE.show : LENS_FADE.hide) ? 0 : 1;
}

/** koule na těle v klidové póze: kost, střed (souřadnice postavy) a poloměr */
export interface BodyBall { bone: number; x: number; y: number; z: number; r: number }

const TORSO_X = 0.09;
/** tělo i s oblečením jako řada koulí; `loose` = dlouhý kabát nebo sukně, `pack` = batoh na zádech, `brim` = klobouk */
export function bodyBalls(d: AvatarDims, loose = false, pack = false, brim = false): BodyBall[] {
  const q = d.height / 1.78, out: BodyBall[] = [];
  const line = (bone: number, a: readonly number[], b: readonly number[], n: number, r: number) => {
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0;
      out.push({ bone, x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t, r: r * q });
    }
  };
  const head = d.height - d.chinY;
  line(BONE.HEAD, [0, d.chinY + head * 0.45, 0.01], [0, d.chinY + head * 0.75, -0.02], 2, 0.135);
  if (brim) for (const [x, z] of [[0, 0.125], [0.1, 0], [-0.1, 0], [0, -0.12]]) line(BONE.HEAD, [x * q, d.chinY + head * 0.72, z * q], [x * q, d.chinY + head * 0.72, z * q], 1, 0.095);
  line(BONE.HEAD, [0, d.neckY + 0.02, 0], [0, d.neckY + 0.02, 0], 1, 0.1);
  for (const s of [1, -1]) {
    const x = s * TORSO_X * q, sin = Math.sin(d.armTilt), cos = Math.cos(d.armTilt), hand = d.forearm + d.handLen;
    line(BONE.PELVIS, [x, d.hipY, 0], [x, d.beltY, 0], 2, 0.145);
    line(BONE.SPINE, [x, d.beltY + 0.05, 0], [x, d.chestY, 0], 2, 0.145);
    line(BONE.CHEST, [x, d.chestY + 0.05, 0], [x, d.shoulderY - 0.09 * q, 0], 3, 0.145);
    const ex = s * (d.shoulderX + d.upperArm * sin), ey = d.shoulderY - d.upperArm * cos;
    line(s > 0 ? BONE.L_UPPER_ARM : BONE.R_UPPER_ARM, [s * d.shoulderX, d.shoulderY, 0], [ex, ey, 0], 4, 0.075);
    line(s > 0 ? BONE.L_FOREARM : BONE.R_FOREARM, [ex, ey, 0], [ex + s * hand * sin, ey - hand * cos, 0], 5, 0.06);
    line(s > 0 ? BONE.L_THIGH : BONE.R_THIGH, [s * d.hipX, d.hipY, 0], [s * d.hipX, d.kneeY, 0], 5, loose ? 0.14 : 0.095);
    line(s > 0 ? BONE.L_SHIN : BONE.R_SHIN, [s * d.hipX, d.kneeY, 0], [s * d.hipX, d.ankleY, 0], 5, 0.075);
    line(s > 0 ? BONE.L_FOOT : BONE.R_FOOT, [s * d.hipX, d.ankleY * 0.6, d.heelZ], [s * d.hipX, d.ankleY * 0.6, d.toeZ], 3, 0.06);
    if (pack) line(BONE.CHEST, [x, d.beltY + 0.08, -0.22 * q], [x, d.shoulderY - 0.08, -0.22 * q], 3, 0.13);
  }
  return out;
}

/** oko, osy a blízký obdélník kamery */
export class NearView {
  private e = new Float64Array(12);
  private near = 0;
  private tx = 0;
  private ty = 0;

  /** z kamery s platnou `matrixWorld`; jiná než perspektivní nic neřeže */
  set(camera: { matrixWorld: { elements: ArrayLike<number> }; projectionMatrix: { elements: ArrayLike<number> } } & Partial<Pick<PerspectiveCamera, 'isPerspectiveCamera' | 'near'>>): boolean {
    if (!camera.isPerspectiveCamera) return false;
    const m = camera.matrixWorld.elements, p = camera.projectionMatrix.elements;
    for (let i = 0; i < 3; i++) { this.e[i] = m[i]; this.e[3 + i] = m[4 + i]; this.e[6 + i] = -m[8 + i]; this.e[9 + i] = m[12 + i]; }
    this.near = camera.near!; this.tx = 1 / p[0]; this.ty = 1 / p[5];
    return true;
  }

  /** vodorovná vzdálenost bodu od oka */
  flat(x: number, z: number): number { return Math.hypot(x - this.e[9], z - this.e[11]); }

  /** vzdálenost bodu od jehlanu mezi okem a blízkým obdélníkem (uvnitř 0) */
  gap(x: number, y: number, z: number): number {
    const e = this.e, dx = x - e[9], dy = y - e[10], dz = z - e[11];
    const a = Math.abs(dx * e[0] + dy * e[1] + dz * e[2]), b = Math.abs(dx * e[3] + dy * e[4] + dz * e[5]), c = dx * e[6] + dy * e[7] + dz * e[8];
    const { near, tx, ty } = this;
    let best = Infinity;
    // vzdálenost od řezu v hloubce d je po částech kvadratická: minimum je v jedné ze čtyř kombinací překročených stran
    for (let k = 0; k < 4; k++) {
      const u = k & 1, v = k >> 1;
      const d = Math.min(near, Math.max(0, (c + u * tx * a + v * ty * b) / (1 + u * tx * tx + v * ty * ty)));
      const ox = Math.max(0, a - d * tx), oy = Math.max(0, b - d * ty), oz = c - d, w = ox * ox + oy * oy + oz * oz;
      if (w < best) best = w;
    }
    return Math.sqrt(best);
  }
}

/** cílová plnost 0–1 podle mezery mezi tělem a jehlanem */
export function nearSolid(gap: number, still: boolean): number {
  const [from, to] = still ? NEAR_FADE.seat : NEAR_FADE.walk, t = Math.min(1, Math.max(0, (gap - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** plnost dalšího snímku: mizí hned (se `soft` postupně), vrací se postupně, aby postava na hranici neproblikávala */
export function nearStep(now: number, target: number, dt: number, soft = false): number {
  return target <= now ? (soft ? Math.max(target, now - dt * NEAR_RETURN) : target) : Math.min(target, now + dt * NEAR_RETURN);
}
