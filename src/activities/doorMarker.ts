import * as THREE from 'three';
import { MAP } from '../ui/mapSymbols';
import type { DrawnDoor } from '../world/doorFronts';

/** Vzdálenosti v metrech: do `full` je značka celá, k `far` se ztrácí; u dveří s nabídkou „E“ (`near`) mizí. */
export interface MarkerKind { readonly far: number; readonly full: number; readonly near: number; readonly ticket: boolean }
/** Vchod do domu: ikona dveří. */
export const DOOR: MarkerKind = { far: 25, full: 15, near: 2.2, ticket: false };
/** Vchod atrakce: vstupenka a modrý proužek, vidět z větší dálky; nabídka platí do 2,4 m. */
export const VISIT: MarkerKind = { far: 35, full: 15, near: 2.4, ticket: true };
/** Strana značky v bodech CSS: od 7 m dál na počítači a na telefonu, zblízka (3 m) na obojím. */
export const MARKER_PX = 24, MARKER_TOUCH_PX = 28, MARKER_NEAR_PX = 34;
/** Výška středu nad prahem (m): horní část dveří, pod vývěsním štítem a stropem podloubí. */
export const MARKER_HEIGHT = 2.6;
/** Jas v noci. Nejsvětlejší místo značky musí zůstat pod prahem záře úrovně Ultra (v noci 0,55). */
export const MARKER_NIGHT = 0.55;
/** Nejvíc značek najednou, dveře a atrakce dohromady. */
export const MARKER_LIMIT = 3;
/** Od středu dveří k jejich okraji a před stěnou (m). */
const DOOR_EDGE = 0.7, WALL_GAP = 0.2;
/** Délka prolnutí (s) a prodleva mezi kontrolami výhledu (s). */
const BLEND = 0.2, LOOK_EVERY = 0.15;

const ramp = (from: number, to: number, v: number) => { const t = Math.max(0, Math.min(1, (v - from) / (to - from))); return t * t * (3 - 2 * t); };

/** Viditelnost značky 0–1 podle vodorovné vzdálenosti hráče od dveří. */
export function markerFade(dist: number, kind: MarkerKind = DOOR): number {
  return ramp(kind.far, kind.full, dist) * ramp(kind.near, kind.near + 0.6, dist);
}

/** Strana značky v bodech CSS podle vzdálenosti hráče. */
export function markerPixels(dist: number, touch: boolean): number {
  const far = touch ? MARKER_TOUCH_PX : MARKER_PX;
  return MARKER_NEAR_PX + (far - MARKER_NEAR_PX) * ramp(3, 7, dist);
}

interface Spot { x: number; y: number; z: number }
interface Candidate extends Spot { key: string; dist: number; kind: MarkerKind; door: DrawnDoor | null }
interface Slot { key: string; alpha: number; spot: number; look: number; at: Spot; owner: DoorMarkers }

/** Kam značku dát: střed dveří, jejich okraje a bod nabídky před domem. */
function spots(c: Candidate, eye: Spot): Spot[] {
  const { door, y } = c, length = Math.hypot(c.x - eye.x, c.z - eye.z) || 1;
  // bez nakreslených dveří je okraj do stran od směru pohledu
  const nx = door?.nx ?? (eye.x - c.x) / length, nz = door?.nz ?? (eye.z - c.z) / length;
  const x = door ? door.x + nx * WALL_GAP : c.x, z = door ? door.z + nz * WALL_GAP : c.z;
  const edges = [-DOOR_EDGE, DOOR_EDGE].map(u => ({ x: x - nz * u, y, z: z + nx * u }))
    .sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z));
  // před domem jen tak daleko, aby bylo jasné, ke kterým dveřím značka patří
  const front = door && Math.hypot(c.x - door.x, c.z - door.z) <= DOOR_EDGE + 1 ? [{ x: c.x, y, z: c.z }] : [];
  return [{ x, y, z }, ...edges, ...front];
}

/** Paprsek k překážce mezi dvěma body, null = volno (`Collision.rayDistance3d`). */
export type Sight = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => number | null;

/** Vybere nejbližší značky ze všech dávek, najde jim viditelné místo a předá je ke kreslení. */
export class MarkerChoice {
  private readonly slots: Slot[] = [];
  constructor(private readonly batches: readonly DoorMarkers[], private readonly sight: Sight) {}

