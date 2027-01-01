import { beforeEach, describe, expect, it } from 'vitest';
import { BatchedMesh, Box3, Frustum, Group, Matrix4, PerspectiveCamera, Texture, Triangle, Vector3, type BufferAttribute, type BufferGeometry, type Mesh } from 'three';
import { isReleased } from '../../src/render/releaseBatch';
import { UltraMarket } from '../../src/city/ultra/christmasMarket';
import { firstPart, HUT_LOOKS, marketShapes, packMarket, unpackMarket, type MarketPlan, type MarketShapes } from '../../src/city/ultra/marketGeometry';
import { StepRunner, type Steps } from '../../src/city/ultra/ultraMarket';
import { MeshStandardMaterial, ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { objectMaterial } from '../../src/city/ultra/ultraMaterials';
import { buildHut, HUT_GOODS } from '../../src/city/ultra/ultraHut';
import { barCounters, buildSquare, stagePeople, SQUARE_KINDS, squareBoxes, squareLights, squarePlaces } from '../../src/city/ultra/marketSquare';
import { marketLayout } from '../../src/city/ultra/marketLayout';
import { marketSegments } from '../../src/world/marketCollision';
import { buildTree, TREE_HEIGHT } from '../../src/city/ultra/ultraTree';
import { MarketCrowd, marketBusy, marketPeople, type MarketCrowdContext } from '../../src/city/ultra/marketPeople';
import { BODIES } from '../../src/people/archetypes';
import { HAIR_WEIGHTS, HAIR_YOUNG, SKIN_WEIGHTS, type PersonLook } from '../../src/people/generator';
import { PART } from '../../src/people/rig';
import { ultraHairColor } from '../../src/people/ultra/ultraLook';
import type { MarketSite } from '../../src/world/Landmarks';

const tris = (g: BufferGeometry) => g.index!.count / 3;
const box = (g: BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox as Box3; };
const look = HUT_LOOKS[0][0];
const finite = (g: BufferGeometry) => Object.values(g.attributes).every((a) => Array.from(a.array).every(Number.isFinite));

describe('vánoční trh Ultra', () => {
  // Obě kontroly potřebují původní geometrii před přidáním vrstvy sněhu.
  const openBar = buildSquare('obcerstveni').solid, shutBar = buildSquare('obcerstveni', false).solid;
  it('zavřený stánek i občerstvení mají spuštěné okenice, nic v nich nesvítí a jsou levnější než otevřené', () => {
    const size = (g: BufferGeometry) => g.index!.count, glows = (g: BufferGeometry) => { const a = g.getAttribute('aSurf'); for (let i = 0; i < a.count; i++) if (a.getW(i) > 0) return true; return false; };
    for (const coarse of [true, false]) {
      const open = buildHut('uzeniny', HUT_LOOKS[3][0], 73, coarse).solid, shut = buildHut('uzeniny', HUT_LOOKS[3][0], 73, coarse, false).solid;
      expect(glows(open)).toBe(true); expect(glows(shut)).toBe(false);
      expect(size(shut)).toBeLessThan(size(open));
    }
    const open = openBar, shut = shutBar;
    expect(glows(open)).toBe(true); expect(glows(shut)).toBe(false);
    expect(size(shut)).toBeLessThan(size(open));
  });
  describe('zavření nezmění nic nad okapem: šindele ani natočení ozdob nepřeskočí', () => {
    // vrcholy nad výškou `y` i s barvou a texturou; otevřený stánek jich má víc (závěs lampy), zavřený nesmí mít žádný jiný
    const above = (g: BufferGeometry, y: number) => {
      const p = g.getAttribute('position'), attributes = Object.values(g.attributes), out = new Set<string>();
      // Jedno pole pro všechny vrcholy. Do klíče dál vstupuje každá složka každého atributu.
      const values: (number | string)[] = [];
      for (let i = 0; i < p.count; i++) if (p.getY(i) > y) {
        let n = 0;
        for (const a of attributes) {
          values[n++] = ';';
          for (let k = 0; k < a.itemSize; k++) values[n++] = a.getComponent(i, k);
        }
        out.add(values.join());
      }
      return out;
    };
    const moved = (open: BufferGeometry, shut: BufferGeometry, y: number) => { const was = above(open, y), now = [...above(shut, y)]; expect(now.length).toBeGreaterThan(100); return now.filter((v) => !was.has(v)).length; };
    it.each([true, false].flatMap(coarse => [0, 3].map(i => ({ coarse, i }))))('stánek $i, hrubý model $coarse', ({ coarse, i }) => {
      const look = HUT_LOOKS[i][0];
      expect(moved(buildHut('svarak', look, 40, coarse).solid, buildHut('svarak', look, 40, coarse, false).solid, 2.45)).toBe(0);
    });
    it('občerstvení', () => {
      expect(moved(openBar, shutBar, 2.9)).toBe(0);
    });
  });
  it('podoby stánků se liší a každá drží půdorys', () => {
    HUT_LOOKS.flat().forEach((l, i) => {
      const b = box(buildHut(HUT_GOODS[i >> 1], l, 40, true).solid);
      expect(Math.max(-b.min.x, b.max.x)).toBeLessThan(1.95);
      expect(b.max.z).toBeLessThan(1.65);
      expect(b.max.y).toBeLessThan(3.5);
    });
    expect(new Set(HUT_LOOKS.flat().map((l) => JSON.stringify(l))).size).toBe(8);
  });
  it.each(SQUARE_KINDS)('%s má konečnou geometrii a stojí na dlažbě', (kind) => {
    const o = buildSquare(kind), b = box(o.solid);
    expect(finite(o.solid) && finite(o.garland)).toBe(true);
    expect(tris(o.solid)).toBeLessThan(160000);
    expect(b.min.y).toBeGreaterThan(-0.05);
    expect(o.bulbs.length).toBeGreaterThan(20);
  });
  it('pódium, občerstvení a betlém nechají průchod mezi sebou, stánky, stromem a místem Mariánského sloupu', () => {
    const tree = new Vector3(-12.88, 0, -2.22), places = squarePlaces(tree, () => 0), stalls = marketLayout(tree, [], () => 0);
    const points = (boxes: Parameters<typeof marketSegments>[0]['stalls']) => marketSegments({ stalls: boxes, tree }).slice(0, -8).flatMap((s) => Array.from({ length: 9 }, (_, i) => [s.ax + (s.bx - s.ax) * i / 8, s.az + (s.bz - s.az) * i / 8]));
    const own = places.map((p) => points(squareBoxes([p]))), huts = points(stalls);
    const gap = (a: number[][], b: number[][]) => Math.min(...a.map(([x, z]) => Math.min(...b.map(([u, v]) => Math.hypot(x - u, z - v)))));
    own.forEach((p, i) => {
      expect(gap(p, huts)).toBeGreaterThan(1.8);
      expect(gap(p, [[2, 15]])).toBeGreaterThan(3);
      expect(gap(p, [[tree.x, tree.z]])).toBeGreaterThan(5);
      own.slice(i + 1).forEach((q) => expect(gap(p, q)).toBeGreaterThan(1.8));
    });
  });
  it.each(HUT_GOODS)('stánek %s zůstane na půdorysu běžného stánku', (kind) => {
    const h = buildHut(kind, look, 40), b = box(h.solid);
    expect(finite(h.solid)).toBe(true);
    expect(finite(h.garland)).toBe(true);
    expect(tris(h.solid)).toBeGreaterThan(8000);
    expect(tris(h.solid)).toBeLessThan(45000);
    // stěny 3,2 × 2,2 m, přesah střechy a pultu nejvýš půl metru, výška do 3,5 m
    expect(Math.max(-b.min.x, b.max.x)).toBeLessThan(1.6 + 0.35);
    expect(b.max.z).toBeLessThan(1.1 + 0.55);
    expect(-b.min.z).toBeLessThan(1.1 + 0.4);
    expect(b.min.y).toBeGreaterThan(-0.02);
    expect(b.max.y).toBeLessThan(3.5);
    expect(h.bulbs.length).toBeGreaterThan(30);
  });
  it.each(HUT_GOODS)('hrubší stánek %s má stejný obrys a zlomek trojúhelníků', (kind) => {
    const fine = buildHut(kind, look, 40).solid, far = buildHut(kind, look, 40, true).solid, a = box(fine), b = box(far);
    expect(finite(far)).toBe(true);
    expect(a.min.distanceTo(b.min)).toBeLessThan(0.05);
    expect(a.max.distanceTo(b.max)).toBeLessThan(0.05);
    expect(tris(far)).toBeLessThan(tris(fine) * 0.45);
  });
  it('strom drží rozměry běžného stromu a světla i koule jsou na větvích', () => {
    const t = buildTree(), b = box(t.foliage);
    expect(finite(t.foliage)).toBe(true);
    expect(finite(t.solid)).toBe(true);
    expect(tris(t.foliage)).toBeLessThan(150000);
    expect(Math.max(b.max.x, b.max.z, -b.min.x, -b.min.z)).toBeLessThan(6);
    expect(box(t.solid).max.y).toBeCloseTo(TREE_HEIGHT + 0.95, 1);
    expect(t.baubles.length).toBeGreaterThan(150);
    for (const l of t.bulbs) expect(Math.hypot(l.x, l.z)).toBeLessThan(5.6);
  });
  it('u občerstvení stojí prodavači za pultem a zákazníci venku, sbor zpívá jen navečer', () => {
    const places = squarePlaces(new Vector3(), () => 0), bar = places[1], list = marketPeople(barCounters(places), 3, 0.9);
    for (const p of list) {
      const r = Math.hypot(p.x - bar.x, p.z - bar.z);
      if (p.seller) { expect(r).toBeGreaterThan(1.4); expect(r).toBeLessThan(3.3); } else expect(r).toBeGreaterThan(4.35);
    }
    expect(list.filter((p) => !p.seller).length).toBeGreaterThan(8);
    expect(stagePeople(places, 3, 12, 0.6)).toHaveLength(0);
    const evening = stagePeople(places, 3, 18, 0.8);
    expect(evening.filter((p) => p.seller)).toHaveLength(11);
    // sbor se neopírá o pult ani nepodává zboží
    expect(evening.some((p) => p.counter)).toBe(false);
    expect(new Set(evening.map((p) => p.key)).size).toBe(evening.length);
    for (const p of evening) if (!p.seller) expect(p.z - places[0].z).toBeGreaterThan(3.4);
  });
  it('prodavač v kruhovém občerstvení má před sebou skutečný pult a volné místo na hrnek', () => {
    const bars = barCounters([{ kind: 'obcerstveni', x: 0, y: 0, z: 0, heading: 0 }]), pos = buildSquare('obcerstveni').solid.getAttribute('position');
    const near = (x: number, z: number, r: number, y0: number, y1: number) => { let n = 0; for (let i = 0; i < pos.count; i++) if (pos.getY(i) > y0 && pos.getY(i) < y1 && Math.hypot(pos.getX(i) - x, pos.getZ(i) - z) < r) n++; return n; };
    const sellers = marketPeople(bars, 0, 0.6).filter((p) => p.seller);
    expect(sellers).toHaveLength(6);
    for (const p of sellers) {
      const c = p.counter!, sn = Math.sin(p.heading), cs = Math.cos(p.heading), top = p.y + c.top;
      expect(top).toBeCloseTo(1.085, 6);
      // vnitřní hrana pultu
      const ring = (z: number) => { const x = p.x + sn * z, w = p.z + cs * z, a = Math.PI / 6, t = Math.round(Math.atan2(x, w) / a) * a; return x * Math.sin(t) + w * Math.cos(t); };
      expect(Math.abs(ring(c.edge) - 3.32)).toBeLessThan(0.05);
      for (const [x, z] of [c.home, c.place]) expect(near(p.x + cs * x + sn * z, p.z - sn * x + cs * z, 0.045, top + 0.02, top + 0.25), `${x} ${z}`).toBe(0);
    }
  });
  it('část girlandy zachová kresbu trojúhelníků a zahodí nepoužité vrcholy', () => {
    const g = buildHut(HUT_GOODS[0], look, 40).garland, n = 12 * 20, part = firstPart(g, n);
    expect(part.index!.count).toBe(n);
    expect(part.getAttribute('position').count).toBeLessThan(g.getAttribute('position').count);
    expect(Object.keys(part.attributes)).toEqual(Object.keys(g.attributes));
    for (const [name, a] of Object.entries(g.attributes)) for (let i = 0; i < n; i++) {
      expect(part.getAttribute(name).getX(part.index!.getX(i))).toBe(a.getX(g.index!.getX(i)));
    }
  });
  // Obě kontroly používají stejné zadání pro worker, ale staví každá vlastní scénu.
  function fullMarket() {
    const tex = new Texture(), site: MarketSite = { parent: new Group(), plain: new Group(), tree: new Vector3(), all: marketLayout(new Vector3(), [], () => 0), stalls: [], setFew: () => {}, setOpen: () => {}, ground: () => 0, ultra: null, shown: () => true, onShown: null };
    const market = new UltraMarket(site, { addMapLights: () => {}, removeMapLights: () => {} }, { wood: tex, woodNormal: tex, fir: tex, firNormal: tex });
    return { market, site };
  }
  // Geometrii worker počítá pro obě scény jen jednou. Každá dostane
  // vlastní objekty geometrie, protože během stavby dopočítává obálky.
  const plan = fullMarket().market.plan;
  const packed = packMarket(marketShapes(plan)).shapes;
  function geometry(market: UltraMarket) {
    expect(market.plan).toEqual(plan);
    return unpackMarket(packed);
  }
  it('stánky jsou ve třech dávkách a podrobnou podobu mají jen blízko kamery', () => {
    const { market } = fullMarket();
    for (const wait of market.build(geometry(market))) expect(wait).toBeUndefined();
    const batches: BatchedMesh[] = [], camera = new PerspectiveCamera(), at = market.stalls[0];
    market.root!.traverse((o) => { if ((o as BatchedMesh).isBatchedMesh) batches.push(o as BatchedMesh); });
    expect(batches).toHaveLength(3);
    const count = (i: number) => batches[0].getGeometryRangeAt(batches[0].getGeometryIdAt(i))!.count, all = () => market.stalls.map((_, i) => count(i));
    camera.position.set(at.x, at.y + 60, at.z); camera.updateMatrixWorld(); market.root!.update(camera);
    const far = all();
    camera.position.set(at.x, at.y + 2, at.z); camera.updateMatrixWorld(); market.root!.update(camera);
    all().forEach((n, i) => {
      const s = market.stalls[i], d = Math.hypot(s.x - at.x, s.y + 1.5 - at.y - 2, s.z - at.z);
      if (d < 17) expect(n).toBeGreaterThan(far[i]); else expect(n).toBe(far[i]);
    });
  });
  it('po nahrání na kartu nic v paměti nezůstane a výběr stánků, otevírání i záběr fungují dál', () => {
    const { market, site } = fullMarket(), camera = new PerspectiveCamera(), at = market.stalls[0];
    site.shown = () => site.parent.visible;
    const shapes = geometry(market), bar = shapes.squares[1];
    let disposed = 0;
    for (const g of [bar.solid, bar.shut!]) g.addEventListener('dispose', () => { disposed++; });
    const steps = market.build(shapes);
    for (let i = 0; i < 30; i++) expect(steps.next().done).toBe(false);
    market.uninstall();
    site.parent.visible = false;
    for (const wait of steps) expect(wait).toBeUndefined();
    market.install();
    const meshes = () => { const list: Mesh[] = []; market.root!.traverse((o) => { if ((o as Mesh).isMesh) list.push(o as Mesh); }); return list; };
    const attributes = (m: Mesh) => [...Object.values(m.geometry.attributes), ...(m.geometry.index ? [m.geometry.index] : [])] as BufferAttribute[];
    const upload = () => { for (const a of new Set(meshes().flatMap(attributes))) if (!isReleased(a)) a.onUploadCallback(); };
    const look = () => {
      const shapes = [0, 60].map((up) => {
        camera.position.set(at.x, at.y + 2 + up, at.z); camera.updateMatrixWorld(); market.root!.update(camera);
        return meshes().map((m) => { const b = m as unknown as BatchedMesh; return b.isBatchedMesh ? market.stalls.map((_, i) => b.getGeometryRangeAt(b.getGeometryIdAt(i))!.count) : m.geometry.index?.count ?? m.geometry.attributes.position.count; });
      });
      const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      return [shapes, meshes().map((m) => (m as unknown as BatchedMesh).isBatchedMesh || frustum.intersectsObject(m))];
    };
    const both = () => [true, false].map((open) => { market.setOpen(open); return look(); });
    const before = both();
    expect(before[0]).not.toEqual(before[1]);
    for (const open of [true, false]) { market.setOpen(open); upload(); }
    site.parent.visible = true;
    site.onShown?.();
    expect(both()).toEqual(before);
    market.uninstall();
    market.install();
    site.parent.visible = false;
    site.onShown?.();
    site.parent.visible = true;
    site.onShown?.();
    expect(both()).toEqual(before);
    for (const g of [bar.shut!, bar.solid, bar.shut!, bar.solid]) {
      market.setOpen(g === bar.solid);
      expect(meshes().some((m) => m.geometry === g)).toBe(true);
      expect(meshes().filter((m) => !attributes(m).every(isReleased)).map((m) => m.name)).toEqual([]);
    }
    // Přepnutí kvality, sezóny ani otevírací doby nesmí uvolnit jen jeden ze sdílených modelů.
    expect(disposed).toBe(0);
  });
  // Pro světla stačí jeden stánek, strom a celé náměstí. Geometrii připravíme stejně jako u plného trhu.
  const stall = { x: 0, y: 0, z: 26, heading: 0, length: 2.5, width: 3.6, bottom: 0, top: 3.3 };
  const singlePlan = { tree: { x: 0, y: 0, z: 0 }, stalls: [stall], places: squarePlaces(new Vector3(), () => 0) };
  const singleShapes = marketShapes(singlePlan);
  it('světla v mapě lamp platí jen v sezóně, kdy je trh vidět', () => {
    const lights = new Map<string, number>(), parent = new Group(), tex = new Texture();
    const lamps = { addMapLights: (k: string, l: unknown[]) => { lights.set(k, l.length); }, removeMapLights: (k: string) => { lights.delete(k); } };
    const site: MarketSite = { parent, plain: new Group(), tree: new Vector3(), all: [stall], stalls: [], setFew: () => {}, setOpen: () => {}, ground: () => 0, ultra: null, shown: () => parent.visible, onShown: null };
    const season = (on: boolean) => { parent.visible = on; site.onShown?.(); };
    const market = new UltraMarket(site, lamps, { wood: tex, woodNormal: tex, fir: tex, firNormal: tex });
    expect(market.plan).toEqual(singlePlan);
    for (const wait of market.build(singleShapes)) expect(wait).toBeUndefined();
    // zapnutí Ultra v létě (režim God): trh je připravený, ale nesvítí
    season(false);
    market.install();
    expect(lights.size).toBe(0);
    season(true);
    // každý stánek trhu i uliček a šest světel kolem stromu
    expect([...lights.values()]).toEqual([market.stalls.length + 6 + market.places.flatMap(squareLights).length]);
    // mimo otevírací dobu nesvítí stánky ani občerstvení, strom, pódium a betlém ano
    market.setOpen(false);
    expect([...lights.values()]).toEqual([6 + market.places.filter((p) => p.kind !== 'obcerstveni').flatMap(squareLights).length]);
    market.setOpen(true);
    expect([...lights.values()]).toEqual([market.stalls.length + 6 + market.places.flatMap(squareLights).length]);
    season(false);
    expect(lights.size).toBe(0);
    season(true);
    expect(site.ultra).toBe(market.obstacles);
    market.uninstall();
    expect(site.ultra).toBeNull();
    expect(lights.size).toBe(0);
    // po vypnutí Ultra už sezóna světla nevrátí
    season(false);
    season(true);
    expect(lights.size).toBe(0);
    market.install();
    expect(lights.size).toBe(1);
  });
  it('každá koule visí na jehličí a nedotýká se dlažby', () => {
    const t = buildTree(), pos = t.foliage.getAttribute('position'), idx = t.foliage.index!, top = new Vector3(), v = new Vector3(), near = new Vector3(), tri = new Triangle();
    for (const b of t.baubles) {
      top.copy(b.p).setY(b.p.y + b.r);
      let gap = Infinity;
      for (let i = 0; i < idx.count && gap > 0.04; i += 3) {
        if (v.fromBufferAttribute(pos, idx.getX(i)).distanceToSquared(top) > 1) continue;
        tri.setFromAttributeAndIndices(pos, idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)).closestPointToPoint(top, near);
        gap = Math.min(gap, near.distanceTo(top));
      }
      expect(gap).toBeLessThan(0.05);
      expect(b.p.y - b.r).toBeGreaterThan(0.1);
    }
  });
  it('prodavač stojí uvnitř každého stánku, zákazníci před pultem a mimo řadu z CityQueues', () => {
    const stalls = Array.from({ length: 12 }, (_, i) => ({ x: Math.cos(i) * 30, y: 0, z: Math.sin(i) * 30, heading: i * 0.7, length: 2.5, width: 3.6, bottom: 0, top: 3.3 }));
    const list = marketPeople(stalls, 7, marketBusy(18), stalls[0]);
    expect(marketPeople(stalls, 7, marketBusy(18), stalls[0])).toEqual(list);
    expect(list.filter((p) => p.seller)).toHaveLength(12);
    expect(new Set(list.map((p) => p.key)).size).toBe(list.length);
    expect(list.filter((p) => !p.seller).length).toBeGreaterThan(12);
    // některá místa u pultu zůstávají volná
    expect(list.length).toBeLessThan(12 + 11 * 5);
    for (const p of list) {
      const i = Math.floor((p.key % 10000) / 100), s = stalls[i], dx = p.x - s.x, dz = p.z - s.z;
      const right = dx * Math.cos(s.heading) - dz * Math.sin(s.heading), front = dx * Math.sin(s.heading) + dz * Math.cos(s.heading);
      if (p.seller) { expect(Math.abs(right)).toBeLessThan(1); expect(front).toBeLessThan(0.6); }
      else { expect(front).toBeGreaterThan(1.7); expect(i).not.toBe(0); }
    }
    expect(marketBusy(18, 0.5)).toBeLessThan(marketBusy(18));
  });
  describe('prodavači i zákazníci mají vlasy podle vah z demografie, zrzavých je jen pár procent', () => {
    const HAIR = HAIR_YOUNG, SIDE = 26, GAP = 14;
    const stalls = Array.from({ length: SIDE * SIDE }, (_, i) => ({ x: (i % SIDE) * GAP, y: 0, z: Math.floor(i / SIDE) * GAP, heading: 0, length: 2.5, width: 3.6, bottom: 0, top: 3.3 }));
    const looks = new Map<number, PersonLook>(), sellers = new Set<number>(), at = { x: 0, z: 0 };
    let next = 0;
    // skutečné založení postav trhu; místo vykreslení se jen zapíše podoba
    const people = new Proxy({}, { get: (_, k) => k === 'add' ? (l: PersonLook) => { looks.set(next, l); return next++; }
      : k === 'setCounter' ? (id: number) => { sellers.add(id); } : () => undefined }) as MarketCrowdContext['people'];
    const crowd = new MarketCrowd({ people, dress: () => ({ temp: 2, month: 12 }), ground: () => 0, outdoors: () => true, player: () => at, time: () => ({ hours: 18, abs: 7e6, open: true }) }, stalls);
    // Jediný průchod náměstím. Při výběru samotné statistiky doplníme i chybějící řádky.
    const rows = Math.ceil(SIDE * GAP / 35);
    function through(end: number) {
      for (; at.z < end * 35; at.z += 35) for (at.x = 0; at.x < SIDE * GAP; at.x += 35) {
        for (let n = 0; n < 40; n++) crowd.update(n ? 0 : 1, true);
      }
    }
    it.each(Array.from({ length: rows }, (_, i) => i + 1))('založení postav do řady %i', row => {
      through(row);
      expect(at.z).toBe(row * 35);
    });
    it('zastoupení barev u obou skupin a podrobných postav', () => {
      through(rows);
      for (const origin of ['local', 'centre'] as const) {
        const group = [...looks].filter(([id, l]) => sellers.has(id) === (origin === 'local') && BODIES[l.body].kind === 'adult').map(([, l]) => l.palette);
        // různí lidé, ne tytéž postavy založené znovu
        expect(new Set(group.map(String)).size, origin).toBeGreaterThan(600);
        HAIR.forEach((c, h) => {
          const want = SKIN_WEIGHTS[origin].reduce((sum, w, tone) => sum + w * HAIR_WEIGHTS[tone][h] / 100, 0);
          const got = group.filter((p) => p[PART.HAIR] === c).length / group.length * 100;
          expect(Math.abs(got - want), `${origin} ${c.toString(16)} ${got}`).toBeLessThan(4);
          if (c === 0x7a3a22) { expect(got).toBeGreaterThan(0.4); expect(got).toBeLessThan(3.5); }
        });
        // podrobná postava odstín jen ztmaví, z hnědé ani blond zrzavou neudělá
        for (const p of group) {
          const c = ultraHairColor(p[PART.HAIR], p[PART.SKIN]), ratio = (v: number) => ((v >> 16) & 255) / ((v >> 8) & 255);
          if (p[PART.HAIR] !== 0x7a3a22 && p[PART.HAIR] !== p[PART.SKIN]) expect(ratio(c)).toBeLessThan(1.75);
        }
      }
    });
  });
  it('oblohu si materiál počítá sám jen bez mapy odlesků a kov tlumí světlo lamp', () => {
    const m = objectMaterial(new Texture(), new Texture());
    expect(m).toBeInstanceOf(MeshStandardMaterial);
    const sh = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(sh, null as unknown as WebGLRenderer);
    expect(sh.fragmentShader).toMatch(/#ifndef USE_ENVMAP[^#]*env = irradiance[^#]*#endif/);
    expect(sh.fragmentShader.match(/env = irradiance/g)).toHaveLength(1);
    expect(sh.fragmentShader).toContain('vLampL * (1.0 - 0.75 * metalnessFactor)');
  });
  it('díly bez dřeva používají vlastní normálu, ne normálu z mapy', () => {
    const sh = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
    objectMaterial(new Texture(), new Texture()).onBeforeCompile(sh, null as unknown as WebGLRenderer);
    const plain = sh.fragmentShader.indexOf('vec3 plainNormal = normal;'), map = sh.fragmentShader.indexOf('#include <normal_fragment_maps>');
    const use = sh.fragmentShader.indexOf('normal = vSurf.x > 0.001 ? normalize(mix(plainNormal, normal, vSurf.x)) : plainNormal;');
    expect(plain).toBeGreaterThan(0);
    expect(map).toBeGreaterThan(plain);
    expect(use).toBeGreaterThan(map);
    expect(sh.fragmentShader.match(/mix\(plainNormal/g)).toHaveLength(1);
    // zboží v geometrii stánku váhu dřeva opravdu nemá
    const surf = buildHut('svarak', look, 40).solid.getAttribute('aSurf'), wood = Array.from({ length: surf.count }, (_, i) => surf.getX(i));
    expect(wood).toContain(0);
    expect(wood.every((w) => w === 0 || w === 1)).toBe(true);
  });
  describe('přenos z workeru', () => {
    let plan: MarketPlan, want: MarketShapes;
    beforeEach(() => {
      const tree = { x: 3, y: 1, z: -2 };
      plan = { tree, stalls: marketLayout(tree, [], () => 0), places: squarePlaces(tree, () => 0) };
      want = marketShapes(plan);
    }, 20_000);

    it('zachová geometrii, obálky, koule, světla i žárovky', () => {
      const { shapes, transfer } = packMarket(marketShapes(structuredClone(plan)));
      // předané buffery se nekopírují a žádný se neopakuje
      expect(new Set(transfer).size).toBe(transfer.length);
      const got = unpackMarket(structuredClone(shapes, { transfer }));
      const same = (a: BufferGeometry, b: BufferGeometry) => {
        expect(Object.keys(a.attributes)).toEqual(Object.keys(b.attributes));
        const ai = a.index!.array, bi = b.index!.array;
        expect(ai.length).toBe(bi.length);
        for (const [k, x] of Object.entries(a.attributes)) {
          const y = b.getAttribute(k);
          expect([x.itemSize, x.normalized, x.array.constructor.name], k).toEqual([y.itemSize, y.normalized, y.array.constructor.name]);
          const bytes = x.itemSize * x.array.BYTES_PER_ELEMENT;
          const av = new Uint8Array(x.array.buffer, x.array.byteOffset, x.array.byteLength);
          const bv = new Uint8Array(y.array.buffer, y.array.byteOffset, y.array.byteLength);
          // Čísla vrcholů se při slučování mění. Rozhodují přesné bajty rohů ve stejném pořadí.
          let equal = true;
          for (let i = 0; equal && i < ai.length; i++) {
            for (let c = 0; c < bytes; c++) if (av[ai[i] * bytes + c] !== bv[bi[i] * bytes + c]) { equal = false; break; }
          }
          expect(equal, k).toBe(true);
        }
        expect(a.boundingBox).toEqual(b.boundingBox);
        expect(a.boundingSphere).toEqual(b.boundingSphere);
      };
      for (const k of ['foliage', 'solid', 'snow'] as const) same(got.tree[k], want.tree[k]);
      for (const k of ['solids', 'greens', 'snows'] as const) want[k].forEach((l, i) => {
        const g = got[k][i];
        same(g.near, l.near); same(g.far, l.far);
        if (l.shut) { same(g.shut!.near, l.shut.near); same(g.shut!.far, l.shut.far); }
      });
      want.squares.forEach((q, i) => {
        const g = got.squares[i];
        for (const k of ['solid', 'garland', 'cover'] as const) same(g[k], q[k]);
        if (q.shut) {
          same(g.shut!, q.shut);
          expect(g.solid.getAttribute('position')).toBe(g.shut!.getAttribute('position'));
        }
        expect(g.lights).toEqual(q.lights);
      });
      expect(got.squares[0].lights.lamp).toBeInstanceOf(Vector3);
      expect(got.looks).toEqual(want.looks);
      expect(got.bulbs).toEqual(want.bulbs);
      expect(got.tree.baubles.map((b) => [b.p.x, b.p.y, b.p.z, b.r, b.color])).toEqual(want.tree.baubles.map((b) => [b.p.x, b.p.y, b.p.z, b.r, b.color]));
    }, 20_000);
  });
  it('dokud se trh skládá, stojí běžný; ukáže se až celý', () => {
    const { market, site } = fullMarket();
    let steps = 0;
    for (const _ of market.build(geometry(market))) {
      steps++;
      market.install();
      expect(market.root).toBeNull();
      expect(site.parent.children).toHaveLength(0);
      expect(site.plain.visible).toBe(true);
      expect(site.ultra).toBeNull();
    }
    expect(steps).toBeGreaterThan(50);
    site.parent.add(site.plain);
    market.install();
    expect(site.parent.children).toEqual([market.root, site.plain]);
    expect(site.ultra).toBe(market.obstacles);
  });
});

describe('práce po krocích', () => {
  function setup() {
    const queue: (() => void)[] = [], log: (number | string)[] = [];
    let time = 0;
    const runner = new StepRunner((f) => { queue.push(() => f(time)); return queue.length; }, () => { queue.length = 0; }, () => time);
    const frame = (gap = 16) => { time += gap; queue.shift()?.(); };
    const work = function* (n: number, cost: number, wait?: Promise<unknown>): Steps { for (let i = 0; i < n; i++) { time += cost; log.push(i); yield i === 1 ? wait : undefined; } };
    return { runner, frame, work, log, queue };
  }
  it('jeden snímek dostane jen kroky do rozpočtu, dlouhý krok běží sám', () => {
    const a = setup();
    a.runner.run(a.work(6, 1), () => a.log.push('hotovo'));
    a.frame();
    expect(a.log).toEqual([0, 1, 2]);
    a.frame(); a.frame();
    expect(a.log).toEqual([0, 1, 2, 3, 4, 5, 'hotovo']);
    expect(a.queue).toHaveLength(0);
    const b = setup();
    b.runner.run(b.work(3, 7), () => {});
    b.frame();
    expect(b.log).toEqual([0]);
  });
  it('větší díl dostane až při třech pomalých snímcích za sebou, ne při jednom zadrhnutí', () => {
    const s = setup();
    s.runner.run(s.work(60, 1), () => {});
    s.frame(500);
    expect(s.log).toHaveLength(3);
    s.frame(500);
    expect(s.log).toHaveLength(6);
    s.frame(500);
    expect(s.log.length).toBeGreaterThan(40);
    s.frame(16);
    expect(s.log.length).toBeLessThan(60);
  });
  it('vypnutí uprostřed práci zastaví a zapnutí na ni naváže, i když se zrovna čekalo', async () => {
    const s = setup();
    let release = () => {};
    const steps = s.work(4, 5, new Promise<void>((ok) => { release = ok; })), done = () => s.log.push('hotovo');
    s.runner.run(steps, done);
    s.frame();
    s.runner.pause();
    s.frame();
    expect(s.log).toEqual([0]);
    s.runner.run(steps, done);
    s.frame();
    expect(s.log).toEqual([0, 1]);
    // čeká na překlad: vypnout, dočkat se a znovu zapnout
    s.runner.pause();
    release();
    await new Promise((ok) => setTimeout(ok));
    s.frame();
    expect(s.log).toEqual([0, 1]);
    s.runner.run(steps, done);
    for (let i = 0; i < 4; i++) s.frame();
    expect(s.log).toEqual([0, 1, 2, 3, 'hotovo']);
  });
  it('po vypnutí se nedokončená práce neukáže a nová nečeká na starou', async () => {
    const s = setup();
    let release = () => {};
    s.runner.run(s.work(3, 5, new Promise<void>((ok) => { release = ok; })), () => s.log.push('stará'));
    s.frame(); s.frame();
    s.runner.pause();
    s.runner.run(s.work(1, 5), () => s.log.push('nová'));
    s.frame(); s.frame();
    release();
    await new Promise((ok) => setTimeout(ok));
    s.frame();
    expect(s.log).toEqual([0, 1, 0, 'nová']);
  });
});
