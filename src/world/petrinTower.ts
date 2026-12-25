// Petřínská rozhledna: osmiboká ocelová příhradová konstrukce inspirovaná Eiffelovou věží (1891).
// Rozměry ověřeny podle Prague City Tourism (geodetické měření 2021: původní konstrukce 58,7 m, horní kabina 51 m),
// Prague Visitor Pass / Tyrkys (horní vyhlídková plošina 55 m, celková výška včetně antén 63,5 m),
// OSM (456174848, 27337091) a fotografií z Commons (Petrinska_rozhledna_bottom.jpg, Petřín_tower_05_2018.jpg,
// Petřín_Lookout_Tower_from_base.jpg, Petřínská_rozhledna,_pata.jpg, Petřín_tower_-_stairs.jpg):
// úhlopříčka základny 21,65 m (r = 10,825 m), cihelná podezdívka r = 11,85 m / 2,2 m,
// světlý pavilon r = 10,35 m s plechovou střechou až k nohám, dolní ochoz 20 m,
// horní kabina 51,0–54,85 m (výška 3,85 m), příhradová nástavba 54,85–60,2 m (~1,4× výšky kabiny), antény do 63,5 m.
import * as THREE from 'three';
import type { Collision } from './Collision';
import { mergeGeos } from './Bridges';
import { applyFloodlight } from './floodlight';
import { addDoor, paintDoor, withDoor } from './lodDither';

/** Skutečná poloha osy Petřínské rozhledny (společná pro model, kolizi, landmarkRules i výhled). */
export const PETRIN_LAT = 50.08351;
export const PETRIN_LON = 14.39509;

/** Natočení osmiúhelníku podle OSM 456174848 (jižní stěna mezi v1 a v2 míří přímo na přístupovou cestu 25920525). */
export const PETRIN_ANGLE = 0.459;
export const PETRIN_BASE_RADIUS = 10.825;
export const PETRIN_TOP_RADIUS = 2.45;
export const PETRIN_GALLERY_Y = 20.0;
export const PETRIN_GALLERY_RADIUS = 7.45;
export const PETRIN_CABIN_Y = 51.0;
export const PETRIN_CABIN_RADIUS = 4.35;
/** Poloměr oběhu kamery vyhlídky: ~12 cm před vnější hranou římsy/okapu kabiny (max 4,43 m), takže výhledu nic nepřekáží. */
export const PETRIN_VIEWPOINT_R = 4.55;
export const PETRIN_CABIN_ROOF_Y = 54.85;
export const PETRIN_CROWN_Y = 60.2;
export const PETRIN_TOTAL_HEIGHT = 63.5;
export const PETRIN_PLINTH_R = 11.85;
export const PETRIN_PLINTH_H = 2.2;
export const PETRIN_PAVILION_R = 10.35;
export const PETRIN_PAVILION_EAVE_Y = 5.45;
export const PETRIN_SHAFT_R = 1.4;
/** Index stěny (mezi vrcholem i a i+1) s hlavním vstupem z jižního chodníku 25920525 (normála ≈ 93,8° = jih). */
export const PETRIN_ENTRANCE_FACE = 1;

/** Vnější poloměr nosných nohou ve výšce `y` nad patou (prohnuté rozevírání jako u Eiffelovy věže). */
export function petrinLegRadius(y: number): number {
  const t = Math.min(1, Math.max(0, y / PETRIN_CABIN_Y));
  return PETRIN_TOP_RADIUS + (PETRIN_BASE_RADIUS - PETRIN_TOP_RADIUS) * Math.pow(1 - t, 1.88);
}

// Vyhrazené materiály jen pro Petřínskou rozhlednu; všechny pevné materiály jsou bez textury a průhlednosti,
// takže je LandmarkBatches sloučí do existujících dávek (0 draw callů navíc) a dědí sníh i noční světlo.
const petrinSteel = new THREE.MeshStandardMaterial({ color: '#8393a0', roughness: 0.62, metalness: 0.42 });
const petrinSteelTrim = new THREE.MeshStandardMaterial({ color: '#9caab5', roughness: 0.56, metalness: 0.42 });
const petrinDarkSteel = new THREE.MeshStandardMaterial({ color: '#3b434b', roughness: 0.68, metalness: 0.35 });
const petrinShaft = new THREE.MeshStandardMaterial({ color: '#7b8a96', roughness: 0.68, metalness: 0.28 });
// Světlejší modrošedé sklo s nižší kovovostí, aby ve střední kvalitě bez envMap nevycházelo černé
const petrinGlass = new THREE.MeshStandardMaterial({ color: '#4c6a82', roughness: 0.26, metalness: 0.24 });
const petrinWood = new THREE.MeshStandardMaterial({ color: '#7e583a', roughness: 0.86, metalness: 0 });
const petrinBrick = new THREE.MeshStandardMaterial({ color: '#8a5342', roughness: 0.9, metalness: 0 });
const petrinCream = new THREE.MeshStandardMaterial({ color: '#dad5c8', roughness: 0.86, metalness: 0 });
const petrinCreamTrim = new THREE.MeshStandardMaterial({ color: '#c4beb0', roughness: 0.88, metalness: 0 });
const petrinCabinWall = new THREE.MeshStandardMaterial({ color: '#b4c2bf', roughness: 0.66, metalness: 0.24 });
const petrinStone = new THREE.MeshStandardMaterial({ color: '#929088', roughness: 0.9, metalness: 0 });

const petrinWinGlow = { value: 0 };
/** Nastaví noční rozsvícení oken pavilonu, podezdívky a vchodu (svítí jen v otevírací době). */
export function setPetrinNightState(open: boolean, night: number): void {
  petrinWinGlow.value = open ? Math.max(0, Math.min(1, night)) : 0;
}
/** Aktuální intenzita nočního svícení oken pavilonu (pro ověření v unit testech). */
export function getPetrinWinGlow(): number { return petrinWinGlow.value; }

/** Odsazení UV dovnitř podbuňky atlasu (zabrání průsaku sousedního motivu při filtrování). */
type UvBox = readonly [u0: number, v0: number, u1: number, v1: number];
const S = 256;
const pad = 1.5 / S;
const UV_LATTICE: UvBox = [pad, 0.5 + pad, 0.5 - pad, 1 - pad];
const UV_ARCH: UvBox = [0.5 + pad, 0.5 + pad, 1 - pad, 1 - pad];
const UV_TERRACE: UvBox = [pad, pad, 0.5 - pad, 0.5 - pad];
const UV_PAV_WIN: UvBox = [0.5 + pad, 0.25 + pad, 0.75 - pad, 0.5 - pad];
const UV_BASE_WIN: UvBox = [0.75 + pad, 0.25 + pad, 1 - pad, 0.5 - pad];
const UV_DOOR: UvBox = [0.5 + pad, pad, 0.75 - pad, 0.25 - pad];
const UV_BRICK: UvBox = [0.75 + pad, pad, 1 - pad, 0.25 - pad];

