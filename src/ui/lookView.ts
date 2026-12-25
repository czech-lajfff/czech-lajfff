// Záběry náhledu v editoru postavy: co má kamera ukázat, když hráč mění určitou část. Čistá logika.
export type LookFocus = 'body' | 'face' | 'hair' | 'head' | 'top' | 'legs' | 'feet' | 'back';

/** střed a výška záběru v podílu výšky postavy, šířka toho, co musí být vidět, a natočení postavy (rad);
 *  `ahead` = o kolik je střed záběru před osou, kolem které se postava otáčí (hlava je před ní) */
export interface LookShot { at: number; span: number; width: number; yaw: number; ahead?: number }
// tlačítka náhledu stojí ve sloupci u pravého okraje, postava smí zabrat celou výšku
export const LOOK_SHOTS: Readonly<Record<LookFocus, LookShot>> = {
  body: { at: 0.5, span: 1.09, width: 0.62, yaw: 0.35 },
  face: { at: 0.92, span: 0.215, width: 0.18, yaw: 0.28, ahead: 0.032 },
  hair: { at: 0.92, span: 0.27, width: 0.2, yaw: 0.8, ahead: 0.03 },
  head: { at: 0.9, span: 0.34, width: 0.28, yaw: 0.35, ahead: 0.025 },
  top: { at: 0.7, span: 0.62, width: 0.5, yaw: 0.35 },
  legs: { at: 0.29, span: 0.68, width: 0.4, yaw: 0.35 },
  feet: { at: 0.07, span: 0.24, width: 0.24, yaw: 0.7 },
  back: { at: 0.7, span: 0.66, width: 0.5, yaw: 2.6 },
};
export const ZOOM = { min: 0.4, max: 1.6 } as const;

/** vzdálenost kamery, ze které se záběr vejde na výšku i na šířku (`fov` svislý v rad) */
export function shotDistance(shot: LookShot, height: number, fov: number, aspect: number, zoom: number): number {
  const half = Math.tan(fov / 2);
  return Math.max(shot.span / 2 / half, shot.width / 2 / (half * aspect)) * height * Math.min(ZOOM.max, Math.max(ZOOM.min, zoom));
}
/** vodorovné posunutí kamery, aby střed záběru zůstal uprostřed i z profilu */
export const shotSide = (shot: LookShot, height: number, yaw: number): number => (shot.ahead ?? 0) * height * Math.sin(yaw);
/** nejkratší otočení z `from` na `to` */
export const turnTo = (from: number, to: number): number => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
