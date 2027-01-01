import { BatchedMesh, Mesh, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { BaseData, TerrainData, WorldManifest } from '../../src/data/types';
import { encodeTile } from '../../src/data/worldCodec.mjs';
import type { GeoArrays } from '../../src/world/buildingGeometry';
import { Buildings } from '../../src/world/Buildings';
import { IPR_LOD_RESERVE, type FromWorker } from '../../src/world/workerProtocol';
import { WorldStream } from '../../src/world/WorldStream';

const manifest = { tileSize: 500, list: [[0, 0, 0, 0]] } as WorldManifest;
const key = '0,0';
const blend = new Vector3(-886, 10, 250);

function geometry(vertices = 3, indices = 3): GeoArrays {
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  index.set([0, 1, vertices - 1], indices - 3);
  const position = new Float32Array(3 * vertices);
  position[3] = 1;
  position[position.length - 1] = 1;
  return { position, normal: new Float32Array(position.length), color: new Uint8Array(position.length),
    extra: new Float32Array(4 * vertices), index, sphere: [0, 0, 0, 2] };
}

function scene() {
  const buildings = new Buildings(manifest);
  const base = geometry();
  // Místo i pro čtvrtou dlaždici s rezervou (dvojice se společnou střechou).
  const levels = [{ vertices: 12 + 2 * IPR_LOD_RESERVE.vertices, indices: 12 + 2 * IPR_LOD_RESERVE.indices },
    { vertices: 12, indices: 12 }];
  buildings.initLod(4, levels);
  for (const x of [-1, 0, 1]) buildings.addLodTile(x, 0, base, [base], x === 0 ? IPR_LOD_RESERVE : undefined);
  const [batch, far] = buildings.lodGroup.children as BatchedMesh[];
  const near = () => buildings.group.getObjectByName('btile:0,0:0') as Mesh;
  // Žádná výměna nesmí přidat do skupiny LOD další objekt (+1 volání).
  const calls = () => buildings.lodGroup.children.length;
  const snapshot = () => ({
    position: batch.geometry.attributes.position.array.slice(),
    index: batch.geometry.index!.array.slice(),
    color: batch.geometry.attributes.color.array.slice(),
  });
  return { buildings, base, batch, far, near, calls, snapshot };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('větší LOD1 než rezerva odmítne celou výměnu dřív, než sáhne do scény', () => {
  const { buildings, base, batch, near, calls, snapshot } = scene();
  buildings.addTile(key, 0, 0, [], [base]);
  buildings.updateLod(blend);
  const original = near(), before = snapshot(), children = calls();
  const set = vi.spyOn(batch, 'setGeometryAt');
  // Přes vrcholy (32bitový index), přes indexy a o jediný vrchol nebo index navíc.
  for (const large of [geometry(65538, 3), geometry(3, IPR_LOD_RESERVE.indices + 6),
    geometry(3 + IPR_LOD_RESERVE.vertices + 1, 3), geometry(3, 3 + IPR_LOD_RESERVE.indices + 3)]) {
    expect(() => buildings.upgradeIpr(key, [geometry(6)], large)).toThrow(/rezervy dávky/);
  }
  expect(set).not.toHaveBeenCalled();
  expect(calls()).toBe(children);
  expect(near()).toBe(original);
  expect(near().visible && batch.getVisibleAt(1)).toBe(true);
  expect(snapshot()).toEqual(before);
  expect(buildings.lodGroup.getObjectByName('lod-blocks:1:0,0')).toBeUndefined();
});

it('výměna přesně do rezervy zůstane v dávce, nepřepíše sousedy a převezme prolnutí i LOD2', () => {
  const { buildings, base, batch, far, near, calls } = scene();
  buildings.addTile(key, 0, 0, [], [base]);
  buildings.updateLod(blend);
  const before = batch.geometry, children = calls();
  const neighbours = [0, 2].map(i => batch.getGeometryRangeAt(batch.getGeometryIdAt(i))!);
  const positions = before.attributes.position.array, outside = (r: { vertexStart: number; vertexCount: number }) =>
    positions.slice(4 * r.vertexStart, 4 * (r.vertexStart + r.vertexCount));
  const kept = neighbours.map(outside);
  const full = geometry(3 + IPR_LOD_RESERVE.vertices, 3 + IPR_LOD_RESERVE.indices);
  full.extra[2] = 1;
  expect(buildings.upgradeIpr(key, [geometry(6)], full)).toBe(true);
  expect(batch.geometry).toBe(before);
  expect(calls()).toBe(children);
  expect(neighbours.map(outside)).toEqual(kept);
  const range = batch.getGeometryRangeAt(batch.getGeometryIdAt(1))!;
  expect(range.vertexCount).toBe(full.position.length / 3);
  expect(range.indexCount).toBe(full.index.length);
  expect(before.attributes.color.getW(range.vertexStart)).toBe(0);
  expect(batch.material).toBe(buildings.fadingLodMaterial);
  expect(near().geometry.attributes.lodDoor.getX(5)).toBe(8);
  expect(near().visible && batch.getVisibleAt(1)).toBe(true);
  buildings.updateDoors(new Vector3());
  expect(near().visible && !batch.getVisibleAt(1)).toBe(true);
  buildings.updateDoors(new Vector3(-905, 0, 0));
  expect(batch.getVisibleAt(1) && !near().visible).toBe(true);
  expect(before.attributes.lodDoor.getX(range.vertexStart + range.vertexCount - 1)).toBe(0);
  buildings.updateLod(new Vector3(-2300, 0, 0));
  expect(far.getVisibleAt(1)).toBe(true);
  expect(batch.getVisibleAt(1)).toBe(false);
  expect(calls()).toBe(children);
});

it('obnoví i vyloženou dlaždici a při návratech ani dalších výměnách nepřidá objekt', () => {
  const { buildings, base, batch, near, calls } = scene();
  const large = geometry(3, IPR_LOD_RESERVE.indices); // pouze indexy, v rezervě
  const children = calls();
  buildings.updateLod(blend);
  buildings.upgradeIpr(key, [large], large);
  expect(near()).toBeUndefined();
  expect(batch.getGeometryRangeAt(batch.getGeometryIdAt(1))!.indexCount).toBe(large.index.length);
  for (let i = 0; i < 2; i++) {
    buildings.addTile(key, 0, 0, [], [large]);
    buildings.updateLod(blend);
    expect(near().visible && batch.getVisibleAt(1)).toBe(true);
    const release = vi.spyOn(near().geometry, 'dispose');
    buildings.removeTile(key);
    buildings.removeTile(key);
    buildings.updateDoors(blend);
    expect(release).toHaveBeenCalledOnce();
    expect(batch.getVisibleAt(1)).toBe(true);
    expect(calls()).toBe(children);
  }
  buildings.upgradeIpr(key, undefined, large);
  buildings.upgradeIpr(key, undefined, base);
  expect(batch.getGeometryRangeAt(batch.getGeometryIdAt(1))!.indexCount).toBe(base.index.length);
  expect(calls()).toBe(children);
  expect(batch.getVisibleAt(1)).toBe(true);
});

it('dvojice se společnou střechou: nevejde-li se druhá LOD1, nezmění se ani první dlaždice', () => {
  const { buildings, base, batch, calls, snapshot } = scene();
  buildings.addLodTile(0, 1, base, [base], IPR_LOD_RESERVE);
  const before = snapshot(), children = calls();
  const fits = geometry(6, 6), large = geometry(3, IPR_LOD_RESERVE.indices + 6);
  expect(() => buildings.upgradeIpr(key, undefined, fits, { tx: 0, tz: 1, lod: large })).toThrow(/rezervy dávky/);
  expect(snapshot()).toEqual(before);
  expect(calls()).toBe(children);
  expect(buildings.upgradeIpr(key, undefined, fits, { tx: 0, tz: 1, lod: fits })).toBe(true);
  expect(batch.getGeometryRangeAt(batch.getGeometryIdAt(1))!.vertexCount).toBe(6);
  expect(calls()).toBe(children);
});

it('chyba jedné úrovně ponechá obě původní geometrie', () => {
  const { buildings, base, batch, near, calls } = scene();
  buildings.addTile(key, 0, 0, [], [base]);
  buildings.updateLod(blend);
  const original = near(), children = calls();
  const large = geometry(3000, 6000);
  expect(() => buildings.upgradeIpr(key, [null], large)).toThrow();
  expect(() => buildings.upgradeIpr(key, [large], { ...large, index: Uint16Array.of(0, 1, 3000) })).toThrow();
  vi.spyOn(batch, 'setGeometryAt').mockImplementation(() => { throw new Error('test'); });
  expect(() => buildings.upgradeIpr(key, [large], base)).toThrow('test');
  expect(near()).toBe(original);
  expect(calls()).toBe(children);
  expect(near().visible && batch.getVisibleAt(1)).toBe(true);
});

function mockStream(worldManifest = manifest) {
  const postMessage = vi.fn();
  let reply!: (data: FromWorker) => void;
  vi.stubGlobal('Worker', class {
    onmessage!: (e: { data: FromWorker }) => void;
    constructor() { reply = data => this.onmessage({ data }); }
    postMessage = postMessage;
  });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval: () => 1 }));
  vi.stubGlobal('location', { href: 'http://localhost/' });
  const w = new WorldStream(worldManifest, {} as BaseData, new ArrayBuffer(0), {} as TerrainData, 'data/');
  return { w, reply, postMessage };
}

