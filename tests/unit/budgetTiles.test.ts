import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BaseData, TerrainData, WorldManifest } from '../../src/data/types';
import { encodeTile } from '../../src/data/worldCodec.mjs';
import type { FromWorker } from '../../src/world/workerProtocol';
import type { GeoArrays } from '../../src/world/buildingGeometry';
import { WorldStream } from '../../src/world/WorldStream';
// @ts-expect-error prohlížečový skript bez deklarací
import { prepareBudget } from '../lib/budgetTiles.mjs';
// @ts-expect-error prohlížečový skript bez deklarací
import { centreRidges } from '../lib/ipr-ridges.mjs';
import { checkScene, SCENE_CAPS } from '../e2e/sceneBudget.mjs';

vi.mock('../lib/browser.mjs', () => ({ T: 1 }));

// Kontrolní hřebeny centra se počítají při prvním čtení a pak zůstanou v paměti. Patří k načtení souboru, ne do meze prvního testu.
Object.values(centreRidges);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stream(list: WorldManifest['list'] = [[-1, 0, 0, 0]]) {
  let reply!: (data: FromWorker) => void;
  const sent: { t: string; tx?: number; tz?: number }[] = [];
  vi.stubGlobal('Worker', class {
    onmessage!: (e: { data: FromWorker }) => void;
    constructor() { reply = data => this.onmessage({ data }); }
    postMessage(message: { t: string; tx?: number; tz?: number }) { sent.push(message); }
  });
  const events = new EventTarget();
  vi.stubGlobal('window', Object.assign(events, { setInterval: () => 1 }));
  vi.stubGlobal('location', { href: 'http://localhost/' });
  const manifest = { tileSize: 500, list } as WorldManifest;
  const w = new WorldStream(manifest, {} as BaseData, new ArrayBuffer(0), {} as TerrainData, 'data/');
  w.update(0, 0);
  return { w, reply, events, sent };
}

function tile(tx: number, tz: number): FromWorker {
  const bytes = encodeTile({ tx, tz, buildings: [], roads: [], rails: [], areas: [], pois: [], trees: [], treeInfo: [], hedges: [] });
  return { t: 'tile', tx, tz, bytes: bytes.buffer as ArrayBuffer, infos: new Float32Array(), signs: [], geo: null, trees: null, ms: 1 };
}

describe('úplnost scény pro rozpočet', () => {
  it('počítá vzdálenost k obdélníku včetně obou mezí a jen dlaždice z manifestu', () => {
    const { w } = stream();
    for (const x of [-1100, 600]) expect(w.measurementStatus(x, 100, 600).missing).toEqual(['-1,0']);
    for (const x of [-1101, 601]) expect(w.measurementStatus(x, 100, 600).missing).toEqual([]);
    expect(w.measurementStatus(450, -450, 600).missing).toEqual([]);
  });

  it('rozliší náhradu od skutečných dat i bez budov a počká na posluchače i vzdálené město', () => {
    const { w, reply, events } = stream();
    const status = () => w.measurementStatus(0, 0, 600);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < 3; i++) reply({ t: 'tileError', tx: -1, tz: 0, message: '503' });
    w.update(0, 0);
    expect(w.isAreaLoaded(0, 0, 600)).toBe(true);
    expect(w.missingAround(0, 0).missing).toBe(0);
    expect(status()).toMatchObject({ ready: false, placeholders: ['-1,0'], missing: [], pendingApply: 0 });
    expect(w.measurementStatus(601, 0, 600).ready).toBe(false); // ještě nepřišlo farDone
    reply({ t: 'farDone', ms: 1 });
    expect(w.measurementStatus(601, 0, 600).ready).toBe(true);
    expect(status()).toMatchObject({ ready: false, placeholders: ['-1,0'], missing: [] });
    events.dispatchEvent(new Event('online'));
    expect(status()).toMatchObject({ ready: false, placeholders: ['-1,0'], missing: [] });
    w.update(0, 0);
    reply(tile(-1, 0));
    // Událost online mezi odpovědí a zpracováním nesmí zahodit úspěšnou náhradu.
    events.dispatchEvent(new Event('online'));
    expect(status()).toMatchObject({ ready: false, placeholders: ['-1,0'], missing: [] });
    w.update(0, 0, 0);
    expect(status()).toMatchObject({ ready: false, pendingApply: 1 });
    w.update(0, 0);
    expect(status()).toMatchObject({ ready: true, tiles: ['-1,0'], placeholders: [], missing: [] });
  });

  it('po prodlevě znovu vyžádá zástupnou dlaždici i bez události online a nahradí ji', () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { w, reply, sent } = stream();
    const trouble = vi.fn();
    w.onTrouble = trouble;
    const status = () => w.measurementStatus(0, 0, 600);
    const tileRequests = () => sent.filter(m => m.t === 'tile');
    reply({ t: 'farDone', ms: 1 });
    for (let i = 0; i < 3; i++) reply({ t: 'tileError', tx: -1, tz: 0, message: '503' });
    w.update(0, 0);
    expect(tileRequests()).toHaveLength(1);
    expect(trouble).toHaveBeenLastCalledWith(true);
    expect(status()).toMatchObject({ ready: false, placeholders: ['-1,0'], missing: [], pendingApply: 0 });
    now = 7999;
    w.update(0, 0);
    expect(tileRequests()).toHaveLength(1);
    expect(status()).toMatchObject({ placeholders: ['-1,0'], missing: [], pendingApply: 0 });
    now = 8000;
    w.update(0, 0);
    expect(tileRequests()).toHaveLength(2);
    expect(tileRequests().at(-1)).toMatchObject({ t: 'tile', tx: -1, tz: 0 });
    expect(status()).toMatchObject({ ready: false, placeholders: ['-1,0'] });
    reply(tile(-1, 0));
    w.update(0, 0);
    expect(status()).toMatchObject({ ready: true, tiles: ['-1,0'], placeholders: [], missing: [], pendingApply: 0 });
    w.update(0, 0);
    expect(trouble).toHaveBeenLastCalledWith(false);
  });
});

