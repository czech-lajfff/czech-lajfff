// Příprava silničního grafu z roads.bin: dekódování, index grafu, semafory (stopčáry, řadiče, fáze), uzly
// přechodů po dlaždicích a úseky vzdáleného nočního provozu (F5 A4).
// Běží ve workeru silnic (roadsWorker.ts), aby po načtení roads.bin nezdržela snímek (#89); bez workeru
// záložně na hlavním vlákně. Čistá logika bez three.js a DOM.
import { closeCharlesGate } from '../world/charlesTerracePaths';
import { fitUnderpassLinks } from './underpassLinks';
import { fitNarrowGraph } from './narrowStreets';
import { fitLetnaTunnel, fitLetnaPathGraph } from './letnaPortal';
import { decodeRoads, type RoadGraphData } from '../data/roadCodec.mjs';
import type { RoadFiles } from './roadTimeout';
import { buildGraphIndex, graphIndexBuffers, type GraphIndex } from './RoadGraph';
import { prepareSignals, packStops, unpackStops, type SignalPrep } from './signals';
import { crossingTiles, type CrossingTiles } from './crossings';
import { carNet } from './carNet';
import { liveLanes, trafficRings, type TrafficRings } from './trafficNetwork';
import { prepareFar, farGridBuffers, type FarGrid } from './nightTrafficLogic';

/** co dopravní AI potřebuje z grafu: semafory a uzly přechodů po dlaždicích */
export interface TrafficPrep extends SignalPrep {
  crossingTiles: CrossingTiles;
  /** směry hran, po kterých se provoz nikde nezasekne (trafficNetwork.ts) */
  live: Uint8Array;
  /** krátké okruhy jednosměrek, které se nesmí zaplnit */
  rings: TrafficRings;
}

export function prepareTraffic(d: RoadGraphData): TrafficPrep {
  const net = carNet(d);
  return { ...prepareSignals(d, net), crossingTiles: crossingTiles(d), live: liveLanes(d, net), rings: trafficRings(d, net) };
}

export interface RoadsPrep {
  d: RoadGraphData;
  index: GraphIndex;
  traffic: TrafficPrep;
  /** úseky proudů světel vzdáleného provozu v mřížce (bez výšek, ty doplní NightTraffic) */
  far: FarGrid;
  /** doba fází přípravy (ms) */
  ms: { decode: number; index: number; signals: number; far: number };
}

export function prepareRoads({ buf, levels }: RoadFiles): RoadsPrep {
  const t0 = performance.now();
  const d = decodeRoads(buf, levels);
  fitLetnaTunnel(d);
  fitLetnaPathGraph(d);
  closeCharlesGate(d);
  fitNarrowGraph(d);
  fitUnderpassLinks(d);
  const t1 = performance.now();
  const index = buildGraphIndex(d);
  const t2 = performance.now();
  const traffic = prepareTraffic(d);
  const t3 = performance.now();
  const far = prepareFar(d);
  const t4 = performance.now();
  return { d, index, traffic, far, ms: { decode: t1 - t0, index: t2 - t1, signals: t3 - t2, far: t4 - t3 } };
}

/** buffery přípravy k předání z workeru bez kopírování (každý jen jednou) */
export function roadsPrepBuffers(p: RoadsPrep): ArrayBuffer[] {
  const { d } = p;
  const arrays = [
    ...Object.values(d.ways), ...Object.values(d.nodes), ...Object.values(d.edges), d.shape,
    p.traffic.carDegree, p.traffic.nodeWidth, p.traffic.crossingTiles.start, p.traffic.crossingTiles.nodes, p.traffic.live, p.traffic.rings.of, p.traffic.rings.len,
  ];
  const set = new Set<ArrayBuffer>(arrays.map((a) => a.buffer as ArrayBuffer));
  for (const b of graphIndexBuffers(p.index)) set.add(b);
  for (const b of farGridBuffers(p.far)) set.add(b);
  return [...set];
}

/** příprava ve tvaru zprávy z workeru: stopčáry zabalené do pole */
export type RoadsPrepMsg = Omit<RoadsPrep, 'traffic'> & { traffic: Omit<TrafficPrep, 'stops' | 'innerStops'> & { stops: Float64Array; innerStops: Float64Array } };

export function packRoadsPrep(p: RoadsPrep): { msg: RoadsPrepMsg; transfer: ArrayBuffer[] } {
  const stops = packStops(p.traffic.stops), innerStops = packStops(p.traffic.innerStops);
  const msg: RoadsPrepMsg = { ...p, traffic: { ...p.traffic, stops, innerStops } };
  return { msg, transfer: [...roadsPrepBuffers(p), stops.buffer as ArrayBuffer, innerStops.buffer as ArrayBuffer] };
}

export function unpackRoadsPrep(m: RoadsPrepMsg): RoadsPrep {
  return { ...m, traffic: { ...m.traffic, stops: unpackStops(m.traffic.stops), innerStops: unpackStops(m.traffic.innerStops) } };
}
