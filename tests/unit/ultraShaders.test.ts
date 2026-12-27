import { Bone, Color, DataTexture, Skeleton, Sphere, BufferGeometry, Float32BufferAttribute, ShaderLib, Vector2, Vector4, type Material, type Mesh, type MeshStandardMaterial, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { CounterWork, type CounterItem } from '../../src/people/ultra/ultraCounter';
import { glassesMesh } from '../../src/people/ultra/ultraGlasses';
import * as materials from '../../src/people/ultra/ultraMaterials';
import { ShadeMesh } from '../../src/people/ultra/ultraShade';
import { RiderHands } from '../../src/people/ultra/ultraRiders';
import { PALETTE_SIZE } from '../../src/people/rig';
import type { UltraBodyData } from '../../src/people/ultra/ultraAssets';

const palette = Array.from({ length: PALETTE_SIZE }, () => new Color('#777')), tex = new DataTexture(new Uint8Array(4), 1, 1), at = [0.1, 1.4, 0];
const face = { jaw: 0, chin: 0, nose: 0, noseWidth: 0, noseLength: 0, cheeks: 0, lips: 0, age: 0, beard: 0.5, beardCut: 'full' as const, eye: at, female: false, cap: false };
const bands = { body: [1, 0.9], sleeve: [1, 0.9], strap: 0.1, shoulder: 1.4, seam: 0.2 } as const;
const shirt = { pattern: 'check', pocket: true, shoulder: at, hand: at, k: 1 } as const, folds = { shoulder: at, hand: at };
const wear = { fabric: 'knit', pattern: 'stripe', under: { kind: 'sweater', color: 0x777777, pattern: 'plain' }, k: 1, shoulder: 1.4 } as const;
const guard = { puff: 0, belt: 1, hem: 0.8, seam: 0.2, shoulder: 1.4, leg: 0.1, cuff: 0.9, k: 1 };

const seat = { hip: at, drop: 0.045, side: 0.1, top: 0.1 }, skirted = { ...seat, legs: { len: 0.38, near: [0.1, 0.08, 0.07], far: [0.08, 0.06, 0.05] } satisfies materials.SkirtLegs };

/** všechny továrny z ultraMaterials.ts i s volbami, které mění shader */
const FACTORIES: Record<string, () => MeshStandardMaterial[]> = {
  clothMaterial: () => [{}, { leather: true }, { bib: { number: 1234, shoulder: 1.4, k: 1 } }, { bib: { number: 7, shoulder: 1.4, k: 1 }, wear, folds }, { bands }, { bands: { ...bands, trim: true }, folds, tee: true }, { shirt, folds }, { folds, over: 1 }, { folds, seat, lap: { sit: { value: 1 }, hip: 0.9, k: 1 } }, { wear, folds, seat }, { seat: skirted, skirt: { top: 1, style: 'midi' as const } }, { seat: skirted, skirt: { top: 1, style: 'pencil' as const } }, { wear, folds }, { wear: { ...wear, fabric: 'puffer' as const }, folds }, { boots: { detail: tex, normal: tex } }, { boots: { detail: tex, normal: tex, shoe: { kind: 'wellies' as const, cut: 9, k: 1 } }, loose: { from: 0.9, leg: 0.1, wide: 0.3 }, welly: { y: 0.3, color: 0 } }].map((o) => materials.clothMaterial(palette, tex, tex, { weave: 30, bump: 0.2, ...o })),
  shellMaterial: () => (['vest', 'belt'] as const).map((k) => materials.shellMaterial(k, 0.9, 1, 0.01, 9)),
  guardMaterial: () => (['torso', 'sleeve', 'skirt', 'trousers'] as const).flatMap((k) => (['light', 'coat'] as const).map((u) => materials.guardMaterial(k, u, tex, guard))),
  trimMaterial: () => [materials.trimMaterial(0.5)],
  collarMaterial: () => [materials.collarMaterial('#777')],
  skinMaterial: () => [undefined, { below: 0.9, color: new Color() }, { below: 0.9, color: new Color(), cropped: true }].map((g) => materials.skinMaterial(palette, tex, new Color(), tex, { height: 1.7, style: 'onepiece', front: 0.08 }, face, g)).concat(materials.skinMaterial(palette, tex, new Color(), tex, null, face, undefined, true)),
  hairMaterial: () => (['fur', 'strands'] as const).flatMap((k) => [false, true].map((edged) => materials.hairMaterial(palette, tex, k, at, 0, edged))),
  featureMaterial: () => [materials.featureMaterial(palette, { eye: tex, brows: tex, lashes: tex }, new Color(), at)],
};
const riderItem = (habit: 'phone' | 'bag' | 'book' | 'snack'): Mesh => new RiderHands(1, false, true, habit).item!;
const glasses = (): Mesh => {
  const skin = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0.08, 1.6, 0], 3));
  return glassesMesh('round', { bones: Array.from({ length: 40 }, () => [0.03, 1.6, 0.08]), parts: new Map([['skin', { geometry: skin }]]) } as unknown as UltraBodyData);
};
const counterItem = (item: CounterItem): Mesh => new CounterWork({ top: 1, edge: 0.4, item, home: [0, 0.6], place: [0, 0.8], lift: 0.1, serve: true }, 0).item;

