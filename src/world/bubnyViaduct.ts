/** Dvě koleje mezi Výstavištěm a Bubny. DMR pod viaduktem sleduje
 * pěšiny a Bubenskou. Obě koleje musí mít v příčném řezu stejnou výšku.
 * Odhad profilu v místních metrech podle konců a průjezdného prostoru. */
export const bubnyRails = new Set([1419167549, 1488042433, 1488042434, 1124808859, 1124808860]);
export const bubnyDepth = 0.65;

export function bubnyProfile(p: ArrayLike<number>, heights: number[]) {
  for (let i = 0; i < heights.length; i++) {
    const x = p[2 * i];
    // Na východě zachovej oba původní styky s navazující tratí.
    if (x < 1217) heights[i] = Math.min(15.15, 12.54 + Math.max(0, x - 717) * 0.034, 8.55 + (1220 - x) * 0.037);
  }
}

// Polohy podpěr jsou odhad, nikoli zaměření. Staničení na jižní koleji. Společný dřík leží mezi kolejemi,
// v mezerách mezi příčnými cestami a mimo souběžnou pěšinu.
export const bubnyPiers = new Map([
  [1488042434, [20, 49.3, 61, 84, 105, 127]],
  [1124808859, [12, 36, 60, 82, 105, 129, 153, 179, 201, 222, 245, 270, 293, 315, 338, 360, 383, 406]],
]);
