// D186 (#260): pomalé, ale plynoucí tělo souboru IPR se nesmí přerušit. Lhůta platí jen
// pro hlavičky a pro nečinnost bez příchozích bajtů, stejně pro katalogy oddílů, BIN i most.
import { createHash, webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildingIprLoader, IprFetchError, IPR_HEADERS_MS, IPR_IDLE_MS, readIprFile } from '../../src/data/ipr3d';
import { loadHlavkuvIpr } from '../../src/data/ipr3dBridge';
import { IPR3_MAGIC, IPR3_QUANTIZATION, IPR3_VERSION } from '../../src/data/ipr3dCodec.mjs';

// Malý výběr stabilní i při přibývání vydaných dávek. Skutečné katalogy, svět i most ověřují
// iprCatalogParts.test.ts a hlavkuvProfile.test.ts; tento soubor zkouší lhůty a opakování.
const registries = vi.hoisted(() => ({
  buildings: {
    't_-4_-2.bin': [{ slot: 1, id: 101, iprId: 201 }],
    't_-3_-1.bin': [{ slot: 2, id: 102, iprId: 202 }],
  },
  parts: {},
  bridgeTiles: [
    { tx: 2, tz: -2, slots: [21, 22] },
    { tx: 2, tz: -3, slots: [22] },
  ],
}));
vi.mock('../../src/data/iprBuildingTiles.json', () => ({ default: registries.buildings }));
vi.mock('../../src/data/iprCatalogParts.json', () => ({ default: registries.parts }));
vi.mock('../../src/data/iprBridgeTiles.json', () => ({ default: registries.bridgeTiles }));

type Point = [number, number, number];
type TestFace = { kind: 1 | 2 | 3; points: [Point, Point, Point] };
type TestObject = { slot: number; faces: TestFace[] };

function encodeTile(tx: number, tz: number, objects: TestObject[]): ArrayBuffer {
  const encoded = objects.map(({ slot, faces }) => {
    const vertices: number[][] = [], indexByPoint = new Map<string, number>();
    const indices = faces.map(({ points }) => points.map(point => {
      const quantized = [
        Math.round((point[0] - tx * 500) * IPR3_QUANTIZATION),
        Math.round(point[1] * IPR3_QUANTIZATION),
        Math.round((point[2] - tz * 500) * IPR3_QUANTIZATION),
      ];
      const key = quantized.join(',');
      let index = indexByPoint.get(key);
      if (index === undefined) {
        index = vertices.length;
        indexByPoint.set(key, index);
        vertices.push(quantized);
      }
      return index;
    }));
    return { slot, vertices, indices, kinds: faces.map(face => face.kind) };
  });
  const size = 12 + encoded.reduce((sum, object) => sum + 6 + object.vertices.length * 6 + object.indices.length * 7, 0);
  const bytes = new ArrayBuffer(size), view = new DataView(bytes);
  view.setUint32(0, IPR3_MAGIC);
  view.setUint16(4, IPR3_VERSION, true);
  view.setInt16(6, tx, true);
  view.setInt16(8, tz, true);
  view.setUint16(10, encoded.length, true);
  let at = 12;
  for (const object of encoded) {
    view.setUint16(at, object.slot, true);
    view.setUint16(at + 2, object.vertices.length, true);
    view.setUint16(at + 4, object.indices.length, true);
    at += 6;
    for (const vertex of object.vertices) {
      for (const coordinate of vertex) {
        view.setInt16(at, coordinate, true);
        at += 2;
      }
    }
    object.indices.forEach((face, i) => {
      face.forEach((index, j) => view.setUint16(at + j * 2, index, true));
      view.setUint8(at + 6, object.kinds[i]);
      at += 7;
    });
  }
  return bytes;
}

const digest = (bytes: ArrayBuffer) => createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
const buffer = (...bytes: number[]) => Uint8Array.from(bytes).buffer;
const face = (kind: TestFace['kind'], a: Point, b: Point, c: Point): TestFace => ({ kind, points: [a, b, c] });
// Hlávkův profil tu ověřuje malé řízení načítání, ne plánovač threadpoolu. Ověření skutečného
// crypto.subtle zůstává v testech katalogu; synchronní SHA-256 drží tuto větev deterministickou.
const fastCrypto = {
  subtle: {
    digest: async (_algorithm: string, bytes: ArrayBuffer) =>
      Uint8Array.from(createHash('sha256').update(new Uint8Array(bytes)).digest()).buffer,
  },
} as unknown as Crypto;