/** shader postavy tak, jak ho `UltraFigure` předá ke kompilaci */
function faded(m: Material): { vertex: string; fragment: string } {
  materials.fadeMaterial(m as MeshStandardMaterial, { value: 1 }, { value: new Vector4(), arm: { value: new Vector4() } }, { value: new Vector2() });
  const sh = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(sh, null as unknown as WebGLRenderer);
  return { vertex: sh.vertexShader, fragment: sh.fragmentShader };
}
const varyings = (glsl: string): string[] => [...glsl.matchAll(/^\s*varying\s+\w+\s+([^;]+);/gm)].flatMap((v) => v[1].split(',').map((n) => n.trim()));

function check(m: Material): void {
  const { vertex, fragment } = faded(m), used = varyings(fragment);
  expect(fragment).toContain('vLampL * 0.72');
  for (const glsl of [vertex, fragment]) expect(glsl.match(/varying vec3 vLampL;/g)).toHaveLength(1);
  // každá proměnná z vertex shaderu je na obou stranách deklarovaná právě jednou
  expect(new Set(used).size).toBe(used.length);
  expect(varyings(vertex)).toEqual(expect.arrayContaining(used));
}

/** konec bloku nebo příkazu, který začíná na `i` */
function blockEnd(glsl: string, i: number): number {
  let depth = 0;
  for (; i < glsl.length; i++) {
    if ('({'.includes(glsl[i])) depth++;
    else if (')}'.includes(glsl[i]) && --depth === 0 && glsl[i] === '}') return i + 1;
    else if (glsl[i] === ';' && depth === 0) return i + 1;
  }
  return i;
}
/**
 * Derivace pod podmínkou, která se liší bod od bodu. GLSL jejich výsledek nedefinuje: soused, který větví neprošel, hodnotu nemá.
 * Mesa ji spočítá, karta NVIDIA z ní udělala tmavé čárkované švy na ramenou. Podmínka složená jen z uniformů (`uAbc`) je v pořádku.
 */