// Skutečný WorldStream: -1,0 je hotová, 1,1 (707 m) už je vyžádaná, ale pro ready zatím nechybí.
async function sampler() {
  const { w, reply } = stream([[-1, 0, 0, 0], [1, 1, 0, 0]]);
  reply({ t: 'farDone', ms: 1 });
  reply(tile(-1, 0));
  w.update(0, 0, Infinity);
  const loaded = vi.fn();
  w.onTileLoaded.push(loaded);
  const rig = { yaw: 0.25 }, pos = { x: 0, z: 0 };
  const render = { calls: 0, triangles: 0 };
  const slots = { n: 2, visible: [true, true], lod: [2, 2] };
  const game = {
    world: w, rig, player: { pos }, people: { mesh: {}, slots },
    renderer: { info: { render }, shadowMap: { render() {} } },
    buildings: { lod: [], lodTiles: [], tiles: new Map() },
  };
  Object.assign(window, { game });
  const sample = await prepareBudget({
    // Zdroj sondy hřebenů jde do stránky jako text.
    evaluate: async (fn: Function | string, arg: unknown) => typeof fn === 'string' ? (0, eval)(fn) : fn(arg),
    waitForFunction: async (fn: Function) => {
      const state = fn();
      expect(state.ready).toBe(true);
      return { jsonValue: () => state };
    },
  });
  const budget = (window as unknown as { __budget: { peopleTris: number; shadowCalls: number; shadowTris: number } }).__budget;
  const yaws: number[] = [];
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const frames = (draw: (n: number) => void) => vi.stubGlobal('requestAnimationFrame', (done: FrameRequestCallback) => {
    if (yaws.length > 100) throw new Error('Čekání nepoužilo časový limit');
    now += 1000;
    yaws.push(rig.yaw);
    draw(yaws.length);
    done(now);
  });
  return { w, reply, loaded, rig, pos, render, slots, budget, sample, yaws, frames };
}

