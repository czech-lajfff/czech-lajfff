// Pult řidiče tramvaje v Ultra: přístroje, displej jízdního řádu, jízdní páka, tlačítka. Obecný tvar bez vzoru
// konkrétního typu. Souřadnice: x doleva od řidiče, y od podlahy, z od čela článku dozadu (záporné).
import * as THREE from 'three';
import type { CoachSpec } from './coach';
import { MAT, Parts, type MatId } from './parts';

type V3 = readonly [number, number, number];
/** oči řidiče nad sedákem */
export const TRAM_EYE: V3 = [0, 1.25, -1.07];
/** jízdní páka pro levou ruku: kloub, délka k madlu a výkyv (rad) při plném tahu; dopředu = jízda, k sobě = brzda */
export const LEVER = { at: [0.36, 0.66, -0.68] as V3, reach: 0.135, swing: 0.42 };
/** kde na hraně pultu leží pravá dlaň, prsty má nad tlačítky */
export const HAND_REST: V3 = [-0.2, 0.676, -0.73];
/** displej jízdního řádu: střed plochy, šířka a výška, natočení k řidiči */
export const DISPLAY = { at: [-0.4, 0.79, -0.52] as V3, size: [0.26, 0.1625] as const, tilt: 0.62, turn: -0.6 };
const GAUGE_AT: V3 = [0, 0.755, -0.5], GAUGE_TILT = 0.68;

/** pult s pákou mají nízkopodlažní tramvaje; starší typy se řídí pedály */
export const hasTramDesk = (c: CoachSpec): boolean => !!c.bogies && !!c.front && c.look === 'band' && c.w < 2.7;

/** umístění plochy obrácené k řidiči (osa +z plochy míří k němu) */
export function facing(at: V3, tilt: number, turn: number, out = new THREE.Matrix4()): THREE.Matrix4 {
  return out.makeRotationFromEuler(new THREE.Euler(-tilt, Math.PI + turn, 0, 'YXZ')).setPosition(...at);
}

/** pult do `P`; vrací páku jako samostatnou síť kolem kloubu */
export function tramDesk(P: Parts, c: CoachSpec): { geo: THREE.BufferGeometry; at: [number, number, number] } {
  const y0 = c.floor, z0 = c.half, put = (p: V3): V3 => [p[0], p[1] + y0, p[2] + z0];
  const box = (size: V3, at: V3, mat: MatId, r = 0.01) => P.box(size, put(at), mat, { r, seg: 2 });
  const screen = (at: V3, w: number, h: number, tilt: number, turn: number, face: MatId, rim: number) => {
    const m = facing(put(at), tilt, turn);
    P.boxAt([w + rim * 2, h + rim * 2, 0.05], m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.028)), MAT.TRIM_DARK, 0.016);
    P.add(new THREE.PlaneGeometry(w, h).applyMatrix4(m), face);
    // sloupek k desce
    const foot = new THREE.Vector3(0, -h * 0.35, -0.04).applyMatrix4(m), top = y0 + 0.66;
    if (foot.y > top) P.box([Math.min(0.12, w * 0.5), foot.y - top + 0.02, 0.045], [foot.x, (foot.y + top) / 2, foot.z], MAT.TRIM_DARK, { r: 0.01, seg: 1 });
  };
  box([c.w - 0.85, 0.1, 0.42], [0, 0.62, -0.5], MAT.TRIM_DARK, 0.04);
  screen(GAUGE_AT, 0.33, 0.11, GAUGE_TILT, 0, MAT.GAUGE, 0.022);
  // plochu displeje kreslí jen řízená tramvaj (driverDisplay.ts), jinde je vypnutý
  screen(DISPLAY.at, DISPLAY.size[0], DISPLAY.size[1], DISPLAY.tilt, DISPLAY.turn, MAT.GLOSS, 0.018);
  // kulisa páky, tlačítka a hřib nouzové brzdy
  const [lx, , lz] = LEVER.at;
  box([0.085, 0.012, 0.19], [lx, 0.672, lz + 0.02], MAT.GLOSS, 0.005);
  for (let i = 0; i < 6; i++) box([0.03, 0.014, 0.022], [-0.16 - (i % 3) * 0.045, 0.674, -0.665 + (i > 2 ? 0.04 : 0)], [MAT.LAK_RED, MAT.LAK_WHITE, MAT.LAK_SILVER, MAT.LAK_GREY, MAT.LAK_BLUE, MAT.LAK_WHITE][i], 0.004);
  box([0.075, 0.01, 0.075], [0.56, 0.672, -0.62], MAT.POLE, 0.004);
  const knob = new THREE.CylinderGeometry(0.024, 0.02, 0.03, 20); knob.translate(...(put([0.56, 0.695, -0.62]) as [number, number, number])); P.add(knob, MAT.LAK_RED);
  // mikrofon hlášení
  P.tube([put([-0.66, 0.67, -0.45]), put([-0.64, 0.8, -0.5]), put([-0.56, 0.88, -0.6])], 0.005, MAT.PLASTIC, { sides: 6, steps: 10 });
  const lever = new Parts();
  lever.tube([[0, -0.01, 0], [0, LEVER.reach * 0.5, 0], [0, LEVER.reach, 0]], 0.009, MAT.STEEL, { sides: 10, steps: 4 });
  const boot = new THREE.ConeGeometry(0.032, 0.045, 18); boot.translate(0, 0.022, 0); lever.add(boot, MAT.TRIM_SOFT);
  lever.box([0.105, 0.032, 0.036], [0, LEVER.reach + 0.008, 0], MAT.TRIM_SOFT, { r: 0.015, seg: 3 });
  lever.box([0.016, 0.006, 0.014], [-0.03, LEVER.reach + 0.026, 0], MAT.LAK_RED, { r: 0.002, seg: 1 });
  return { geo: lever.solid.build(), at: put(LEVER.at) as [number, number, number] };
}