function createFixture() {
  const terrain = buffer(1, 2, 3), base = buffer(4, 5), osm = new Map<string, ArrayBuffer>([
    ['t_-4_-2.bin', buffer(6)],
    ['t_-3_-1.bin', buffer(7)],
  ]);
  const roofs = new Map<string, ArrayBuffer>([
    ['t_-4_-2.bin', encodeTile(-4, -2, [{ slot: 1, faces: [face(1, [-1980, 4, -980], [-1970, 5, -980], [-1980, 5, -970])] }])],
    ['t_-3_-1.bin', encodeTile(-3, -1, [{ slot: 2, faces: [face(1, [-1480, 4, -480], [-1470, 5, -480], [-1480, 5, -470])] }])],
  ]);
  const southRanges = [[-728, -708], [-783, -775], [-845, -821]];
  const northRanges = [[-906, -878], [-928, -917], [-949, -937], [-969, -958], [-993, -977], [-1032, -1017], [-1076, -1060], [-1111, -1091]];
  const supports = (ranges: number[][], y: number) => ranges.map(([a, b]) =>
    face(3, [1106, y, a + 1], [1125, y, a + 2], [1145, y, b - 1]));
  const soffit = Array.from({ length: 4 }, (_, i) => {
    const x = 1106 + i * 8;
    return face(3, [x, 6.5, -800], [x + 5, 6.5, -800], [x, 6.5, -795]);
  });
  const bridge = new Map<string, ArrayBuffer>([
    ['t_2_-2.bin', encodeTile(2, -2, [
      { slot: 21, faces: [...supports(southRanges, -7.5), ...soffit] },
      { slot: 22, faces: supports(northRanges.slice(0, 5), -7.2) },
    ])],
    ['t_2_-3.bin', encodeTile(2, -3, [{ slot: 22, faces: [
      ...supports(northRanges.slice(5), -7.2),
      face(3, [1050, -7.2, -1200], [1060, -7.2, -1200], [1050, -7.2, -1190]),
    ] }])],
  ]);

  // Očekávané otisky se spočítají jednou nad krátkými vstupy; runtime je dál ověřuje běžným
  // crypto.subtle přes iprDigest stejně jako produkční loader.
  const terrainSha = digest(terrain), baseSha = digest(base);
  const osmSha = new Map([...osm].map(([file, bytes]) => [file, digest(bytes)]));
  const binaryTiles = [
    ...[...roofs].map(([file, bytes]) => ({ file, bytes, slots: [file === 't_-4_-2.bin' ? 1 : 2] })),
    ...[...bridge].map(([file, bytes]) => ({ file, bytes, slots: file === 't_2_-2.bin' ? [21, 22] : [22] })),
  ];
  const manifest = {
    version: IPR3_VERSION, waterLevelAsl: 185.1, terrainSha256: terrainSha,
    unitsPerMeter: IPR3_QUANTIZATION, horizontalEpsg: 5514, verticalEpsg: 5705,
    objects: [{ slot: 1, id: 201 }, { slot: 2, id: 202 }, { slot: 21, id: 1000515 }, { slot: 22, id: 1000547 }],
    tiles: binaryTiles.map(({ file, bytes, slots }) => ({ file, slots, bytes: bytes.byteLength, sha256: digest(bytes) })),
  };
  const links = {
    version: 1,
    sources: {
      'world/base.bin': baseSha,
      'world/t_-4_-2.bin': osmSha.get('t_-4_-2.bin'),
      'world/t_-3_-1.bin': osmSha.get('t_-3_-1.bin'),
    },
    buildings: [{ slot: 1, id: 101 }, { slot: 2, id: 102 }],
  };
  const files = new Map<string, string | ArrayBuffer>([
    ['ipr-3d/manifest.json', JSON.stringify(manifest)],
    ['ipr-3d/osm-links.json', JSON.stringify(links)],
    ...[...roofs, ...bridge].map(([file, bytes]) => ['ipr-3d/' + file, bytes] as [string, ArrayBuffer]),
  ]);
  return { terrainSha, base, osmSha, files };
}

