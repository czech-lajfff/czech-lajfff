// Statické kolidery města kolem hráče ve světě Rapieru. Dva způsoby:
// – části 64 m (cityChunks.ts): výškové pole a sítě stěn, staví se s předstihem po krocích (ROWS řádků výšek nebo
//   jedna dávka WALLS stěn za snímek) a platí až celé. Stěny se pak mění rozdílem (parkující auta přibývají a mizí
//   celou jízdu), výšky se znovu berou jen po změně dlaždice a po posunu,
// – původní okno 72 m kolem hráče: přestavba po 10 m. Zůstává u mostů (dvě výšky nad sebou), nad úrovní ulice
//   (střechy), než jsou části hotové, a celé při vypnutí částí (`chunksEnabled = false`, v adrese `?physchunks=0`).
import type { Collision, Seg } from '../world/Collision';
import { GROUND_GROUPS, WALL_GROUPS, type PhysicsWorld, type RCollider } from './PhysicsWorld';
import { BUILD_R, CHUNK, CHUNK_CELLS, DROP_R, STATIC_R, chunkDistance, chunkKey, chunksAround, wallMesh } from './cityChunks';

const STATIC_CELL = 3;
/** o kolik smí být hráč nad ulicí, aby platily části bez střech */
export const STREET_RISE = 2;
/** nejnižší rozpočet snímku (ms), při kterém se staví dál, a nejdelší čekání na něj ve snímcích */
const BUILD_MS = 1;
const MAX_WAIT = 2;
/** řádků výškového pole za jeden krok stavby */
const ROWS = 3;
/** stěn v jedné síti; stavba sítě je nejdražší krok, proto po dávkách */
const WALLS = 24;
/** odstup od mostu navíc, než se kolize vrátí k částem (proti střídání na hranici) */
const RETURN_MARGIN = 8;

// Kolidery částí nepatří žádnému tělesu: u společného by Rapier po každé změně přepočítal hmotnost všech sítí.
interface Batch { segs: Seg[]; collider: RCollider | null }
interface Chunk {
  ix: number; iz: number;
  /** je v ní most: jedna výška na bod nestačí */
  layered: boolean;
  built: boolean;
  /** výšky se mají vzít znovu; `stale` = něco v ní přibylo, vezme se po posunu hráče */
  dirtyGround: boolean; stale: boolean;
  dirtyWalls: boolean;
  heights: Float32Array | null;
  ground: RCollider | null;
  walls: Batch[];
}

export class CityColliders {
  /** false = všude původní okno kolem hráče */
  chunksEnabled = true;
  readonly center = { x: NaN, z: NaN };
  readonly stats = { mode: 'none' as 'none' | 'window' | 'chunks', chunks: 0, buildMs: 0, builds: 0 };
  private ground: RCollider | null = null;
  private walls = new Map<Seg, RCollider>();
  private chunks = new Map<string, Chunk>();
  private using = false;
  private waited = 0;
  private slippery = false;
  private hooked = false;
  private checkAt = { x: NaN, z: NaN };
  private checks: Chunk[] = [];
  /** rozdělané vzorkování výšek; dosavadní zem platí až do výměny */
  private job: { chunk: Chunk; heights: Float32Array; row: number } | null = null;

  constructor(private physics: PhysicsWorld, private collision: () => Collision) {}

  get ready(): boolean { return this.using || !!this.ground; }
  get count(): number {
    let n = this.walls.size + (this.ground ? 1 : 0);
    if (this.using) for (const c of this.chunks.values()) n += colliders(c).length;
    return n;
  }

  setSlippery(on: boolean): void {
    this.slippery = on;
    this.ground?.setFriction(this.groundFriction);
    for (const c of this.walls.values()) c.setFriction(this.wallFriction);
    for (const c of this.chunks.values()) for (const k of colliders(c)) k.setFriction(k === c.ground ? this.groundFriction : this.wallFriction);
  }
  private get groundFriction(): number { return this.slippery ? 0.035 : 0.8; }
  private get wallFriction(): number { return this.slippery ? 0.025 : 0.5; }

