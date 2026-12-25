// Rozměry freestyle BMX v metrech (rám 21″, 20″ kola, kliky 175 mm) a místa, kterých se dotýká jezdec. Bez three.js.
// Soustava kola: počátek na zemi pod zadní osou, z dopředu, x doleva.
export const BMX_WHEEL_R = 0.254;
export const BMX_BASE = 0.94;
/** středová osa [y, z], délka kliky a střed pedálu od osy kola */
export const BMX_CRANK: readonly [number, number] = [0.29, 0.355];
export const BMX_CRANK_R = 0.175;
export const BMX_PEDAL_X = 0.13;
/** horní plocha pedálu nad jeho osou */
export const BMX_PEDAL_TOP = 0.012;
/** vršek sedla [y, z] */
export const BMX_SEAT: readonly [number, number] = [0.68, 0.19];
/** osa řízení: horní konec hlavové trubky [y, z] a záklon od svislice (hlavový úhel 74,5°) */
export const BMX_HEAD: readonly [number, number] = [0.6, 0.815];
export const BMX_HEAD_TILT = 0.27;
/** střed gripu v soustavě řízení (levá strana) */
export const BMX_GRIP: readonly [number, number, number] = [0.3, 0.3, 0.03];
/** metry na otáčku klik: převod 25 : 9 */
export const BMX_ROLLOUT = 2 * Math.PI * BMX_WHEEL_R * 25 / 9;

/** Bod soustavy řízení v soustavě kola při natočení řídítek `turn` (kladné doleva). */
export function bmxSteerPoint([x, y, z]: readonly [number, number, number], turn: number): [number, number, number] {
  const c = Math.cos(turn), s = Math.sin(turn), ct = Math.cos(BMX_HEAD_TILT), st = Math.sin(BMX_HEAD_TILT);
  const fx = x * c + z * s, fz = z * c - x * s;
  return [fx, BMX_HEAD[0] + y * ct + fz * st, BMX_HEAD[1] - y * st + fz * ct];
}

/** Osa pedálu (0 levý, 1 pravý) při úhlu klik: 0 = levá vpředu, roste při šlapání dopředu. */
export function bmxPedal(crank: number, side: number): [number, number, number] {
  const a = crank + side * Math.PI;
  return [side ? -BMX_PEDAL_X : BMX_PEDAL_X, BMX_CRANK[0] - Math.sin(a) * BMX_CRANK_R, BMX_CRANK[1] + Math.cos(a) * BMX_CRANK_R];
}
/** Sklon chodidla i pedálu (kladný = špička dolů): vzadu se pata zvedá. */
export const bmxFootPitch = (crank: number, side: number): number => 0.08 + 0.2 * Math.max(0, -Math.cos(crank + side * Math.PI));