  /** `perPixel` = kolik metrů zabere bod CSS ve vzdálenosti 1 m od kamery */
  update(eye: Spot, dt: number, touch: boolean, perPixel: number): void {
    const all = this.batches.flatMap(owner => owner.wanted.map(c => ({ c, owner }))).filter(({ c }) => markerFade(c.dist, c.kind) > 0)
      .sort((a, b) => a.c.dist - b.c.dist);
    const nearest = new Set(all.slice(0, MARKER_LIMIT).map(({ c }) => c.key));
    for (let i = this.slots.length - 1; i >= 0; i--) {
      const slot = this.slots[i];
      if (!all.some(({ c }) => c.key === slot.key) || !nearest.has(slot.key) && (slot.alpha -= dt / BLEND) <= 0) this.slots.splice(i, 1);
    }
    for (const { c, owner } of all) {
      if (this.slots.length >= MARKER_LIMIT) break;
      if (nearest.has(c.key) && !this.slots.some(s => s.key === c.key)) this.slots.push({ key: c.key, alpha: 0, spot: -1, look: 0, at: c, owner });
    }
    for (const batch of this.batches) batch.begin();
    for (const slot of this.slots) {
      const { c } = all.find(q => q.c.key === slot.key)!, options = spots(c, eye);
      if (slot.spot < 0 || (slot.look -= dt) <= 0) {
        slot.look = LOOK_EVERY;
        const free = (x: number, y: number, z: number) => {
          const d = this.sight(eye.x, eye.y, eye.z, x, y, z);
          return d === null || d > Math.hypot(x - eye.x, y - eye.y, z - eye.z) - 0.05;
        };
        // vidět musí být střed i oba boky, jinak roh pilíře značku ukrojí; když celá vidět není odnikud, stačí střed
        const seen = (s: Spot) => {
          if (!free(s.x, s.y, s.z)) return 0;
          const flat = Math.hypot(s.x - eye.x, s.z - eye.z) || 1, half = markerPixels(c.dist, touch) / 2 * perPixel * Math.hypot(flat, s.y - eye.y);
          const ux = -(s.z - eye.z) / flat * half, uz = (s.x - eye.x) / flat * half;
          return free(s.x + ux, s.y, s.z + uz) && free(s.x - ux, s.y, s.z - uz) ? 2 : 1;
        };
        let spot = 0;
        for (let i = 0, best = 0; i < options.length && best < 2; i++) {
          const view = seen(options[i]);
          if (view > best) { best = view; spot = i; }
        }
        if (slot.spot < 0) slot.at = options[spot];
        slot.spot = spot;
      }
      const to = options[Math.min(slot.spot, options.length - 1)], blend = 1 - Math.exp(-dt / BLEND * 2);
      slot.at = { x: slot.at.x + (to.x - slot.at.x) * blend, y: to.y, z: slot.at.z + (to.z - slot.at.z) * blend };
      if (nearest.has(slot.key)) slot.alpha = Math.min(1, slot.alpha + dt / BLEND);
      slot.owner.draw(slot.at, markerFade(c.dist, c.kind) * slot.alpha, markerPixels(c.dist, touch));
    }
  }
}

/** Ploché ikony vchodů natočené ke kameře, jeden draw call. Barvy jako theme.css: inkoust a papír, modrá jako na mapě. */
export class DoorMarkers {
  readonly mesh: THREE.InstancedMesh;
  /** vchody v dosahu z posledního kroku hry; kreslí se z nich nejvýš MARKER_LIMIT */
  readonly wanted: Candidate[] = [];
  private readonly fade: THREE.InstancedBufferAttribute;
  private readonly pixels: THREE.InstancedBufferAttribute;
  private readonly uniforms = {
    uHeight: { value: 720 }, uLight: { value: 1 },
    uInk: { value: new THREE.Color('#14181e') }, uPaper: { value: new THREE.Color('#f7f4ee') },
    uBlue: { value: new THREE.Color(MAP.taken) },
  };
  private readonly matrix = new THREE.Matrix4();