describe('úplnost během otáčení kamery', () => {
  it('po pozdní dlaždici zopakuje oba snímky jen daného směru a neztratí ani překročení stropu', async () => {
    const { w, reply, loaded, rig, render, slots, budget, sample, yaws, frames } = await sampler();
    frames(n => {
      if (n === 4) reply(tile(1, 1)); // druhý snímek druhého směru
      w.update(0, 0, 0); // jeden krok: nejdřív instalace, v dalším snímku posluchač
      if (n === 4) expect(w.measurementStatus(0, 0, 600)).toMatchObject({
        ready: false, placeholders: [], missing: [], far: true, lodPending: 0, pendingApply: 1,
      });
      if (n === 5) rig.yaw = 0; // po čekání se musí vrátit původní směr
      const invalid = n === 4 || n === 5;
      budget.shadowCalls = n === 2 ? 40 : 10;
      budget.shadowTris = n === 7 ? 85_000 : 100;
      // Three r185+ reports both passes in renderer.info.
      render.calls = (invalid ? 999 : n === 2 ? 106 : 70) + budget.shadowCalls;
      render.triangles = (n === 7 ? 321_000 : 100) + budget.shadowTris;
      budget.peopleTris = Math.max(budget.peopleTris, invalid ? 99_999 : n === 6 ? 42_000 : 0);
      slots.lod = n === 2 ? [0, 2] : n === 7 ? [1, 1] : [2, 2];
    });
    const m = await sample(12);
    expect(loaded).toHaveBeenCalledOnce();
    expect(m).toMatchObject({ tiles: ['-1,0'], calls: 106, tris: 321_000, shadowCalls: 40, shadowTris: 85_000, peopleTris: 42_000, lod0: 1, lodNear: 2 });
    expect(checkScene(m, SCENE_CAPS.center).ok).toBe(false);
    const directions = yaws.map(y => Math.round((y - 0.25) * 6 / Math.PI));
    expect(directions).toEqual([1, 1, 2, 2, 2, 2, 2, ...Array.from({ length: 20 }, (_, i) => 3 + Math.floor(i / 2))]);
    expect(yaws[5]).toBe(yaws[2]);
  });

  it('při průletu odhalí i neúplný první snímek, přestože druhý už je hotový', async () => {
    const { w, reply, sample, frames, yaws, budget } = await sampler();
    frames(n => {
      if (n === 1) reply(tile(1, 1));
      w.update(0, 0, 0);
      budget.peopleTris = Math.max(budget.peopleTris, n === 1 ? 99_999 : 44);
    });
    expect((await sample(1)).peopleTris).toBe(44);
    expect(yaws).toEqual([0.25, 0.25, 0.25, 0.25]);
  });

  it('zablokovaná fronta doběhne do chyby s počtem posluchačů', async () => {
    const { w, reply, sample, frames, yaws } = await sampler();
    frames(n => {
      if (n === 2) { reply(tile(1, 1)); w.update(0, 0, 0); }
    });
    await expect(sample(1)).rejects.toThrow(/posluchači 1/);
    expect(yaws.length).toBeGreaterThan(2);
  });

  it('krátké návraty do ready neobnoví limit a nezakryjí chybějící data ani frontu LOD', async () => {
    const { w, reply, pos, sample, frames, yaws } = await sampler();
    frames(n => {
      if (n % 2 === 0) {
        pos.x = pos.z = 100; // 1,1 je nyní uvnitř okruhu
        reply({ t: 'lodTiles', list: [{ tx: n, tz: 0, geo: {} as GeoArrays, far: [] }] });
      } else {
        pos.x = pos.z = 0;
        w.pumpLod(Infinity);
      }
    });
    await expect(sample(1)).rejects.toThrow(/chybí \[1,1\], far true, LOD 1, posluchači 0/);
    expect(yaws).toHaveLength(60); // T = 1, jeden snímek za sekundu
  });

  it('doměří celý bod, když náhrada vznikne za hranicí 600 m', async () => {
    const { w, reply, sample, frames, yaws, render } = await sampler();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < 3; i++) reply({ t: 'tileError', tx: 1, tz: 1, message: '503' });
    w.update(0, 0, Infinity);
    expect(w.measurementStatus(100, 100, 600).placeholders).toEqual(['1,1']);
    frames(n => { render.triangles = n === 24 ? 321_000 : 100; });
    await expect(sample(12)).resolves.toMatchObject({ tiles: ['-1,0'], tris: 321_000 });
    expect(yaws).toHaveLength(24);
    expect(w.measurementStatus(100, 100, 600).placeholders).toEqual(['1,1']);
  });

  it('náhradu v okruhu odmítne hned s ID i po počátečním ready', async () => {
    const { reply, pos, sample, frames, yaws } = await sampler();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    frames(n => {
      if (n !== 1) return;
      pos.x = pos.z = 100;
      for (let i = 0; i < 3; i++) reply({ t: 'tileError', tx: 1, tz: 1, message: '503' });
    });
    await expect(sample(12)).rejects.toThrow(/prázdné náhrady \[1,1\]/);
    expect(yaws).toHaveLength(1);
  });
});

