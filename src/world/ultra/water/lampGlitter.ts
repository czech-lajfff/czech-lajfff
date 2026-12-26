// Odrazy lamp ve vlnách, jen Ultra: polární mapa kolem oka jako RiverLights, ale jemnější a v barvě lamp.
// Šířka a jas každého řádku vycházejí z geometrie odlesku (sklon vlny, který lampu pošle do oka), ne z pevného úhlu.
import * as THREE from 'three';
import type { StreetLamps } from '../../../city/StreetLamps';
import type { Terrain } from '../../Terrain';

export const GLITTER_COLS = 4096, GLITTER_ROWS = 64, GLITTER_RANGE = 11;
/** podíl sklonu vln, který je v mapě; zbytek odchyluje shader podle skutečné vlny v pixelu */
const CALM = 0.018;
/** poloviční úhel samotné lampy a jejího skla s halo ve vzduchu (rad) */
const CORE = 0.0011;

/** Přičte lampu ve směru (dx, dz) od oka: `eye` a `height` jsou výšky nad hladinou, barva lineární. */
export function stampGlitter(data: Uint8Array, dx: number, dz: number, eye: number, height: number, color: readonly [number, number, number], power: number): void {
  const d = Math.hypot(dx, dz);
  if (d < 6 || d > 1200) return;
  const mid = Math.atan2(dz, dx) * GLITTER_COLS / (2 * Math.PI) - 0.5;
  const far = 1.25 * power / (1 + (d / 170) ** 1.7);
  // Při pohledu shora už úhel dopadu tlumí Fresnelův člen v shaderu.
  // Ponecháme jen korekci pro nízké oko, přesně jako na nábřeží.
  const low = Math.min(1, Math.max(0, (60 - eye) / 45));
  const grazing = 9 * low * low * (3 - 2 * low);
  for (let j = 0; j < GLITTER_ROWS; j++) {
    const r = 2 ** ((j + 0.5) * GLITTER_RANGE / GLITTER_ROWS) - 1;
    if (r >= d - 1) break;
    const a = eye / r, b = height / (d - r), tilt = (Math.atan(a) - Math.atan(b)) / 2;
    // Za 110 m od paty lampy zbývá na hladině polovina světla. Bez tohoto útlumu
    // se pruhy celé řady na mostě slévají až k oku a končí hranou u poslední lampy.
    const reach = (d - r) / 110;
    const k = far * Math.exp(-tilt * tilt / 0.045) / ((1 + grazing * a) * (1 + reach * reach));
    if (k * 255 <= 1) continue;
    const w = Math.hypot(CORE, CALM * (a + b) * (d - r) / d) * GLITTER_COLS / (2 * Math.PI);
    // příspěvek pod jeden stupeň z 255 by se v bajtu ztratil, ke kraji širokého řádku se proto nechodí
    const span = Math.min(Math.max(1, 2.4 * w), w * Math.sqrt(2 * Math.log(255 * k)));
    const first = Math.ceil(mid - span), t = (first - mid) / w, q = Math.exp(-1 / (w * w));
    // Shora už směr k lampě není vodorovný. Do volné alfy uložíme potřebný sklon
    // v rozsahu ±0,25 rad, vážený červeným kanálem pro součet lamp i lineární filtr.
    const slope = Math.max(0, Math.min(1, 0.5 + 2 * tilt));
    // Gaussova křivka krokem: sousední hodnoty se liší násobkem, který sám roste stále stejně
    let v = 255 * k * Math.exp(-t * t / 2), step = Math.exp(-(t + 0.5 / w) / w);
    for (let i = first; i <= mid + span; i++) {
      const at = (j * GLITTER_COLS + (i & (GLITTER_COLS - 1))) * 4;
      const red = Math.min(255 - data[at], Math.floor(v * color[0]));
      data[at] += red;
      if (eye > 15) data[at + 3] += Math.round(red * slope);
      data[at + 1] = Math.min(255, data[at + 1] + v * color[1]);
      data[at + 2] = Math.min(255, data[at + 2] + v * color[2]);
      v *= step; step *= q;
    }
  }
}

export class LampGlitter {
  private readonly data = new Uint8Array(GLITTER_COLS * GLITTER_ROWS * 4);
  readonly texture = new THREE.DataTexture(this.data, GLITTER_COLS, GLITTER_ROWS);
  private readonly eye = new THREE.Vector3(Infinity, 0, 0);
  private next = 0;
  private revision = -1;

  constructor() {
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** Nejvýš pětkrát za sekundu a jen po pohybu oka nebo změně lamp. */
  update(cam: THREE.Vector3, terrain: Terrain, lamps: StreetLamps): void {
    const now = performance.now();
    if (now < this.next || (this.revision === lamps.riverRevision && this.eye.distanceToSquared(cam) < 1)) return;
    this.next = now + 200; this.revision = lamps.riverRevision; this.eye.copy(cam);
    const water = terrain.waterLevelNear(cam.x, cam.z), eye = Math.max(1, cam.y - water);
    this.data.fill(0);
    for (const l of lamps.lampsOverRiver(cam.x, cam.z)) {
      const { x, z, h, power, color: [r, g, b] } = l.light;
      // ACES barvu jasného světla vybělí, proto je odraz sytější než světlo lampy na zemi
      stampGlitter(this.data, x - cam.x, z - cam.z, eye, Math.max(2, l.y + h - water), [r ** 1.6, g ** 1.6, b ** 1.6], power);
    }
    this.texture.needsUpdate = true;
  }
}
