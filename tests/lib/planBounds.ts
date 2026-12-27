/** Obálka všech bodů čáry v rovině XZ, včetně koncových bodů úseček. */
export function planBounds<T extends ArrayLike<number>>(p: T) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
    z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]);
  }
  return { p, x0, x1, z0, z1 };
}
