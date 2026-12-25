import * as THREE from 'three';
import { lampUniforms } from './lampLight';
import { SCREEN_DOOR } from './lodDither';
import { SNOW, surfaceUniforms } from './surfaceWeather';
import { ATLAS_CUT } from './treeAtlas';

/** Stejná patra pro obrys větví i zavěšení světel. */
export const FIR_TIERS = 6;
export const firRadius = (tier: number) => 5 - tier * 0.7;
export const firBase = (tier: number) => 0.5 + tier * 3.2;
export const FIR_TIER_HEIGHT = 5;
/** konec podrobného stromu (m od paty, prolnutí začíná o 4 m dřív) */
export const FIR_NEAR = 44;
/** podíl drobných světel v dálce `d` (m): od 28 m se řetězy spojitě mění v pásy, na konci podrobného stromu už jsou jako dřív */
export const chainNear = (d: number) => 1 - THREE.MathUtils.smoothstep(d, 28, FIR_NEAR - 1);

/** kotvy po obvodu patra, úseky jednoho prověsu a výška zavěšení nad patou patra */
const ANCHORS = 10, LINKS = 4, HOOK = 1.6;

/** poloměr žárovky (m) a kolikrát širší je čtverec s její září */
const BULB = 0.05, HALO = 4.5;
/** rozestup žárovek na řetězu (m), stejný zblízka i z dálky */
const SPACING = 0.8;
/** polovina délky světelného bodu vzdáleného řetězu v rozestupech */
const DOT = 0.16;

/**
 * Tenký tmavý řetěz zblízka, z dálky světelné body na místech žárovek; `uNear` mezi nimi plynule přechází. Body kreslí shader na
 * trojbokých úsecích (`aSize.z` = poloha v rozestupech žárovek), kde už nejdou rozlišit, splynou v pás. Ve dne svítí slabě, se
 * setměním naplno; na sněhu je mezi nimi vidět tmavší drát a úseky jsou o něco silnější. Žárovky zblízka jsou čtverce ke kameře
 * s kulatým středem a malou září, která přibývá se setměním (s dálkou mírně rostou, aby zůstaly vidět). Míchání
 * s násobeným krytím: řetěz a střed žárovky kryjí, záře jen přisvítí.
 */