let atlasMatCache: THREE.MeshStandardMaterial | null = null;
/**
 * Jediný sdílený atlas (256 × 256 RGBA DataTexture, bez DOM/Canvas) pro všechny prolamované i detailní plochy:
 * - TL: kosočtvercová mříž zábradlí dolního ochozu a schodišť (jen ~25 % plná plocha, zdálky přechází v průhlednou)
 * - TR: litinové šedomodré oblouky pod okapem pavilonu s otevřenými kruhy v rozích
 * - BL: černé kované zábradlí na terase podezdívky (svislé pruty a kruhové ornamenty)
 * - BR (4 × 64 px): okna pavilonu 1 : 2, oblouková suterénní okna s mřížkou, prosklený vchod s obloukem, cihly se spárou
 * Celkem přesně +1 draw call v LOD0/LOD1, 0 navíc v LOD2.
 */
function atlasMaterial(): THREE.MeshStandardMaterial {
  if (atlasMatCache) return atlasMatCache;
  const data = new Uint8Array(S * S * 4);
  const put = (x: number, y: number, r: number, g: number, b: number, a = 255) => {
    if (x < 0 || x >= S || y < 0 || y >= S) return;
    const i = (y * S + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
  };

  // --- TL (0..127, 128..255): řídká a ostrá světlá kosočtvercová mříž (~26 % krytí → v mipmapě nezlévá v šedou zeď) ---
  for (let ly = 0; ly < 128; ly++) {
    for (let lx = 0; lx < 128; lx++) {
      const u = lx / 127, v = ly / 127;
      // 1 kosočtvercové oko v každém pruhu + horní/spodní tenká obruba
      const d1 = (u + v) % 1;
      const d2 = (u - v + 2) % 1;
      const bar = Math.min(d1, 1 - d1) < 0.088 || Math.min(d2, 1 - d2) < 0.088;
      if (bar) {
        const shade = Math.min(d1, 1 - d1) < 0.04 || Math.min(d2, 1 - d2) < 0.04 ? 194 : 168;
        put(lx, 128 + ly, shade - 8, shade, shade + 10, 255);
      }
    }
  }

  // --- TR (128..255, 128..255): šedomodré litinové oblouky s kruhy v rozích pod okapem pavilonu ---
  for (let ly = 0; ly < 128; ly++) {
    for (let lx = 0; lx < 128; lx++) {
      const u = lx / 127, v = ly / 127; // v=0 dole, v=1 pod okapem
      const dx = (u - 0.5) * 2; // −1..+1
      const archY = 0.84 * Math.sqrt(Math.max(0, 1 - dx * dx));
      const frame = v > 0.90 || u < 0.055 || u > 0.945;
      const archRim = v >= archY - 0.055 && v <= archY + 0.055;
      // Otevřené kruhové ornamenty ve cviklech vlevo a vpravo
      const rBigL = Math.hypot((u - 0.165) / 0.115, (v - 0.67) / 0.19);
      const rBigR = Math.hypot((u - 0.835) / 0.115, (v - 0.67) / 0.19);
      const rSmL = Math.hypot((u - 0.085) / 0.065, (v - 0.36) / 0.12);
      const rSmR = Math.hypot((u - 0.915) / 0.065, (v - 0.36) / 0.12);
      const ring = (rBigL > 0.68 && rBigL < 1.0) || (rBigR > 0.68 && rBigR < 1.0)
        || (rSmL > 0.60 && rSmL < 1.0) || (rSmR > 0.60 && rSmR < 1.0);
      // Žebra spojující okap, oblouk a kruhy
      const web = v > archY + 0.04 && (Math.abs(u - 0.28) < 0.025 || Math.abs(u - 0.72) < 0.025);
      if (frame || archRim || ring || web) {
        const light = archRim || ring ? 1 : 0;
        put(128 + lx, 128 + ly, light ? 132 : 108, light ? 148 : 124, light ? 162 : 138, 255);
      }
    }
  }

  // --- BL (0..127, 0..127): černé kované zábradlí terasy (5 čtvercových polí na dlaždici 4,50 × 0,88 m → kulaté kruhy i shodná tloušťka sloupků) ---
  for (let ly = 0; ly < 128; ly++) {
    for (let lx = 0; lx < 128; lx++) {
      const u = lx / 127, v = ly / 127;
      const hRail = v > 0.90 || v < 0.09 || (v > 0.72 && v < 0.77);
      const bays = 5;
      const bx = (u * bays) % 1;
      const picket = bx < 0.048 || bx > 0.952;
      // Skutečný poměr pole 0,90 × 0,88 m → přesné kruhy v reálném měřítku na všech stranách osmiúhelníku
      const rr = Math.hypot((bx - 0.5) * 0.90, (v - 0.42) * 0.88);
      const scroll = rr > 0.145 && rr < 0.195;
      if (hRail || picket || scroll) {
        put(lx, ly, 36, 40, 46, 255);
      }
    }
  }

  // --- BR-TL (128..191, 64..127): vysoké úzké okno pavilonu 1 : 2 (bílá šambrána, rámy, příčle, modrošedé sklo) ---
  for (let ly = 0; ly < 64; ly++) {
    for (let lx = 0; lx < 64; lx++) {
      const u = lx / 63, v = ly / 63;
      const border = u < 0.11 || u > 0.89 || v < 0.08 || v > 0.92;
      const outerFrame = u < 0.18 || u > 0.82 || v < 0.13 || v > 0.87;
      const muntin = Math.abs(u - 0.5) < 0.032 || Math.abs(v - 0.36) < 0.025 || Math.abs(v - 0.62) < 0.025 || Math.abs(u - 0.34) < 0.018 || Math.abs(u - 0.66) < 0.018;
      if (border) put(128 + lx, 64 + ly, 224, 219, 206, 255);
      else if (outerFrame || muntin) put(128 + lx, 64 + ly, 238, 236, 229, 255);
      else {
        const sky = Math.round(v * 24);
        put(128 + lx, 64 + ly, 62 + sky, 92 + sky, 122 + sky, 255);
      }
    }
  }

  // Jemná cihlová vazba se slabou tenkou spárou (16 řad na 1,44 m = 9 cm řada, ~32 cm délka, bez mihotání zdálky)
  const brickAt = (u: number, v: number, rows: number, cols: number, vJoint = 0.09): [number, number, number] => {
    const ry = v * rows;
    const row = Math.floor(ry);
    const colRaw = u * cols + (row % 2) * 0.5;
    const col = Math.floor(colRaw);
    const mortar = (ry % 1) < 0.16 || (colRaw % 1) < vJoint;
    if (mortar) return [156, 122, 108];
    const h = ((row * 31 + col * 17) & 7) - 3;
    return [140 + h * 2, 84 + h, 66 + h];
  };

  // --- BR-TR (192..255, 64..127): obloukové suterénní okno (2,1 × 1,3 m) sladěné se stejným měřítkem cihel ---
  for (let ly = 0; ly < 64; ly++) {
    for (let lx = 0; lx < 64; lx++) {
      const u = lx / 63, v = ly / 63;
      const dx = (u - 0.5) * 2;
      const archTop = 0.72 + 0.16 * Math.sqrt(Math.max(0, 1 - dx * dx));
      const inGlass = u > 0.12 && u < 0.88 && v > 0.08 && v < archTop;
      const inArchBrick = !inGlass && u > 0.04 && u < 0.96 && v > 0.08 && v < archTop + 0.11;
      if (inGlass) {
        const grille = Math.abs((u - 0.12) / 0.76 * 4 - Math.round((u - 0.12) / 0.76 * 4)) < 0.075
          || Math.abs((v - 0.08) / 0.74 * 3 - Math.round((v - 0.08) / 0.74 * 3)) < 0.075;
        if (grille) put(192 + lx, 64 + ly, 36, 42, 48, 255);
        else put(192 + lx, 64 + ly, 56, 82, 108, 255);
      } else if (inArchBrick) {
        const ang = Math.atan2(v - 0.35, u - 0.5);
        if (Math.abs((ang * 18) % 1) < 0.1) put(192 + lx, 64 + ly, 156, 124, 110, 255);
        else put(192 + lx, 64 + ly, 146, 88, 68, 255);
      } else {
        const [r, g, b] = brickAt(u, v, 14, 6.5);
        put(192 + lx, 64 + ly, r, g, b, 255);
      }
    }
  }

  // --- BR-BL (128..191, 0..63): hlavní prosklené dvoukřídlé dveře (2,1 × 2,2 m) ve stejném měřítku cihel a soklu ---
  for (let ly = 0; ly < 64; ly++) {
    for (let lx = 0; lx < 64; lx++) {
      const u = lx / 63, v = ly / 63;
      const dx = (u - 0.5) * 2;
      const archTop = 0.74 + 0.18 * Math.sqrt(Math.max(0, 1 - dx * dx));
      const inOpening = u > 0.14 && u < 0.86 && v > 0.03 && v < archTop;
      const inBrickArch = !inOpening && u > 0.05 && u < 0.95 && v >= 0.32 && v < archTop + 0.09;
      if (inOpening) {
        const frame = u < 0.19 || u > 0.81 || v < 0.08 || Math.abs(u - 0.5) < 0.035 || Math.abs(v - 0.72) < 0.035;
        const bar = Math.abs((u - 0.19) / 0.62 * 4 - Math.round((u - 0.19) / 0.62 * 4)) < 0.075
          || Math.abs((v - 0.08) / 0.64 * 4 - Math.round((v - 0.08) / 0.64 * 4)) < 0.075;
        const kickPlate = v < 0.19;
        if (frame || kickPlate) put(128 + lx, ly, 48, 56, 62, 255);
        else if (bar) put(128 + lx, ly, 218, 216, 208, 255);
        else {
          const sky = Math.round(v * 28);
          put(128 + lx, ly, 66 + sky, 98 + sky, 128 + sky, 255);
        }
      } else if (v < 0.32) {
        // Šedý omítaný sokl plynule navazuje po obou stranách vchodu
        put(128 + lx, ly, 146, 144, 136, 255);
      } else if (inBrickArch) {
        const ang = Math.atan2(v - 0.4, u - 0.5);
        if (Math.abs((ang * 18) % 1) < 0.1) put(128 + lx, ly, 156, 124, 110, 255);
        else put(128 + lx, ly, 146, 88, 68, 255);
      } else {
        const [r, g, b] = brickAt(u, v - 0.32, 24, 6.5);
        put(128 + lx, ly, r, g, b, 255);
      }
    }
  }

  // --- BR-BR (192..255, 0..63): klidná červená cihlová zeď podezdívky (16 řad × 14 cihel na dlaždici 4,54 × 1,44 m) ---
  for (let ly = 0; ly < 64; ly++) {
    for (let lx = 0; lx < 64; lx++) {
      const u = lx / 63, v = ly / 63;
      const [r, g, b] = brickAt(u, v, 16, 14, 0.16);
      put(192 + lx, ly, r, g, b, 255);
    }
  }

  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: tex,
    alphaTest: 0.38,
    transparent: false,
    roughness: 0.62,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  applyFloodlight(mat, 'landmarks', 1);
  withDoor(mat);

  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => `${prevKey}|petrin-win-glow`;
  mat.onBeforeCompile = (sh, r) => {
    prevCompile.call(mat, sh, r);
    sh.uniforms.uPetrinWinGlow = petrinWinGlow;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPetrinUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvPetrinUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPetrinUv;\nuniform float uPetrinWinGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uPetrinWinGlow > 0.001 && vPetrinUv.x > 0.5 && vPetrinUv.y < 0.5 && !(vPetrinUv.x > 0.75 && vPetrinUv.y < 0.25)) {
          float pGlass = smoothstep(0.02, 0.08, diffuseColor.b - diffuseColor.r);
          totalEmissiveRadiance += vec3(1.0, 0.76, 0.40) * (pGlass * uPetrinWinGlow * 1.15);
        }`,
      );
  };
  atlasMatCache = mat;
  return mat;
}

const UP = new THREE.Vector3(0, 1, 0);
const angle = (i: number) => PETRIN_ANGLE + (i / 8) * Math.PI * 2;
const pt = (a: number, r: number, y: number) => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);

/** Čtyřboký trám (12 trojúhelníků) pro hlavní nohy a konzoly. */
function boxBeam(a: THREE.Vector3, b: THREE.Vector3, w: number, d = w): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const geo = new THREE.BoxGeometry(w, len, d);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const dir = b.clone().sub(a).normalize();
  geo.applyMatrix4(new THREE.Matrix4().compose(mid, new THREE.Quaternion().setFromUnitVectors(UP, dir), new THREE.Vector3(1, 1, 1)));
  return geo;
}

/** Trojboký prut (6 trojúhelníků, bez čel) pro příhradovinu a vzdálenější LOD. */
function triBeam(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const geo = new THREE.CylinderGeometry(r, r, len, 3, 1, true);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const dir = b.clone().sub(a).normalize();
  geo.applyMatrix4(new THREE.Matrix4().compose(mid, new THREE.Quaternion().setFromUnitVectors(UP, dir), new THREE.Vector3(1, 1, 1)));
  return geo;
}

/** Přidá osmiboký (nebo n-boký) válec/kužel zarovnaný s `PETRIN_ANGLE` na výšku `y`. */
function oct(rTop: number, rBot: number, h: number, y: number, openEnded = false, segs = 8, flat = false): THREE.BufferGeometry {
  const base = new THREE.CylinderGeometry(rTop, rBot, h, segs, 1, openEnded);
  base.rotateY(Math.PI / 2 - PETRIN_ANGLE);
  base.translate(0, y, 0);
  if (!flat) return base;
  const nf = base.toNonIndexed();
  nf.computeVertexNormals();
  return nf;
}

/** Svislý obdélníkový panel s UV namapovaným přímo do vybrané buňky atlasu (2 trojúhelníky). */
function atlasQuad(p0: THREE.Vector3, p1: THREE.Vector3, q1: THREE.Vector3, q0: THREE.Vector3, box: UvBox): THREE.BufferGeometry {
  const [u0, v0, u1, v1] = box;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, q1.x, q1.y, q1.z,
    p0.x, p0.y, p0.z, q1.x, q1.y, q1.z, q0.x, q0.y, q0.z,
  ]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([
    u0, v0, u1, v0, u1, v1,
    u0, v0, u1, v1, u0, v1,
  ]), 2));
  g.computeVertexNormals();
  return g;
}

/** Rozdělí svislý panel vodorovně na `n` dlaždic (každá má vlastní čistý výřez atlasu bez přetečení). */
function tiledAtlasQuad(p0: THREE.Vector3, p1: THREE.Vector3, q1: THREE.Vector3, q0: THREE.Vector3, n: number, box: UvBox, out: THREE.BufferGeometry[]): void {
  for (let k = 0; k < n; k++) {
    const t0 = k / n, t1 = (k + 1) / n;
    out.push(atlasQuad(
      p0.clone().lerp(p1, t0),
      p0.clone().lerp(p1, t1),
      q0.clone().lerp(q1, t1),
      q0.clone().lerp(q1, t0),
      box,
    ));
  }
}

/** Sloučí geometrie atlasu se zachováním `position`, `normal` i `uv` (`mergeGeos` v Bridges.ts atribut `uv` zahazuje). */
function mergeAtlasGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let vCount = 0;
  for (const g of geos) vCount += g.attributes.position.count;
  const pos = new Float32Array(vCount * 3);
  const nor = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  let vo = 0;
  for (const g of geos) {
    const gp = g.attributes.position;
    const gn = g.attributes.normal;
    const gu = g.attributes.uv;
    for (let i = 0; i < gp.count; i++) {
      const i3 = (vo + i) * 3;
      const i2 = (vo + i) * 2;
      pos[i3] = gp.getX(i); pos[i3 + 1] = gp.getY(i); pos[i3 + 2] = gp.getZ(i);
      nor[i3] = gn.getX(i); nor[i3 + 1] = gn.getY(i); nor[i3 + 2] = gn.getZ(i);
      uv[i2] = gu.getX(i); uv[i2 + 1] = gu.getY(i);
    }
    vo += gp.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  addDoor(out);
  return out;
}

/** Přepíná a prolíná atlasové sítě Petřínské rozhledny (`LOD0` / `LOD1`) podle stavu `LandmarkEntry` (v `LOD2` jsou obě skryté = 0 dc navíc). */
export function syncPetrinAtlas(
  entry: { level: number; steps?: number; hidden?: boolean; culled?: boolean },
  atlas0: THREE.Mesh | null,
  atlas1: THREE.Mesh | null,
): void {
  const on = !entry.hidden && !entry.culled;
  const n = entry.steps ?? 0;
  const show0 = on && entry.level === 0;
  const show1 = on && (entry.level === 1 || (entry.level === 0 && n > 0));
  if (atlas0) {
    atlas0.visible = show0;
    atlas0.castShadow = on && entry.level === 0;
    if (show0) paintDoor(atlas0.geometry, 0, atlas0.geometry.attributes.position.count, entry.level === 0 ? n : 0);
  }
  if (atlas1) {
    atlas1.visible = show1;
    atlas1.castShadow = on && entry.level === 1;
    if (show1) paintDoor(atlas1.geometry, 0, atlas1.geometry.attributes.position.count, entry.level === 1 ? n : -n);
  }
}

/** Přidá do skupiny `g` sloučenou geometrii podle materiálu (každý pevný materiál = 1 mesh před dávkováním). */
function addBucket(g: THREE.Group, buckets: Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>): void {
  for (const [mat, geos] of buckets) {
    if (!geos.length) continue;
    const mesh = new THREE.Mesh(mergeGeos(geos), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  }
}

/**
 * Petřínská rozhledna ve třech úrovních detailu (`lod` 0, 1, 2):
 * - 0: plná prohnutá osmiboká příhradovina s tenčí druhou vrstvou v dolních polích, hranatá osmiboká šachta
 *      s dvojitým točitým schodištěm a řídkou ostrou kosočtvercovou mříží, dolní ochoz s prosklenou kabinou,
 *      reflektory a mřížovým zábradlím, světlá horní kabina s úzkou střechou, vyšší příhradová nástavba
 *      (54,85–60,2 m) s anténami do 63,5 m, cihelná podezdívka se spárami a obloukovými okny, 2m prosklený vchod,
 *      světlý pavilon s okny 1 : 2 a litinovými oblouky s kruhy pod okapem.
 * - 1: zjednodušená prohnutá konstrukce, hlavní objemy i atlasové mříže/oblouky do 2 000 trojúhelníků.
 * - 2: čitelná silueta z Karlova mostu a Letné do 300 trojúhelníků, 0 draw callů navíc.
 */
export function petrinTower(lod = 0): THREE.Group {
  const g = new THREE.Group();
  const buckets = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
  const atlasGeos: THREE.BufferGeometry[] = [];
  const push = (mat: THREE.MeshStandardMaterial, geo: THREE.BufferGeometry) => {
    let list = buckets.get(mat);
    if (!list) buckets.set(mat, (list = []));
    list.push(geo);
  };

  const legs = 8;

  if (lod === 2) {
    const ys = [0, PETRIN_GALLERY_Y, PETRIN_CABIN_Y];
    for (let i = 0; i < legs; i++) {
      const a = angle(i);
      for (let s = 0; s < ys.length - 1; s++) {
        push(petrinSteel, triBeam(pt(a, petrinLegRadius(ys[s]), ys[s]), pt(a, petrinLegRadius(ys[s + 1]), ys[s + 1]), 0.28));
      }
    }
    for (const y of [11, 35.5]) {
      push(petrinSteel, oct(petrinLegRadius(y), petrinLegRadius(y), 0.55, y, true));
    }
    push(petrinDarkSteel, oct(PETRIN_GALLERY_RADIUS, PETRIN_GALLERY_RADIUS, 1.45, PETRIN_GALLERY_Y + 0.35, false));
    push(petrinCabinWall, oct(PETRIN_CABIN_RADIUS, PETRIN_CABIN_RADIUS * 0.72, 2.0, 51.45, true));
    push(petrinGlass, oct(PETRIN_CABIN_RADIUS - 0.05, PETRIN_CABIN_RADIUS - 0.05, 1.35, 53.15, true));
    push(petrinSteelTrim, oct(1.65, PETRIN_CABIN_RADIUS + 0.08, 1.05, 54.35, true));
    push(petrinSteel, oct(0.18, 1.55, PETRIN_TOTAL_HEIGHT - PETRIN_CABIN_ROOF_Y, (PETRIN_CABIN_ROOF_Y + PETRIN_TOTAL_HEIGHT) / 2, true, 6));
    push(petrinShaft, oct(PETRIN_SHAFT_R, PETRIN_SHAFT_R, PETRIN_CABIN_Y, PETRIN_CABIN_Y / 2, true));
    push(petrinBrick, oct(PETRIN_PLINTH_R, PETRIN_PLINTH_R, PETRIN_PLINTH_H + 0.5, (PETRIN_PLINTH_H - 0.5) / 2, true));
    push(petrinCream, oct(PETRIN_PAVILION_R, PETRIN_PAVILION_R, PETRIN_PAVILION_EAVE_Y - PETRIN_PLINTH_H, (PETRIN_PLINTH_H + PETRIN_PAVILION_EAVE_Y) / 2, true));
    push(petrinSteelTrim, oct(2.15, PETRIN_PAVILION_R + 0.85, 2.95, PETRIN_PAVILION_EAVE_Y + 1.48, true));
    addBucket(g, buckets);
    return g;
  }

  // --- LOD 0 a LOD 1 ---
  const levels = lod === 0
    ? [0, 4.9, 9.8, 14.7, 19.6, 24.8, 30.0, 35.2, 40.4, 45.6, PETRIN_CABIN_Y]
    : [0, 10.0, 19.6, 35.0, PETRIN_CABIN_Y];

  // Nosná osmiboká konstrukce
  for (let i = 0; i < legs; i++) {
    const a = angle(i), a2 = angle(i + 1);
    for (let s = 0; s < levels.length - 1; s++) {
      const y0 = levels[s], y1 = levels[s + 1];
      const r0 = petrinLegRadius(y0), r1 = petrinLegRadius(y1);
      const legW = y0 < PETRIN_GALLERY_Y ? 0.36 : 0.28;
      if (lod === 0) push(petrinSteel, boxBeam(pt(a, r0, y0), pt(a, r1, y1), legW));
      else push(petrinSteel, triBeam(pt(a, r0, y0), pt(a, r1, y1), legW * 0.62));

      if (s > 0) {
        const ringR = y0 < PETRIN_GALLERY_Y ? 0.14 : 0.11;
        push(petrinSteel, triBeam(pt(a, r0, y0), pt(a2, r0, y0), ringR));
      }
      const diagR = y0 < PETRIN_GALLERY_Y ? 0.095 : 0.075;
      push(petrinSteel, triBeam(pt(a, r0, y0), pt(a2, r1, y1), diagR));
      if (lod === 0 || s < 2) {
        push(petrinSteel, triBeam(pt(a2, r0, y0), pt(a, r1, y1), diagR));
      }
      if (lod === 0 && s < 4) {
        const p00 = pt(a, r0, y0), p10 = pt(a2, r0, y0);
        const p01 = pt(a, r1, y1), p11 = pt(a2, r1, y1);
        const m0 = p00.clone().add(p10).multiplyScalar(0.5);
        const m1 = p01.clone().add(p11).multiplyScalar(0.5);
        push(petrinSteelTrim, triBeam(m0, m1, 0.075));
        if (s > 0) {
          const ml = p00.clone().add(p01).multiplyScalar(0.5);
          const mr = p10.clone().add(p11).multiplyScalar(0.5);
          push(petrinSteelTrim, triBeam(ml, mr, 0.052));
          if (s < 3) {
            push(petrinSteelTrim, triBeam(m0, ml, 0.044));
            push(petrinSteelTrim, triBeam(m0, mr, 0.044));
            push(petrinSteelTrim, triBeam(m1, ml, 0.044));
            push(petrinSteelTrim, triBeam(m1, mr, 0.044));
          }
        }
      }
    }
    const topR = petrinLegRadius(PETRIN_CABIN_Y);
    push(petrinSteel, triBeam(pt(a, topR, PETRIN_CABIN_Y), pt(a2, topR, PETRIN_CABIN_Y), 0.12));
  }

  // Kamenné patky pod osmi nohami (zapuštěné −2,5 m do svahu Petřína)
  for (let i = 0; i < legs; i++) {
    const a = angle(i);
    const foot = new THREE.BoxGeometry(1.3, 3.0, 1.3);
    foot.rotateY(-a);
    foot.translate(Math.cos(a) * PETRIN_BASE_RADIUS, -0.9, Math.sin(a) * PETRIN_BASE_RADIUS);
    push(petrinStone, foot);
  }

  // === Podezdívka: šedý omítaný sokl (třetina výšky, y = 0–0,74 m), cihelná stěna se spárami (0,74–2,18 m), kamenná římsa ===
  push(petrinStone, oct(PETRIN_PLINTH_R + 0.1, PETRIN_PLINTH_R + 0.1, 3.24, -0.88));
  push(petrinBrick, oct(PETRIN_PLINTH_R - 0.04, PETRIN_PLINTH_R - 0.04, 1.44, 1.46));
  push(petrinStone, oct(PETRIN_PLINTH_R + 0.16, PETRIN_PLINTH_R + 0.16, 0.18, 2.26));

  // === Světlý osmiboký pavilon s vodorovnými spárami a střechou sahající až k nohám ===
  const pavH = PETRIN_PAVILION_EAVE_Y - PETRIN_PLINTH_H;
  push(petrinCream, oct(PETRIN_PAVILION_R, PETRIN_PAVILION_R, pavH, PETRIN_PLINTH_H + pavH / 2, lod === 1));
  push(petrinDarkSteel, oct(PETRIN_PAVILION_R + 0.85, PETRIN_PAVILION_R + 0.85, 0.18, PETRIN_PAVILION_EAVE_Y + 0.05));
  push(petrinSteelTrim, oct(2.15, PETRIN_PAVILION_R + 0.85, 2.95, PETRIN_PAVILION_EAVE_Y + 1.52, true, 8, true));

  const plinthApothem = PETRIN_PLINTH_R * Math.cos(Math.PI / 8);
  const pavApothem = PETRIN_PAVILION_R * Math.cos(Math.PI / 8);

  if (lod === 0) {
    // Vodorovné rustikové spáry na světlé omítce pavilonu
    for (const ry of [2.85, 3.55, 4.25, 4.95]) {
      push(petrinCreamTrim, oct(PETRIN_PAVILION_R + 0.025, PETRIN_PAVILION_R + 0.025, 0.05, ry, true));
    }
  }

  for (let i = 0; i < legs; i++) {
    const a = angle(i), a2 = angle(i + 1);
    const midA = (a + a2) / 2;
    const tx = -Math.sin(midA), tz = Math.cos(midA);

    // Litinové oblouky s kruhy v rozích pod okapem pavilonu (sdílený atlas)
    const archR = PETRIN_PAVILION_R + 0.72;
    atlasGeos.push(atlasQuad(
      pt(a, archR, 3.25), pt(a2, archR, 3.25),
      pt(a2, archR, PETRIN_PAVILION_EAVE_Y), pt(a, archR, PETRIN_PAVILION_EAVE_Y),
      UV_ARCH,
    ));

    // Kované zábradlí terasy podezdívky (sdílený atlas)
    const tr = PETRIN_PLINTH_R - 0.08;
    tiledAtlasQuad(
      pt(a, tr, 2.34), pt(a2, tr, 2.34),
      pt(a2, tr, 3.22), pt(a, tr, 3.22),
      lod === 0 ? 2 : 1, UV_TERRACE, atlasGeos,
    );

    if (lod === 0) {
      // Žebra stojaté drážky na plechové střeše pavilonu
      push(petrinSteel, triBeam(pt(a, PETRIN_PAVILION_R + 0.78, PETRIN_PAVILION_EAVE_Y + 0.12), pt(a, 2.15, PETRIN_PAVILION_EAVE_Y + 3.0), 0.045));

      // Cihelná zeď podezdívky s maltovými spárami (sdílený atlas)
      const br = PETRIN_PLINTH_R + 0.015;
      tiledAtlasQuad(
        pt(a, br, 0.74), pt(a2, br, 0.74),
        pt(a2, br, 2.18), pt(a, br, 2.18),
        2, UV_BRICK, atlasGeos,
      );

      // Dvě vysoká úzká okna pavilonu (poměr ~1 : 2 = 1,15 × 2,25 m) s bílým rámem a šambránou
      for (const off of [-2.05, 2.05]) {
        const cx = Math.cos(midA) * (pavApothem + 0.06) + tx * off;
        const cz = Math.sin(midA) * (pavApothem + 0.06) + tz * off;
        const hw = 0.58;
        atlasGeos.push(atlasQuad(
          new THREE.Vector3(cx - tx * hw, 2.75, cz - tz * hw),
          new THREE.Vector3(cx + tx * hw, 2.75, cz + tz * hw),
          new THREE.Vector3(cx + tx * hw, 5.0, cz + tz * hw),
          new THREE.Vector3(cx - tx * hw, 5.0, cz - tz * hw),
          UV_PAV_WIN,
        ));
      }

      // Jižní prosklený vchod (široký 2,0 m s obloukem) nebo oblouková suterénní okna s mřížkou
      if (i === PETRIN_ENTRANCE_FACE) {
        const cx = Math.cos(midA) * (plinthApothem + 0.06);
        const cz = Math.sin(midA) * (plinthApothem + 0.06);
        const hw = 1.05;
        atlasGeos.push(atlasQuad(
          new THREE.Vector3(cx - tx * hw, 0.04, cz - tz * hw),
          new THREE.Vector3(cx + tx * hw, 0.04, cz + tz * hw),
          new THREE.Vector3(cx + tx * hw, 2.24, cz + tz * hw),
          new THREE.Vector3(cx - tx * hw, 2.24, cz - tz * hw),
          UV_DOOR,
        ));
        const step = new THREE.BoxGeometry(1.4, 0.2, 3.0);
        step.rotateY(-midA);
        step.translate(Math.cos(midA) * (plinthApothem + 0.72), 0.1, Math.sin(midA) * (plinthApothem + 0.72));
        push(petrinStone, step);
      } else {
        const cx = Math.cos(midA) * (plinthApothem + 0.06);
        const cz = Math.sin(midA) * (plinthApothem + 0.06);
        const hw = 1.05;
        atlasGeos.push(atlasQuad(
          new THREE.Vector3(cx - tx * hw, 0.78, cz - tz * hw),
          new THREE.Vector3(cx + tx * hw, 0.78, cz + tz * hw),
          new THREE.Vector3(cx + tx * hw, 2.08, cz + tz * hw),
          new THREE.Vector3(cx - tx * hw, 2.08, cz - tz * hw),
          UV_BASE_WIN,
        ));
      }
    }
  }

  // === Dolní ochoz (20 m): tmavý podhled, dřevěný strop uvnitř nohou, konzoly, reflektory a mřížové zábradlí ===
  const galInnerR = petrinLegRadius(PETRIN_GALLERY_Y);
  push(petrinDarkSteel, oct(PETRIN_GALLERY_RADIUS, PETRIN_GALLERY_RADIUS - 0.14, 0.44, PETRIN_GALLERY_Y - 0.18));
  push(petrinSteelTrim, oct(PETRIN_GALLERY_RADIUS + 0.08, PETRIN_GALLERY_RADIUS + 0.08, 0.16, PETRIN_GALLERY_Y + 0.02, lod === 1));
  push(petrinWood, oct(galInnerR - 0.05, galInnerR - 0.05, 0.12, PETRIN_GALLERY_Y - 0.36));

  const bSegs = lod === 0 ? 3 : 2;
  for (let i = 0; i < legs; i++) {
    const a = angle(i);
    for (let k = 0; k < bSegs; k++) {
      const t0 = k / bSegs, t1 = (k + 1) / bSegs;
      const y0 = 16.0 + t0 * 3.85, y1 = 16.0 + t1 * 3.85;
      const r0 = petrinLegRadius(16.0) + (PETRIN_GALLERY_RADIUS - 0.12 - petrinLegRadius(16.0)) * (t0 * t0);
      const r1 = petrinLegRadius(16.0) + (PETRIN_GALLERY_RADIUS - 0.12 - petrinLegRadius(16.0)) * (t1 * t1);
      if (lod === 0) push(petrinSteelTrim, boxBeam(pt(a, r0, y0), pt(a, r1, y1), 0.22, 0.28));
      else push(petrinSteelTrim, triBeam(pt(a, r0, y0), pt(a, r1, y1), 0.13));
    }
    // Noční reflektory na nárožích střechy vnitřní kabiny dolního ochozu (viditelné na fotografiích)
    if (lod === 0) {
      const lamp = new THREE.BoxGeometry(0.32, 0.26, 0.24);
      lamp.rotateZ(0.45);
      lamp.rotateY(-a);
      lamp.translate(Math.cos(a) * 5.05, PETRIN_GALLERY_Y + 2.38, Math.sin(a) * 5.05);
      push(petrinDarkSteel, lamp);
    }
  }

  // Zábradlí dolního ochozu (20,08–21,18 m, výška 1,10 m): řídká ostrá kosočtvercová mříž (sdílený atlas)
  const railR = PETRIN_GALLERY_RADIUS - 0.06;
  const railBot = PETRIN_GALLERY_Y + 0.08, railTop = PETRIN_GALLERY_Y + 1.18;
  for (let i = 0; i < legs; i++) {
    const a = angle(i), a2 = angle(i + 1);
    const p0 = pt(a, railR, railBot), p1 = pt(a2, railR, railBot);
    const q0 = pt(a, railR, railTop), q1 = pt(a2, railR, railTop);
    push(petrinSteelTrim, triBeam(q0, q1, 0.065));
    push(petrinSteelTrim, triBeam(p0, q0, 0.072));
    if (lod === 0) {
      push(petrinSteelTrim, triBeam(p0, p1, 0.05));
      push(petrinSteelTrim, triBeam(p0.clone().add(p1).multiplyScalar(0.5), q0.clone().add(q1).multiplyScalar(0.5), 0.045));
    }
    tiledAtlasQuad(p0, p1, q1, q0, lod === 0 ? 4 : 2, UV_LATTICE, atlasGeos);
  }

  // Prosklená osmiboká kabina uvnitř dolního ochozu (světlé rámy a příčle, modrošedá skla)
  push(petrinCream, oct(4.72, 4.72, 0.55, PETRIN_GALLERY_Y + 0.3));
  push(petrinGlass, oct(4.65, 4.65, 1.55, PETRIN_GALLERY_Y + 1.32));
  push(petrinSteelTrim, oct(4.82, 4.82, 0.16, PETRIN_GALLERY_Y + 2.15));
  push(petrinDarkSteel, oct(2.9, 4.92, 0.85, PETRIN_GALLERY_Y + 2.65));
  if (lod === 0) {
    for (let i = 0; i < legs; i++) {
      const a = angle(i), a2 = angle(i + 1);
      push(petrinCream, triBeam(pt(a, 4.72, PETRIN_GALLERY_Y + 0.55), pt(a, 4.72, PETRIN_GALLERY_Y + 2.12), 0.095));
      const m0 = pt(a, 4.68, PETRIN_GALLERY_Y + 0.55).add(pt(a2, 4.68, PETRIN_GALLERY_Y + 0.55)).multiplyScalar(0.5);
      const m1 = pt(a, 4.68, PETRIN_GALLERY_Y + 2.12).add(pt(a2, 4.68, PETRIN_GALLERY_Y + 2.12)).multiplyScalar(0.5);
      push(petrinCream, triBeam(m0, m1, 0.065));
      push(petrinCream, triBeam(pt(a, 4.69, PETRIN_GALLERY_Y + 1.85), pt(a2, 4.69, PETRIN_GALLERY_Y + 1.85), 0.05));
    }
  }

  // === Horní vyhlídková kabina (51–54,85 m): tmavý jen podhled, světlý šedozelený parapet, úzká světlá střecha ===
  const topLegR = petrinLegRadius(PETRIN_CABIN_Y);
  push(petrinDarkSteel, oct(PETRIN_CABIN_RADIUS - 0.04, topLegR + 0.14, 1.15, 50.52, lod === 1));
  for (let i = 0; i < legs; i++) {
    const a = angle(i);
    if (lod === 0) push(petrinSteelTrim, triBeam(pt(a, topLegR, 49.0), pt(a, PETRIN_CABIN_RADIUS - 0.06, 51.1), 0.1));
  }
  push(petrinCabinWall, oct(PETRIN_CABIN_RADIUS, PETRIN_CABIN_RADIUS, 1.45, 51.82));
  push(petrinSteelTrim, oct(PETRIN_CABIN_RADIUS + 0.07, PETRIN_CABIN_RADIUS + 0.07, 0.12, 52.56));
  push(petrinGlass, oct(PETRIN_CABIN_RADIUS - 0.06, PETRIN_CABIN_RADIUS - 0.06, 1.3, 53.23));
  if (lod === 0) {
    for (let i = 0; i < legs; i++) {
      const a = angle(i), a2 = angle(i + 1);
      for (const u of [0.33, 0.67]) {
        const b = pt(a, PETRIN_CABIN_RADIUS + 0.02, 51.12).lerp(pt(a2, PETRIN_CABIN_RADIUS + 0.02, 51.12), u);
        const t = pt(a, PETRIN_CABIN_RADIUS + 0.02, 52.52).lerp(pt(a2, PETRIN_CABIN_RADIUS + 0.02, 52.52), u);
        push(petrinSteelTrim, triBeam(b, t, 0.042));
      }
      push(petrinSteelTrim, triBeam(pt(a, PETRIN_CABIN_RADIUS, 52.56), pt(a, PETRIN_CABIN_RADIUS, 53.9), 0.075));
      const mBot = pt(a, PETRIN_CABIN_RADIUS - 0.02, 52.56).add(pt(a2, PETRIN_CABIN_RADIUS - 0.02, 52.56)).multiplyScalar(0.5);
      const mTop = pt(a, PETRIN_CABIN_RADIUS - 0.02, 53.9).add(pt(a2, PETRIN_CABIN_RADIUS - 0.02, 53.9)).multiplyScalar(0.5);
      push(petrinSteelTrim, triBeam(mBot, mTop, 0.045));
    }
  }
  push(petrinSteelTrim, oct(1.68, PETRIN_CABIN_RADIUS + 0.08, 0.98, 54.37, lod === 1));

  // === Vyšší otevřená příhradová nástavba (54,85–60,2 m ≈ 1,4× výšky kabiny) a antény do 63,5 m ===
  const crownLevels = lod === 0 ? [PETRIN_CABIN_ROOF_Y - 0.05, 57.5, PETRIN_CROWN_Y] : [PETRIN_CABIN_ROOF_Y - 0.05, PETRIN_CROWN_Y];
  const crownR = (y: number) => 1.64 - ((y - (PETRIN_CABIN_ROOF_Y - 0.05)) / (PETRIN_CROWN_Y - (PETRIN_CABIN_ROOF_Y - 0.05))) * 0.68;
  for (let i = 0; i < legs; i++) {
    const a = angle(i), a2 = angle(i + 1);
    for (let s = 0; s < crownLevels.length - 1; s++) {
      const y0 = crownLevels[s], y1 = crownLevels[s + 1];
      const r0 = crownR(y0), r1 = crownR(y1);
      push(petrinSteel, triBeam(pt(a, r0, y0), pt(a, r1, y1), 0.072));
      push(petrinSteelTrim, triBeam(pt(a, r1, y1), pt(a2, r1, y1), 0.056));
      push(petrinSteel, triBeam(pt(a, r0, y0), pt(a2, r1, y1), 0.044));
      if (lod === 0) push(petrinSteel, triBeam(pt(a2, r0, y0), pt(a, r1, y1), 0.044));
    }
  }
  push(petrinSteelTrim, oct(0.08, 0.2, PETRIN_TOTAL_HEIGHT - PETRIN_CABIN_ROOF_Y, (PETRIN_CABIN_ROOF_Y + PETRIN_TOTAL_HEIGHT) / 2, false, 6));
  const armTiers = lod === 0 ? [[60.7, 0.92], [61.9, 0.68], [62.9, 0.42]] as const : [[60.8, 0.85], [62.4, 0.5]] as const;
  for (const [y, r] of armTiers) {
    for (let i = 0; i < 4; i++) {
      const a = angle(i * 2);
      push(petrinSteel, triBeam(pt(a, 0.08, y), pt(a, r, y), 0.032));
    }
    if (lod === 0) {
      push(petrinSteelTrim, triBeam(pt(angle(0), r, y - 0.5), pt(angle(0), r, y + 0.5), 0.025));
      push(petrinSteelTrim, triBeam(pt(angle(4), r, y - 0.5), pt(angle(4), r, y + 0.5), 0.025));
    }
  }

  // === Hranatá osmiboká centrální šachta a dvojité točité schodiště s kosočtvercovou mříží ===
  push(petrinShaft, oct(PETRIN_SHAFT_R, PETRIN_SHAFT_R, PETRIN_CABIN_Y, PETRIN_CABIN_Y / 2, lod === 1, 8, true));
  if (lod === 0) {
    for (let y = 12; y < PETRIN_CABIN_Y; y += 10) {
      push(petrinSteelTrim, oct(PETRIN_SHAFT_R + 0.1, PETRIN_SHAFT_R + 0.1, 0.15, y, false, 8, true));
    }
  }
  const turns = 6;
  const segsPerTurn = lod === 0 ? 6 : 2;
  const total = turns * segsPerTurn;
  const stairR = PETRIN_SHAFT_R + 0.72;
  for (const phase of [0, Math.PI]) {
    for (let k = 0; k < total; k++) {
      const t0 = k / total, t1 = (k + 1) / total;
      const y0 = 7.5 + t0 * (PETRIN_CABIN_Y - 8.2);
      const y1 = 7.5 + t1 * (PETRIN_CABIN_Y - 8.2);
      const a0 = phase + t0 * turns * Math.PI * 2;
      const a1 = phase + t1 * turns * Math.PI * 2;
      const b0 = pt(a0, stairR, y0), b1 = pt(a1, stairR, y1);
      const tq0 = pt(a0, stairR, y0 + 1.05), tq1 = pt(a1, stairR, y1 + 1.05);
      if (lod === 0) {
        push(petrinDarkSteel, triBeam(b0, b1, 0.075));
        push(petrinSteelTrim, triBeam(tq0, tq1, 0.036));
      }
      atlasGeos.push(atlasQuad(b0, b1, tq1, tq0, UV_LATTICE));
    }
  }

  addBucket(g, buckets);
  if (atlasGeos.length) {
    const atlasMesh = new THREE.Mesh(mergeAtlasGeos(atlasGeos), atlasMaterial());
    atlasMesh.castShadow = true;
    atlasMesh.receiveShadow = true;
    atlasMesh.userData.petrinLattice = true;
    g.add(atlasMesh);
  }
  return g;
}

/**
 * Kolize Petřínské rozhledny: osmiboká cihelná podezdívka (r = 11,85 m), patky nohou a vnitřní šachta.
 */
export function petrinCollision(collision: Collision, x: number, z: number): { x: number; z: number } {
  const base = collision.groundAt(x, z).y;
  const square = (cx: number, cz: number, r: number, top: number) => {
    const c = [[-r, -r], [r, -r], [r, r], [-r, r]];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = c[i], [bx, bz] = c[(i + 1) % 4];
      collision.addSeg({ ax: cx + ax, az: cz + az, bx: cx + bx, bz: cz + bz, base: base - 3, top: base + top, id: -1 });
    }
  };
  const ring = new Float32Array(16);
  for (let i = 0; i < 8; i++) {
    const a0 = angle(i), a1 = angle(i + 1);
    const ax = x + Math.cos(a0) * PETRIN_PLINTH_R, az = z + Math.sin(a0) * PETRIN_PLINTH_R;
    const bx = x + Math.cos(a1) * PETRIN_PLINTH_R, bz = z + Math.sin(a1) * PETRIN_PLINTH_R;
    ring[i * 2] = ax;
    ring[i * 2 + 1] = az;
    collision.addSeg({ ax, az, bx, bz, base: base - 3, top: base + 5.6, id: -1 });
  }
  collision.addSolidFootprint('petrin-plinth', ring, base - 3, base + 5.6);
  for (let i = 0; i < 8; i++) {
    const a = angle(i);
    square(x + Math.cos(a) * PETRIN_BASE_RADIUS, z + Math.sin(a) * PETRIN_BASE_RADIUS, 0.68, 6);
  }
  square(x, z, PETRIN_SHAFT_R, PETRIN_CABIN_Y);
  return { x, z };
}
