import { describe, expect, it } from 'vitest';
import { atLimit, countSamplers, countUniforms, overLimit } from '../lib/samplers.mjs';

const uniform = (...names) => names.map((n) => `uniform sampler2D ${n};\n`).join('');
const active = (...names) => names.map((name) => ({ name, size: 1 }));

describe('textury v shaderech', () => {
  it('počítají se zvlášť ve vertexu a ve fragmentu, pole celé', () => {
    const c = countSamplers({
      active: [...active('uHeight', 'uMap'), { name: 'shadowMap[0]', size: 3 }],
      vertex: `${uniform('uHeight', 'uMap')}void main() { texelFetch(uHeight, i, 0); }`,
      fragment: 'uniform sampler2D _uuMap; uniform sampler2DShadow _ushadowMap[3]; void main() { texture(_uuMap, p); texture(_ushadowMap[0], q); }',
    });
    expect(c).toEqual({ vertex: 1, fragment: 4, names: ['uHeight (v)', 'uMap', 'shadowMap×3'] });
  });
  it('podobné jméno se nesplete a neznámý sampler se počítá do obou', () => {
    const c = countSamplers({ active: active('uMap', 'uGone'), vertex: `${uniform('uMapB')}void main() { t(uMapB); t(uMapB); }`, fragment: `${uniform('uMap')}void main() { t(uMap); }` });
    expect([c.vertex, c.fragment]).toEqual([1, 2]);
  });
  it('uniformy: pole celé, matice po sloupcích, malé se skládají do volných složek', () => {
    const u = (name, size, vectors, width) => ({ name, size, vectors, width });
    const c = countUniforms({
      active: [u('uMat', 1, 4, 4), u('uList[0]', 10, 1, 4), u('uCol', 1, 1, 3), u('uA', 1, 1, 1), u('uB', 1, 1, 1), u('uAt', 1, 1, 2), u('lights[0].color', 1, 1, 3)],
      vertex: 'uniform mat4 uMat; void main() { uMat; }',
      fragment: 'uniform vec4 _uuList[10]; uniform L _ulights[1]; uCol; uCol; uA; uA; uB; uB; uAt; uAt; void main() { _uuList[0]; _ulights[0]; }',
    });
    expect(c).toEqual({ vertex: 4, fragment: 13, biggest: ['uList 10'] });
  });
  it('přejmenované proměnné z Firefoxu rozliší původní zdroj', () => {
    const c = countSamplers({
      active: active('uHeight', 'uMap'),
      vertex: 'uniform sampler2D webgl_1a2b3c4d; void main() { texelFetch(webgl_1a2b3c4d, i, 0); }',
      fragment: 'uniform sampler2D webgl_5e6f7a8b; void main() { texture(webgl_5e6f7a8b, p); }',
      raw: { vertex: `${uniform('uHeight')}void main() { texelFetch(uHeight, i, 0); }`, fragment: `${uniform('uMap')}void main() { texture2D(uMap, p); }` },
    });
    expect(c).toEqual({ vertex: 1, fragment: 1, names: ['uHeight (v)', 'uMap'] });
  });
  it('selže přes 16 v jednom shaderu, ne v součtu, a u nesestaveného programu', () => {
    const p = (vertex, fragment, linked = true) => ({ vertex, fragment, linked });
    expect(overLimit([p(2, 15), p(16, 16)])).toEqual([]);
    expect(atLimit([p(2, 15), p(3, 16), p(0, 17), p(1, 16, false)])).toEqual([p(3, 16)]);
    expect(overLimit([p(0, 17), p(17, 0), p(1, 1, false)])).toHaveLength(3);
  });
});