it('používá stejnou funkci výšky u domů z různých zpráv o dlaždicích', () => {
  const { w, reply } = mockStream({ ...manifest, list: [[0, 0, 0, 0], [1, 0, 0, 0]] });
  w.update(0, 0);
  for (const tx of [0, 1]) {
    const x = tx * 500;
    const buildings = [{ id: tx + 1, p: [x, 0, x + 5, 0, x, 5], h: 10 }];
    const bytes = encodeTile({ tx, tz: 0, buildings, roads: [], rails: [], areas: [], pois: [], trees: [], treeInfo: [], hedges: [] });
    reply({ t: 'tile', tx, tz: 0, bytes: bytes.buffer as ArrayBuffer, infos: Float32Array.of(0, 10), signs: [], geo: [geometry()], trees: null, ms: 1 });
  }
  w.update(0, 0, Infinity);
  const a = w.tiles.get('0,0')!.infos[0].streetHeight;
  const b = w.tiles.get('1,0')!.infos[0].streetHeight;
  expect(a).toBeTypeOf('function');
  expect(a).toBe(b);
});

it('potvrzuje workeru až výsledek výměny po zpracování obou front, včetně odmítnutí', () => {
  const { w, reply, postMessage } = mockStream();
  const upgrade = w.onIprUpgrade = vi.fn();
  const geo = geometry();
  const bytes = encodeTile({ tx: 0, tz: 0, buildings: [], roads: [], rails: [], areas: [], pois: [], trees: [], treeInfo: [], hedges: [] });
  w.update(0, 0);
  reply({ t: 'tile', tx: 0, tz: 0, bytes: bytes.buffer as ArrayBuffer, infos: new Float32Array(), signs: [], geo: [geo], trees: null, ms: 1 });
  reply({ t: 'lodTiles', list: [{ tx: 0, tz: 0, geo, far: [] }] });
  const lod = geometry(6000, 6000);
  reply({ t: 'iprUpgrade', tx: 0, tz: 0, near: [lod], lod });
  w.update(0, 0, 0);
  expect(upgrade).not.toHaveBeenCalled();
  w.update(0, 0, Infinity);
  expect(upgrade).toHaveBeenCalledWith(key, [lod], lod);
  expect(postMessage).toHaveBeenLastCalledWith({ t: 'iprApplied', key, ok: true }, []);
  w.update(2500, 0);
  w.update(0, 0);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  upgrade.mockImplementation(() => { throw new Error('test'); });
  reply({ t: 'iprUpgrade', tx: 0, tz: 0, near: [lod], lod });
  expect(upgrade).toHaveBeenLastCalledWith(key, undefined, lod);
  expect(postMessage).toHaveBeenLastCalledWith({ t: 'iprApplied', key, ok: false }, []);
});

it('po složení LOD rozdělí čekající výměny IPR podle zbytku rozpočtu a nezastaví se ani bez něj', () => {
  const { w, reply, postMessage } = mockStream();
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const seen: string[] = [];
  w.onIprUpgrade = key => { seen.push(key); now++; };
  const geo = geometry();
  reply({ t: 'lodTiles', list: [{ tx: 0, tz: 0, geo, far: [] }] });
  for (let tx = 0; tx < 6; tx++) reply({ t: 'iprUpgrade', tx, tz: 0, lod: geo });
  expect(seen).toHaveLength(0);
  w.pumpLod(2);
  expect(seen).toHaveLength(2);
  w.pumpLod(-1);
  expect(seen).toHaveLength(3);
  w.pumpLod(Infinity);
  expect(seen).toEqual(['0,0', '1,0', '2,0', '3,0', '4,0', '5,0']);
  expect(postMessage.mock.calls.filter(([m]) => m.t === 'iprApplied')).toHaveLength(6);
});
