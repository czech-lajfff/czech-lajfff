// Zábrana pro motorový člun v severním ústí Čertovky (#1368). Pod mostem „Pod Karlovým mostem“ (OSM 28702005)
// má simulace světlost jen 1,2 m a člun potřebuje 3 m, viz docs/CERTOVKA-PRISTUP.md. Loďky a paddleboardy projedou.
interface Point { x: number; z: number }

/** střed mostu a směr osy ramene k Vltavě (jednotkový) */
const BRIDGE: Point = { x: -936.2, z: 43.1 }, OUT: Point = { x: 0.86, z: -0.51 };
/** vzdálenost, na které se zastaví střed člunu: polovina mostu 3 m, příď 5 m a rezerva */
const STOP = 12;
/** šířka hlídaného pásu do stran od osy: celé rameno, nikoli řeka */
const REACH = 25;

const along = (p: Point) => (p.x - BRIDGE.x) * OUT.x + (p.z - BRIDGE.z) * OUT.z;
const across = (p: Point) => Math.abs((p.x - BRIDGE.x) * OUT.z - (p.z - BRIDGE.z) * OUT.x);

/** Míří krok člunu pod most? Od mostu pryč smí vždy, aby uvnitř neuvázl. */
export function certovkaClosed(from: Point, to: Point): boolean {
  const a = along(from), b = along(to);
  return across(to) < REACH && Math.abs(b) < STOP && Math.abs(b) < Math.abs(a);
}
