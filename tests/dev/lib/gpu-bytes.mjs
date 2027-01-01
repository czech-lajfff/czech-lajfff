// Sčítá živé objekty WebGL2 a jejich velikost v bajtech (odhad podle vnitřního formátu, bez režie ovladače).
// Funkce se vkládá do stránky přes addInitScript, proto nesmí sahat mimo sebe. Výsledek je v window.__gpu.live.
export function trackGpu() {
  const gl = globalThis.WebGL2RenderingContext?.prototype;
  if (!gl) return;
  // slabé odkazy: objekt, který hra zahodila bez dispose, nesmí měření držet naživu
  const records = new WeakMap(), refs = new Set();
  const live = {
    get: (object) => records.get(object),
    set: (object, record) => { if (!records.has(object)) refs.add(new WeakRef(object)); records.set(object, record); },
    delete: (object) => { if (object) records.delete(object); },
  };
  const entries = () => [...refs].flatMap((ref) => {
    const object = ref.deref(), record = object && records.get(object);
    if (!record) refs.delete(ref);
    return record ? [[object, record]] : [];
  });
  window.__gpu = { entries };
  // bajty na texel; neuvedené velikostní formáty a osmibitové RGB(A) berou 4
  const SIZE = {
    0x8229: 1, 0x822B: 2, 0x822D: 2, 0x822F: 4, 0x881A: 8, 0x881B: 8, 0x8814: 16, 0x8815: 16, 0x822E: 4, 0x8230: 8,
    0x8D62: 2, 0x8056: 2, 0x8057: 2, 0x81A5: 2, 0x8D48: 1, 0x8236: 4, 0x8D70: 16, 0x8234: 2, 0x8232: 1, 0x8231: 1,
  };
  const perTexel = (format, type) => {
    if (SIZE[format]) return SIZE[format];
    const channels = { 0x1903: 1, 0x8227: 2, 0x1906: 1, 0x1909: 1, 0x190A: 2 }[format];
    if (channels === undefined) return type === 0x1406 ? 16 : type === 0x8D61 || type === 0x140B ? 8 : 4;
    return channels * (type === 0x1406 ? 4 : type === 0x8D61 || type === 0x140B ? 2 : 1);
  };
  const state = new WeakMap();
  const of = (context) => {
    let s = state.get(context);
    if (!s) state.set(context, s = { unit: 0, textures: new Map(), buffers: new Map(), rb: null, vao: null, elements: new Map() });
    return s;
  };
  const wrap = (name, after) => {
    const original = gl[name];
    gl[name] = function (...args) {
      const result = original.apply(this, args);
      after(of(this), args, result);
      return result;
    };
  };
  const face = (target) => target >= 0x8515 && target <= 0x851A ? 0x8513 : target;
  const texture = (s, target) => {
    const object = s.textures.get(`${s.unit}:${face(target)}`);
    if (!object) return null;
    let record = live.get(object);
    if (!record) {
      const levels = new Map();
      live.set(object, record = { kind: 'textury', shape: '', levels, bytes: () => [...levels.values()].reduce((a, b) => a + b, 0) });
    }
    return record;
  };
  const level = (s, target, index, width, height, depth, bytes) => {
    const record = texture(s, target);
    if (!record) return;
    record.levels.set(`${target}:${index}`, bytes);
    if (index === 0) record.shape = `${width}×${height}${depth > 1 ? `×${depth}` : ''}`;
  };
  wrap('activeTexture', (s, [unit]) => { s.unit = unit; });
  wrap('bindTexture', (s, [target, object]) => { s.textures.set(`${s.unit}:${target}`, object); });
  wrap('texImage2D', (s, a) => {
    const [target, index, format] = a;
    const source = a.length === 6 ? a[5] : null;
    const width = source ? source.videoWidth || source.naturalWidth || source.width : a[3];
    const height = source ? source.videoHeight || source.naturalHeight || source.height : a[4];
    level(s, target, index, width, height, 1, width * height * perTexel(format, source ? a[4] : a[7]));
  });
  wrap('texImage3D', (s, [target, index, format, w, h, d, , , type]) => level(s, target, index, w, h, d, w * h * d * perTexel(format, type)));
  const storage = (s, target, levels, format, w, h, d) => {
    const faces = target === 0x8513 ? 6 : 1;
    for (let i = 0; i < levels; i++) {
      const [lw, lh, ld] = [Math.max(1, w >> i), Math.max(1, h >> i), target === 0x806F ? Math.max(1, d >> i) : d];
      level(s, target, i, lw, lh, ld, lw * lh * ld * faces * perTexel(format));
    }
  };
  wrap('texStorage2D', (s, [target, levels, format, w, h]) => storage(s, target, levels, format, w, h, 1));
  wrap('texStorage3D', (s, [target, levels, format, w, h, d]) => storage(s, target, levels, format, w, h, d));
  wrap('compressedTexImage2D', (s, [target, index, , w, h, , data]) => level(s, target, index, w, h, 1, typeof data === 'number' ? data : data.byteLength));
  wrap('compressedTexImage3D', (s, [target, index, , w, h, d, , data]) => level(s, target, index, w, h, d, typeof data === 'number' ? data : data.byteLength));
  wrap('generateMipmap', (s, [target]) => {
    const record = texture(s, target);
    if (!record) return;
    const base = [...record.levels].filter(([key]) => key.endsWith(':0'));
    for (const [key, bytes] of base) record.levels.set(`${key.slice(0, -2)}:mip`, Math.round(bytes / 3));
  });
  wrap('deleteTexture', (s, [object]) => live.delete(object));
  wrap('bindVertexArray', (s, [vao]) => { s.vao = vao; });
  wrap('bindBuffer', (s, [target, object]) => {
    if (target === 0x8893) s.elements.set(s.vao, object);
    else s.buffers.set(target, object);
  });
  wrap('bufferData', (s, [target, data, , offset, length]) => {
    const object = target === 0x8893 ? s.elements.get(s.vao) : s.buffers.get(target);
    if (!object) return;
    const bytes = typeof data === 'number' ? data : length ? length * data.BYTES_PER_ELEMENT : (data?.byteLength ?? 0) - (offset ?? 0) * (data?.BYTES_PER_ELEMENT ?? 1);
    live.set(object, { kind: 'geometrie', shape: '', source: typeof data === 'object' && data ? new WeakRef(data) : null, bytes: () => bytes });
  });
  wrap('deleteBuffer', (s, [object]) => live.delete(object));
  wrap('bindRenderbuffer', (s, [, object]) => { s.rb = object; });
  const renderbuffer = (s, samples, format, w, h) => {
    const bytes = w * h * perTexel(format) * Math.max(1, samples);
    if (s.rb) live.set(s.rb, { kind: 'renderbuffery', shape: `${w}×${h}×${samples} vzorků`, bytes: () => bytes });
  };
  wrap('renderbufferStorage', (s, [, format, w, h]) => renderbuffer(s, 0, format, w, h));
  wrap('renderbufferStorageMultisample', (s, [, samples, format, w, h]) => renderbuffer(s, samples, format, w, h));
  wrap('deleteRenderbuffer', (s, [object]) => live.delete(object));
}