  /** dlaždice přibyla nebo zmizela: části v obdélníku znovu vezmou výšky i stěny */
  invalidate(minX: number, minZ: number, maxX: number, maxZ: number): void {
    this.within(minX, minZ, maxX, maxZ, (c) => { c.dirtyGround = c.dirtyWalls = true; });
  }
  private within(minX: number, minZ: number, maxX: number, maxZ: number, fn: (c: Chunk) => void): void {
    for (const c of this.chunks.values()) {
      if (c.ix * CHUNK <= maxX && (c.ix + 1) * CHUNK >= minX && c.iz * CHUNK <= maxZ && (c.iz + 1) * CHUNK >= minZ) fn(c);
    }
  }

  /** zajistí kolidery kolem bodu; budgetMs = kolik času smí snímek věnovat další části */
  update(x: number, y: number, z: number, budgetMs: number): void {
    if (!this.physics.world) return;
    if (!this.chunksEnabled) { if (this.chunks.size) this.dropChunks(); this.window(x, y, z); return; }
    const col = this.collision();
    if (!this.hooked) {
      this.hooked = true;
      col.onAdded?.push((x0, z0, x1, z1) => this.within(x0, z0, x1, z1, (c) => { c.stale = true; }));
    }
    const usable = this.pump(col, x, y, z, budgetMs);
    if (!usable) {
      if (this.using) { this.using = false; this.enable(false); this.center.x = NaN; }
      this.window(x, y, z);
      return;
    }
    if (!this.using) { this.using = true; this.enable(true); this.dropWindow(); }
    this.center.x = x; this.center.z = z;
    this.stats.mode = 'chunks';
  }

  /** jeden krok údržby částí; vrací, jestli celé okolí hráče pokrývají */
  private pump(col: Collision, x: number, y: number, z: number, budgetMs: number): boolean {
    for (const [key, c] of this.chunks) if (chunkDistance(c.ix, c.iz, x, z) > DROP_R) { this.clear(c); this.chunks.delete(key); }
    const near = chunksAround(x, z, BUILD_R);
    let bridge = false, complete = true, next: Chunk | null = null;
    const margin = STATIC_R + (this.using ? 0 : RETURN_MARGIN);
    for (const { ix, iz, d } of near) {
      const key = chunkKey(ix, iz);
      let c = this.chunks.get(key);
      if (!c) this.chunks.set(key, c = { ix, iz, layered: hasBridge(col, ix, iz), built: false, dirtyGround: true, stale: false, dirtyWalls: true, heights: null, ground: null, walls: [] });
      if (c.layered) { if (d <= margin) bridge = true; continue; }
      if (!c.built && d <= STATIC_R) complete = false;
      if (!next && (c.dirtyGround || c.dirtyWalls)) next = c;
    }
    // Drobné změny (parkující auta, zahrádky, trh) se jako u okna promítnou až po posunu o 10 m, jedna část za snímek.
    if (!(Math.hypot(x - this.checkAt.x, z - this.checkAt.z) <= 10)) {
      this.checkAt = { x, z };
      this.checks = [...this.chunks.values()].filter((c) => c.built && chunkDistance(c.ix, c.iz, x, z) <= STATIC_R);
      for (const c of this.checks) if (c.stale) { c.stale = false; c.dirtyGround = c.dirtyWalls = true; }
    }
    if (this.job && this.chunks.get(chunkKey(this.job.chunk.ix, this.job.chunk.iz)) !== this.job.chunk) this.job = null;
    if ((next || this.job) && !bridge) {
      if (budgetMs >= BUILD_MS || ++this.waited > MAX_WAIT) { this.waited = 0; this.build(col, this.job?.chunk ?? next!); complete = near.every(({ ix, iz, d }) => d > STATIC_R || this.chunks.get(chunkKey(ix, iz))!.built); }
    } else {
      const c = this.checks.pop();
      if (c?.built) c.dirtyWalls = this.syncWalls(col, c);
    }
    this.stats.chunks = this.chunks.size;
    return !bridge && complete && y <= col.groundAt(x, z).y + STREET_RISE;
  }

  /** jeden krok stavby: další řádky výšek, nebo výměna jedné dávky stěn; nová část platí, až je celá */
  private build(col: Collision, c: Chunk): void {
    const t0 = performance.now();
    if (this.job || c.dirtyGround) this.sampleGround(col, c);
    else if (c.dirtyWalls) c.dirtyWalls = this.syncWalls(col, c);
    if (!c.built && !c.dirtyGround && !c.dirtyWalls && !this.job) {
      c.built = true;
      this.stats.builds++;
      if (this.using) for (const k of colliders(c)) k.setEnabled(true);
    }
    this.stats.buildMs = performance.now() - t0;
  }

