// Dech v mrazu, sníh od bot a kol, kapky z mokré vozovky, cákance a rozvířené listí v Ultra: krátké obláčky a zrnka v jediné dávce. Dráhu počítá shader
// z polohy, rychlosti a času vzniku, do paměti karty se posílají jen nové kusy. Kdy a kde vznikají, řídí `world/stir.ts`.
import * as THREE from 'three';
import { blueHour, blueSky } from '../../render/ultraLight';
import { lampUniforms, lampVertexGlsl } from '../lampLight';
import { PUFF_FIELDS, type PuffRing } from '../stir';

const vertexShader = /* glsl */ `
attribute vec4 iFrom; // místo vzniku, čas vzniku
attribute vec4 iMove; // rychlost, doba trvání
attribute vec4 iForm; // velikost na začátku a na konci, druh, náhoda
uniform float uNow; uniform vec2 uWind; uniform vec3 uTint; uniform vec3 uLeaf; uniform float uDay;
varying vec2 vUv; varying vec4 vTone; varying float vKind; varying float vSoft; varying float vHigh; varying vec3 vLife; varying float vGrain; varying float vFlank;
${lampVertexGlsl()}
#include <fog_pars_vertex>
void main() {
  float t = uNow - iFrom.w, k = t / iMove.w, code = floor(iForm.w), rnd = iForm.w - code; // code = síla a světlo tříště (veilCode)
  vUv = position.xy; vKind = iForm.z; vLife = vec3(k, rnd, 0.0);
  if (k < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  bool breath = iForm.z < 0.5 || (iForm.z > 3.5 && iForm.z < 4.5), sheet = iForm.z > 5.5, drop = iForm.z > 1.5 && iForm.z < 2.5 || sheet, ring = iForm.z > 2.5 && iForm.z < 3.5, leaf = iForm.z > 4.5 && iForm.z < 5.5, mist = breath && iForm.z > 3.5;
  // dech brzdí o vzduch a stoupá, sníh a kapky padají
  float drag = breath ? 2.6 : leaf ? 2.2 : 1.1, s = (1.0 - exp(-drag * t)) / drag;
  vec3 p = iFrom.xyz + iMove.xyz * s;
  p.xz += uWind * (ring ? 0.0 : breath ? 0.55 : leaf ? 0.35 : 0.12) * t * min(1.0, t * 1.5);
  p.y += ring ? 0.0 : mist ? -1.6 * t * t : breath ? 0.07 * t * t : leaf ? -0.95 * t * t : -3.6 * t * t;
  // tříšť: směr pruhu za kolem a rychlost auta (streak); wake = díváme se podél něj, ne z boku
  float trail = mist ? floor(iForm.x) : 0.0, born = iForm.x - trail, turn = radians(mod(trail, 360.0)), pace = floor(trail / 360.0) / 7.0, wake = 0.0;
  if (mist) wake = pace * (1.0 - smoothstep(0.35, 0.85, abs(dot(normalize(p - cameraPosition), vec3(cos(turn), 0.0, -sin(turn))))));
  // vějíř od kola (streak 0.08 ve stir.ts; závoj má 0.12) z boku: nabíhá, až když vyletí zpod karoserie, a kolo pod ním zůstává vidět
  float fan = mist && born < 0.1 ? pace * (1.0 - wake) : 0.0;
  // z boku (vFlank) je mlha od kol řídká a jen u země: pneumatika a dveře nad prahem zůstávají vidět, výš letí jen kapky
  vFlank = mist && born < 0.1 && pace > 0.0 ? smoothstep(0.25, 0.5, dot(normalize(p - cameraPosition), vec3(cos(turn), 0.0, -sin(turn))) * sign(sin(turn) * iMove.z - cos(turn) * iMove.x)) : 0.0;
  float size = sheet ? iForm.x * (1.0 + 2.4 * k) : drop ? iForm.x : mix(born, iForm.y, breath && !mist ? k : sqrt(k)), cover = 1.0;
  vSoft = sheet ? 0.0 : smoothstep(0.02, 0.06, size); // drobná zrnka jsou ostrá, zvířený prach je měkký
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  vec3 foot = mvPosition.xyz;
  float a = rnd * 6.2832 + t * 0.6, c = cos(a), n = sin(a);
  if (sheet) { // cár vody se rozpíná a natáčí po směru letu, kapky v něm kreslí fragment
    vec2 v = (viewMatrix * vec4(iMove.xyz * (1.0 - drag * s) - vec3(0.0, 7.2 * t, 0.0), 0.0)).xy; float len = length(v);
    vec2 d = len > 0.01 ? v / len : vec2(0.0, 1.0);
    vLife.z = 0.0145 / size; // poloměr kapky v buňkách
    mvPosition.xy += (d * position.y * mix(1.9, 2.1, uDay) + vec2(-d.y, d.x) * position.x) * size;
  } else if (drop) { // kapka je tenká čárka dlouhá podle toho, kolik uletí za 1/70 s; tenčí než bod obrazu se nekreslí, jen zeslábne
    vec2 v = (viewMatrix * vec4(iMove.xyz * (1.0 - drag * s) - vec3(0.0, 7.2 * t, 0.0), 0.0)).xy; float len = length(v);
    vec2 d = len > 0.01 ? v / len : vec2(0.0, 1.0);
    float wide = max(size, -mvPosition.z * 0.0011); cover = max(0.5, size / wide);
    mvPosition.xy += d * position.y * (wide + len * 0.007) + vec2(-d.y, d.x) * position.x * wide;
  } else if (ring) { // leží na hladině; o kousek blíž k oku, aby ho nezakryla vozovka
    mvPosition.xyz += (viewMatrix * vec4(position.x * size, 0.0, position.y * size, 0.0)).xyz; mvPosition.xyz *= 0.98;
  } else if (leaf) { // list se převrací
    float f = rnd * 40.0 + t * (7.0 + 6.0 * rnd);
    mvPosition.xy += mat2(c, n, -n, c) * (position.xy * vec2(0.62 * (0.25 + 0.75 * abs(cos(f))), 1.0)) * size;
  } else if (breath && !mist) { // proud od úst je protažený dopředu, na konci se rozplyne do kulata
    vec2 v = (viewMatrix * vec4(iMove.xyz, 0.0)).xy; float len = length(v);
    vec2 d = len > 0.01 ? v / len : vec2(0.0, 1.0);
    mvPosition.xy += (d * position.y * (1.0 + 1.6 * min(len, 1.0) * (1.0 - k)) + vec2(-d.y, d.x) * position.x) * size;
  } else if (mist) { // tříšť od kol se táhne po směru letu, jinak by vypadala jako obláčky kouře
    vec2 v = (viewMatrix * vec4(sin(turn), 0.0, cos(turn), 0.0)).xy; float len = length(v);
    vec2 d = len > 0.01 ? v / len : vec2(0.0, 1.0);
    vLife.z = wake;
    mvPosition.xy += (d * position.y * (1.0 + 1.6 * len) + vec2(-d.y, d.x) * position.x * (1.0 - 0.5 * wake)) * size;
    mvPosition.xyz *= 1.0 - min(1.0, 2.5 * fan) * min(0.6, 0.2 * length(foot)) / length(foot); // o 60 cm blíž k oku (i při nižší rychlosti): plochý obláček by dveře ostře uřízly
  } else mvPosition.xy += mat2(c, n, -n, c) * position.xy * size;
  // výška nad místem vzniku: měkký obláček se u země rozplyne, neuřízne ho vozovka
  vHigh = breath && iForm.z < 0.5 || ring ? 1.0 : p.y - iFrom.y + (iForm.z < 1.5 ? 0.12 : 0.03 + 0.09 * wake * (1.0 - k)) + dot(mvPosition.xyz - foot, viewMatrix[1].xyz);
  float near = smoothstep(0.25, 0.9, -mvPosition.z);
  bool wheel = drop && iForm.y > 0.5;
  // cáry od kol z boku také o 60 cm blíž k oku: ploché by je dveře uřízly ostrou hranou. Zezadu ne, prosvítaly by nárazníkem;
  // předním kolům (code od 360) je záď daleko, posouvají se už při šikmém pohledu a až o metr.
  if (sheet && wheel) {
    float h = radians(code), aside = dot(normalize(p.xz - cameraPosition.xz), vec2(cos(h), -sin(h))), beside = smoothstep(code < 360.0 ? 0.5 : 0.15, code < 360.0 ? 0.9 : 0.3, abs(aside));
    vFlank = smoothstep(0.15, 0.5, -aside * sign(dot(iMove.xz, vec2(cos(h), -sin(h)))));
    mvPosition.xyz *= 1.0 - beside * (code < 360.0 ? min(0.6, 0.2 * length(foot)) : min(1.0, 0.25 * length(foot))) / length(foot);
  }
  // kapky od kol jsou poloviční než u boty a těsně před kamerou žádné: hráč se na vlastní auto dívá zezadu
  vGrain = wheel ? 0.5 * smoothstep(3.0, 6.0, length(foot)) : 1.0;
  // síla dechu je v konečné velikosti (stir.ts): kolem 6 °C se objevuje postupně
  float alpha = ring ? 0.3 * (1.0 - k) : breath ? (mist ? mod(code, 16.0) / 15.0 * mix(0.75, 0.85, uDay) * (1.0 - 0.5 * wake) * (1.0 - 0.45 * fan) : 0.62 * clamp((iForm.y - 0.12) / 0.03, 0.0, 1.0)) * smoothstep(0.0, mist ? mix(0.08, 0.02, wake) + 0.22 * fan : 0.25, k) * (1.0 - k) : leaf ? 1.0 - smoothstep(0.85, 1.0, k) : (drop ? mix(0.8, 0.85, uDay) : 0.85) * cover * (1.0 - smoothstep(sheet ? 0.3 : 0.6, 1.0, k)); // voda je zpola průhledná
  vec3 light = uTint * (iForm.z < 0.5 ? mix(1.4, 1.0, uDay) : mist ? mix(0.6, 1.0, uDay) : 1.0); // po setmění dech rozptyluje i světla v dálce; ve dne nesmí přesvítit sníh
  if (uLampK.x + uLampK.y > 0.001) light += lampAt(iFrom.xz) * (iForm.z < 0.5 ? 0.8 : drop ? 1.1 : breath ? 0.8 : 0.55); // ve tmě mimo lampy nesmí svítit víc než sníh pod nimi
  if (mist) light += (vec3(1.1, 0.10, 0.06) * mod(floor(code / 16.0), 8.0) / 7.0 * (1.0 - k) + vec3(1.0, 0.94, 0.82) * floor(code / 128.0) / 7.0) * (1.0 - uDay);
  if (drop) light += vec3(1.0, 0.94, 0.82) * (wheel ? iForm.y - 1.0 : 0.0) * (1.0 - uDay); // světlomety auta
  vTone = vec4(light * (leaf ? uLeaf * (0.7 + 0.6 * rnd) : drop ? mix(vec3(0.72, 0.76, 0.8), vec3(0.72, 0.76, 0.8), uDay) : iForm.z > 3.5 ? mix(vec3(0.9), vec3(0.74, 0.77, 0.8) * (1.0 - 0.32 * wake), uDay) : iForm.z > 1.5 ? vec3(0.55) : vec3(1.0)), alpha * near);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const fragmentShader = /* glsl */ `
