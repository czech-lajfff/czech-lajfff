import { cechApproaches } from '../../src/world/historicBridgeLayout';
import type { WalkEvent } from './bridgeWalkEvents';
import { Polyline } from '../../src/core/util';
import type { Input } from '../../src/core/Input';
import { Player } from '../../src/player/Player';
import type { Collision } from '../../src/world/Collision';

export interface WalkPath { id: number; line: Polyline; bridge: boolean; lo: number; hi: number }
export const walker = (collision: Collision) => new Player({
  axis: (_: string, key: string) => Number(key === 'KeyW'),
  isDown: () => false, pressed: () => false, takeEdges: () => [],
} as unknown as Input, collision);

/** Ověřený start na mostovce: OSM ID, směr, poloha x, z skutečného začátku (u směru 1 lo, u -1 hi) a výška desky. */
export type DeckStart = readonly [id: number, dir: number, x: number, z: number, deck: number];

// Sousední úsek na mostovku ve výšce do 0,5 m opravdu dojde, streetAt ale sondu postaví pod desku.
// Patří sem jen ověřené směry, obecné pravidlo podle deckAt schovává skutečné vady.
const DECK_STARTS: readonly DeckStart[] = [
  [23048004, -1, 3204.00, -2218.50, 0.00], [30029796, -1, -2902.80, 20.00, 94.57], [30170364, 1, -2906.90, 27.70, 95.05],
  [31573056, -1, -661.50, 2317.60, 12.18], [31729918, 1, -664.90, 2306.60, 12.18], [48056112, 1, -1080.00, 5773.80, 4.11],
  [93480380, 1, -555.70, 146.10, 4.15], [250682926, -1, -806.00, 694.00, 11.30], [475364597, 1, -328.80, -723.20, 11.37],
  [531085533, 1, 480.10, -2792.30, -3.95], [531085534, 1, 246.20, -2840.50, -9.00], [651658580, -1, 1103.40, -1108.60, 3.03],
  [700422945, 1, 4063.90, 2890.70, 40.77], [779716467, -1, 4066.40, 2881.70, 40.51], [867873144, -1, -2866.30, -9.50, 90.07],
  [867873152, 1, -2904.10, -0.60, 91.95], [892248523, 1, 2871.60, -2532.30, -3.57], [892248525, 1, 2945.60, -2506.10, -3.61],
  [1017866134, 1, 1124.40, -1101.50, 7.42], [1132218648, -1, -1330.70, -2704.80, 0.71], [1263761079, 1, -946.80, 687.10, 7.24],
  [1287416019, -1, -710.50, -192.00, 0.59], [1393111531, -1, -543.00, 861.10, 5.38],
  [1316746772, -1, -4054.60, 198.60, 124.25], [1316746772, 1, -4022.80, 250.60, 124.25], [1353634449, 1, -604.30, 673.80, 6.03],
  [31729914, 1, -452.30, 2263.80, 12.18], [31729915, -1, -454.80, 2250.00, 12.18],
  // Most přes Husitskou: cyklostezky a pěšina začínají na konci desky a na nájezdu, pod nimi je opěra.
  [910804963, 1, 1654.50, 72.30, 27.15], [910804965, -1, 1668.50, 66.30, 27.90], [1112285901, 1, 1697.00, 52.90, 27.90],
  // Lávka přes Chotkovu: navazující cyklostezky začínají na konci desky, pod ním je zářez ulice.
  [1180016653, 1, -854.60, -775.80, 47.10], [1426448844, -1, -830.00, -777.40, 46.90],
  // Most nad Strakonickou: východní pokračování obou stezek začíná na desce, pod ní je zem o 5 m níž.
  [1038337198, 1, -469.10, 4136.10, 10.28], [1038337199, 1, -468.90, 4146.40, 10.27],
  // Lávka cyklostezky přes Seifertovu: schody vedou na její úroveň a krátké spojky v OSM nemají bridge; pod nimi je opěra.
  [30761377, -1, 1254.20, 195.40, 24.80], [30761381, -1, 1255.60, 196.10, 24.70], [30761384, -1, 1277.80, 157.00, 24.70],
  [905921524, 1, 1255.60, 196.10, 24.70], [905921524, -1, 1254.20, 195.40, 24.80], [905923353, 1, 1277.80, 157.00, 24.70],
  [905923353, -1, 1276.40, 156.40, 24.80], [1352713606, 1, 1254.20, 195.40, 24.80], [1352713607, 1, 1273.80, 160.90, 24.80],
  // Cyklomost přes Pod Krejcárkem: schody, pěšina i cyklostezka končí na desce u opěry, pod ní je zem o 3,6 až 5,4 m níž.
  [27940761, -1, 3336.30, -447.60, 69.64], [294030790, -1, 3336.30, -447.60, 69.64], [81835525, -1, 3344.30, -447.50, 70.30],
  // Předmostí Čechova mostu: úsek začíná na desce nájezdu nebo schodů o 1,2 až 3 m nad zemí; streetAt stavěl sondu pod ni
  // a ta pak na desku „vyskočila“. Se startem na desce skok není (ověřeno 2. 1. 2027).
  [30123517, -1, -283.30, -516.80, 6.77], [141509505, 1, -276.90, -516.90, 7.49], [141509451, -1, -255.00, -530.20, 7.81],
  [904148549, 1, -324.50, -711.50, 11.35], [1328077844, 1, -284.50, -738.10, 10.43],
];
/** Opačná výjimka: [OSM ID, směr, x, z, výška terénu]. Zkouška by tu začala na desce, kam se od země dojít nedá,
 *  a pád z ní je jen vlastnost zkoušky. Platí pro jeden směr a jen na skutečném začátku.
 *  566457575: na desku se ze země dojít dá, ale po tomto úseku ne. Vede do malé stavby (12261848), jejíž stěny
 *  postavu z desky zastaví asi 0,35 m před začátkem zkoušky; začátek leží v linii stěny (ověřeno 31. 12. 2026). */