const fixture = createFixture();
const data = (file: string) => {
  const bytes = fixture.files.get(file);
  if (bytes === undefined) throw new Error('Chybí syntetický soubor IPR: ' + file);
  return typeof bytes === 'string' ? bytes : bytes.slice(0);
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Slow = { headers?: number; every?: number; size?: number; stallAfter?: number };

/** Odpověď 200 s tělem po částech. Po stallAfter blocích přenos ustrne, spojení zůstane otevřené. */
function slowResponse(bytes: ArrayBuffer | string, signal: AbortSignal,
  { headers = 500, every = 1000, size = 2048, stallAfter = Infinity }: Slow) {
  const body = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : new Uint8Array(bytes);
  return new Promise<Response>((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    setTimeout(() => resolve(new Response(new ReadableStream<Uint8Array>({
      start(stream) {
        signal.addEventListener('abort', () => stream.error(signal.reason));
        let at = 0, sent = 0;
        const next = () => {
          if (signal.aborted || sent++ >= stallAfter) return;
          stream.enqueue(body.slice(at, at + size));
          at += size;
          if (at >= body.length) stream.close();
          else setTimeout(next, every);
        };
        setTimeout(next, every);
      },
    }))), headers);
  });
}

/** Posouvá se od časovače k časovači. Po jejich skončení se čeká na skutečnou operaci,
 * například na crypto.subtle, místo odhadovaného počtu otoček nebo limitu skutečného času. */
async function settle<T>(promise: Promise<T>): Promise<T> {
  let result: { ok: true; value: T } | { ok: false; error: unknown } | undefined;
  const finished = promise.then(
    value => { result = { ok: true, value }; },
    error => { result = { ok: false, error }; },
  );
  while (!result) {
    await Promise.resolve();
    if (result) break;
    if (vi.getTimerCount() === 0) {
      await finished;
      break;
    }
    await vi.advanceTimersToNextTimerAsync();
  }
  if (!result!.ok) throw result!.error;
  return result!.value;
}

function loadTile(tx: number, tz: number, load = buildingIprLoader('/data/', 185.1, fixture.terrainSha)) {
  const file = 't_' + tx + '_' + tz + '.bin';
  return load(tx, tz, async () => fixture.osmSha.get(file) ?? null);
}

describe('čtení souboru IPR', () => {
  it('tělo po částech déle než 3 s celkem se načte celé', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const bytes = buffer(10, 20, 30);
    vi.stubGlobal('fetch', vi.fn((_url: string, { signal }: RequestInit) =>
      slowResponse(bytes, signal!, { headers: 2500, every: 2500, size: 1 })));
    const request = readIprFile('/data/', 't.bin');
    const settled = vi.fn();
    void request.then(settled, settled);
    const total = 2500 + 3 * 2500;
    expect(total).toBeGreaterThan(3 * IPR_IDLE_MS);
    await vi.advanceTimersByTimeAsync(total - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(Array.from(new Uint8Array(await settle(request)))).toEqual([10, 20, 30]);
    expect(settled).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ustrnulé tělo skončí po lhůtě nečinnosti dočasnou chybou', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.stubGlobal('fetch', vi.fn((_url: string, { signal }: RequestInit) =>
      slowResponse(buffer(1, 2, 3), signal!, { headers: 500, every: 1000, size: 1, stallAfter: 2 })));
    const request = readIprFile('/data/', 'osm-links.json');
    const settled = vi.fn();
    void request.then(settled, settled);
    await vi.advanceTimersByTimeAsync(2500 + IPR_IDLE_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(settle(request)).rejects.toMatchObject({
      message: 'IPR3: osm-links.json, TimeoutError.', temporary: true,
    });
    expect(settled).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('bez hlaviček skončí po lhůtě dočasnou chybou', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url: string, { signal }: RequestInit) => new Promise((_, reject) => {
      signal!.addEventListener('abort', () => reject(signal!.reason));
    })));
    const request = readIprFile('/data/', 'manifest.json');
    const done = expect(request).rejects.toMatchObject({ message: 'IPR3: manifest.json, TimeoutError.', temporary: true });
    await vi.advanceTimersByTimeAsync(IPR_HEADERS_MS);
    await vi.runOnlyPendingTimersAsync();
    await done;
  });

  it('opožděný časovač zahlceného vlákna přenos nepřeruší, jen kontrolu odloží', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let now = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, { signal }: RequestInit) => new Response(new ReadableStream<Uint8Array>({
      start(s) {
        stream = s;
        signal!.addEventListener('abort', () => s.error(signal!.reason));
      },
    }))));
    const request = readIprFile('/data/', 't.bin');
    const settled = vi.fn();
    void request.then(settled, settled);
    await vi.advanceTimersByTimeAsync(100);
    now = 100;
    stream.enqueue(new Uint8Array([1, 2]));
    await vi.advanceTimersByTimeAsync(0);
    now = 4500;
    await vi.advanceTimersToNextTimerAsync();
    expect(settled).not.toHaveBeenCalled();
    stream.enqueue(new Uint8Array([3]));
    stream.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(Array.from(new Uint8Array(await request))).toEqual([1, 2, 3]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('po dlouhém bloku nejdřív přečte už doručené bajty a přenos nepřeruší', async () => {
    // Simulované hodiny přeskočí blok vlákna; tělo do streamu vložíme dřív, než se spustí opožděný timer.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let now = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, { signal }: RequestInit) => new Response(new ReadableStream<Uint8Array>({
      start(s) {
        stream = s;
        signal!.addEventListener('abort', () => s.error(signal!.reason));
      },
    }))));
    const request = readIprFile('/data/', 't_-4_-2.bin');
    const settled = vi.fn();
    void request.then(settled, settled);
    await vi.advanceTimersByTimeAsync(100);
    now = 100;
    stream.enqueue(new Uint8Array([1, 2]));
    await vi.advanceTimersByTimeAsync(0);
    // Vlákno stálo 4,4 s. Další část už dorazila, ale čtecí pokračování ještě nemělo běžet.
    now = 4500;
    stream.enqueue(new Uint8Array([3]));
    stream.close();
    await vi.advanceTimersByTimeAsync(2900);
    expect(settled).toHaveBeenCalled();
    expect(Array.from(new Uint8Array(await request))).toEqual([1, 2, 3]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('nepřeruší data čekající v síťové frontě právě při vypršení hlídacího timeru', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.stubGlobal('fetch', vi.fn(async (_url: string, { signal }: RequestInit) => {
      let aborted = false;
      return new Response(new ReadableStream<Uint8Array>({
        start(stream) { signal!.addEventListener('abort', () => { aborted = true; stream.error(signal!.reason); }); },
        pull(stream) {
          setTimeout(() => {
            if (aborted) return;
            stream.enqueue(new Uint8Array([4, 5]));
            stream.close();
          }, IPR_IDLE_MS);
        },
      }, { highWaterMark: 0 }));
    }));
    const request = readIprFile('/data/', 'small.bin');
    await vi.advanceTimersByTimeAsync(IPR_IDLE_MS);
    await vi.advanceTimersByTimeAsync(0);
    await expect(request).resolves.toEqual(new Uint8Array([4, 5]).buffer);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('HTTP 404 je trvalá chyba a tělo se nečte', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('chybí', { status: 404 })));
    const error = await readIprFile('/data/', 't_-4_-2.bin').catch(e => e);
    expect(error).toBeInstanceOf(IprFetchError);
    expect(error).toMatchObject({ status: 404, temporary: false });
  });
});

