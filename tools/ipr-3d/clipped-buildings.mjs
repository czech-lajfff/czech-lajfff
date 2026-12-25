// Ořez objektu IPR podle obrysu OSM (D182). Objekt IPR je větší než herní
// obrys (blok přes více domů), obrys ale z velké části kryje. Uložíme jen
// plochy v obdélníku obrysu s okrajem CLIP_MARGIN, přesný ořez podle obrysu
// včetně napojení fasád na čáře řezu provede jako u ostatních střech
// fitIprRoof. Bez výjimek po domech: o vydání rozhodují pravidla níže,
// tabulka jen připíná vstupy (PolygonZ a obrys) jako u dvojic IPR.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import pc from 'polygon-clipping';
import { TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { clipTriangle, cross, multiArea, overlap } from './geometry.mjs';
import { buildingFootprint } from './pilot.mjs';

// Pět kroků kvantování IPR3 (0,1 m): obrys po kvantování nikdy neleží mimo uložené plochy.
export const CLIP_MARGIN = 0.5;
// Stejné meze jako fitIprRoof (krytí obrysu) a matchCompound (cizí nárok).
const MIN_COVER = 0.75, RIVAL_IOU = 0.50;

const proofs = new Map([
  [1245, {
    osm: 31514855, ipr: 95602, sheet: '57-1',
    outline: '740b17da9e9b687e1fd415e99f353e54e812f5495f40edb230d37b3d962c5997',
    source: '61f38e0bfe20ef634b732fdd8444e371848d99aedcc3076054643f0ece66bae7',
  }],
  [1246, {
    osm: 31514863, ipr: 95732, sheet: '57-2',
    outline: '18f01b7fad29f60eeac45a79ce116efefffa897274a58c83c273c57fd502ce49',
    source: '8de182d86559ab7fd375bf7b6c357ad4661cf7145f1bd6767bd0f0dbab984462',
  }],
  [1335, {
    osm: 27628130, ipr: 84881, sheet: '56-1',
    outline: '80e136249b737dc6d44d72cda1c6a67b7bdcce7641c5c0d0b709d1a5eb0b25d1',
    source: '3a32d40877cf52e9022d43c9d75bd2889e1d9abffb0650b2623723a1bbf3eb3f',
  }],
  [1341, {
    osm: 559083006, ipr: 89123, sheet: '56-1',
    outline: '86717e1fb02933ea67c07420ca7937a0389839afbea58f91755b9ff25f864c16',
    source: '45fa449f60f4194d53447e008ab17ba2eae43e5b7898713c6a21c9173f0fc116',
  }],
  [2408, {
    osm: 480176777, ipr: 228460, sheet: '56-1',
    outline: '4949ad381024161862964b920adb4f6c58b4068f80b986dd2451f09da5127076',
    source: 'e6176e3db8d265b53abec10db30434e2cc5ea3bbb4c39a1b6d050ca14e945e8e',
  }],
  [2409, {
    osm: 518562498, ipr: 81905, sheet: '56-1',
    outline: '259a42c78cd8d382439de63bcb3b413b8fb98e7cd86ab40408f9b837643ba998',
    source: 'c6510763508d9d2dac40f57bf64a34d3a889ecd26db2a9879797f603718dfe28',
  }],
  [2410, {
    osm: 1552914698, ipr: 80901, sheet: '56-1',
    outline: '33b4851850f4a60b011f9fc2a09497cd94c2c2da24fa2dd5e8710d9d62c496aa',
    source: '49504de282b0883f7a3f3d3f6e6626c3020a48049b28e51dc2b5885234040e59',
  }],
  [2946, {
    osm: 30029080, ipr: 86385, sheet: '57-1',
    outline: '317ad3374b1c14b8ecf34196ee1dde2a1e1f686f1f9c59e1e3487ddcfd471804',
    source: 'b530681ef9e8d4204206ed0e35e6dc43e73292a0654c911b8e952fe611a3de59',
  }],
  [3920, {
    osm: 510785944, ipr: 76298, sheet: '57-1',
    outline: '067b7ba3ea1561b7b15c7fcd02f87b6d7dabbd742fa7ad57fccc4779f3afc6f8',
    source: '9ad1bede956979bfe05754c4ff3e2b944b1617a6bceb48383852be5b7b58dcd6',
  }],
  [4135, {
    osm: 30871562, ipr: 78570, sheet: '57-1',
    outline: 'fafa985e2b359351f8e0ab10a64ea9954d33b67354f5b58825623ab9cf900684',
    source: 'ec0aa21ee794002005541a0e62985a3861f22fd219b94e2149caeeec75447ae8',
  }],
  [4388, {
    osm: 30872457, ipr: 78186, sheet: '57-1',
    outline: 'd627fae50d55f5ec00747a539076ef6852a00cad144cfe7d147b721494d95c08',
    source: '8db5cf556b6c7887198f501c312fc2071ee63407752ae52893e5e6215e004812',
  }],
  [4389, {
    osm: 31931088, ipr: 70853, sheet: '57-1',
    outline: '2893ba988dadd6a68beda4589864bec24bfe4c6d57005c7696246c994ad1d5f4',
    source: '482ac7aa7a24609ee02d69e3dbb9ffe9e7bcf3ffb58f18b4f63a3999e686f427',
  }],
  [4544, {
    osm: 142217086, ipr: 76310, sheet: '57-1',
    outline: 'abf5d2a769128893a436c71ebab29d66ae9909370f806dfba623402bb12c9540',
    source: 'fe12fe77865a160344c38522ed991709c61750bfc13439111a7693e744e89f46',
  }],
]);
const sha = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');

export const clippedSlot = slot => proofs.has(slot);

export function verifyClipped(selection, records) {
  for (const { slot, id, iprId, secondIprId, secondOsmId } of selection) {
    const p = proofs.get(slot);
    if (!p) continue;
    assert(id === p.osm && iprId === p.ipr && secondIprId === undefined && secondOsmId === undefined, 'Změněný ořez IPR.');
    const rows = records.filter(f => f.id === p.ipr).map(f => [f.id, f.record, f.type, f.date, f.rings]);
    assert.equal(sha(rows.sort((a, b) => a[1] - b[1])), p.source, 'Změněné stěny nebo střecha IPR.');
  }
}

// Obdélník obrysu s okrajem. Musí ležet v jediné dlaždici, přesahy řeší IPRP.
export function clipRect(building, tx, tz) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < building.p.length; i += 2) {
    box[0] = Math.min(box[0], building.p[i]); box[1] = Math.min(box[1], building.p[i + 1]);
    box[2] = Math.max(box[2], building.p[i]); box[3] = Math.max(box[3], building.p[i + 1]);
  }
  const rect = [box[0] - CLIP_MARGIN, box[1] - CLIP_MARGIN, box[2] + CLIP_MARGIN, box[3] + CLIP_MARGIN];
  assert(rect[0] >= tx * TILE_SIZE && rect[1] >= tz * TILE_SIZE && rect[2] <= (tx + 1) * TILE_SIZE && rect[3] <= (tz + 1) * TILE_SIZE,
    'Ořez IPR přesahuje dlaždici.');
  return rect;
}

