import { EDGE, ROAD_CLASSES } from '../data/roadCodec.mjs';
import { isServiceKind } from '../vehicles/beacons';
import type { Vehicle } from '../vehicles/Vehicles';
import type { RoadGraph } from './RoadGraph';
import type { SignalColor, SignalStop } from './signals';
import { crossedRed, pedestrianSurface, roadLimitAtSample, speedBand, wrongWay, type Offence } from './trafficOffences';

type Sample = { x: number; z: number; edge: number; s: number; time: number };
export type OffenceRecord = Sample & { kind: Offence; kmh: number; limit: number; band: number; cameraObserved: boolean; roadClass: string };

/** Evidence za aktuální hraní. Neúčtuje peníze ani nepřiděluje body. */
export class Offences {
  constructor(private surfaceAt: (x: number, z: number, y: number) => { bridge: boolean; y: number },
    private signalAt?: (stop: SignalStop, time: number) => SignalColor | 'off') {}
  /** Konkrétní vůz přidělený do služby, nikoli libovolný vůz téhož druhu. */
  onDuty?: (v: Vehicle) => boolean;
  readonly records: OffenceRecord[] = [];
  private stops = new Map<number, SignalStop[]>();
  private previous: Sample | null = null;
  private vehicle: Vehicle | null = null;
  private elapsed = 0;
  private leaving = 0;
  private departed = new WeakSet<Vehicle>();
  private active = new Set<Offence>();
  /** limit vozovky pod vozem, vzorkovaný společně s přestupky */
  speedLimit: number | null = null;
  /** Synthetic CCTV witness check; consequences remain with the later wanted-system integration. */
  cameraObserved: ((x: number, z: number, y: number) => boolean) | null = null;

  setStops(stops: readonly SignalStop[]) {
    this.stops.clear();
    for (const stop of stops) {
      const group = this.stops.get(stop.edge);
      if (group) group.push(stop); else this.stops.set(stop.edge, [stop]);
    }
  }

  update(dt: number, time: number, g: RoadGraph | null, v: Vehicle | null, onOffence: (record: OffenceRecord) => void) {
    if (v !== this.vehicle) {
      this.leaving = 0;
      if (v?.slot && !this.departed.has(v)) {
        this.departed.add(v);
        if (Math.hypot(v.pos.x - v.home.x, v.pos.z - v.home.z) < 1) this.leaving = 6;
      }
      this.vehicle = v; this.previous = null; this.active.clear(); this.elapsed = 0; this.speedLimit = null;
    }
    if (!g || !v || (v.kind !== 'car' && v.kind !== 'van' && v.kind !== 'taxi' && !isServiceKind(v.kind))) { this.speedLimit = null; return; }
    this.elapsed += dt;
    // Jeden pomalý výjezd ze stání. Couvání i popojíždění ukrajují ze stejné vzdálenosti.
    if (this.leaving > 0) this.leaving = Math.abs(v.speed) * 3.6 > 15 ? 0 : this.leaving - Math.abs(v.speed) * dt;
    if (this.elapsed < 0.1) return;
    this.elapsed = 0;
    const { x, z } = v.pos, { ways, edges } = g.d;
    const kmh = Math.abs(v.speed) * 3.6;
    // Pod zemí patří výška i hrana grafu stejné tunelové troubě.
    const tube = v.bore?.id;
    const floor = v.bore?.contact(x, z, 0);
    const surface = v.bore ? (floor && !floor.hit ? { y: floor.y, bridge: false } : null) : this.surfaceAt(x, z, v.pos.y);
    if (!surface || Math.abs(surface.y - v.pos.y) > 1.5) { this.previous = null; this.active.clear(); this.speedLimit = null; return; }
    const sameLayer = (e: number) => g.d.tunnels?.get(e)?.tube === tube && !!(edges.flags[e] & EDGE.BRIDGE) === surface.bridge;
    const car = g.nearest(x, z, null, 18, e => sameLayer(e) && !!(edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)), tube);
    const carWay = car ? edges.way[car.edge] : -1;
    this.speedLimit = car ? roadLimitAtSample(car.dist, ways.w[carWay] / 2, v.pos.y, surface.y,
      sameLayer(car.edge), ways.limit[carWay]) : null;
    // Podle § 41 odst. 1 je siréna jen doplňkem výstražného světla.
    // Nehody řeší samostatně VehicleManager. Limit v HUD zůstává viditelný.
    if (isServiceKind(v.kind) && v.beacons && this.onDuty?.(v)) {
      this.previous = null;
      this.active.clear();
      return;
    }
    const onRoad = this.speedLimit !== null;
    const zone = !onRoad && !v.bore && g.nearest(x, z, null, 12, e => sameLayer(e) && !(edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) && ROAD_CLASSES[ways.cls[edges.way[e]]] === 'pedestrian');
    const p = zone && zone.dist < ways.w[edges.way[zone.edge]] / 2 ? zone : car;
    const prev = this.previous;
    this.previous = null;
    if (!p) { this.active.clear(); return; }
    const { edge, s } = p, w = edges.way[edge], half = ways.w[w] / 2;
    const sample = this.previous = { x, z, edge, s, time };
    const seen = new Set<Offence>();
    const limit = ways.limit[w], band = onRoad ? speedBand(kmh, limit) : 0;
    const report = (kind: Offence) => {
      seen.add(kind);
      if (this.active.has(kind) && kind !== 'red') return;
      // Pouliční kamery nemají výhled skrz strop tunelu.
      const observed = !v.bore && (this.cameraObserved?.(x, z, v.pos.y + 1.2) ?? false);
      const record = { ...sample, kind, kmh, limit, band, cameraObserved: observed, roadClass: ROAD_CLASSES[ways.cls[w]] };
      this.records.push(record);
      if (this.records.length > 100) this.records.shift();
      onOffence(record);
    };
    if (band) report('speed');
    // Nepřemosťovat teleport, výměnu vozu ani výpadek mapy.
    const distance = prev ? Math.hypot(x - prev.x, z - prev.z) : Infinity;
    const continuous = prev && sameLayer(prev.edge) && time > prev.time && time - prev.time < 0.5 && distance > 0.03 && distance < 1 + (time - prev.time) * (Math.abs(v.speed) + 4);
    if (continuous && kmh > 2) {
      if (this.leaving <= 0 && onRoad && edge === prev.edge && v.speed > 0 && wrongWay(g.allowed(edge, true, 'car'), g.allowed(edge, false, 'car'), s - prev.s, distance)) report('wrongWay');
      for (const st of this.stops.get(prev.edge) ?? []) {
        if (crossedRed(prev, sample, st, this.signalAt)) report('red');
      }
      if (!v.bore && this.leaving <= 0 && !onRoad && p.s > 0 && p.s < edges.len[edge]) {
        const near = (node: number, dist: number) => g.carDegree[node] >= 3 && dist < g.nodeWidth[node] / 2 + 1;
        const h = g.pointAt(edge, s).h;
        const lateral = -(x - p.x) * Math.cos(h) + (z - p.z) * Math.sin(h);
        const surface = pedestrianSurface(ROAD_CLASSES[ways.cls[w]], ways.flags[w], half, lateral, near(edges.a[edge], s) || near(edges.b[edge], edges.len[edge] - s));
        if (surface) report(surface);
      }
    }
    this.active = seen;
  }
}
