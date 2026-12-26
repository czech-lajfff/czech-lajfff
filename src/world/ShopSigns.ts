import * as THREE from 'three';
import { getLanguage, t } from '../i18n';
import { AWNING_TOP, AWNING_VALANCE, SIGN_FACE, signCovers, signKeys, type ShopSign } from './shopSignLayout';
import { applyLampLight } from './lampLight';
import { withNightVariant } from './nightVariant';
import { applyFade } from './seeThrough';
import { FADE_TIME } from './wholeFade';
import { houseNumberAtlas } from './houseNumberAtlas';
import { layoutDigits, plateSize, PLATE_RANGE, type HouseNumberPlate } from './houseNumberLayout';
import type { WorldStream } from './WorldStream';

/** rezerva (m), o kterou musí schovaný štít postavu minout, než se vrátí; jinak by na hraně blikal */
const FADE_PAD = 0.15;
/** dál od kamery postavu nic nezakryje (m) */
const FADE_RANGE = 15;
/** štíty a markýzy se mezi těmito vzdálenostmi od kamery rozpustí (m), ať nemizí skokem */
export const SIGN_FAR = { from: 105, to: 120 };
/** Dosah výběru: přesah poloviny štítu a pohyb kamery mezi dvěma výběry, aby se vybíralo jen mezi už neviditelnými. */
const SIGN_RANGE = SIGN_FAR.to + 4;
/** čtyři vrcholy na plochu; nápis má jen líc, látka a volán i rub */
const signVertices = (s: ShopSign): number => s.awning ? 20 : 4;

const W = 512, H = 64, ROWS = 16, FABRIC = signKeys.length;
const inks = ['#463c36', '#334a44', '#553538', '#344436', '#564338', '#3b4650', '#31544b', '#4b4142', '#453846', '#50432e'];

/** Jediný atlas pro všechny provozovny i látku; změna jazyka nepotřebuje novou geometrii. */
function paint(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d')!;
  signKeys.forEach((key, i) => {
    const y = H * i;
    ctx.fillStyle = inks[i]; ctx.fillRect(0, y, W, H);
    ctx.strokeStyle = '#c9b991'; ctx.lineWidth = 2; ctx.strokeRect(7, y + 5, W - 14, H - 10);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#faf0d7';
    ctx.font = 'bold 43px Georgia, serif'; ctx.fillText(t(key), W / 2, y + H / 2 + 2, W - 38);
  });
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 ? '#dbcca9' : '#6a3933';
    ctx.fillRect(W * i / 16, H * FABRIC, W / 16, H);
  }
}

/** Text i plátno v jediné neprůhledné dávce bez stínového průchodu, také bez WEBGL_multi_draw. */
export class ShopSigns {
  private canvas = document.createElement('canvas');
  private texture: THREE.CanvasTexture;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  private active: ShopSign[] = [];
  private activeNumbers: HouseNumberPlate[] = [];
  private atlas: ReturnType<typeof houseNumberAtlas>;
  private lang = getLanguage();
  private last = new THREE.Vector3(Infinity, Infinity, Infinity);
  private version = -1;
  /** štíty, které mizí nebo se vracejí: 0 = celý, 1 = pryč */
  private fades = new Map<ShopSign, number>();

  constructor() {
    this.canvas.width = W; this.canvas.height = H * ROWS;
    paint(this.canvas);
    this.atlas = houseNumberAtlas(this.canvas.getContext('2d')!, (FABRIC + 1) * H);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(batch([], [], this.atlas), new THREE.MeshLambertMaterial({ map: this.texture, side: THREE.FrontSide }));
    // Shodná dávka i ve Firefoxu. Všechny prvky leží pod 4 m: plná síla nástěnného světla.
    applyLampLight(this.mesh.material, 'wall', 2.2);
    applyFade(this.mesh.material, SIGN_FAR);
    withNightVariant(this.mesh.material);
    this.mesh.name = 'stity-a-markyzy';
    this.mesh.visible = false;
  }