describe('katalogy oddílů a BIN ve workeru', () => {
  it.each([['výchozí oddíl', -4, -2], ['oddíl p1-02', -3, -1]])('%s: pomalé katalogy i BIN se načtou stejně jako rychlé', async (_name, tx, tz) => {
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('fetch', async (url: string) => new Response(data(url.slice('/data/'.length))));
    const fast = await loadTile(tx, tz);
    expect(fast?.size).toBeGreaterThan(0);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const fetch = vi.fn((url: string, { signal }: RequestInit) =>
      slowResponse(data(url.slice('/data/'.length)), signal!, { headers: 2000, every: 1500, size: 64 }));
    vi.stubGlobal('fetch', fetch);
    const slow = await settle(loadTile(tx, tz));
    expect(fetch).toHaveBeenCalledTimes(3);
    expect([...slow!.keys()]).toEqual([...fast!.keys()]);
    expect(slow).toEqual(fast);
  });

  it('ustrnulý katalog odmítne dočasně, další požadavek stáhne jen neúspěšný soubor', async () => {
    vi.stubGlobal('crypto', webcrypto);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const calls = new Map<string, number>();
    vi.stubGlobal('fetch', vi.fn((url: string, { signal }: RequestInit) => {
      const file = url.slice('/data/ipr-3d/'.length), n = (calls.get(file) ?? 0) + 1;
      calls.set(file, n);
      const stall = file === 'osm-links.json' && n === 1;
      return slowResponse(data(url.slice('/data/'.length)), signal!,
        { headers: 200, every: 200, size: 64, stallAfter: stall ? 1 : Infinity });
    }));
    const load = buildingIprLoader('/data/', 185.1, fixture.terrainSha);
    const error = await settle(loadTile(-4, -2, load)).catch(e => e);
    expect(error).toBeInstanceOf(IprFetchError);
    expect(error).toMatchObject({ message: 'IPR3: osm-links.json, TimeoutError.', temporary: true });
    const roofs = await settle(loadTile(-4, -2, load));
    expect(roofs?.size).toBeGreaterThan(0);
    expect(Object.fromEntries(calls)).toEqual({ 'manifest.json': 1, 'osm-links.json': 2, 't_-4_-2.bin': 1 });
  });

  it('BIN s poškozeným otiskem i 404 vrátí náhradu', async () => {
    vi.stubGlobal('crypto', webcrypto);
    for (const fault of ['hash', 404] as const) {
      vi.stubGlobal('fetch', async (url: string) => {
        const file = url.slice('/data/'.length);
        if (file === 'ipr-3d/t_-4_-2.bin' && fault === 404) return new Response(null, { status: 404 });
        const bytes = data(file);
        if (file === 'ipr-3d/t_-4_-2.bin' && fault === 'hash') new Uint8Array(bytes as ArrayBuffer)[20] ^= 1;
        return new Response(bytes);
      });
      const result = await loadTile(-4, -2).catch(e => e);
      if (fault === 'hash') expect(result).toBeNull();
      else expect(result).toMatchObject({ status: 404, temporary: false });
    }
  });
});