function looseDerivatives(source: string): string[] {
  const glsl = source.replace(/\/\/[^\n]*/g, '').replace(/^\s*#.*$/gm, ''), out: string[] = [];
  const calls = ['fwidth', 'dFdx', 'dFdy'];
  for (const f of glsl.matchAll(/^(?:float|vec[234]|bool|void)\s+(\w+)\([^)]*\)\s*\{/gm)) if (f[1] !== 'main' && calls.some((c) => glsl.slice(f.index, blockEnd(glsl, f.index)).includes(`${c}(`))) calls.push(f[1]);
  const derivative = new RegExp(`\\b(${calls.join('|')})\\(`);
  for (const m of glsl.matchAll(/\bif\s*\(/g)) {
    let end = m.index + m[0].length, depth = 1;
    for (; depth; end++) depth += glsl[end] === '(' ? 1 : glsl[end] === ')' ? -1 : 0;
    const test = glsl.slice(m.index + m[0].length, end - 1);
    if (!test.replace(/\.[a-z]+\b/g, '').match(/[A-Za-z_]\w*/g)?.some((n) => !/^u[A-Z]/.test(n))) continue;
    // `else` patří ke stejné podmínce
    let to = blockEnd(glsl, end);
    for (let next: RegExpMatchArray | null; (next = glsl.slice(to).match(/^\s*else\b/)); ) {
      to += next[0].length;
      const again = glsl.slice(to).match(/^\s*if\s*/);
      if (again) { to += again[0].length; let d = 0; do { d += glsl[to] === '(' ? 1 : glsl[to] === ')' ? -1 : 0; to++; } while (d); }
      to = blockEnd(glsl, to);
    }
    const line = glsl.slice(end, to).split('\n').find((l) => derivative.test(l));
    if (line) out.push(`if (${test}): ${line.trim().slice(0, 140)}`);
  }
  return out;
}

describe('shadery postav Ultra', () => {
  it('hledání derivací pod podmínkou je najde a uniformy pustí', () => {
    expect(looseDerivatives('void main() {\n if (vA > 0.5) {\n float w = fwidth(vB);\n }\n}')).toHaveLength(1);
    expect(looseDerivatives('float bars(float a) {\n return fwidth(a);\n}\nvoid main() {\n if (vA > 0.5) x = 1.0; else x = bars(vB);\n}')).toHaveLength(1);
    expect(looseDerivatives('void main() {\n if (uA.x > 0.5) x = fwidth(vB);\n if (vA > 0.5) x = 1.0;\n x = fwidth(vB);\n}')).toEqual([]);
  });
  it.each(Object.keys(FACTORIES))('%s: derivace se nepočítají pod podmínkou závislou na bodu', (name) => {
    expect([...new Set(FACTORIES[name].call(null).flatMap((m) => looseDerivatives(faded(m).fragment)))]).toEqual([]);
  });
  it('seznam obsahuje každou továrnu na materiál', () => {
    expect(Object.keys(materials).filter((k) => k.endsWith('Material') && k !== 'fadeMaterial').sort()).toEqual(Object.keys(FACTORIES).sort());
  });
  it.each(Object.keys(FACTORIES))('%s: světlo ve voze má všechny proměnné deklarované', (name) => { FACTORIES[name].call(null).forEach(check); });
  it.each(['phone', 'bag', 'book', 'snack'] as const)('věc sedícího %s má světlo lamp i ve voze', (habit) => check(riderItem(habit).material as Material));
  it.each(['mug', 'bag', 'box', 'tray', 'fruit', 'bouquet', 'toy'] as const)('zboží u pultu %s má světlo lamp', (item) => check(counterItem(item).material as Material));
  it('šos kabátu vsedě mění váhy kostí v každém kroku, který je používá', () => {
    const { vertex } = faded(FACTORIES.clothMaterial()[8]);
    expect(vertex).not.toContain('#include <skinbase_vertex>');
    // bloky three.js zůstanou (`fadeMaterial` je hledá), jen s vyměněnými vahami
    const flat = vertex.replace(/\n\s*/g, '\n');
    for (const chunk of ['skinnormal_vertex', 'skinning_vertex']) {
      const at = flat.indexOf(`#include <${chunk}>`);
      expect(flat.split(`#include <${chunk}>`)).toHaveLength(2);
      expect(flat.lastIndexOf('#define skinWeight coatWeight', at)).toBeGreaterThan(flat.lastIndexOf('#undef skinWeight', at));
      expect(flat.indexOf('#undef skinWeight', at)).toBeGreaterThan(at);
    }
    // pas se v první osobě stáhne i v kabátu
    expect(vertex).toContain('smoothstep(0.2, 0.7, waist)');
    for (const c of 'XYZW') expect(vertex.match(new RegExp(`mat4 boneMat${c} =`, 'g'))).toHaveLength(1);
  });
  it('kabát, bunda i sukně mají vsedě stejný tvar v obraze i ve stínu', () => {
    const lap = { sit: { value: 1 }, hip: 0.9, k: 1 }, body = (glsl: string) => glsl.slice(glsl.indexOf('#include <skinning_vertex>'), glsl.indexOf('#include <morphtarget_vertex>') > glsl.indexOf('#include <skinning_vertex>') ? undefined : glsl.indexOf('#include <displacementmap_vertex>'));
    for (const [sits, cut] of [[seat, lap], [seat, undefined], [skirted, undefined]] as const) {
      const sh = { uniforms: {}, vertexShader: ShaderLib.depth.vertexShader, fragmentShader: '' } as unknown as WebGLProgramParametersWithUniforms;
      materials.seatDepth(sits, cut).onBeforeCompile(sh, null as unknown as WebGLRenderer);
      const cloth = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
      materials.clothMaterial(palette, tex, tex, { weave: 30, bump: 0.2, folds, seat: sits, lap: cut }).onBeforeCompile(cloth, null as unknown as WebGLRenderer);
      expect(body(sh.vertexShader)).toContain('uSeat'); expect(body(sh.vertexShader)).toBe(body(cloth.vertexShader));
      expect(Object.keys(sh.uniforms)).toEqual(['uSeat', 'uSeatSide', ...(cut ? ['uLap', 'uLapHip', 'uLapTop'] : []), ...('legs' in sits ? ['uSkirtLen', 'uSkirtNear', 'uSkirtFar'] : [])]);
      if ('legs' in sits) for (const glsl of [sh.vertexShader, cloth.vertexShader]) { expect(glsl).toContain('#define SKIRT_LEGS'); expect(glsl.match(/void skirtDrape/g)).toHaveLength(1); }
    }
  });
  it('předek bundy a kabátu se posouvá stejně v obraze, ve stínu vsedě i ve společném stínu', () => {
    const wear = { fabric: 'wool' as const, pattern: 'plain' as const, closed: { color: palette[0], buttons: true, gap: Array<number>(20).fill(0.03) }, lapels: true, k: 0.9, shoulder: 1.3 }, lap = { sit: { value: 0 }, hip: 0.9, k: 1 };
    const build = (m: Material, lib: 'depth' | 'standard') => { const sh = { uniforms: {}, vertexShader: ShaderLib[lib].vertexShader, fragmentShader: ShaderLib[lib].fragmentShader } as unknown as WebGLProgramParametersWithUniforms; m.onBeforeCompile(sh, null as unknown as WebGLRenderer); return sh; };
    const image = build(materials.clothMaterial(palette, tex, tex, { weave: 30, bump: 0.2, folds, seat, lap, wear }), 'standard'), sitting = build(materials.seatDepth(seat, lap, wear), 'depth'), bone = new Bone(), shade = new ShadeMesh([], new Skeleton([bone]), new Sphere(), { value: false }, wear), standing = build(shade.customDepthMaterial!, 'depth');
    for (const sh of [image, sitting, standing]) {
      expect(sh.vertexShader.split(materials.FRONT_SHIFT)).toHaveLength(2);
      for (const u of ['uGap', 'uLapels', 'uClosed', 'uWearAt']) expect(sh.uniforms[u].value, u).toEqual(image.uniforms[u].value);
    }
    // pořadí se záhybem šosu je v obou stejné
    const call = 'frontShift(position, normal, aMeta.x, aMeta.w, transformed, turned)', order = (glsl: string) => glsl.indexOf(call) > glsl.indexOf('lapDown);');
    expect(image.vertexShader).toContain(call); expect(sitting.vertexShader).toContain(call); expect(order(sitting.vertexShader)).toBe(order(image.vertexShader));
    expect(image.uniforms.uLapels.value).toBe(1); expect(image.uniforms.uClosed.value).toBe(2);
    shade.dispose();
  });
  it('šála má vleže stejný posun v obraze i ve stínu', () => {
    const hang = { y: 1.4, k: 1 }, move = (glsl: string) => glsl.slice(glsl.indexOf('float rests'), glsl.indexOf('aGap * rests'));
    const sh = { uniforms: {}, vertexShader: ShaderLib.depth.vertexShader, fragmentShader: '' } as unknown as WebGLProgramParametersWithUniforms;
    materials.hangDepth(hang).onBeforeCompile(sh, null as unknown as WebGLRenderer);
    const { vertex } = faded(materials.clothMaterial(palette, tex, tex, { weave: 8, bump: 0, hang }));
    expect(move(vertex)).toContain('uHang'); expect(move(sh.vertexShader)).toBe(move(vertex));
    for (const glsl of [vertex, sh.vertexShader]) expect(glsl.match(/attribute float aGap;/g)).toHaveLength(1);
    expect(sh.uniforms).toHaveProperty('uHang');
  });
  it('brýle mají světlo lamp', () => check(glasses().material as Material));
});