function chainMaterial(): { material: THREE.MeshBasicMaterial; near: THREE.IUniform<number> } {
  const near = { value: 0 }, material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uNear = near; sh.uniforms.uLampK = lampUniforms.uLampK; sh.uniforms.uSnowTop = surfaceUniforms.uSnowTop;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aOut;\nattribute vec3 aSize;\nuniform float uNear;\nuniform float uSnowTop;\nvarying vec2 vBulb;\nvarying vec2 vLink;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (aSize.x > 0.0) vColor.rgb = mix(vColor.rgb, vec3(0.012, 0.028, 0.012), uNear);')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vBulb = vec2(0.0);
vLink = vec2(aSize.z, aSize.x > 0.0 ? 1.0 - uNear : 0.0);
if (aSize.x > 0.0) transformed += aOut * mix(aSize.x * (1.0 + 0.25 * uSnowTop), aSize.y, uNear);
else {
  vBulb = aOut.xy * ${(Math.SQRT2 * HALO).toFixed(4)};
  vec3 eye = cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz;
  float away = length(eye);
  transformed += (vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * vBulb.x + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * vBulb.y) * (aSize.y * uNear * clamp(away / 9.0, 1.0, 2.4)) + eye / away * 0.08;
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uLampK;\nuniform float uSnowTop;\nvarying vec2 vBulb;\nvarying vec2 vLink;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
float bulbR = length(vBulb), blur = fwidth(vLink.x);
if (bulbR > 0.0) {
  float edge = max(fwidth(bulbR), 0.08), core = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, bulbR), rim = max(0.0, 1.0 - bulbR / ${HALO.toFixed(1)});
  // střed bělejší, k okraji a v záři teplejší
  vec3 glass = mix(gl_FragColor.rgb, vec3(1.0, 0.96, 0.84), 0.55 * (1.0 - smoothstep(0.0, 0.9, bulbR)));
  gl_FragColor = vec4(glass * core + vec3(1.0, 0.62, 0.24) * (rim * rim * rim * (1.0 - core) * mix(0.06, 0.62, min(1.0, uLampK.x))), core);
} else if (vLink.y > 0.0) {
  float along = abs(fract(vLink.x + 0.5) - 0.5), soft = max(0.5 * blur, 0.02);
  float lit = mix(1.0 - smoothstep(${DOT} - soft, ${DOT} + soft, along), 0.7, smoothstep(0.35, 0.7, blur)) * mix(0.4, 1.0, min(1.0, uLampK.x));
  float wire = 0.35 * uSnowTop * (1.0 - lit);
  gl_FragColor = mix(gl_FragColor, vec4(gl_FragColor.rgb * lit + vec3(0.08, 0.12, 0.08) * wire, lit + wire), vLink.y);
}`);
  };
  material.customProgramCacheKey = () => 'advent-chain-4';
  return { material, near };
}

export interface AdventChains { mesh: THREE.Mesh; /** 1 = zblízka tenký řetěz se žárovkami, 0 = z dálky pásy světla */ setNear(k: number): void }

/** Deset kotev po obvodu, mělké prověsy a pět řetězů od hvězdy k dolním větvím, vše jedním voláním kreslení.
 * Trojboké úseky, za nimi v indexu žárovky (dva trojúhelníky na kus); z dálky se nekreslí. */
export function adventChains(): AdventChains {
  const count = ANCHORS * LINKS, drops = ANCHORS / 2;
  const pos: number[] = [], out: number[] = [], size: number[] = [], color: number[] = [], index: number[] = [], bulbs: THREE.Vector3[] = [];
  const start = new THREE.Vector3(), end = new THREE.Vector3(), delta = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), o = new THREE.Vector3();
  // teplá bílá: na půl cesty mezi krémovou a jantarovou, se sněhem i bez něj stejná
  const amber = new THREE.Color(1, 0.36, 0.04), warmWhite = (c: string) => new THREE.Color(c).multiply(new THREE.Color('#fff3ce')).lerp(amber, 0.5);
  const gold = warmWhite('#ffcb75'), ivory = warmWhite('#fff7db');
  const vertex = (p: THREE.Vector3, n: THREE.Vector3, far: number, near: number, along: number, c: THREE.Color) => { pos.push(p.x, p.y, p.z); out.push(n.x, n.y, n.z); size.push(far, near, along); color.push(c.r, c.g, c.b); return pos.length / 3 - 1; };
  // žárovky po `SPACING` délky řetězu
  let walked = SPACING / 2;
  function link(c: THREE.Color) {
    const length = delta.subVectors(end, start).length();
    delta.divideScalar(length);
    u.set(0, 1, 0).addScaledVector(delta, -delta.y);
    if (u.lengthSq() < 1e-4) u.set(1, 0, 0);
    u.normalize(); v.crossVectors(delta, u);
    const base = pos.length / 3;
    for (const p of [start, end]) for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; vertex(p, o.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a)), 0.08, 0.013, (walked + (p === end ? length : 0)) / SPACING, c); }
    for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; index.push(base + i, base + j, base + 3 + i, base + j, base + 3 + j, base + 3 + i); }
    for (walked += length; walked >= SPACING; walked -= SPACING) bulbs.push(end.clone().addScaledVector(delta, -(walked - SPACING)));
  }
  function point(tier: number, angle: number, height: number) {
    // Mírně před kuželem, aby se řetěz na obvodu nezanořil do jehličí.
    const r = firRadius(tier) * (1 - height / FIR_TIER_HEIGHT) + 0.12;
    end.set(r * Math.sin(angle), firBase(tier) + height, r * Math.cos(angle));
  }
  for (let tier = 0; tier < FIR_TIERS; tier++) {
    for (let i = 0; i <= count; i++) {
      const t = (i % LINKS) / LINKS;
      point(tier, i * Math.PI * 2 / count, HOOK - 4 * t * (1 - t));
      if (i > 0) link(i % LINKS === 1 ? ivory : gold);
      start.copy(end);
    }
  }
  for (let j = 0; j < drops; j++) {
    const a = j * Math.PI * 2 / drops;
    for (let tier = 0; tier < FIR_TIERS; tier++) {
      if (tier > 0) {
        point(tier, a, 0); // přes převis nového patra, nikoliv skrz něj
        link(gold);
        start.copy(end);
      }
      point(tier, a, HOOK);
      if (tier > 0) link(ivory);
      start.copy(end);
    }
    end.set(0, 22.4, 0);
    link(ivory);
  }
  const wire = index.length, warm = new THREE.Color('#ffc163'), light = new THREE.Color('#ffd995');
  bulbs.forEach((p, i) => {
    const base = pos.length / 3;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) vertex(p, o.set(x, y, 0).multiplyScalar(Math.SQRT1_2), 0, BULB, 0, i % 4 ? warm : light);
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('aOut', new THREE.Float32BufferAttribute(out, 3));
  geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  const { material, near } = chainMaterial(), mesh = new THREE.Mesh(geometry, material);
  mesh.userData.noShadow = true;
  const setNear = (k: number) => { near.value = k; geometry.setDrawRange(0, k > 0 ? index.length : wire); };
  setNear(0);
  return { mesh, setNear };
}

/** části stromu podle barvy */
export interface FirPart { color: string; geometry: THREE.BufferGeometry }

/** jehličí: tmavé jádro, spodní a horní odstín větví */
const FIR = ['#1c3724', '#27492f', '#3a6140'] as const;
/** větve v patrech odspodu */
const BOUGHS = [26, 23, 20, 17, 13, 10] as const;
/** ohrádka kolem paty jako v Ultra (city/ultra/ultraTree.ts) */
const FENCE = { radius: 1.75, height: 0.92, boards: 16 } as const;

/** Výřez atlasu stromů (treeAtlas.ts): patro jehličnanu je vlevo nahoře, souvislá zeleň vpravo nahoře; okraj pole je prázdný. */
const sprig = (x: number, along: number): [number, number] => [0.25 + 0.24 * x, 0.965 - 0.43 * along];

/**
 * Jehličí stromu do 40 m: tmavé jádro a v každém patře vějíř větví. Větev je z přehnutých pásů, které se kryjí jako tašky,
 * a jehlice na nich kreslí atlas stromů (průhledné body se nekreslí). Obrys drží kužely vzdáleného stromu (`firRadius`,
 * `firBase`), aby přepnutí nebylo vidět; nejnižší větve končí metr nad dlažbou.
 * `aNeedle`: místo v atlasu, vzdálenost od hřbetu a paty pásu (sníh leží jen kolem nich) a podíl sněhu.
 */
export function adventNeedles(): THREE.BufferGeometry {
  const P: number[] = [], N: number[] = [], C: number[] = [], A: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), face = new THREE.Vector3(), shades = FIR.map((c) => new THREE.Color(c));
  type Point = { p: THREE.Vector3; uv: [number, number]; edge: number };
  /** trojúhelník s lícem ve směru `want`; normála je mezi plochou a tímto směrem, větve pak nejsou fazetové */
  const tri = (shade: number, q: readonly Point[], want: THREE.Vector3, snow: number) => {
    face.crossVectors(a.subVectors(q[1].p, q[0].p), b.subVectors(q[2].p, q[0].p)).normalize();
    const flip = face.dot(want) < 0, c = shades[shade];
    if (flip) face.negate();
    face.lerp(want, 0.6).normalize();
    for (const k of flip ? [0, 2, 1] : [0, 1, 2]) { P.push(q[k].p.x, q[k].p.y, q[k].p.z); N.push(face.x, face.y, face.z); C.push(c.r, c.g, c.b); A.push(...q[k].uv, q[k].edge, snow); }
  };
  let seed = 41;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const dir = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3();
  for (let tier = 0; tier < FIR_TIERS; tier++) {
    const R = firRadius(tier), y0 = firBase(tier), n = BOUGHS[tier], rim = tier === 0 ? 0.9 : 1;
    // jádro: úzký kužel schovaný pod větvemi; spodek se strmě svažuje k patru pod ním, široký plochý by zblízka byl vidět jako mísa
    const core = 0.5 * rim, sides = 10, foot = y0 + FIR_TIER_HEIGHT * (1 - rim) + 0.35;
    const mid = (y: number): Point => ({ p: new THREE.Vector3(0, y, 0), uv: [0.75, y > foot ? 0.95 : 0.75], edge: 1 });
    for (let i = 0; i < sides; i++) {
      const at = (j: number): Point => ({ p: new THREE.Vector3(Math.sin(j / sides * Math.PI * 2) * R * core, foot, Math.cos(j / sides * Math.PI * 2) * R * core), uv: [j === i ? 0.55 : 0.95, 0.55], edge: 1 }), p = at(i), q = at(i + 1);
      tri(0, [p, q, mid(y0 + FIR_TIER_HEIGHT * 0.9)], up.set(p.p.x + q.p.x, 0, p.p.z + q.p.z).normalize().setY(0.6).normalize(), 0);
      tri(0, [p, q, mid(foot - (tier ? 3 : 0.8))], up.set(p.p.x + q.p.x, 0, p.p.z + q.p.z).normalize().setY(-0.2).normalize(), 0);
    }
    // převislé větvičky zakryjí jádro mezi patry; nejnižší patro má pod sebou ohrádku
    if (tier) for (let i = 0; i < 9; i++) {
      const angle = (i + rnd() * 0.4) / 9 * Math.PI * 2, wide = Math.PI * R * core / 9 * 1.35, drop = 2.1 + rnd() * 0.4;
      dir.set(Math.sin(angle), 0, Math.cos(angle)); side.set(dir.z, 0, -dir.x); up.copy(dir).setY(0.35).normalize();
      const at = (x: number, along: number): Point => ({ p: new THREE.Vector3().copy(dir).multiplyScalar(R * core + 0.12 + 0.3 * along - 0.12 * Math.abs(x)).addScaledVector(side, x * wide).setY(foot + 0.7 - drop * along), uv: sprig(x, along), edge: 1 });
      for (const x of [-1, 1]) { tri(1, [at(0, 0), at(0, 1), at(x, 1)], up, 0.1); tri(1, [at(0, 0), at(x, 1), at(x, 0)], up, 0.1); }
    }
    const strips = R > 2.4 ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const angle = ((i + (tier % 2) * 0.5 + (rnd() - 0.5) * 0.35) / n) * Math.PI * 2, reach = rim * (0.96 + rnd() * 0.1), sink = i % 2 ? 0.1 : 0;
      dir.set(Math.sin(angle), 0, Math.cos(angle)); side.set(dir.z, 0, -dir.x);
      up.copy(dir).setY(1).normalize();
      for (let j = 0; j < strips; j++) {
        // pás začíná pod koncem předchozího a jeho špička leží na dalším
        const t0 = Math.max(0, (j - 0.45) / strips), t1 = (j + 1) / strips, f1 = 0.3 + (reach - 0.3) * t1, wide = Math.PI * R * f1 / n * (1.45 + rnd() * 0.4);
        const at = (x: number, along: number): Point => {
          const t = t0 + (t1 - t0) * along, f = 0.3 + (reach - 0.3) * t, w = wide * (0.7 + 0.3 * along);
          const lift = 0.1 * along - 0.24 * Math.abs(x) * w - sink + (j === strips - 1 ? 0.12 * along : 0);
          return { p: new THREE.Vector3().copy(dir).multiplyScalar(R * f).addScaledVector(side, x * w).setY(y0 + FIR_TIER_HEIGHT * (1 - f) + lift), uv: sprig(x, along), edge: 0.75 * along + 0.35 * Math.abs(x) };
        };
        const shade = (i + j) % 2 ? 1 : 2;
        for (const x of [-1, 1]) { tri(shade, [at(0, 0), at(0, 1), at(x, 1)], up, 1); tri(shade, [at(0, 0), at(x, 1), at(x, 0)], up, 1); }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, list, size] of [['position', P, 3], ['normal', N, 3], ['color', C, 3], ['aNeedle', A, 4]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
  return g;
}

/** Materiál jehličí a jeho stínu; `door` = maska přechodu úrovní (lodDither.ts), stejná jako u dávky trhu. */
export function needleMaterial(atlas: THREE.Texture): { material: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial; door: THREE.IUniform<number> } {
  const door = { value: 0 }, tree = { value: atlas };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  const vertex = (code: string) => code.replace('#include <common>', '#include <common>\nattribute vec4 aNeedle;\nvarying vec4 vNeedle;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvNeedle = aNeedle;');
  const cut = `vec2 needle = texture2D(uTreeTex, vNeedle.xy).rg;\nif (needle.g < ${ATLAS_CUT}) discard;`;
  // zblízka má texel atlasu přes centimetr: větev se rozpadne na větvičky s mezerami a ty na jehlice; zdálky (řada pod 3 body) mezery splynou
  const comb = `vec2 needle = texture2D(uTreeTex, vNeedle.xy).rg;
float off = abs(vNeedle.x - 0.25) / 0.24, down = (0.965 - vNeedle.y) / 0.43, bough = step(vNeedle.x, 0.5);
vec2 row = vec2(down * 20.0 - off * 9.0 + 0.07 * sin(off * 7.0 + down * 23.0), off * 70.0 + down * 48.0), wide = fwidth(row);
vec2 shown = bough * (1.0 - smoothstep(0.15, 0.38, wide)), tooth = 1.0 - abs(fract(row) * 2.0 - 1.0);
float twig = tooth.x + 0.7 * shown.y * (tooth.y - 0.5);
if (needle.g < ${ATLAS_CUT} || twig < 0.46 * shown.x * smoothstep(0.06, 0.3, off)) discard;`;
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTreeTex: tree, uDoor: door, uSnowTop: surfaceUniforms.uSnowTop });
    sh.vertexShader = vertex(sh.vertexShader);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uTreeTex; uniform float uDoor; uniform float uSnowTop;\nvarying vec4 vNeedle;')
      .replace('void main() {', `void main() {\nfloat vLodDoor = uDoor;${SCREEN_DOOR}`)
      .replace('#include <map_fragment>', `${comb}
// střed řady světlejší, mezera tmavší, průměr zůstává
diffuseColor.rgb *= (0.12 + 1.75 * needle.r) * (1.0 + shown.x * 0.5 * (tooth.x - 0.6)) * (1.0 + shown.y * 0.6 * (tooth.y - 0.5));`)
      // sníh drží na hřbetu větve; špičky, okraje a rub (normála je otočená ke kameře) zůstanou zelené
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uSnowTop > 0.0) {
  float lie = vNeedle.w * smoothstep(0.35, 0.75, dot(normal, viewMatrix[1].xyz)) * (1.0 - smoothstep(0.3, 0.58, vNeedle.z - 0.9 * (needle.r - 0.45)));
  diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW}, 0.92 * uSnowTop * lie);
}`);
  };
  material.customProgramCacheKey = () => 'advent-needles-4';
  depth.onBeforeCompile = (sh) => {
    sh.uniforms.uTreeTex = tree;
    sh.vertexShader = vertex(sh.vertexShader);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uTreeTex;\nvarying vec4 vNeedle;').replace('#include <map_fragment>', cut);
  };
  depth.customProgramCacheKey = () => 'advent-needles-depth';
  return { material, depth, door };
}