describe('Hlávkův most', () => {
  it('pomalé katalogy i dlaždice mostu dají stejné podpěry a podhled', async () => {
    vi.stubGlobal('crypto', fastCrypto);
    vi.stubGlobal('fetch', async (url: string) => new Response(data(url.slice('/data/'.length))));
    const fast = await loadHlavkuvIpr('/data/', 185.1, fixture.terrainSha, fixture.base);
    expect(fast?.arms.map(a => a.piers.length)).toEqual([3, 8]);
    expect(fast?.arms[0].soffit).toHaveLength(4);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const fetch = vi.fn((url: string, { signal }: RequestInit) =>
      slowResponse(data(url.slice('/data/'.length)), signal!, { headers: 2500, every: 2000, size: 64 }));
    vi.stubGlobal('fetch', fetch);
    const slow = await settle(loadHlavkuvIpr('/data/', 185.1, fixture.terrainSha, fixture.base));
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(slow).toEqual(fast);
  });

  it('ustrnulý katalog vrátí náhradu a další načtení ho stáhne znovu', async () => {
    vi.stubGlobal('crypto', fastCrypto);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let first = true;
    const fetch = vi.fn((url: string, { signal }: RequestInit) => {
      const stall = first && url.endsWith('/osm-links.json');
      if (stall) first = false;
      return slowResponse(data(url.slice('/data/'.length)), signal!,
        { headers: 200, every: 200, size: 64, stallAfter: stall ? 1 : Infinity });
    });
    vi.stubGlobal('fetch', fetch);
    expect(await settle(loadHlavkuvIpr('/data/', 185.1, fixture.terrainSha, fixture.base))).toBeNull();
    const survey = await settle(loadHlavkuvIpr('/data/', 185.1, fixture.terrainSha, fixture.base));
    expect(survey?.arms.map(a => a.piers.length)).toEqual([3, 8]);
    expect(fetch.mock.calls.filter(([url]) => url.endsWith('/osm-links.json'))).toHaveLength(2);
  });
});