uniform float uDay;
varying vec2 vUv; varying vec4 vTone; varying float vKind; varying float vSoft; varying float vHigh; varying vec3 vLife; varying float vGrain; varying float vFlank;
#include <fog_pars_fragment>
vec2 hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash2(i).x, hash2(i + vec2(1.0, 0.0)).x, f.x), mix(hash2(i + vec2(0.0, 1.0)).x, hash2(i + 1.0).x, f.x), f.y); }
/** jedna vrstva kapek v cáru vody: v buňce mřížky nejvýš jedna protažená; ke kraji a s časem jich ubývá */
float droplets(vec2 at, vec2 w, float d, float rad) {
  vec2 g = at + 60.0 * vLife.y, i = floor(g), h = hash2(i), o = hash2(i + 17.0);
  float px = max(w.x, w.y); rad *= 0.35 + 1.1 * h.y * h.y;
  vec2 q = (fract(g) - 0.5 - (o - 0.5) * 0.7) * vec2(1.0, 0.24); // tenké čárky, ne zrnka
  float show = step(h.x, 0.8 * (1.0 - d) * (1.0 - 0.6 * vLife.x)), big = max(rad, 0.55 * px);
  return show * clamp((big - length(q)) / px + 0.5, 0.0, 1.0) * min(1.0, rad / big + 0.15);
}
void main() {
  vec2 w = fwidth(vUv); // mimo větve, jinde derivace zaručené nejsou
  float d = dot(vUv, vUv);
  float a = vTone.a, r = sqrt(d), low = 0.35 * (1.0 - smoothstep(0.25, 0.5, vHigh));
  if (vKind < 0.5 || (vKind > 3.5 && vKind < 4.5)) { // pára je potrhaná, ne koule; tříšť od kol splývá v souvislý závoj
    float strip = vKind > 3.5 ? vLife.z : 0.0; // pohled podél pruhu: podélné cáry s roztřepeným krajem
    vec2 q = vUv * mix(vec2(1.5), vec2(3.4, 0.9), strip) + vLife.y * 47.0; q.y -= vLife.x * 0.8;
    float torn = 0.62 * noise(q) + 0.38 * noise(q * 2.3 + 9.0);
    a *= max(0.0, exp(-3.2 * d) - 0.04) * (vKind > 3.5 ? mix(0.6 + 0.6 * torn, 1.7 * smoothstep(0.08 + 0.45 * r, 0.5 + 0.45 * r, torn), strip) : smoothstep(0.22, 0.72, torn) * 1.25) * mix(1.0, low * (1.0 - 0.75 * smoothstep(0.3, 0.7, vLife.x)), vFlank);
  }
  else if (vKind > 5.5) a *= d < 1.0 ? max(smoothstep(0.015, 0.035, vHigh) * max(droplets(vUv * vec2(4.0, 6.0), w * vec2(4.0, 6.0), d, vLife.z), 0.75 * droplets(vUv * vec2(7.7, 10.9) + 5.3, w * vec2(7.7, 10.9), d, vLife.z)) * vGrain, smoothstep(0.02, 0.08, vHigh) * mix(0.3, 0.4, uDay) * (1.0 - d) * (1.0 - vLife.x) * mix(1.0, low, vFlank)) : 0.0;
  else if (vKind < 2.5) a *= (vKind > 1.5 ? vGrain : 1.0) * mix(1.0 - smoothstep(0.5, 1.0, d), 0.6 * (exp(-3.0 * d) - 0.05), vSoft);
  else if (vKind < 3.5) a *= exp(-90.0 * (r - 0.88) * (r - 0.88)) + 0.6 * exp(-110.0 * (r - 0.52) * (r - 0.52)); // dvě vlnky za sebou
  else a *= step(abs(vUv.x), (1.0 - vUv.y * vUv.y) * 0.95); // špičatý list
  a *= mix(1.0, smoothstep(0.0, 0.12, vHigh), vSoft);
  if (a < 0.004) discard;
  gl_FragColor = vec4(vTone.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  // po setmění dech a tříšť světlo hlavně přidávají (osvětlenou zeď za sebou neztmaví), ve dne kryjí, aby se překryté obláčky nesčítaly do záře
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * (vKind < 0.5 || (vKind > 3.5 && vKind < 4.5) ? mix(0.55, 0.9, uDay) : 1.0));
}`;

/** vítr se měří v 10 m; mezi domy a u země fouká asi třetinou */
const LOW_WIND = 0.35;
const OLD_LEAF = new THREE.Color().setRGB(0.12, 0.08, 0.05);

export class Puffs {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly attrs: THREE.InstancedBufferAttribute[];
  private readonly material: THREE.ShaderMaterial;
  private drawn = 0;

  constructor(private readonly scene: THREE.Scene, private readonly ring: PuffRing) {
    const g = this.geometry, n = ring.capacity;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.attrs = ['iFrom', 'iMove', 'iForm'].map((name) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    });
    this.material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, premultipliedAlpha: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uNow: { value: 0 }, uDay: { value: 1 }, uWind: { value: new THREE.Vector2() }, uTint: { value: new THREE.Color() }, uLeaf: { value: new THREE.Color() } }]),
    });
    Object.assign(this.material.uniforms, lampUniforms); // sdílené, slučování by je zkopírovalo
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'dech-a-snih'; this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.mesh.renderOrder = 2.5; // po korunách stromů a trávě, před deštěm; podle vzdálenosti by se dávka řadila od počátku mapy
    scene.add(this.mesh);
  }

  update(now: number, windX: number, windZ: number, light: THREE.Color, sunY: number, leafAge: number): void {
    const { ring, mesh } = this, u = this.material.uniforms;
    mesh.visible = ring.until > now;
    if (!mesh.visible) return;
    const first = Math.max(this.drawn, ring.total - ring.capacity), count = ring.total - first;
    if (count > 0) {
      for (let i = first; i < ring.total; i++) {
        const at = i % ring.capacity;
        this.attrs.forEach((a, k) => { for (let c = 0; c < 4; c++) (a.array as Float32Array)[at * 4 + c] = ring.data[at * PUFF_FIELDS + k * 4 + c]; });
      }
      const from = first % ring.capacity, head = Math.min(count, ring.capacity - from);
      for (const a of this.attrs) { a.addUpdateRange(from * 4, head * 4); if (head < count) a.addUpdateRange(0, (count - head) * 4); a.needsUpdate = true; }
      this.drawn = ring.total;
    }
    this.geometry.instanceCount = Math.min(ring.total, ring.capacity);
    u.uDay.value = THREE.MathUtils.smoothstep(sunY, -0.05, 0.1);
    u.uNow.value = now; (u.uWind.value as THREE.Vector2).set(windX, windZ).multiplyScalar(LOW_WIND); (u.uTint.value as THREE.Color).copy(light).multiplyScalar(blueSky(blueHour(THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(sunY, -1, 1))))));
    // čerstvé listí žluté až rezavé, staré tmavě hnědé (barvy spadaného listí v Terrain.ts)
    (u.uLeaf.value as THREE.Color).setRGB(0.40, 0.23, 0.075).lerp(OLD_LEAF, leafAge);
  }

  dispose(): void { this.scene.remove(this.mesh); this.geometry.dispose(); this.material.dispose(); }
}
