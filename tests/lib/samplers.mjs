// Kolik textur čte každý program WebGL, zvlášť vertexový a fragmentový shader. Mnoho karet a prohlížečů (Chrome na Windows
// i na Macu) jich ve fragmentu dovolí jen 16; softwarové WebGL v CI má 32, takže překročení samo nenahlásí.

/** nejvíc textur v jednom shaderu, které zaručuje WebGL 2 */
export const SAMPLER_LIMIT = 16;

const mentions = (source, name) => source.match(new RegExp(`(?<![A-Za-z0-9_])(?:_u)?${name}(?![A-Za-z0-9_])`, 'g'))?.length ?? 0;

/** Čte shader sampler? Deklarace je první výskyt, čtení až další. ANGLE dává jménům předponu `_u`. */
export const reads = (source, name) => mentions(source, name) > 1;

/**
 * Který stupeň uniform čte? Firefox v přeloženém shaderu jména nahrazuje (`webgl_<hash>`), pak rozhodne původní zdroj `raw`.
 * Jméno, které se nenajde nikde, se pro jistotu počítá do obou.
 */
export function stagesOf(id, { vertex, fragment, raw }) {
  for (const s of [{ vertex, fragment }, raw]) {
    const v = !!s && reads(s.vertex, id), f = !!s && reads(s.fragment, id);
    if (v || f) return [v, f];
  }
  return [true, true];
}

/**
 * Textury programu po stupních. `active` = aktivní samplery programu [{ name, size }] z getActiveUniform, `vertex` a `fragment` = přeložené zdrojáky,
 * `raw` = původní bez komentářů. Pole (stínové mapy) se počítá celé.
 */
export function countSamplers({ active, ...sources }) {
  const out = { vertex: 0, fragment: 0, names: [] };
  for (const { name, size } of active) {
    const id = name.replace(/\[0\]$/, '').split('.').pop();
    const [v, f] = stagesOf(id, sources);
    if (v) out.vertex += size;
    if (f) out.fragment += size;
    out.names.push(`${id}${size > 1 ? `×${size}` : ''}${v && f ? ' (v+f)' : v ? ' (v)' : ''}`);
  }
  return out;
}

/** nejvíc uniformových vektorů v jednom shaderu, které zaručuje WebGL 2 (mobily často víc nemají) */
export const UNIFORM_LIMIT = 224;

/**
 * Uniformové vektory programu po stupních. `active` = [{ name, size, vectors, width }]: prvků pole, vektorů na prvek a složek vektoru.
 * Menší uniformy se skládají do volných složek podobně jako v pravidlech GLSL ES, ovladač může zabrat i víc.
 */
export function countUniforms({ active, ...sources }) {
  const rows = { vertex: [0, 0, 0, 0, 0], fragment: [0, 0, 0, 0, 0] }, big = new Map();
  for (const { name, size, vectors, width } of active) {
    const id = name.replace(/[.[].*$/, ''), n = size * vectors, [v, f] = stagesOf(id, sources);
    if (v) rows.vertex[width] += n;
    if (f) { rows.fragment[width] += n; big.set(id, (big.get(id) ?? 0) + n); }
  }
  const pack = ([, one, two, three, four]) => {
    const pairs = Math.ceil(two / 2), free = three + (two % 2) * 2;
    return four + three + pairs + Math.ceil(Math.max(0, one - free) / 4);
  };
  return { vertex: pack(rows.vertex), fragment: pack(rows.fragment), biggest: [...big].filter(([, n]) => n > 3).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, n]) => `${id} ${n}`) };
}

/** Volat před `page.goto`: three.js shadery po sestavení programu maže a zdrojový text by pak nešel přečíst. */
export const keepShaders = (page) => page.addInitScript(() => { WebGL2RenderingContext.prototype.deleteShader = () => {}; });

