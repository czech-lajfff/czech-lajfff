// Lokální souřadnice společné kresbě a kolizím. Kladné d míří před lodžii.
export const LETNA_CHATEAU = 25401471;
const cos = 1 / Math.hypot(1,.22), sin = cos*.22;
export function letnaPoint(s: number, d: number): [number, number] {
  return [304+cos*s+sin*d,-984-sin*s+cos*d];
}
export function letnaRect(l: number, r: number, back: number, front: number): Float32Array {
  return Float32Array.from([...letnaPoint(l,back),...letnaPoint(r,back),...letnaPoint(r,front),...letnaPoint(l,front)]);
}
export const letnaSteps = [-1,1].flatMap(sign => Array.from({ length: 20 }, (_,k) => {
  const x = 3.13+sign*1.8+sign*k*.29;
  return { sign, x, next: x+sign*.29, y: 3.55-k*.1775 };
}));

export const bay = { s: -11.67, d: -.32, radius: 2.91, sides: 8 };
export function letnaBayRing() {
  return Array.from({ length: bay.sides }, (_, i) => {
    const angle = 2*Math.PI*i/bay.sides;
    return letnaPoint(bay.s+bay.radius*Math.cos(angle),bay.d+bay.radius*Math.sin(angle));
  }).flat();
}
