// OSM © přispěvatelé OpenStreetMap (ODbL): mostní obrysy 904148543 a 244981647,
// příčné řezy osou mezi cestami 311105555/311105556 a 250682927/250682929.
import { toLocal } from '../geo/proj';
import { deckFrame } from './bridgeEdges';
import type { BaseData, RailRec, RoadRec, TerrainData } from '../data/types';
import { sampleHeight } from './heightfield';
import { iprCechProfile } from './iprCechProfile';
import { LEGII_PIERS } from './iprLegiiProfile';
import { streetField } from './streetLevels';

type LL = readonly [number, number];
type Anchor = readonly [id: number, lat: number, lon: number];
export const CECH = 'Čechův most', LEGII = 'most Legií';

const VICTORIES: readonly Anchor[] = [
  [1782548472, 50.0922467, 14.4174223], [1782548476, 50.0923230, 14.4176648],
  [1782548524, 50.0936413, 14.4163675], [1782548531, 50.0938189, 14.4168298],
];
const HEADS = [
  { guardian: [8397083542, 50.0926597, 14.4170665], hydra: [8397083530, 50.0927659, 14.4174273] },
  { guardian: [8397083551, 50.0931370, 14.4167521], hydra: [8397083520, 50.0932432, 14.4171129] },
] as const;
const CECH_LAMPS: readonly Anchor[] = [
  [12898786445, 50.0924659, 14.4175093], [12898796661, 50.0928561, 14.4172602], [12898800456, 50.0930810, 14.4171091],
  [12898807915, 50.0924071, 14.4173523], [12898816602, 50.0928058, 14.4170798], [12898796544, 50.0930266, 14.4169317],
];
/** Staničení tří dvojic, které v OSM chybějí, odečtené z fotografie mostu z boku (přesnost asi 3 m, docs/visuals/mosty-cechuv-legii.md). */
const CECH_PHOTO_PAIRS = [40, 124, 155] as const;
const LEGII_LAMPS: readonly Anchor[] = [
  [11741394430, 50.0813431, 14.4082870], [11741394431, 50.0812022, 14.4082997],
  [11741394432, 50.0813557, 14.4087395], [11741394433, 50.0812134, 14.4087458],
  [11741394434, 50.0813700, 14.4092432], [11741394435, 50.0812250, 14.4092511],
  [11741394436, 50.0813840, 14.4097358], [11741394437, 50.0812345, 14.4097485],
  [13294929467, 50.0814148, 14.4109239], [13294929468, 50.0812630, 14.4109338],
  [13294929465, 50.0814321, 14.4115518], [13294929466, 50.0812831, 14.4115673],
  [13294929463, 50.0814489, 14.4121397], [13294929464, 50.0812982, 14.4121517],
  [13294929461, 50.0814868, 14.4126480], [13294929462, 50.0812834, 14.4126661],
];

export const HISTORIC_DECKS = [
  { name: CECH, a: [50.092289, 14.417548], b: [50.093681, 14.416625], hw: 8.15 },
  { name: LEGII, a: [50.081267, 14.408071], b: [50.081392, 14.412883], hw: 8.35 },
] as const;

export interface BridgePoint { x: number; z: number; yaw: number; station: number }
export interface HistoricLayout {
  towers: BridgePoint[];
  heads: { station: number; guardian: BridgePoint; hydra: BridgePoint }[];
  lamps: BridgePoint[];
  piers: number[];
}

function fromLL(ll: LL) { return toLocal(...ll); }
export function historicLayout(spec: typeof HISTORIC_DECKS[number]): HistoricLayout {
  const [ax, az] = fromLL(spec.a), [bx, bz] = fromLL(spec.b);
  const f = deckFrame(ax, az, bx, bz);
  const yaw = (side: number) => Math.atan2(f.uz * side, -f.ux * side);
  const at = (station: number, offset: number): BridgePoint => ({
    station, x: ax + f.ux * station + f.uz * offset, z: az + f.uz * station - f.ux * offset, yaw: yaw(Math.sign(offset)),
  });
  const point = ([, lat, lon]: Anchor): BridgePoint => {
    const [x, z] = toLocal(lat, lon);
    return { x, z, station: f.station(x, z), yaw: yaw(Math.sign(f.offset(x, z))) };
  };
  if (spec.name === CECH) {
    const heads = HEADS.map(({ guardian, hydra }) => {
      const g = point(guardian), h = point(hydra);
      return { station: (g.station + h.station) / 2, guardian: g, hydra: h };
    });
    // Východní chodník 311105556 leží 6,8–7,0 m od osy. Sokly široké
    // 54 cm patří k okraji desky, staničení z OSM zůstane zachované.
    const lampOffset = spec.hw - 0.3;
    const lamps = CECH_LAMPS.map(anchor => {
      const p = point(anchor), offset = f.offset(p.x, p.z);
      return at(p.station, offset < 0 ? -lampOffset : Math.max(6.7, Math.min(lampOffset, offset)));
    });
    // Všech dvanáct kandelábrů: v každém poli dvě dvojice proti sobě, tři dvojice z OSM a tři z fotografie.
    for (const s of CECH_PHOTO_PAIRS) lamps.push(at(s, lampOffset), at(s, -lampOffset));
    return { towers: VICTORIES.map(point), heads, lamps, piers: heads.map(h => h.station) };
  }
  // Malostranské domky v rozích obrysu, u divadla na krajním říčním pilíři (budovy OSM 1295684794
  // a 1295684796).
  const towers = [at(2.4, -6.7), at(0, 0), at(312.2, -9.1), at(312.8, 10.2)];
  // Severní domek usaď podle rozšíření na obrysu mostovky.
  // Osa zmapovaného chodníku (OSM 250682927) prochází jižně od něj.
  const northwest = point([2522472865, 50.0813370, 14.4080675]);
  towers[1] = at(northwest.station, f.offset(northwest.x, northwest.z) + 0.25);
  // Zachovat staničení z OSM, napříč ale lampy usadit na skutečně vykreslený parapet.
  const lamps = LEGII_LAMPS.map(anchor => {
    const p = point(anchor);
    return at(p.station, Math.sign(f.offset(p.x, p.z)) * (spec.hw - 0.25));
  });
  return { towers, heads: [], lamps, piers: [...LEGII_PIERS] };
}