/** Všechny programy rendereru hry, nejvíc textur ve fragmentu první, a meze prohlížeče. */
export async function samplerReport(page) {
  const { limits, programs } = await page.evaluate(() => {
    const g = window.game, gl = g.renderer.getContext(), debug = gl.getExtension('WEBGL_debug_shaders'), users = new Map();
    const samplers = new Set(Object.getOwnPropertyNames(WebGL2RenderingContext).filter((k) => /SAMPLER_(2D|3D|CUBE)/.test(k)).map((k) => gl[k]));
    const shapes = new Map(Object.getOwnPropertyNames(WebGL2RenderingContext).flatMap((k) => {
      const m = /^(?:FLOAT|INT|UNSIGNED_INT|BOOL)(?:_VEC([234])|_MAT([234])(?:x([234]))?)?$/.exec(k);
      return m ? [[gl[k], { vectors: Number(m[2] ?? 1), width: Number(m[1] ?? m[3] ?? m[2] ?? 1) }]] : [];
    }));
    g.scene.traverse((o) => {
      for (const m of [o.material, o.customDepthMaterial].flat()) for (const p of m ? g.renderer.properties.get(m).programs?.values() ?? [] : []) {
        const s = users.get(p) ?? new Set(); s.add(m.name || o.name || o.parent?.name || o.type); users.set(p, s);
      }
    });
    // přeložený zdroj už nemá vypnuté větve #if; když ho prohlížeč nedá, stačí původní bez komentářů
    const plain = (s) => (gl.getShaderSource(s) ?? '').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '');
    const source = (s) => {
      const t = debug?.getTranslatedShaderSource(s) ?? '';
      return /\bvoid\s+main\b|\bmain\s*\(/.test(t) ? t : plain(s);
    };
    return {
      limits: { fragment: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS), vertex: gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS), combined: gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS), fragmentUniforms: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS), vertexUniforms: gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS) },
      programs: g.renderer.info.programs.map((p) => {
        const active = [], values = [];
        for (let i = 0; i < gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS); i++) {
          const u = gl.getActiveUniform(p.program, i);
          if (samplers.has(u.type)) active.push({ name: u.name, size: u.size });
          else if (shapes.has(u.type)) values.push({ name: u.name, size: u.size, ...shapes.get(u.type) });
        }
        return { id: p.id, linked: gl.getProgramParameter(p.program, gl.LINK_STATUS), type: p.type, label: [...users.get(p) ?? []].slice(0, 3).join(', ') || p.name || p.type, active, values, vertex: source(p.vertexShader), fragment: source(p.fragmentShader), raw: { vertex: plain(p.vertexShader), fragment: plain(p.fragmentShader) } };
      }),
    };
  });
  return { limits, programs: programs.map(({ active, values, vertex, fragment, raw, ...p }) => ({ ...p, ...countSamplers({ active, vertex, fragment, raw }), uniforms: countUniforms({ active: values, vertex, fragment, raw }) })).sort((a, b) => b.fragment - a.fragment || b.vertex - a.vertex) };
}

/** programy, které se na běžné kartě nesestaví */
export const overLimit = (programs) => programs.filter((p) => p.fragment > SAMPLER_LIMIT || p.vertex > SAMPLER_LIMIT || !p.linked);

/** programy přesně na mezi: další textura už by na běžné kartě neprošla */
export const atLimit = (programs) => programs.filter((p) => !overLimit([p]).length && Math.max(p.fragment, p.vertex) === SAMPLER_LIMIT);

export const describeSamplers = (p) => `${p.fragment} ve fragmentu, ${p.vertex} ve vertexu: ${p.label} [${p.names.join(' ')}]`;

/** programy s nejvíc uniformy, zatím jen k výpisu */
export const mostUniforms = (programs, count = 3) => [...programs].sort((a, b) => Math.max(b.uniforms.fragment, b.uniforms.vertex) - Math.max(a.uniforms.fragment, a.uniforms.vertex)).slice(0, count);

export const describeUniforms = (p) => `${p.uniforms.fragment} vektorů ve fragmentu, ${p.uniforms.vertex} ve vertexu: ${p.label} [${p.uniforms.biggest.join(', ')}]`;