  private sampleGround(col: Collision, c: Chunk): void {
    const n = CHUNK_CELLS + 1, step = CHUNK / CHUNK_CELLS, x0 = c.ix * CHUNK, z0 = c.iz * CHUNK;
    if (!this.job) { this.job = { chunk: c, heights: new Float32Array(n * n), row: 0 }; c.dirtyGround = false; }
    const job = this.job, { heights } = job;
    for (const end = Math.min(n, job.row + ROWS); job.row < end; job.row++) for (let iz = 0; iz < n; iz++) {
      const x = x0 + job.row * step, z = z0 + iz * step;
      // nízké podlahy a stupně jako u původního okna: do dvou metrů nad ulicí
      heights[iz + job.row * n] = col.groundAt(x, z, col.groundAt(x, z).y + STREET_RISE).y;
    }
    if (job.row < n) return;
    this.job = null;
    if (c.heights && heights.every((y, i) => Math.abs(y - c.heights![i]) < 0.01)) return;
    const { R, world } = this.physics;
    if (c.ground) world!.removeCollider(c.ground, false);
    c.heights = heights;
    c.ground = world!.createCollider(R!.ColliderDesc.heightfield(n - 1, n - 1, heights, { x: CHUNK, y: 1, z: CHUNK })
      .setTranslation(...this.at(x0 + CHUNK / 2, 0, z0 + CHUNK / 2)).setFriction(this.groundFriction).setCollisionGroups(GROUND_GROUPS).setEnabled(this.using && c.built));
  }

  /** srovná stěny části s kolizní mřížkou nejvýš jednou dávkou; vrací, jestli zbývá práce */
  private syncWalls(col: Collision, c: Chunk): boolean {
    const now = new Set(segsOf(col, c.ix, c.iz)), added = new Set(now);
    let gone: Batch | undefined, room: Batch | undefined, more = false;
    for (const b of c.walls) {
      let stale = false;
      for (const s of b.segs) { added.delete(s); if (!now.has(s)) stale = true; }
      if (stale) { if (gone) more = true; else gone = b; } else if (b.segs.length < WALLS) room = b;
    }
    if (!gone && !added.size) return false;
    let batch = gone ?? room;
    if (!batch) c.walls.push(batch = { segs: [], collider: null });
    const { R, world } = this.physics, fresh = [...added], keep = batch.segs.filter((s) => now.has(s));
    batch.segs = [...keep, ...fresh.slice(0, WALLS - keep.length)];
    more ||= batch.segs.length - keep.length < fresh.length;
    if (batch.collider) world!.removeCollider(batch.collider, false);
    batch.collider = null;
    const mesh = wallMesh(batch.segs, c.ix, c.iz);
    // ORIENTED: hranol je plný i uvnitř, rychlý předmět z něj vytlačí ven místo průletu
    if (mesh) batch.collider = world!.createCollider(R!.ColliderDesc.trimesh(mesh.vertices, mesh.indices, R!.TriMeshFlags.ORIENTED)
      .setTranslation(...this.at((c.ix + 0.5) * CHUNK, 0, (c.iz + 0.5) * CHUNK)).setFriction(this.wallFriction).setCollisionGroups(WALL_GROUPS).setEnabled(this.using && c.built));
    if (!batch.segs.length) c.walls.splice(c.walls.indexOf(batch), 1);
    return more;
  }

  /** světová poloha v souřadnicích enginu; přesun počátku pak kolize posouvá sám (`PhysicsWorld.recenter`) */
  private at(x: number, y: number, z: number): [number, number, number] { const p = this.physics.toPhysics({ x, y, z }); return [p.x, p.y, p.z]; }
  private clear(c: Chunk): void { for (const k of colliders(c)) this.physics.world!.removeCollider(k, false); }
  private enable(on: boolean): void { for (const c of this.chunks.values()) if (c.built) for (const k of colliders(c)) k.setEnabled(on); }
  private dropChunks(): void {
    for (const c of this.chunks.values()) this.clear(c);
    this.chunks.clear(); this.checks = []; this.job = null;
    this.stats.chunks = 0;
    if (this.using) { this.using = false; this.center.x = NaN; }
  }
  private dropWindow(): void {
    const world = this.physics.world!;
    if (this.ground) world.removeCollider(this.ground, false);
    for (const c of this.walls.values()) world.removeCollider(c, false);
    this.ground = null; this.walls.clear();
  }