// Jen původní mostní trasy, ne nábřeží, krátké příčné spojky ani schody.
const FIXED_WAYS = new Set([127867974, 136122214, 1328077842, 311105555, 311105556, 106518154, 250682927, 250682929]);
export const hasHistoricBridgeLamps = (id: number) => FIXED_WAYS.has(id);

/** Herní světlosti ve vrcholu vůči místní hladině, od začátku osy (podklady v docs/visuals/mosty-cechuv-legii.md).
 * null = pole nad ostrovem či mimo průjezdný pás u nábřeží, nikoli nízká alternativní trasa. */
export const HISTORIC_CROWNS = {
  [CECH]: [6.8, 7.85, 8.15],
  [LEGII]: [7.15, 7.05, 7.15, null, null, 6.8, 6.8, 6.8, null],
} as const;

/** Obálka nejvyššího modelu z #474: komín 6,05 m, kolesnice 10,5 m. */
export const CRUISE_CLEARANCE = { height: 6.05, beam: 10.5, margin: 0.25 };

/** Mostovka má krátké nájezdy na souši: DMR v líci opěry měří i terén pod mostem.
 * Uzly používá společně deska, koleje, vozovka i klenby; mimo krajní uzly držíme výšku napojení. */
export function historicDeckProfile(name: typeof CECH | typeof LEGII, length: number, water: number, bank: (s: number) => number) {
  const cech = name === CECH;
  const breaks = cech ? [0, 23, length - 30, length + 11] : [-6, 12, length - 44, length];
  const heights = [bank(breaks[0]), water + (cech ? 8.15 : 8.85), water + (cech ? 9.42 : 8.85), bank(breaks[3])];
  const height = (s: number) => {
    const i = s < breaks[1] ? 0 : s < breaks[2] ? 1 : 2;
    const t = Math.max(0, Math.min(1, (s - breaks[i]) / (breaks[i + 1] - breaks[i])));
    return heights[i] + t * (heights[i + 1] - heights[i]);
  };
  return { height, breaks };
}

// Obrys 904148543: celá skupina odpovídajících vozovek, přechodů,
// chodníků a kolejí v base.bin. Bez ověřených větví zůstane #480.
const cechWays = new Set([
  30123514, 127867974, 136122214, 141493870, 311105555, 311105556, 870328378,
  904148539, 904148540, 904148541, 904148542, 904148544, 904148545, 904148547,
  904148548, 904197373, 904197375, 904197377, 905032154, 1226768727, 1226768728,
  1232429194, 1232429195, 1234360078, 1328077842, 1330732414,
  475364602, 475364605, 475364616, 475364617, 476507512, 476507514,
]);

export function prepareCech(world: BaseData, data: TerrainData) {
  const ways: (RailRec & Partial<RoadRec>)[] = [...world.bridges, ...world.bridgeRails].filter(w => cechWays.has(w.id));
  if (ways.length !== cechWays.size || data.waterLevelAsl !== 185.1) return null;
  const signature = ways.flatMap(w => [w.id, ...Array.from(w.t, c => c.charCodeAt(0)),
    w.bridge ?? 0, w.tunnel ?? 0, w.w ?? 0, w.layer ?? 0, ...w.p])
    .reduce((h, n) => Math.imul(h ^ Math.round(n * 1000), 16777619) >>> 0, 2166136261);
  if (signature !== 106868705) return null;
  // ulice na nábřeží Kapitána Jaroše má vlastní výšku, terén po 10 m je pod ní u zdi rozmazaný
  const street = streetField(data, { minX: -460, minZ: -780, maxX: -180, maxZ: -480 });
  const terrain = { waterLevelAsl: data.waterLevelAsl, heightAt: (x: number, z: number) => sampleHeight(street, x, z) };
  const { a, b, hw } = HISTORIC_DECKS[0], [ax, az] = fromLL(a);
  const axis = { ax, az, hw, ...deckFrame(ax, az, ...fromLL(b)) };
  const profile = iprCechProfile(axis, terrain);
  if (![...profile.deck, ...profile.asphalt].every(Number.isFinite)) return null;
  return { ...profile, ids: cechWays };
}

// Horní pokračování v t_-1_-2 a t_-1_-1, nikoliv souběžné dolní
// vozovky 28159126 a 1215035747 ani chodníky náplavky.
export const cechApproaches = new Set([
  141514472, 172382121, 172382122, 904208889, 904208890, 904266277, 904266278, 904266285,
  55503425, 850501777, 870328373, 870328374, 870328375, 870328376, 870328377,
  904266275, 904266276, 904266281, 904266282, 1226768726, 972214280,
  115721672, 904148530, 904148535, 904197388, 904266287, 904266288, 998180850,
  998180856, 1234360082, 1330732415, 1330732417, 1389392170, 904197385, 1328077847,
  31692735, 128733439, 351890115, 405997835, 475364597, 904148534, 905032155,
  905032156, 1234360080, 1234360081, 1234360083, 1328077844, 1377439271, 1389392169,
]);