  update(world: WorldStream, camera: THREE.Vector3): void {
    if (getLanguage() !== this.lang) {
      this.lang = getLanguage(); paint(this.canvas); this.texture.needsUpdate = true;
    }
    if (world.version === this.version && camera.distanceToSquared(this.last) < 4) return;
    this.version = world.version; this.last.copy(camera);
    const near: ShopSign[] = [];
    // Rezerva na domy přesahující okraj své dlaždice. Vzdálenost se počítá i s výškou, při letu štíty zmizí.
    const numbers: HouseNumberPlate[] = [];
    const distance2 = (s: { x: number; y: number; z: number }) =>
      (s.x - camera.x) ** 2 + (s.z - camera.z) ** 2 + (s.y - camera.y) ** 2;
    for (const tile of world.tilesNear(camera.x, camera.z, SIGN_RANGE + 105)) {
      for (const s of tile.signs ?? []) if (distance2(s) < SIGN_RANGE ** 2) near.push(s);
      for (const s of tile.houseNumbers ?? []) if (distance2(s) < PLATE_RANGE ** 2) numbers.push(s);
    }
    const same = <T>(a: T[], b: T[]) => a.length === b.length && a.every((s, i) => s === b[i]);
    if (same(near, this.active) && same(numbers, this.activeNumbers)) return;
    this.activeNumbers = numbers;
    this.active = near;
    this.mesh.visible = near.length + numbers.length > 0;
    this.mesh.geometry.dispose(); this.mesh.geometry = batch(near, numbers, this.atlas);
    for (const s of this.fades.keys()) if (!near.includes(s)) this.fades.delete(s);
    this.writeFades();
  }

  /** Štít nebo markýza mezi kamerou a postavou zmizí celá; `feet` null = nic neschovávat. Volat po poslední změně kamery. */
  seeThrough(eye: Readonly<THREE.Vector3>, feet: Readonly<THREE.Vector3> | null, dt: number): void {
    let changed = false;
    for (const s of this.active) {
      const was = this.fades.get(s) ?? 0;
      const near = feet !== null && (s.x - eye.x) ** 2 + (s.z - eye.z) ** 2 < FADE_RANGE ** 2;
      const to = near && signCovers(s, eye, feet!, was > 0 ? FADE_PAD : 0) ? 1 : 0;
      if (was === to) continue;
      const now = was < to ? Math.min(1, was + dt / FADE_TIME) : Math.max(0, was - dt / FADE_TIME);
      if (now > 0) this.fades.set(s, now); else this.fades.delete(s);
      changed = true;
    }
    if (changed) this.writeFades();
  }

  private writeFades(): void {
    const fade = this.mesh.geometry.getAttribute('aFade') as THREE.BufferAttribute;
    let first = 0;
    for (const s of this.active) {
      const n = signVertices(s), v = this.fades.get(s) ?? 0;
      if (fade.getX(first) !== Math.fround(v)) { fade.array.fill(v, first, first + n); fade.needsUpdate = true; }
      first += n;
    }
  }
}

function batch(signs: ShopSign[], numbers: HouseNumberPlate[], atlas: ReturnType<typeof houseNumberAtlas>): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const s of signs) {
    // Vodorovná osa tabule míří doprava při pohledu z ulice. Čelo, šikmá látka a svislý volán.
    const quad = (lo: number, loD: number, hi: number, hiD: number, row: number, back = false) => {
      const first = pos.length / 3;
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const d = v ? hiD : loD, w = (u - 0.5) * s.width;
        pos.push(s.x + s.nz * w + s.nx * d, s.y + (v ? hi : lo), s.z - s.nx * w + s.nz * d);
        uv.push((1 + u * (W - 2)) / W, 1 - (row + (v ? 0.025 : 0.975)) / ROWS);
      }
      if (back) idx.push(first, first + 2, first + 1, first, first + 3, first + 2);
      else idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
    };
    quad(...SIGN_FACE, s.slot);
    if (s.awning) {
      // Vlastní vrcholy rubu zachovají opačnou normálu pro osvětlení zespodu.
      for (const back of [false, true]) {
        quad(...AWNING_TOP, FABRIC, back);
        quad(...AWNING_VALANCE, FABRIC, back);
      }
    }
  }
  for (const s of numbers) {
    const [w, h] = plateSize(s.blue);
    const quad = (center: number, width: number, height: number, depth: number, [ax, ay, aw, ah]: number[]) => {
      const first = pos.length / 3;
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const along = center + (u - 0.5) * width;
        pos.push(s.x + s.nz * along + s.nx * depth, s.y + (v - 0.5) * height, s.z - s.nx * along + s.nz * depth);
        uv.push((ax + 0.5 + u * (aw - 1)) / W, 1 - (ay + 0.5 + (1 - v) * (ah - 1)) / (H * ROWS));
      }
      idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
    };
    quad(0, w, h, 0.025, atlas.face(s.blue));
    for (const d of layoutDigits(s.text, w, h)) quad(d.x, d.w, d.h, 0.029, atlas.digit(s.blue, d.glyph));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aFade', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}