// Krytí obrysu stejnými deskami jako ve fitIprRoof: Strecha se sklonem nad 0,02.
function roofCover(target, faces) {
  const rings = faces.filter(f => {
    if (f.kind !== 1) return false;
    const n = cross(f.points);
    return Math.abs(n[1]) / Math.hypot(...n) >= 0.02;
  }).map(f => [[...f.points.map(([x, , z]) => [x, z]), [f.points[0][0], f.points[0][2]]]]);
  if (!rings.length) return 0;
  return multiArea(pc.intersection(target, pc.union(...rings))) / multiArea(target);
}

export function matchClipped(row, building, input, objects, [tx, tz]) {
  const p = proofs.get(row.slot);
  assert(p && p.osm === row.id && p.ipr === row.iprId);
  const outline = [building.p, ...(building.holes ?? [])].map(r => Array.from(r, c => Math.round(c * 10) / 10));
  assert.equal(sha(outline), p.outline, 'Změněný obrys OSM.');
  const sources = objects.filter(o => o.id === p.ipr);
  assert(sources.length === 1 && sources[0].sheet === p.sheet && !sources[0].invalid.length, 'Nejednoznačný zdroj IPR.');
  const [o] = sources, target = buildingFootprint(building), rect = clipRect(building, tx, tz);
  const cover = roofCover(target, o.faces);
  assert(cover >= MIN_COVER, 'Ořez IPR nekryje obrys.');
  // Objekt nesmí patřit jinému obrysu: kdo má na celý objekt IoU od 0,50, je jeho vlastník.
  for (const rec of input) if (rec !== building && rec.osmId !== building.osmId) {
    assert(overlap(buildingFootprint(rec), o.footprint).iou < RIVAL_IOU, `Dvojí nárok na objekt IPR ${o.id}: ${building.osmId} a ${rec.osmId}.`);
  }
  assert(o.faces.some(f => f.kind === 1 && clipTriangle(f.points, rect).length), 'Ořez IPR bez střechy.');
  return {
    status: 'accepted', reason: 'Ořez objektu IPR podle obrysu OSM.',
    candidates: [{ id: o.id, ...overlap(target, o.footprint), cover, clip: rect }],
  };
}
