import { ColorGeo, type XZ } from '../vehicles/colorGeo';
import { footSegs, type MergeMesh, type MergeSource } from '../city/StreetFurniture';
import { seatKey, type Seat } from '../city/seatLogic';
import type { GameTime } from '../core/GameTime';
import type { Collision, Seg } from './Collision';
import type { Span } from './promenades';
import { riversideMarket, riversideSummer } from './promenadeCalendar';

function model(kind: 'boat' | 'stall', cloth: string): MergeMesh {
  const kit = new ColorGeo(), box = kit.box.bind(kit);
  if (kind === 'boat') {
    // Dlouhý nízký trup se zúženými konci, krytý salon a otevřená přední paluba.
    const rim: XZ[] = [[-1.6,-9], [1.6,-9], [2.2,-7.2], [2.2,6.6], [1.5,8.9], [0,10], [-1.5,8.9], [-2.2,6.6], [-2.2,-7.2]];
    kit.loft(rim.map(([x,z]) => [x * .83, z * .94]), -.32, rim, .98, '#294854');
    // Úvazy z boku k hraně a zábradlí otevřené paluby.
    for (const end of [-1, 1]) kit.bar([2, .99, end*6], [4.3, 1.08, end*8.6], .07, '#8e7759');
    for (const x of [-1.9, 1.9]) {
      for (const z of [2.8, 5, 7.2]) box(.07, .86, .07, x, 1.49, z, '#efe4c8');
      box(.08, .08, 4.5, x, 1.92, 5, '#ab8464');
    }
    box(4.25, .16, 15, 0, 1, 0, '#ab8161');
    box(3.65, 1.8, 8.7, 0, 1.96, -2, '#ddd1b1');
    for (const side of [-1, 1]) for (const z of [-5, -3, -1, 1])
      box(.08, 1, 1.65, side * 1.83, 2.12, z, '#426575');
    box(4, .18, 9.1, 0, 2.93, -2, cloth);
    for (const x of [-1.6, 1.6]) box(.09, 2, .09, x, 2.04, 6, '#d6c6a9');
    box(3.8, .12, 4, 0, 3.04, 4.5, '#dfc494');
    for (const z of [3.8, 5.4]) box(1.3, .72, .62, 0, 1.44, z, '#aa7750');
  } else {
    for (const x of [-1.35, 1.35]) for (const z of [-1.2, 1.2])
      box(.07, 2.3, .07, x, 1.15, z, '#aa9274');
    for (const side of [-1, 1]) {
      box(1.63, .14, 2.85, side * .76, 2.48, 0, cloth, 0, 0, -side * .31);
    }
    box(.85, .90, 2.55, -1, .45, 0, '#ac815d');
    for (const [i, color] of ['#bd6541', '#9dba65', '#e3b559'].entries()) {
      const z = (i - 1) * .8;
      box(.67, .13, .72, -1, .97, z, '#ccad7e');
      kit.cyl(.30, .16, 5, -1, 1.1, z, color, 'y', .19);
    }
  }
  const g = kit.build().toNonIndexed();
  const attr = (s: string) => g.getAttribute(s).array as Float32Array;
  return { pos: attr('position'), nrm: attr('normal'), col: attr('color'), verts: g.getAttribute('position').count };
}

interface Spot { x: number; z: number; h: number; kind: 'boat' | 'stall' | 'seat' }
interface BankSeat { seat: Seat; key: number; y: number }

export class PromenadeLife implements MergeSource {
  dirty = true;
  private summer = false;
  private market = false;
  private tiles = new Map<string, Spot[]>();
  private stalls?: MergeMesh[];
  private boat?: MergeMesh;
  drawn = { boats: 0, stalls: 0 };

  constructor(private col: Collision, private time: GameTime) {}

  update() {
    const summer = riversideSummer(this.time.date), market = riversideMarket(this.time.date, this.time.hours);
    if (summer === this.summer && market === this.market) return;
    this.dirty = true;
    this.summer = summer;
    this.market = market;
    for (const [key, spots] of this.tiles) this.colliders(key, spots);
  }