/** špičky větví na obvodu patra vzdáleného stromu */
const TEETH = 11;

/**
 * Patro vzdáleného stromu: kužel se zubatým okrajem jako konce větví zblízka. Špičky sahají na `firRadius` a kousek pod patu
 * patra, zářezy jsou mělčí a výš. Sníh řídí sklon normály: k okraji patra míří nahoru (bílý lem s hlubšími cípy na špičkách),
 * k vrcholu kužele do strany a dolů, takže plocha nad lemem zůstane zelená jako mezi větvemi zblízka.
 */
export function firCone(tier: number): THREE.BufferGeometry {
  const rim = TEETH * 2, R = firRadius(tier), y0 = firBase(tier), P: number[] = [], N: number[] = [], index: number[] = [];
  const put = (r: number, y: number, a: number, ny: number) => { const k = Math.sqrt(1 - ny * ny); P.push(Math.sin(a) * r, y, Math.cos(a) * r); N.push(Math.sin(a) * k, ny, Math.cos(a) * k); };
  const edge = (i: number, ny: number) => put(R * (i % 2 ? 0.82 : 1), y0 + (i % 2 ? 0.45 : -0.2), (i + tier * 0.7) / rim * Math.PI * 2, ny);
  for (let i = 0; i < rim; i++) {
    const base = P.length / 3;
    put(0, y0 + FIR_TIER_HEIGHT, (i + 0.5 + tier * 0.7) / rim * Math.PI * 2, -0.75);
    for (const j of [i, i + 1]) edge(j, j % 2 ? 0.5 : 0.9);
    // spodek vidět zdola: okraj svítí jako bok, ne jako černé dno
    put(0, y0 + 0.5, (i + 0.5 + tier * 0.7) / rim * Math.PI * 2, -0.25);
    for (const j of [i, i + 1]) edge(j, -0.25);
    index.push(base, base + 1, base + 2, base + 3, base + 5, base + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(P.length / 3 * 2).fill(0), 2));
  g.setIndex(index);
  return g;
}

