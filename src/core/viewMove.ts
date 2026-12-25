/**
 * Směr pohybu ve světě podle pohledu kamery. `yaw` = 0 míří k +z (na jih), roste doleva;
 * `right` > 0 (KeyD, páčka vpravo) proto při pohledu na jih vede k −x (na západ).
 */
export function viewMove(yaw: number, forward: number, right: number): [x: number, z: number] {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  return [s * forward - c * right, c * forward + s * right];
}
