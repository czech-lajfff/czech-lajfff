import { Ray, Vector3 } from 'three';
import { facadeLevels, profiledEdges } from '../../src/world/iprFacadeLevels';
import { checkTrim } from '../lib/ipr-trim.mjs';
import { roofFile } from '../lib/ipr-catalog.mjs';
import { importWorldWorker, isolatedWorkerSelf } from '../offline/import-world-worker.mjs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { iprDigest } from '../../src/data/ipr3d';
import { decodeTerrain, decodeTile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { buildTileQuadrants, keepIprLedge, markFreeEdges } from '../../src/world/buildingGeometry';
import * as planting from '../../src/world/planting';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { fitIprRoof } from '../../src/world/iprRoof';

const files = new Map();
const read = file => {
  let bytes = files.get(file);
  if (!bytes) files.set(file, bytes = readFileSync('public/data/' + file));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};
const data = [
  [-3, -1, [[77397, 3916, 1], [5651348, 3917, 3]]],
  [0, 1, [[31516049, 1243, 6]]],
  [0, 0, [[173673013, 2530, 6], [173673110, 2531, 13], [173673227, 2532, 1], [927257805, 2533, 2], [585128463, 2534, 4]]],
  [-1, -1, [[27820693, 221, 1], [30123528, 220, 9], [30825681, 219, 5], [27820691, 216, 6], [37052876, 217, 13]]],
  [1, 0, [[30751773, 1331, 5], [30774546, 1332, 2], [30751767, 1334, 5]]],
  [-5, 0, [[34686709, 4629, 2]]],
  [-2, 0, [[30872480, 4133, 2], [36975860, 4134, 4], [36975861, 4132, 7]]],
  [-2, -1, [[30872470, 4385, 2]]],
  [0, 0, [[5117185, 2528, 2]]],
  [-1, -1, [[27820478, 214, 14]]],
  [1, -1, [[158484394, 2404, 3], [179172308, 2405, 6], [179172296, 2403, 6]]],
  [-1, -1, [[67242, 215, 5]]],
  [-3, -1, [[74162, 3913, 20]]],
  [-3, -1, [[26426952, 3911, 6]]],
  [1, -1, [[36746187, 2402, 15]]],
  [-3, 1, [[30286191, 424, 15], [30475393, 425, 5]]],
  [-4, 0, [[31616658, 1817, 3]]],
  [-1, -1, [[30825236, 211, 9], [37052860, 212, 10]]],
  [0, 0, [[31776143, 2527, 17]]],
  [-3, -1, [[29168890, 3910, 15]]],
  [-3, 0, [[30325707, 4046, 6], [69196, 4045, 1], [5651356, 4044, 1], [30790254, 4043, 3], [29169107, 4042, 11], [73769, 4034, 2], [73783, 4035, 7]]],
  [0, 0, [[5120077, 2525, 4]]],
  [1, 0, [[30094066, 1330, 9]]],
  [1, -2, [[179176517, 1941, 12]]],
  [1, -1, [[179172310, 2400, 6]]],
  [-1, -1, [[27820566, 207, 11], [37086978, 208, 6], [37086992, 209, 12]]],
  [-1, 0, [[2850989, 4348, 2], [37086054, 4349, 16]]],
  [0, 0, [[2318351, 2523, 15], [173673120, 2524, 9]]],
  [-2, 1, [[32122022, 653, 12]]],
  [0, 1, [[68416, 1240, 2], [4265915, 1241, 1]]],
  [0, 0, [[12549009, 2522, 5]]],
  [-3, 1, [[581257217, 423, 4]]],
  [1, 1, [[31777516, 1444, 11]]],
  [-1, -1, [[27820567, 202, 10], [27859076, 203, 3], [640315982, 204, 1], [37086981, 205, 4]]],
  [1, -1, [[35329659, 2396, 5], [179173598, 2397, 9]]],
  [-3, 0, [[60020, 4032, 2]]],
  [-2, 0, [[75095, 4130, 3]]],
  [-1, 0, [[27820578, 4345, 9], [2318356, 4346, 9], [173673070, 4347, 11]]],
  [0, 0, [[34114711, 2518, 3], [31776867, 2519, 4], [27909063, 2521, 2]]],
  [1, 0, [[30094130, 1326, 12], [30763906, 1327, 12], [30751776, 1328, 5]]],
  [1, 1, [[31777524, 1443, 15]]],
  [-3, -1, [[30808710, 3907, 8]]],
  [-3, 0, [[30789603, 4031, 3]]],
  [-4, -1, [[295827, 4539, 5]]],
  [0, 2, [[31514843, 1585, 15], [983642340, 1586, 16], [585682844, 1587, 3]]],
  [1, -1, [[179173631, 2395, 7]]],
  [0, 1, [[30247535, 1236, 5], [30249558, 1237, 6], [30745816, 1238, 12]]],
  [-3, 1, [[30092185, 422, 9]]],
  // Toskánský palác: z 18 volných hran má osm do náměstí vlastní římsu.
  [-4, -1, [[140575, 4538, 10]]],
  [-1, 2, [[28787686, 2854, 7]]],
  [0, 1, [[27850912, 1235, 7]]],
  [0, 2, [[31513597, 1583, 12]]],
  [0, 1, [[5912240, 1234, 5]]],
  [-3, -1, [[31543533, 3905, 13]]],
  [-3, 0, [[512579220, 4030, 9]]],
  [0, 1, [[27851038, 1232, 7], [30158144, 1233, 5]]],
  [0, 2, [[31654693, 1581, 6]]],
  [1, -1, [[179176512, 2388, 3], [179176528, 2389, 2], [179176530, 2391, 6], [556379477, 2392, 4]]],
  [-4, -1, [[31617385, 4532, 7], [31617386, 4533, 9], [86178, 4534, 11]]],
  [-2, -1, [[511467471, 4383, 2]]],
  [1, 0, [[30093859, 1323, 5]]],
  [1, 1, [[31777547, 1441, 3]]],
  [2, -2, [[520045816, 3074, 7], [179173605, 3075, 12], [2122812, 3076, 11]]],
  [2, 0, [[30761535, 2696, 3]]],
  [-4, -1, [[86198, 4531, 7]]],
  [1, -1, [[36733869, 2381, 2], [179172304, 2384, 4], [179172311, 2385, 5]]],
  [1, 0, [[27124730, 1320, 8]]],
  [0, 1, [[27909228, 1231, 7]]],
  [-4, -1, [[295828, 4530, 2]]],
  [-2, -1, [[28269723, 4382, 8]]],
  [-3, 0, [[518304500, 4029, 5]]],
  [-2, 0, [[68821, 4127, 10], [36975855, 4128, 3]]],
  [0, 0, [[128154, 2515, 16]]],
  [0, 1, [[30158147, 1228, 6]]],
  [1, -1, [[161618, 2376, 3], [35329658, 2377, 10], [36733867, 2378, 7], [179172303, 2379, 2]]],
  [1, 0, [[5322093, 1315, 9], [27627769, 1317, 5], [30763913, 1318, 8], [274501590, 1319, 16]]],
  [1, 1, [[31777121, 1440, 9], [31777120, 1446, 11]]],
  [-4, -1, [[142251, 4528, 6]]],
  [1, -1, [[2390771, 2373, 2], [36733876, 2375, 5]]],
  [1, 0, [[73208, 1305, 9], [30093843, 1306, 11], [30093844, 1307, 8], [30751770, 1310, 6],
    [30774518, 1312, 2], [511462519, 1313, 1], [559083008, 1314, 1]]],
];

const terrainBytes = unpackTerrainSync(read('terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const baseBytes = read('world/base.bin');
const manifest = JSON.parse(readFileSync('public/data/world/index.json'));
// Závislosti workeru se načtou jednou při přípravě souboru, ne až v limitu prvního scénáře.
vi.stubGlobal('crypto', webcrypto); // Node 18 ho globálně nemá a iprDigest by vrátil null
vi.stubGlobal('self', { postMessage() {} });
const terrainSha = await iprDigest(terrainBytes);
await importWorldWorker();
vi.unstubAllGlobals();
const height = (x, z) => sampleHeight(terrain, x, z);
// Jeden požadavek workeru vždy vrací opory celé dlaždice. Sloučíme
// výběry z různých dávek, aby se stejná výměna a návrat neopakovaly.
const tiles = new Map();
for (const [tx, tz, houses] of data) {
  const key = tx + ',' + tz;
  if (!tiles.has(key)) tiles.set(key, { tx, tz, selection: [] });
  tiles.get(key).selection.push(...houses);
}

// Jeden společný worker pro všechny dlaždice souboru: init (WaterMask, podklady Vltavy)
// běží jen jednou místo 20× a čekání na odpověď reaguje přímo na událost postMessage.
// Při vypršení pojistky nebo nedokončeném scénáři se založí nový izolovaný worker,
// takže pozdní zprávy ani náhrada waitForIpr z předchozího případu další neovlivní.
let sharedWorker, sharedSend, sharedIsCurrent, sharedGate, sharedGatePath = '', sharedPending = 0;
const sharedMessages = [], sharedWaiters = [];
function clearWaiters() {
  for (const w of sharedWaiters.splice(0)) clearTimeout(w.timer);
}
function notifyWaiters() {
  for (let i = sharedWaiters.length - 1; i >= 0; i--) {
    const w = sharedWaiters[i];
    const idx = sharedMessages.findIndex(m =>
      (m.tx === undefined || (m.tx === w.tx && m.tz === w.tz)) &&
      (m.t === w.type || /error$/i.test(m.t)));
    if (idx >= 0) {
      sharedWaiters.splice(i, 1);
      clearTimeout(w.timer);
      w.resolve(sharedMessages.splice(idx, 1)[0]);
    }
  }
}
function waitMessage(tx, tz, type, timeout = 3_000) {
  const idx = sharedMessages.findIndex(m =>
    (m.tx === undefined || (m.tx === tx && m.tz === tz)) &&
    (m.t === type || /error$/i.test(m.t)));
  if (idx >= 0) return Promise.resolve(sharedMessages.splice(idx, 1)[0]);
  return new Promise((resolve, reject) => {
    const waiter = { tx, tz, type, resolve, timer: null };
    waiter.timer = setTimeout(() => {
      const i = sharedWaiters.indexOf(waiter);
      if (i >= 0) sharedWaiters.splice(i, 1);
      reject(new Error(`Vypršel limit ${timeout} ms při čekání na zprávu ${type} (${tx},${tz})`));
    }, timeout);
    sharedWaiters.push(waiter);
  });
}
let drainWaiter = null;
async function startWorker() {
  sharedPending = 0;
  sharedMessages.length = 0;
  clearWaiters();
  drainWaiter = null;
  sharedGate = null;
  sharedGatePath = '';
  const { worker, send, isCurrent } = isolatedWorkerSelf(sharedMessages);
  const origPost = worker.postMessage;
  worker.postMessage = m => {
    if (sharedWorker !== worker || !isCurrent()) return;
    if (m.t === 'tile' || m.t === 'tileError') {
      sharedPending = Math.max(0, sharedPending - 1);
      if (sharedPending <= 0 && drainWaiter) { const r = drainWaiter; drainWaiter = null; r(); }
    }
    origPost(m);
    notifyWaiters();
  };
  sharedWorker = worker;
  sharedSend = send;
  sharedIsCurrent = isCurrent;
  vi.stubGlobal('self', sharedWorker);
  await importWorldWorker();
  sharedSend({ t: 'init', dataUrl: '', terrain, terrainSha, base: baseBytes.slice(0), manifest: { ...manifest, list: [] } });
}
beforeAll(async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('fetch', async path => {
    if (path === 'roads.bin') return new Response(null, { status: 404 });
    if (/^(?:gardens|fences|garden-trees)\/index\.json$/.test(path)) return new Response('{"tiles":[]}');
    if (sharedIsCurrent?.() && path === sharedGatePath && sharedGate) await sharedGate;
    return new Response(read(path));
  });
  await startWorker();
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

for (const { tx, tz, selection } of tiles.values()) {
  const file = 't_' + tx + '_' + tz + '.bin', key = tx + ',' + tz;
  const detail = decodeTile(read('world/' + file)).buildings;
  const roofs = decodeIprTile(read('ipr-3d/' + roofFile(file)), tx, tz);
  const placed = detail.map(rec => {
    const ys = Array.from({ length: rec.p.length / 2 }, (_, i) => height(rec.p[2*i], rec.p[2*i+1]));
    return { rec, base: Math.min(...ys), top: Math.max(...ys) + rec.h, streetHeight: height };
  });
  markFreeEdges(placed);
  const geometry = b => buildTileQuadrants([b], () => false, tx * 500 + 250, tz * 500 + 250).find(Boolean);
  it.each(selection)(key + ' zachová viditelné římsy pod krytinou domu %i', (id, slot, count) => {
    const house = placed.find(b => b.rec.id === id);
    const roof = fitIprRoof(house.rec, roofs.get(slot), house.base);
    const prior = { ...house }, active = { ...house, iprRoof: roof };
    // Na těchto uličních hranách worker osazuje také arkýř.
    if (id === 30249558 || id === 30092185) prior.orielEdge = active.orielEdge = id === 30249558 ? 0 : 5;
    const trim = g => Array.from(g.index.slice(g.detail.start), v =>
      [g.position, g.normal, g.color].flatMap(a => [...a.slice(3*v, 3*v+3)]));
    const current = geometry(active), fallback = geometry(prior);
    const before = trim(fallback), after = trim(current);
    expect(prior.flatTop).toBe(false);
    expect(prior.ledges).toHaveLength(9 * count);
    expect(active.ledges).toEqual(prior.ledges);
    if (id === 173673110) {
      // Paprsek z Celetné do světlého čela staré boční římsy pod hlavní římsou.
      const eye = new Vector3(324, 9.738, 37);
      const target = new Vector3(333.116, 17.878, 22.554);
      const ray = new Ray(eye, target.clone().sub(eye).normalize());
      const far = eye.distanceTo(target) + 0.15;
      for (const g of [fallback, current]) {
        const vertex = i => new Vector3().fromArray(g.position, 3 * g.index[i]);
        const hits = [];
        for (let i = g.detail.start; i < g.index.length; i += 3) {
          const hit = ray.intersectTriangle(vertex(i), vertex(i + 1), vertex(i + 2), true, new Vector3());
          if (hit && eye.distanceTo(hit) < far) hits.push(hit.toArray());
        }
        expect(hits).toEqual([]);
      }
    }
    if (id === 140575) {
      // Žádná opora původní římsy nesmí vést přes okna nového průčelí.
      const p = house.rec.p;
      for (let edge = 6; edge < 15; edge++) {
        const start = edge * 2;
        for (let i = 0; i < active.ledges.length; i += 9) {
          expect(active.ledges.slice(i+1, i+5)).not.toEqual([...p.slice(start, start+4)]);
        }
      }
    }
    if (profiledEdges.has(id)) {
      checkCorniceBacks(prior, roof, before, after);
      expect(keepIprLedge(tx, tz, id)).toBe(true);
      expect(keepIprLedge(tx + 1, tz + 1, id)).toBe(false);
      return;
    }
    checkTrim(before, after, current.detailStrips);
    expect(after.length).toBeGreaterThanOrEqual(count * 18);
    if (roof.wing) {
      // Na původním křídle zůstává kryt římsy u původního okapu.
      // Měřená část nesmí klesnout níže ani na konci žádného úseku.
      const eave = Math.fround(prior.ledges[0] - .02);
      expect(Math.fround(roof.eave)).toBe(eave);
      for (const { a, b } of [...roof.joins, ...roof.farJoins]) {
        expect(Math.fround(Math.min(a[1], b[1]))).toBeGreaterThanOrEqual(eave);
      }
    } else if (![5912240, 68416, 4265915, 179172310].includes(id)) expect(roof.eave).toBeGreaterThan(active.ledges[0]);
    else {
      expect(roof.eave).toBeLessThan(active.ledges[0]);
      // Nízký okap je na jiné hraně. Po celé délce opory včetně
      // všech zlomů musí zbýt místo i na šikmý kryt římsy.
      for (let i = 0; i < active.ledges.length; i += 9) {
        const [y, x, z, u, v] = active.ledges.slice(i, i + 5);
        const length = Math.hypot(u-x, v-z);
        const on = p => Math.hypot(p[0]-x, p[2]-z) + Math.hypot(p[0]-u, p[2]-v) < length + 1e-8;
        for (const spans of [roof.joins, roof.farJoins]) {
          let covered = 0;
          for (const {a, b} of spans) if (on(a) && on(b)) {
            covered += Math.hypot(a[0]-b[0], a[2]-b[2]);
            expect(Math.fround(Math.min(a[1], b[1]))).toBeGreaterThan(Math.fround(y + .04));
          }
          expect(covered).toBeCloseTo(length, 5);
        }
      }
    }
    expect(keepIprLedge(tx + 1, tz + 1, id)).toBe(false);
  });

  // Čekáme přímo na zprávy workeru bez časového pollingu; celý scénář drží stávající limit 15 s.
  it(key + ' zachová opory, obchody a kolize při pozdním příchodu a po návratu', async ({ onTestFinished }) => {
    let release, ended = false, completed = false;
    const worker = sharedWorker;
    const isCurrent = sharedIsCurrent;
    sharedGate = new Promise(resolve => { release = resolve; });
    sharedGatePath = 'ipr-3d/' + roofFile(file);
    sharedMessages.length = 0;
    clearWaiters();
    onTestFinished(async () => {
      ended = true;
      sharedGatePath = '';
      sharedGate = null;
      release();
      clearWaiters();
      let timedOut = false;
      if (sharedPending > 0) {
        timedOut = await new Promise(resolve => {
          const timer = setTimeout(() => { drainWaiter = null; resolve(true); }, 5_000);
          drainWaiter = () => { clearTimeout(timer); resolve(false); };
        });
      }
      drainWaiter = null;
      vi.restoreAllMocks();
      if (!completed || timedOut || sharedPending > 0) {
        sharedPending = 0;
        sharedMessages.length = 0;
        await startWorker();
      } else {
        sharedSend({ t: 'drop', tx, tz });
        sharedMessages.length = 0;
      }
    });
    // První požadavek vyprší před doručením BIN. Výpočet a výměna běží v reálném workeru.
    vi.spyOn(planting, 'plantTile').mockReturnValue(null);
    const iprCache = await import('../../src/world/iprTileCache');
    const origWaitForIpr = iprCache.waitForIpr;
    let bypassedOnce = false;
    vi.spyOn(iprCache, 'waitForIpr').mockImplementation((...args) => {
      if (isCurrent() && !ended && !bypassedOnce) {
        bypassedOnce = true;
        return Promise.resolve();
      }
      return origWaitForIpr(...args);
    });
    const send = (t, options) => {
      expect(ended).toBe(false);
      expect(globalThis.self).toBe(worker);
      if (t === 'tile') sharedPending++;
      sharedSend({ t, tx, tz, ...options });
    };
    const next = async (type, timeout = 3_000) => {
      expect(ended).toBe(false);
      expect(globalThis.self).toBe(worker);
      const msg = await waitMessage(tx, tz, type, timeout);
      expect(ended).toBe(false);
      expect(globalThis.self).toBe(worker);
      expect(msg.t, msg.message).toBe(type);
      expect([msg.tx, msg.tz]).toEqual([tx, tz]);
      return msg;
    };
    send('tile');
    const first = await next('tile');
    for (const [id, , count] of selection) {
      const owner = detail.findIndex(b => b.id === id);
      const old = { ...placed[owner] };
      geometry(old);
      const sent = [];
      for (let i = 0; i < first.ledges.length; i += 10) {
        if (first.ledges[i] === owner) sent.push(...first.ledges.slice(i+1, i+10));
      }
      expect(sent).toHaveLength(count * 9);
      expect(sent).toEqual(old.ledges.map(Math.fround));
      expect(first.flats.includes(owner)).toBe(false);
    }
    release();
    const { near } = await next('iprUpgrade');
    send('iprApplied', { key, ok: true });
    send('drop');
    send('tile');
    const again = await next('tile');
    for (const field of ['ledges', 'arcades', 'passages', 'shops', 'flats', 'infos']) {
      expect(again[field]).toEqual(first[field]);
    }
    expect(again.geo.map(g => g.position.length)).toEqual(near.map(g => g.position.length));
    completed = true;
  }, 15_000);
}

// Odečteme přesné orientované trojice včetně atributů a násobností.
// Zbýt smí pouze vnitřní rub mezi měřenou střechou a původním krytem.
function checkCorniceBacks(prior, roof, before, after) {
  const { rec, base, streetHeight, ledges } = prior;
  const eave = ledges[0] - .02;
  const edges = profiledEdges.get(rec.id);
  expect([...prior.freeEdges]).toEqual(edges);
  const plan = (r, y = eave) => facadeLevels(r, [rec.p, ...(rec.holes ?? [])], base, y, streetHeight, false, edges, rec.id);
  const triangles = rows => Array.from({ length: rows.length / 3 }, (_, i) => rows.slice(3*i, 3*i+3));
  const { backs, soffits } = plan(roof);
  if (rec.id === 30325707) {
    // Sokl se stýká v koutě, původní kryt a čela se nemění.
    expect([...soffits.keys()]).toEqual([4, 5]);
    const foot = soffits.get(4), top = eave - .16 - .38 * .66 / .4;
    expect(foot).toBe(soffits.get(5));
    expect(top - foot).toBeCloseTo(.29847, 4);
    expect(plan({ ...roof, farJoins: roof.farJoins.slice(1) })).toBeUndefined();
    const skip = roof.joins.indexOf(backs.get(5)[0]);
    const broken = dy => roof.joins.map((j, i) => i !== skip ? j :
      { ...j, a: [j.a[0], j.a[1] + dy, j.a[2]] });
    for (const dy of [.01, -1]) expect(plan({ ...roof, joins: broken(dy) })).toBeUndefined();
    const active = triangles(after);
    const original = triangles(before);
    for (const t of original.filter(t => t.every(v => v[1] >= Math.fround(eave - .16)))) {
      expect(active.some(a => String(a) === String(t))).toBe(true);
    }
    const hit = (point, normal) => {
      const ray = new Ray(point.clone().addScaledVector(normal, .01), normal.clone().negate());
      return active.filter(t => {
        const p = ray.intersectTriangle(...t.map(r => new Vector3(...r)), true, new Vector3());
        return p && p.distanceTo(point) < .001;
      });
    };
    for (const edge of [4, 5]) {
      const [, x, z, u, v, bx, bz] = ledges.slice(9*edges.indexOf(edge));
      const n = new Vector3(z-v, 0, u-x).normalize();
      if (n.x*(bx-u) + n.z*(bz-v) < 0) n.negate();
      for (const t of [.003, .42, .997]) {
        const q = new Vector3(x+t*(u-x), foot, z+t*(v-z));
        expect(hit(q.clone().addScaledVector(n, .01), new Vector3(0,-1,0))).toHaveLength(1);
        expect(hit(q.clone().addScaledVector(n, .02).setY((top+foot)/2), n)).toHaveLength(1);
        const mid = q.clone().addScaledVector(n, .21).setY((top+eave-.16)/2);
        expect(hit(mid, new Vector3(0,-1,0))).toHaveLength(1);
      }
      for (const { a, b } of backs.get(edge)) for (const t of [.18, .51, .84]) {
        const q = new Vector3(...a).lerp(new Vector3(...b), t);
        expect(q.y).toBeGreaterThan(foot);
        if (q.y < eave + .06) expect(hit(q.setY((q.y+eave+.06)/2), n.clone().negate())).toHaveLength(1);
      }
    }
    return;
  }
  if (soffits) {
    expect(soffits.size).toBeGreaterThan(0);
    expect(facadeLevels(roof, [rec.p], base, eave, streetHeight, false, edges)).toBeUndefined();
    expect(plan({ ...roof, farJoins: roof.farJoins.slice(1) })).toBeUndefined();
    // Původní trojice samostatného pásu. Změnit se smějí pouze
    // spodní dva body včetně konců a normála šikmého podhledu.
    const corner = rec.id === 30790254;
    let offset = 0;
    if (corner) {
      expect(soffits.get(5)).toEqual(soffits.get(6));
      const [x, z] = ledges.slice(19, 21);
      const shift = (dx, dy) => roof.farJoins.map(j =>
        j.a[0] === x && j.a[2] === z ? { ...j, a: [x + dx, j.a[1] + dy, z] } : j);
      // Mezera v půdorysu, schod v koutě a chybějící opora mimo něj.
      expect(plan({ ...roof, farJoins: shift(.01, 0) })).toBeUndefined();
      expect(plan({ ...roof, farJoins: shift(0, .01) })).toBeUndefined();
      expect(plan({ ...roof, farJoins: shift(0, -1) })).toBeUndefined();
    }
    expect(before).toHaveLength(30 * edges.length - (corner ? 12 : 0));
    for (const [k, edge] of edges.entries()) {
      const foot = soffits.get(edge) ?? eave - .42;
      expect(foot).toBeGreaterThanOrEqual(eave - .82);
      const [, x, z, u, v, bx, bz] = ledges.slice(9*k, 9*k+7);
      const dx = bx-u, dz = bz-v;
      const normal = new Vector3(dx, 0, dz).normalize().multiplyScalar(eave - .16 - foot);
      normal.y = -.4;
      normal.normalize();
      const start = corner && edge === 6, end = corner && edge === 5;
      const count = start || end ? 24 : 30;
      const rows = before.slice(offset, offset + count);
      offset += count;
      // Nezávisle protneme původní vnější hrany obou kolizních pásů.
      let trim = 0;
      if (start || end) {
        const [ax, az, cx, cz] = ledges.slice(14, 18);
        const [px, pz, qx, qz] = ledges.slice(23, 27);
        const cross = (a, b) => a*(qz-pz) - b*(qx-px);
        const t = cross(px-ax, pz-az) / cross(cx-ax, cz-az);
        const ix = ax + t*(cx-ax), iz = az + t*(cz-az);
        const [ox, oz] = end ? [ax, az] : [qx, qz];
        trim = Math.hypot(ix-ox, iz-oz) / Math.hypot(u-x, v-z);
        expect(trim).toBeGreaterThan(0);
        expect(trim).toBeLessThan(1);
        for (const row of rows) {
          if (row[0] === Math.fround(ox) && row[2] === Math.fround(oz)) {
            row[0] = Math.fround(ix);
            row[2] = Math.fround(iz);
          }
        }
      }
      for (const row of rows) {
        if (row[1] === Math.fround(eave - .42)) row[1] = Math.fround(foot);
        if (row[4] < -.5) row.splice(3, 3, ...normal.toArray().map(Math.fround));
      }
      // Řez napříč i těsně u obou zakončení. Paprsek zdola musí
      // narazit na podhled, shora na nezměněný kryt.
      for (const t of [.003, .42, .997]) for (const w of [.02, .53, .98]) {
        for (const sign of [-1, 1]) {
          const y = sign < 0 ? foot + w * (eave - .16 - foot) : eave + .06 - w * .04;
          const s = t + w * trim * (start ? 1-t : -t);
          const point = new Vector3(x+s*(u-x)+w*dx, y, z+s*(v-z)+w*dz);
          const ray = new Ray(point.clone().add(new Vector3(0, sign, 0)), new Vector3(0, -sign, 0));
          expect(triangles(after).some(tri => {
            const hit = ray.intersectTriangle(...tri.map(r => new Vector3(...r)), true, new Vector3());
            return hit && hit.distanceTo(point) < .001;
          })).toBe(true);
        }
      }
    }
  }
  expect(plan(roof, eave + 1)).toBeUndefined();
  const extra = triangles(after);
  for (const t of triangles(before)) {
    const i = extra.findIndex(u => String(t) === String(u));
    expect(i).toBeGreaterThanOrEqual(0);
    extra.splice(i, 1);
  }
  let expected = 0;
  const cap = eave + .06;
  for (const [k, edge] of edges.entries()) {
    const [, x, z, u, v, bx, bz] = ledges.slice(9*k, 9*k+7);
    const normal = new Vector3(z-v, 0, u-x).normalize();
    if (normal.x*(bx-u) + normal.z*(bz-v) > 0) normal.negate();
    for (const join of backs.get(edge)) {
      const { a, b } = join;
      const i = roof.joins.indexOf(join);
      const replace = y => roof.joins.map((j, n) => n === i ? { ...j, a: [a[0], y, a[2]] } : j);
      expect(plan({ ...roof, joins: replace(eave - (soffits ? .82 : .42)) })).toBeUndefined();
      expect(plan({ ...roof, joins: roof.joins.filter(j => j !== join) })).toBeUndefined();
      expected += Number(a[1] < cap) + Number(b[1] < cap);
      const lo = new Vector3(...a), hi = new Vector3(...b);
      if (lo.y >= cap) lo.lerp(hi, (cap-lo.y)/(hi.y-lo.y));
      if (hi.y >= cap) hi.lerp(lo, (cap-hi.y)/(lo.y-hi.y));
      for (const t of [.18, .51, .84]) {
        const point = lo.clone().lerp(hi, t);
        point.y += .41 * (cap - point.y);
        const ray = new Ray(point.clone().addScaledVector(normal, .01), normal.clone().negate());
        const hits = extra.filter(tri => {
          const vertices = tri.map(row => new Vector3(...row));
          const hit = ray.intersectTriangle(...vertices, true, new Vector3());
          return hit && hit.distanceTo(point) < .001;
        });
        expect(hits).toHaveLength(1);
        for (const row of hits[0]) expect(new Vector3(...row.slice(3, 6)).dot(normal)).toBeCloseTo(1, 5);
      }
    }
  }
  expect(expected).toBeGreaterThan(0);
  expect(extra).toHaveLength(expected);
}