const GROUND_STARTS: readonly DeckStart[] = [
  [45254534, -1, 3777.20, -2661.70, 14.04], [666271848, -1, 4297.10, -2018.20, 10.83], [241677936, -1, 3364.50, -650.20, 16.41],
  [566457575, -1, -2860.90, -5.40, 88.27], [481798771, -1, -5003.60, 4073.90, 137.19], [168432754, -1, 3576.00, 4691.20, 51.32],
  [141925903, -1, -924.20, 5528.50, 9.61], [204897194, -1, -3121.50, 5804.60, 125.56], [204897206, -1, -3121.50, 5804.60, 125.56],
  [812628281, -1, -924.20, 5528.50, 9.61],
];
// Horní chodníky Jiráskova mostu: streetAt je postaví pod mostovku, jeden směr i do vody.
const JIRASKUV_WALKS = new Set([133330978, 555781237, 1133112135, 1414327920]);

/** Poloha a výška sedí na půl metru: po posunu dat výjimka neplatí. */
const atStart = ([, , sx, sz]: DeckStart, x: number, z: number) => Math.hypot(x - sx, z - sz) <= 0.5;
const onDeck = ([, , , , deck]: DeckStart, y: number | null | undefined) => y != null && Math.abs(y - deck) <= 0.5;

/** Jediné místo, které pozná ověřený začátek: ID, směr a skutečná poloha. Platí pro --compare, --falls i kontrolu na vstupu. */
function verifiedStart(id: number, dir: number, x: number, z: number, starts: readonly DeckStart[] = DECK_STARTS) {
  return starts.find((s) => s[0] === id && s[1] === dir && atStart(s, x, z));
}

/** Výjimky, které nesedí na žádnou aktuální trasu: jinak by tiše přestaly platit a opravený směr seznam známých vad nehlídá. */
export function deckStartProblems(paths: readonly Pick<WalkPath, 'id' | 'line' | 'lo' | 'hi'>[], deckAt: (x: number, z: number) => number | null | undefined,
  starts: readonly DeckStart[] = DECK_STARTS, surface = 'mostovka') {
  return starts.flatMap((start) => {
    const [id, dir] = start;
    const found = paths.filter((p) => p.id === id).map((p) => p.line.sample(dir === 1 ? p.lo : p.hi))
      .filter(([x, z]) => verifiedStart(id, dir, x, z, [start]));
    if (!found.length) return [`${id}:${dir}: žádná trasa nezačíná na ${start[2]}, ${start[3]}`];
    return found.some(([x, z]) => onDeck(start, deckAt(x, z))) ? [] : [`${id}:${dir}: na začátku není ${surface} ve výšce ${start[4]}`];
  });
}

/** Totéž pro začátky na zemi: místo mostovky se ověřuje výška terénu. */
export function groundStartProblems(paths: Parameters<typeof deckStartProblems>[0], heightAt: (x: number, z: number) => number,
  starts: readonly DeckStart[] = GROUND_STARTS) {
  return deckStartProblems(paths, heightAt, starts, 'terén');
}