  constructor(private readonly kind: MarkerKind = DOOR, capacity = MARKER_LIMIT) {
    const geometry = new THREE.PlaneGeometry(1, 1);
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.pixels = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    geometry.setAttribute('aFade', this.fade);
    geometry.setAttribute('aPixels', this.pixels);
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, defines: kind.ticket ? { TICKET: '' } : {}, transparent: true, depthWrite: false,
      vertexShader: `
        attribute float aFade, aPixels;
        uniform float uHeight;
        varying vec2 vAt;
        varying float vFade, vPixel;
        void main() {
          vAt = position.xy * 2.0;
          vFade = aFade;
          vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vPixel = 2.0 / aPixels;
          centre.xy += position.xy * aPixels / uHeight * 2.0 * -centre.z / projectionMatrix[1][1];
          gl_Position = projectionMatrix * centre;
        }`,
      fragmentShader: `
        uniform vec3 uInk, uPaper, uBlue;
        uniform float uLight;
        varying vec2 vAt;
        varying float vFade, vPixel;
        float box(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
        float cover(float d) { return 1.0 - smoothstep(-0.7, 0.7, d / max(fwidth(d), 1e-4)); }
        void main() {
          float edge = box(vAt, vec2(0.97), 0.34), plate = cover(edge);
          // světlý obrys 1,5 bodu CSS
          float outline = cover(abs(edge + 0.75 * vPixel) - 0.75 * vPixel);
          vec3 face = uInk;
          #ifdef TICKET
            // vstupenka s výřezy po stranách a útržkem, pod ní modrý proužek
            vec2 p = vAt - vec2(0.0, 0.14);
            float ticket = max(box(p, vec2(0.68, 0.42), 0.1), 0.17 - length(vec2(abs(p.x) - 0.68, p.y)));
            float glyph = cover(ticket) * (1.0 - cover(box(vec2(p.x - 0.2, abs(p.y) - 0.15), vec2(0.06, 0.085), 0.02)));
            float stripe = cover(box(vAt - vec2(0.0, -0.56), vec2(0.62, 0.11), 0.09));
            face = mix(face, uBlue, stripe);
          #else
            // zárubeň a pootevřené křídlo s klikou
            float frame = cover(abs(box(vAt - vec2(0.05, 0.03), vec2(0.4, 0.56), 0.04)) - 0.085);
            float open = vAt.x + 0.42;
            float leaf = cover(max(max(-open, open - 0.52), max(vAt.y - 0.66 + open * 0.3, -0.62 - open * 0.3 - vAt.y)));
            float knob = cover(length(vAt - vec2(-0.05, 0.0)) - 0.09);
            float glyph = max(frame, leaf) * (1.0 - knob), stripe = 0.0;
          #endif
          glyph = max(glyph, outline);
          float alpha = plate * mix(0.85, 1.0, max(glyph, stripe)) * vFade;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(mix(face, uPaper, glyph) * uLight, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.name = kind.ticket ? 'visit-markers' : 'door-markers';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  /** Zahodí vchody z minulého kroku. */
  clear(): void { this.wanted.length = 0; }

  /** Přidá vchod v dosahu; `dist` je vodorovná vzdálenost hráče, `door` nakreslené dveře. */
  add(x: number, thresholdY: number, z: number, dist: number, door: DrawnDoor | null = null): void {
    if (dist < this.kind.far) this.wanted.push({ key: `${this.mesh.name}:${x}:${z}`, x, y: thresholdY + MARKER_HEIGHT, z, dist, kind: this.kind, door });
  }

  begin(): void { this.mesh.count = 0; }

  draw(at: Spot, fade: number, pixels: number): void {
    const i = this.mesh.count;
    if (i >= this.fade.count) return;
    this.mesh.setMatrixAt(i, this.matrix.makeTranslation(at.x, at.y, at.z));
    this.fade.setX(i, fade);
    this.pixels.setX(i, pixels);
    this.mesh.count = i + 1;
    this.mesh.instanceMatrix.needsUpdate = this.fade.needsUpdate = this.pixels.needsUpdate = true;
  }

  /** Před kreslením: ve fotorežimu a se skrytým rozhraním nic, v noci tlumeně. */
  view(hidden: boolean, night: number, cssHeight: number): void {
    this.mesh.visible = !hidden && this.mesh.count > 0;
    this.uniforms.uLight.value = 1 + (MARKER_NIGHT - 1) * Math.max(0, Math.min(1, night));
    this.uniforms.uHeight.value = Math.max(1, cssHeight);
  }
}
