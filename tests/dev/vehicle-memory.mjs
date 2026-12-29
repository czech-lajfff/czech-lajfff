// Paměť geometrií vozidel na nízké a střední kvalitě: bajty atributů, bez GPU.
// npx vite-node tests/dev/vehicle-memory.mjs
import * as THREE from 'three';
import { CAR_BODIES, BODY_SPECS } from '../../src/vehicles/carSpecs.ts';
import { carBatchGeometry, carBatchGlassGeometry, carBatchOpaqueGeometry, parkedNearGeometry, charredCarBatchGeometry } from '../../src/vehicles/carBatch.ts';
import { parkedCarMesh } from '../../src/vehicles/StreetParking.ts';
import { carBodyGeometry } from '../../src/vehicles/carGeometry.ts';
import {
  articulatedRoadGeometry, busGeometry, ferryGeometry, funicularGeometry, historicTramGeometry,
  trainCarGeometry, tramGeometry, trolleybusGeometry,
} from '../../src/transit/models.ts';

const bytesOf = (g) => {
  let n = 0;
  for (const a of Object.values(g.attributes)) n += a.array.byteLength;
  if (g.index) n += g.index.array.byteLength;
  return n;
};
const meshBytes = (m) => m.pos.byteLength + m.nrm.byteLength + m.col.byteLength + m.paint.byteLength;

const rows = [];
let cache = 0, park = 0, player = 0;
for (const body of CAR_BODIES) {
  for (const lod of [0, 1]) {
    const full = bytesOf(carBatchGeometry(body, lod));
    const opaque = bytesOf(carBatchOpaqueGeometry(body, lod));
    const glass = bytesOf(carBatchGlassGeometry(body, lod));
    cache += full + opaque + glass;
    rows.push({ body, lod, full, opaque, glass, soucet: full + opaque + glass });
  }
  const near = bytesOf(parkedNearGeometry(body));
  cache += near;
  for (const lod of [0, 1, 2]) park += meshBytes(parkedCarMesh(body, lod));
  const raw = carBodyGeometry(BODY_SPECS[body], 0, '#888888', false);
  player += bytesOf(raw);
  raw.dispose();
}

const transit = [];
let transitB = 0;
const addT = (name, g) => { const b = bytesOf(g); transitB += b; transit.push({ name, b }); g.dispose(); };
for (const lod of [0, 1]) {
  for (const kind of ['articulated', 'short', 'kt8', '15t']) addT(`tram:${kind}:${lod}`, tramGeometry(kind, lod));
  addT(`bus:${lod}`, busGeometry('#c0392b', lod));
  addT(`busLong:${lod}`, articulatedRoadGeometry(lod));
  addT(`trolley:${lod}`, trolleybusGeometry(lod));
  addT(`funicular:${lod}`, funicularGeometry(lod));
  addT(`ferry:${lod}`, ferryGeometry(lod));
  for (const part of ['head', 'mid', 'tail']) addT(`train:${part}:${lod}`, trainCarGeometry(part, lod));
  addT(`histMotor:${lod}`, historicTramGeometry('motor', lod));
  addT(`histTrailer:${lod}`, historicTramGeometry('trailer', lod));
}

const batches = 2; // provoz + zaparkovaná vozidla hráče; každá dávka kopíruje geometrie do BatchedMesh
console.log(JSON.stringify({
  cacheMB: +(cache / 1e6).toFixed(2),
  parkMeshMB: +(park / 1e6).toFixed(2),
  playerBodyMB: +(player / 1e6).toFixed(2),
  batchCopiesMB: +((cache * batches) / 1e6).toFixed(2),
  transitMB: +(transitB / 1e6).toFixed(2),
  odhadCelkemMB: +((cache + park + player + cache * batches + transitB) / 1e6).toFixed(2),
  three: THREE.REVISION,
  rows,
  transit,
}, null, 1));
