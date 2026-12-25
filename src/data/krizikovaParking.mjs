// Severní obruba pásu P8-0260 mezi Karlínským náměstím a Thámovou.
// Konce delší hrany OSM 1342257659 v místních metrech, od západu k východu.
// Šikmé řazení a jeho směr: ortofoto IPR 30. 6. 2025, viz docs/visuals/sikme-parkovani.md.
const AX = 1972.05, AZ = -507.73, BX = 2189.33, BZ = -581.98;
const length = Math.hypot(BX - AX, BZ - AZ);
const ux = (BX - AX) / length, uz = (BZ - AZ) / length;
const west = Math.atan2(-ux, -uz);
const angle = west - Math.PI / 3;

/** Upraví jen původní podélná místa, ne protější stranu ani už opravenou dlaždici.
 * Stejná desetina metru a úhlový krok jako v binárních datech. */
export function alignKrizikovaSlots(cars) {
  for (let i = 0; i < cars.length; i += 3) {
    const x = cars[i] - AX, z = cars[i + 1] - AZ;
    const along = x * ux + z * uz, depth = z * ux - x * uz;
    if (along < 2.3 || along > length - 2.3 || depth < 0 || depth > 4.7) continue;
    if (Math.cos(cars[i + 2] - west) < 0.99) continue;
    // 2,8 m na vozovkovou stranu od obruby. I dodávka 5 × 1,92 m má rezervu:
    // příčný půlrozměr po natočení je (5 sin 60° + 1,92 cos 60°) / 2 = 2,65 m.
    cars[i] = Math.round((AX + along * ux - 2.8 * uz) * 10) / 10;
    cars[i + 1] = Math.round((AZ + along * uz + 2.8 * ux) * 10) / 10;
    cars[i + 2] = ((Math.round(angle * 128 / Math.PI) + 256) % 256) * Math.PI / 128;
  }
}
