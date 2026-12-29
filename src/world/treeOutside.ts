/** Zahodí strom, jehož koruna je mimo záběr. Počítá se ve clip prostoru, takže platí i s posunutým středem (`setViewOffset`). */

/** koruna sahá nejvýš tolik metrů od středu 9 m nad patou */
export const TREE_CROWN = 14;

/**
 * `oc` je střed koruny v prostoru kamery, `projection` prvky `projectionMatrix`.
 * Bez posunu dává totéž co dřívější souměrný test; s posunem už neořízne spodní okraj.
 */
export function treeOutsideView(oc: { x: number; y: number; z: number }, projection: ArrayLike<number>, radius = TREE_CROWN): boolean {
  if (oc.z > radius) return true;
  const clipX = projection[0] * oc.x + projection[4] * oc.y + projection[8] * oc.z + projection[12];
  const clipY = projection[1] * oc.x + projection[5] * oc.y + projection[9] * oc.z + projection[13];
  const clipW = projection[3] * oc.x + projection[7] * oc.y + projection[11] * oc.z + projection[15];
  const padX = radius * (1 + Math.abs(projection[0]) + Math.abs(projection[8]));
  const padY = radius * (1 + Math.abs(projection[5]) + Math.abs(projection[9]));
  return Math.abs(clipX) > clipW + padX || Math.abs(clipY) > clipW + padY;
}