  /**
   * Původní okno: terén jako heightfield (STATIC_CELL m; ~15× levnější stavba než trimesh) a stěny
   * budov jako tenké kvádry. Stěny se mění inkrementálně (přibudou nové úsečky, zmizí vzdálené), po posunu o 10 m
   * je nových jen zlomek; celá přestavba stála 2–7 ms a za jízdy se opakovala dvakrát za sekundu.
   */
  private window(cx: number, y: number, cz: number): void {
    if (this.ground && Math.hypot(cx - this.center.x, cz - this.center.z) <= 10) return;
    const { R, world, staticBody } = this.physics as { R: NonNullable<PhysicsWorld['R']>; world: NonNullable<PhysicsWorld['world']>; staticBody: NonNullable<PhysicsWorld['staticBody']> };
    this.center.x = cx; this.center.z = cz;
    const col = this.collision(), yHint = y + 2;
    // heightfield: (n−1) × (n−1) buněk se středem v počátku koliderů, výšky po sloupcích (index = iz + ix·n)
    const n = Math.ceil((STATIC_R * 2) / STATIC_CELL) + 1;
    const size = (n - 1) * STATIC_CELL;
    const heights = new Float32Array(n * n);
    for (let ix = 0; ix < n; ix++) for (let iz = 0; iz < n; iz++) {
      heights[iz + ix * n] = col.groundAt(cx - size / 2 + ix * STATIC_CELL, cz - size / 2 + iz * STATIC_CELL, yHint).y;
    }
    if (this.ground) world.removeCollider(this.ground, false);
    this.ground = world.createCollider(R.ColliderDesc.heightfield(n - 1, n - 1, heights, { x: size, y: 1, z: size }).setTranslation(...this.at(cx, 0, cz)).setFriction(this.groundFriction).setCollisionGroups(GROUND_GROUPS), staticBody);
    const segs = col.segmentsNear(cx, cz, STATIC_R);
    const keep = new Set(segs);
    for (const [s, c] of this.walls) if (!keep.has(s)) { world.removeCollider(c, false); this.walls.delete(s); }
    for (const s of segs) {
      if (this.walls.has(s)) continue;
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      if (len < 0.3) continue;
      if (s.deckGuard && s.endBase !== s.base) {
        const ix = Math.floor(s.ax / CHUNK), iz = Math.floor(s.az / CHUNK);
        const mesh = wallMesh([s], ix, iz, false)!;
        const cd = R.ColliderDesc.trimesh(mesh.vertices, mesh.indices, R.TriMeshFlags.ORIENTED)
          .setTranslation(...this.at((ix + 0.5) * CHUNK, 0, (iz + 0.5) * CHUNK))
          .setFriction(this.wallFriction).setCollisionGroups(WALL_GROUPS);
        this.walls.set(s, world.createCollider(cd, staticBody));
        continue;
      }
      const hy = Math.min(40, (s.top - s.base) / 2);
      const h = -Math.atan2(s.bz - s.az, s.bx - s.ax) / 2;
      const cd = R.ColliderDesc.cuboid(len / 2, hy, 0.2)
        .setTranslation(...this.at((s.ax + s.bx) / 2, s.base + hy, (s.az + s.bz) / 2))
        .setRotation({ x: 0, y: Math.sin(h), z: 0, w: Math.cos(h) })
        .setFriction(this.wallFriction).setCollisionGroups(WALL_GROUPS);
      this.walls.set(s, world.createCollider(cd, staticBody));
    }
    this.stats.mode = 'window';
  }
}

function hasBridge(col: Collision, ix: number, iz: number): boolean {
  const step = CHUNK / CHUNK_CELLS;
  for (let i = 0; i <= CHUNK_CELLS; i++) for (let j = 0; j <= CHUNK_CELLS; j++)
    if (col.bridges.deckAt(ix * CHUNK + i * step, iz * CHUNK + j * step) !== null) return true;
  return false;
}
const segsOf = (col: Collision, ix: number, iz: number): Seg[] => col.segmentsNear((ix + 0.5) * CHUNK, (iz + 0.5) * CHUNK, CHUNK / 2);
const colliders = (c: Chunk): RCollider[] => [c.ground, ...c.walls.map((b) => b.collider)].filter((k) => k !== null);