  private colliders(key: string, spots: Spot[]) {
    const segs: Seg[] = [];
    for (const p of spots) {
      if (p.kind === 'boat' && this.summer) {
        const y = this.col.terrain.waterLevelAt(p.x, p.z);
        segs.push(...footSegs(p.x, p.z, p.h, 2, 8.5, y - .3, y + 1));
      } else if (p.kind === 'stall' && this.market) {
        const y = this.col.crownAt?.(p.x, p.z, Infinity);
        if (y !== undefined) segs.push(...footSegs(p.x - Math.cos(p.h), p.z + Math.sin(p.h), p.h, .43, 1.28, y - .2, y + 1));
      }
    }
    if (segs.length) this.col.addSegs('promenade-life:' + key, segs);
    else this.col.removeTile('promenade-life:' + key);
  }

  load(key: string, spans: Span[]) {
    const spots: Spot[] = [];
    for (const { a, b, width, access } of spans) {
      if (!width || a.x < -566 || a.x > -430) continue; // Pravý břeh mezi Palackého mostem a Výtoní.
      const lo = Math.min(a.z, b.z), hi = Math.max(a.z, b.z);
      if (hi < 1873 || lo > 2240) continue;
      const place = (z: number, d: number, kind: Spot['kind']) => {
        if (z < lo || z >= hi) return;
        const t = (z - a.z) / (b.z - a.z), nx = a.nx + t * (b.nx - a.nx), nz = a.nz + t * (b.nz - a.nz);
        spots.push({ x: a.x + t * (b.x - a.x) + nx * d, z: z + nz * d,
          h: kind === 'seat' ? Math.atan2(-nx, -nz) : Math.atan2(-nz, nx), kind });
      };
      for (let z = 1900; z <= 2040; z += 8) place(z, 6.5, 'stall');
      for (const z of [1932, 2048]) place(z, -5, 'boat');
      for (let z = 1873; z < 2240; z += 4) place(z, -.81, 'seat');
      if (access?.steps) place((a.z + b.z) / 2, width - 2.2 + .16, 'seat'); // těsně za boční hranou schodu
    }
    if (spots.length) { this.tiles.set(key, spots); this.colliders(key, spots); this.dirty = true; }
  }

  unload(key: string) {
    if (!this.tiles.delete(key)) return;
    this.col.removeTile('promenade-life:' + key);
    this.dirty = true;
  }

  /** kotví do `r` metrů od místa loď? */
  boatNear(x: number, z: number, r: number): boolean {
    if (this.summer) for (const spots of this.tiles.values()) for (const p of spots) if (p.kind === 'boat' && Math.hypot(p.x - x, p.z - z) < r) return true;
    return false;
  }

  forEachSeat(x: number, z: number, radius: number, visit: (s: BankSeat) => void) {
    if (!this.summer) return;
    for (const spots of this.tiles.values()) for (const p of spots) {
      if (p.kind !== 'seat' || Math.hypot(x - p.x, z - p.z) > radius) continue;
      const y = this.col.crownAt?.(p.x, p.z, Infinity);
      if (y !== undefined) visit({ seat: { x: p.x, z: p.z, heading: p.h, top: 0 }, key: seatKey(p.x, p.z, 211), y });
    }
  }

  collect(cx: number, cz: number, margin: number, add: Parameters<MergeSource['collect']>[3]) {
    this.drawn.boats = this.drawn.stalls = 0;
    for (const spots of this.tiles.values()) for (const p of spots) {
      if (p.kind === 'seat' || !(p.kind === 'boat' ? this.summer : this.market)) continue;
      if (Math.hypot(p.x - cx, p.z - cz) > margin + (p.kind === 'boat' ? 160 : 90)) continue;
      if (p.kind === 'boat') {
        this.boat ??= model('boat', '#355951');
        add(this.boat, p.x, this.col.terrain.waterLevelAt(p.x, p.z), p.z, p.h);
        this.drawn.boats++;
      } else {
        const y = this.col.crownAt?.(p.x, p.z, Infinity);
        if (y === undefined) continue;
        this.stalls ??= ['#e7d9bb', '#728d78', '#ae6955'].map(c => model('stall', c));
        add(this.stalls[Math.round(p.z / 8) % 3], p.x, y, p.z, p.h);
        this.drawn.stalls++;
      }
    }
  }
}