/** Po uváznutí pokračujeme o 80 cm dál, aby nezmizely další závady téhož úseku. */
export function walk(player: Player, { id, line, bridge, lo, hi }: WalkPath, dir: number, report?: (fall: { x: number; z: number; y: number; landingX: number; landingZ: number; drop: number }, walked: number) => void) {
  const events: WalkEvent[] = [];
  const pos = player.pos, to = dir === 1 ? hi : lo;
  let best = dir === 1 ? lo : hi, slow = 0, steps = 0;
  let edge: { x: number; z: number; y: number } | undefined;
  // kde sonda postavu postavila; pád hned tam neříká, že se tam dá dojít
  let start = { x: 0, z: 0 };
  /** Deska pod ověřeným začátkem. Po uváznutí uprostřed úseku platí běžné pravidlo. */
  function verifiedDeck(x: number, z: number) {
    const listed = best === (dir === 1 ? lo : hi) ? verifiedStart(id, dir, x, z) : undefined;
    if (!listed) return undefined;
    const deck = player.collision.bridges.deckAt(x, z);
    if (!onDeck(listed, deck)) throw Error(`Start na mostovce ${id}:${dir}: deckAt nevrátil desku ve výšce ${listed[4]}`);
    return deck!;
  }
  /** Terén pod ověřeným začátkem na zemi, stejně jako u desky jen na skutečném začátku směru. */
  function verifiedGround(x: number, z: number) {
    const listed = best === (dir === 1 ? lo : hi) ? verifiedStart(id, dir, x, z, GROUND_STARTS) : undefined;
    if (!listed) return undefined;
    const ground = player.collision.terrain.heightAt(x, z);
    if (!onDeck(listed, ground)) throw Error(`Start na zemi ${id}:${dir}: terén není ve výšce ${listed[4]}`);
    return ground;
  }
  function spawn() {
    edge = undefined;
    const [x, z, h] = line.sample(best);
    start = { x, z };
    if (report) {
      // Na Karlově, Čechově a mostě Legií vede streetAt na spodní náplavku.
      // Pro horní chodníky použijeme stejné vazby jako kresba silnic.
      // Spojka 1249854717 vede na horní tramvajové nástupiště 141493877.
      // Horní chodníky Jiráskova mostu: streetAt je postaví pod mostovku, jeden směr i do vody.
      const upper = id === 132415117 || id === 1249854717 || id === 250682927 || id === 250682929 || JIRASKUV_WALKS.has(id) || cechApproaches.has(id) || player.collision.bridges?.cech?.ids.has(id);
      const hint = upper ? player.collision.bridges.deckAt(x, z) : verifiedGround(x, z) ?? verifiedDeck(x, z);
      player.spawn(x, z, h + (dir < 0 ? Math.PI : 0), hint ?? player.collision.streetAt(x, z).y);
      return;
    }
    // V uzlu 1573170490 navazuje chodník Záběhlické na pěšinu 141873952.
    // Nad oběma je železnice 12241785. Infinity by sondu vysadilo na kolejích.
    const underRail = id === 143766529 && Math.hypot(x - 4125.4, z - 3489.5) < 0.1;
    // Spodní nástup krytých schodů leží pod lávkou 303049012. Opačný směr začíná nahoře.
    const lowerLanding = id === 303049011 && dir === 1 && best === 0;
    // Pěšiny 1424238483 a 1424238487 končí na předmostí Palackého mostu a v opačném směru tam začínají. Ulice pod
    // koncem mostovky je o 5 m níž, sonda by stála před čelem zdiva opěry; skutečný chodec přichází po mostovce.
    const palackeho = dir === -1 && best === hi && (id === 1424238483 || id === 1424238487)
      ? player.collision.bridges.deckAt(x, z) : undefined;
    player.spawn(x, z, h + (dir < 0 ? Math.PI : 0), palackeho ?? verifiedGround(x, z) ?? verifiedDeck(x, z) ?? (bridge && !underRail && !lowerLanding ? Infinity : player.collision.streetAt(x, z).y));
  }
  spawn();
  for (; steps < 200 + (hi - lo) * 50 && ((to - best) * dir >= 0.1 || edge);) {
    const [x, z] = line.sample(best + dir * Math.min(0.5, Math.abs(to - best))), y = pos.y;
    if (report && player.onGround) edge = { x: pos.x, z: pos.z, y };
    player.update(0.05, Math.atan2(x - pos.x, z - pos.z));
    if (edge && (player.onGround || player.swimming)) {
      const drop = edge.y - pos.y;
      if (drop >= 1.5) report?.({ ...edge, landingX: pos.x, landingZ: pos.z, drop }, Math.hypot(edge.x - start.x, edge.z - start.z));
      edge = undefined;
    }
    steps++;
    const { s, d } = line.project(pos.x, pos.z), dy = pos.y - y;
    if (![pos.x, pos.z, pos.y, s, d].every(Number.isFinite)) throw Error('Neplatná poloha chodce');
    if (Math.abs(dy) > 0.5) events.push({ type: 'jump', x: pos.x, z: pos.z, dy });
    if ((s - best) * dir > 0.015 && Math.abs(s - best) < 0.65) { best = s; slow = 0; }
    else slow++;
    if (!edge && (slow >= 15 || d > 1.5)) {
      events.push({ type: 'stuck', x: pos.x, z: pos.z, dy });
      best += dir * 0.8;
      slow = 0;
      if ((to - best) * dir <= 0) break;
      spawn();
    }
  }
  if ((to - best) * dir > 0.1) events.push({ type: 'timeout', x: pos.x, z: pos.z, dy: 0 });
  return { events, steps };
}