describe('přednost dlaždic u cíle přesunu', () => {
  it('dlaždice zadaného okruhu se žádají před bližšími a po zrušení platí zase vzdálenost', () => {
    const list = Array.from({ length: 12 }, (_, i) => [i - 1, 0, 0, 0]) as WorldManifest['list'];
    const asked = (prefer: boolean) => {
      const { w, sent } = stream(list);
      // první dotaz už odešel při vytvoření, proto se ptáme kolem vzdálenějšího místa
      const release = w.prioritize([{ x: 3700, z: 250, radius: 100 }]);
      if (!prefer) release();
      sent.length = 0;
      w.update(3000, 250);
      return sent.filter((m) => m.t === 'tile').map((m) => m.tx);
    };
    expect(asked(true)[0]).toBe(7);
    expect(asked(false)[0]).not.toBe(7);
  });
});

describe('souběžné přednosti dlaždic', () => {
  const list = Array.from({ length: 24 }, (_, i) => [i - 1, 0, 0, 0]) as WorldManifest['list'];
  it.each([[0, 1], [1, 0]])('zrušení požadavku %i nechá přednost běžícímu %i', (first, other) => {
    const { w, sent } = stream(list);
    const releases = [3700, 2200].map((x) => w.prioritize([{ x, z: 250, radius: 100 }]));
    releases[first]();
    sent.length = 0;
    w.update(3000, 250);
    expect(sent.filter((m) => m.t === 'tile')[0].tx).toBe([7, 4][other]);
    releases[other]();
  });
});

describe('přednostní dlaždice', () => {
  it('dokud chybějí, jiné se nežádají, po zrušení ano', () => {
    const { w, sent } = stream(Array.from({ length: 24 }, (_, i) => [i - 1, 0, 0, 0]) as WorldManifest['list']);
    w.loadRadius = 2000;
    (w as unknown as { maxInFlight: number }).maxInFlight = 50;
    const asked = () => { sent.length = 0; w.update(3000, 250); return sent.filter((m) => m.t === 'tile').map((m) => m.tx); };
    const release = w.prioritize([{ x: 3700, z: 250, radius: 100 }]);
    const first = asked();
    expect(first[0]).toBe(7);
    expect(first).not.toContain(4);
    expect(asked()).toEqual([]);
    release();
    expect(asked().length).toBeGreaterThan(0);
  });
});

describe('přednost nezdržuje ostatní potřebné dlaždice', () => {
  const list = Array.from({ length: 24 }, (_, i) => [i - 1, 0, 0, 0]) as WorldManifest['list'];
  const tiles = (sent: { t: string; tx?: number }[]) => sent.filter((m) => m.t === 'tile').map((m) => m.tx);

  it('cíl dalšího přesunu se žádá i s chybějící přednostní dlaždicí předchozího', () => {
    const { w, sent } = stream(list);
    w.loadRadius = 2000;
    (w as unknown as { maxInFlight: number }).maxInFlight = 50;
    w.prioritize([{ x: 3700, z: 250, radius: 100 }]);
    sent.length = 0;
    w.update(3000, 250);
    expect(tiles(sent)[0]).toBe(7);
    expect(tiles(sent)).toContain(5);
    expect(tiles(sent)).not.toContain(4);
  });

  it('přednostní dlaždice čekající na další pokus neblokuje volné sloty a okolí keepAround se žádá vždy', () => {
    const { w, reply, sent } = stream(list);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    w.loadRadius = 2000;
    (w as unknown as { maxInFlight: number }).maxInFlight = 50;
    w.prioritize([{ x: 3700, z: 250, radius: 100 }]);
    w.keepAround = { x: 2200, z: 250 };
    sent.length = 0;
    w.update(3000, 250);
    expect(tiles(sent)).toContain(4);
    expect(tiles(sent)).not.toContain(3);
    sent.length = 0;
    reply({ t: 'tileError', tx: 7, tz: 0, message: '503' });
    w.update(3000, 250);
    expect(tiles(sent)).not.toContain(7);
    expect(tiles(sent).length).toBeGreaterThan(0);
  });
});
