// Nezalesňovat doložené průhledy. Maska platí jen pro procedurální osázení, ne pro objekty z mapy.
import { pointInRing } from '../core/util';
import { toLocal } from '../geo/proj';
import { onBrickRampart } from './brickGatePlan';
import { onGateRampart } from './vysehradGatesPlan';

// Louka Riegrových sadů: od horní cesty k západoseverozápadu, uvnitř pásu
// volné trávy na ortofotu ČÚZK. Výřez se uprostřed vyhýbá korunám na severu.
const riegrovy = [
  ...toLocal(50.079584, 14.440196),
  ...toLocal(50.079811, 14.440375),
  ...toLocal(50.079826, 14.440028),
  ...toLocal(50.079833, 14.439754),
  ...toLocal(50.079916, 14.439509),
  ...toLocal(50.079993, 14.439449),
  ...toLocal(50.080056, 14.439141),
  ...toLocal(50.079950, 14.439029),
  ...toLocal(50.079763, 14.439428),
  ...toLocal(50.079682, 14.439723),
].map(Math.fround); // Stejná přesnost souřadnic jako u instancí stromů.
const xs = riegrovy.filter((_, i) => i % 2 === 0);
const zs = riegrovy.filter((_, i) => i % 2 === 1);
const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];

export function inViewClearing(x: number, z: number): boolean {
  if (onBrickRampart(x, z) || onGateRampart(x, z)) return true;
  if (x <= minX || x >= maxX || z <= minZ || z >= maxZ || !pointInRing(x, z, riegrovy)) return false;
  // Hrana patří okolní výsadbě. Ray casting sám různé hrany zahrnuje různě.
  for (let i = 0, j = riegrovy.length - 2; i < riegrovy.length; j = i, i += 2) {
    const dx = riegrovy[i] - riegrovy[j], dz = riegrovy[i + 1] - riegrovy[j + 1];
    const px = x - riegrovy[j], pz = z - riegrovy[j + 1], along = px * dx + pz * dz;
    if (along >= 0 && along <= dx * dx + dz * dz && Math.abs(px * dz - pz * dx) <= 1e-6) return false;
  }
  return true;
}