/** Ohrádka zdálky: osmiboký plášť v průměrné barvě prken. */
export function farFence(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(FENCE.radius, FENCE.radius, FENCE.height + 0.1, 8, 1, true).translate(0, (FENCE.height - 0.1) / 2, 0);
}

/** Kmen a ohrádka kolem paty. */
export function firTrunk(): FirPart[] {
  const parts = new Map<string, { p: number[]; n: number[] }>(), a = new THREE.Vector3(), b = new THREE.Vector3(), face = new THREE.Vector3(), up = new THREE.Vector3();
  const quad = (color: string, q: readonly THREE.Vector3[], want: THREE.Vector3) => {
    let s = parts.get(color); if (!s) parts.set(color, s = { p: [], n: [] });
    face.crossVectors(a.subVectors(q[1], q[0]), b.subVectors(q[2], q[0])).normalize();
    const flip = face.dot(want) < 0;
    if (flip) face.negate();
    for (const k of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { s.p.push(q[k].x, q[k].y, q[k].z); s.n.push(face.x, face.y, face.z); }
  };
  const around = (i: number, of: number, r: number, y: number) => new THREE.Vector3(Math.sin(i / of * Math.PI * 2) * r, y, Math.cos(i / of * Math.PI * 2) * r);
  for (let i = 0; i < 6; i++) quad('#4a3626', [around(i, 6, 0.32, -0.1), around(i + 1, 6, 0.32, -0.1), around(i + 1, 6, 0.26, 2), around(i, 6, 0.26, 2)], up.copy(around(i + 0.5, 6, 1, 0)));
  const { radius, height, boards } = FENCE;
  for (let i = 0; i < boards; i++) {
    const want = around(i + 0.5, boards, 1, 0), h = height + (i % 3) * 0.02;
    // prkna s mezerou před tmavou výplní, nahoře ližina
    quad(i % 2 ? '#6b4a30' : '#7a5638', [around(i + 0.06, boards, radius, -0.1), around(i + 0.94, boards, radius, -0.1), around(i + 0.94, boards, radius, h), around(i + 0.06, boards, radius, h)], want);
    quad('#4d3423', [around(i, boards, radius - 0.03, h - 0.02), around(i + 1, boards, radius - 0.03, h - 0.02), around(i + 1, boards, radius - 0.16, h - 0.02), around(i, boards, radius - 0.16, h - 0.02)], up.set(0, 1, 0));
    quad('#2c1e14', [around(i, boards, radius - 0.03, -0.1), around(i + 1, boards, radius - 0.03, -0.1), around(i + 1, boards, radius - 0.03, h - 0.02), around(i, boards, radius - 0.03, h - 0.02)], want);
  }
  return [...parts].map(([color, { p, n }]) => ({ color, geometry: new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)) }));
}
