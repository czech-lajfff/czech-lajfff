// Sčítá živé objekty WebGL2 a jejich velikost v bajtech (odhad podle vnitřního formátu, bez režie ovladače).
// Funkce se vkládá do stránky přes addInitScript, proto nesmí sahat mimo sebe. Výsledek je v window.__gpu.live.
export function trackGpu({ audit = false } = {}) {
  const gl = globalThis.WebGL2RenderingContext?.prototype;
  if (!gl) return;
  // slabé odkazy: objekt, který hra zahodila bez dispose, nesmí měření držet naživu
  const records = new WeakMap(), refs = new Set();
  const live = {
    get: (object) => records.get(object), has: (object) => records.has(object),
    set: (object, record) => { if (!records.has(object)) refs.add(new WeakRef(object)); records.set(object, record); },
    delete: (object) => { if (object) records.delete(object); },
  };
  let owner = '', epoch = 0;
  const stack = () => {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 28;
    const trace = new Error().stack;
    Error.stackTraceLimit = limit;
    return trace?.split('\n').slice(2)
      .map(line => line.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+\//g, ''))
      .filter(line => !line.includes('<anonymous>') && !/^(?:Object\.)?(?:identify|texture|level|storage)\b/.test(line))
      .slice(0, 17).join(' < ') ?? '';
  };
  const identify = (record, operation, details) => {
    if (audit && !record.allocation) record.allocation = { owner, operation, details, stack: stack() };
  };
  const entries = () => [...refs].flatMap((ref) => {
    const object = ref.deref(), record = object && records.get(object);
    if (!record) refs.delete(ref);
    return record ? [[object, record]] : [];
  });
  // kreslené buffery: atributy a indexy navázané v právě aktivním VAO
  const bound = new WeakMap();
  window.__gpu = { entries, drawn: (context) => [...(bound.get(context)?.get(of(context).vao ?? context)?.values() ?? [])].filter((buffer) => live.has(buffer)) };
  if (audit) Object.assign(window.__gpu, installImageOrigins(), {
    withOwner(name, run) {
      const previous = owner;
      owner = name;
      try { return run(); }
      finally { owner = previous; }
    },
    beginWindow() { epoch++; },
    usage(record) {
      if (record.kind !== 'geometrie') return 'nesledováno';
      return record.lastDraw === epoch ? 'kreslený v okně' : record.lastDraw === undefined ? 'bez záznamu kreslení' : 'mimo okno';
    },
  });
  function installImageOrigins() {
    if (typeof document === 'undefined') return { imageOrigin: () => undefined };
    const blobs = new Map(), create = URL.createObjectURL;
    URL.createObjectURL = function (blob) {
      const url = create.call(this, blob);
      if (blob?.type?.startsWith('image/') && globalThis.crypto?.subtle) {
        const origin = { stack: stack(), size: blob.size, type: blob.type };
        blobs.set(url, origin);
        blob.arrayBuffer().then(bytes => crypto.subtle.digest('SHA-256', bytes)).then(digest => {
          origin.sha256 = [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
        }).catch(() => {});
      }
      return url;
    };
    return { imageOrigin: url => blobs.get(url) };
  }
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
      live.set(object, record = { kind: 'textury', shape: '', levels, bytes: () => [...levels.values()].reduce((total, level) => total + level.bytes, 0) });
    }
    return record;
  };
  const level = (s, target, index, width, height, depth, bytes, operation, details) => {
    const record = texture(s, target);
    if (!record) return;
    identify(record, operation, details);
    record.levels.set(`${target}:${index}`, { width, height, depth, bytes });
    if (index === 0) record.shape = `${width}×${height}${depth > 1 ? `×${depth}` : ''}`;
  };
  wrap('activeTexture', (s, [unit]) => { s.unit = unit; });
  wrap('bindTexture', (s, [target, object]) => { s.textures.set(`${s.unit}:${target}`, object); });
  wrap('texImage2D', (s, a) => {
    const [target, index, format] = a;
    const source = a.length === 6 ? a[5] : null;
    const width = source ? source.videoWidth || source.naturalWidth || source.width : a[3];
    const height = source ? source.videoHeight || source.naturalHeight || source.height : a[4];
    level(s, target, index, width, height, 1, width * height * perTexel(format, source ? a[4] : a[7]), 'texImage2D', { target, format, image: source?.currentSrc || source?.src || '' });
  });
  wrap('texImage3D', (s, [target, index, format, w, h, d, , , type]) => level(s, target, index, w, h, d, w * h * d * perTexel(format, type), 'texImage3D', { target, format, type }));
  if (audit) wrap('texSubImage2D', (s, args) => {
    const source = args.length === 7 ? args[6] : args[8];
    const image = source?.currentSrc || source?.src;
    if (!image) return;
    const record = texture(s, args[0]);
    if (record?.allocation) record.allocation.details.image = image;
  });
  const storage = (s, target, levels, format, w, h, d) => {
    const record = texture(s, target);
    if (!record) return;
    record.immutable = true;
    const faces = target === 0x8513 ? 6 : 1;
    for (let i = 0; i < levels; i++) {
      const [lw, lh, ld] = [Math.max(1, w >> i), Math.max(1, h >> i), target === 0x806F ? Math.max(1, d >> i) : d];
      level(s, target, i, lw, lh, ld, lw * lh * ld * faces * perTexel(format), 'texStorage', { target, format, levels });
    }
  };
  wrap('texStorage2D', (s, [target, levels, format, w, h]) => storage(s, target, levels, format, w, h, 1));
  wrap('texStorage3D', (s, [target, levels, format, w, h, d]) => storage(s, target, levels, format, w, h, d));
  wrap('compressedTexImage2D', (s, [target, index, format, w, h, , data]) => level(s, target, index, w, h, 1, typeof data === 'number' ? data : data.byteLength, 'compressedTexImage2D', { target, format }));
  wrap('compressedTexImage3D', (s, [target, index, format, w, h, d, , data]) => level(s, target, index, w, h, d, typeof data === 'number' ? data : data.byteLength, 'compressedTexImage3D', { target, format }));
  if (gl.texParameteri) wrap('texParameteri', (s, [target, pname, value]) => {
    if (pname !== 0x813C && pname !== 0x813D) return; // TEXTURE_BASE_LEVEL / TEXTURE_MAX_LEVEL
    const record = texture(s, target);
    if (!record) return;
    if (pname === 0x813C) record.baseLevel = value;
    else record.maxLevel = value;
  });
  wrap('generateMipmap', (s, [target]) => {
    const record = texture(s, target);
    if (!record || record.immutable) return;
    const baseLevel = record.baseLevel ?? 0;
    for (const [key, base] of record.levels) {
      const [side, index] = key.split(':').map(Number);
      if (index !== baseLevel || face(side) !== target || !base.width || !base.height || !base.depth) continue;
      const volume = target === 0x806F, bytesPerTexel = base.bytes / (base.width * base.height * base.depth);
      const last = Math.min(record.maxLevel ?? Infinity,
        baseLevel + Math.floor(Math.log2(Math.max(base.width, base.height, volume ? base.depth : 1))));
      for (let i = baseLevel + 1; i <= last; i++) {
        const scale = 2 ** (i - baseLevel);
        const width = Math.max(1, Math.floor(base.width / scale));
        const height = Math.max(1, Math.floor(base.height / scale));
        const depth = volume ? Math.max(1, Math.floor(base.depth / scale)) : base.depth;
        record.levels.set(`${side}:${i}`, { width, height, depth, bytes: Math.round(width * height * depth * bytesPerTexel) });
      }
    }
  });
  wrap('deleteTexture', (s, [object]) => live.delete(object));
  wrap('bindVertexArray', (s, [vao]) => { s.vao = vao; });
  const deleteVao = gl.deleteVertexArray;
  gl.deleteVertexArray = function (vao) {
    if (vao) {
      const s = of(this);
      bound.get(this)?.delete(vao);
      s.enabled?.delete(vao);
      s.elements.delete(vao);
      // smazání aktivního VAO přepne WebGL na výchozí
      if (s.vao === vao) s.vao = null;
    }
    return deleteVao.call(this, vao);
  };
  // co má každé VAO navázané teď: podle pozice atributu (klíč) a indexu ('elements'), přepis nahradí dřívější buffer
  const use = (context, s, slot, object) => {
    let vaos = bound.get(context);
    if (!vaos) bound.set(context, vaos = new WeakMap());
    // výchozí VAO je `null`, to WeakMap za klíč nevezme
    let slots = vaos.get(s.vao ?? context);
    if (!slots) vaos.set(s.vao ?? context, slots = new Map());
    if (object) slots.set(slot, object); else slots.delete(slot);
  };
  for (const name of ['vertexAttribPointer', 'vertexAttribIPointer']) {
    const original = gl[name];
    gl[name] = function (...args) {
      const s = of(this);
      use(this, s, args[0], s.buffers.get(0x8892));
      return original.apply(this, args);
    };
  }
  if (audit) {
    for (const [name, on] of [['enableVertexAttribArray', true], ['disableVertexAttribArray', false]]) {
      const original = gl[name];
      gl[name] = function (slot) {
        const s = of(this), vaos = s.enabled ??= new WeakMap(), vao = s.vao ?? this;
        let slots = vaos.get(vao);
        if (!slots) { slots = new Set(); vaos.set(vao, slots); }
        if (on) slots.add(slot); else slots.delete(slot);
        return original.call(this, slot);
      };
    }
    const mark = (context, indexed) => {
      const s = of(context), vao = s.vao ?? context, slots = bound.get(context)?.get(vao), enabled = s.enabled?.get(vao);
      if (!slots) return;
      for (const [slot, buffer] of slots) {
        if (slot === 'elements' ? !indexed : !enabled?.has(slot)) continue;
        const record = live.get(buffer);
        if (!record) continue;
        record.lastDraw = epoch;
        if (owner && !record.drawOwner) record.drawOwner = owner;
      }
    };
    for (const [name, indexed, countAt, instancesAt] of [
      ['drawArrays', false, 2, null], ['drawElements', true, 1, null], ['drawRangeElements', true, 3, null],
      ['drawArraysInstanced', false, 2, 3], ['drawElementsInstanced', true, 1, 4],
    ]) {
      const original = gl[name];
      if (!original) continue;
      gl[name] = function (...args) {
        const result = original.apply(this, args);
        if (args[countAt] > 0 && (instancesAt === null || args[instancesAt] > 0)) mark(this, indexed);
        return result;
      };
    }
    const hooked = new WeakSet(), getExtension = gl.getExtension;
    if (getExtension) gl.getExtension = function (name) {
      const extension = getExtension.call(this, name);
      if (name.toLowerCase() !== 'webgl_multi_draw' || !extension || hooked.has(extension)) return extension;
      hooked.add(extension);
      const context = this;
      for (const [method, indexed, atInst, atDraws] of [
        ['multiDrawArraysWEBGL', false, null, 5], ['multiDrawElementsWEBGL', true, null, 6],
        ['multiDrawArraysInstancedWEBGL', false, 5, 7], ['multiDrawElementsInstancedWEBGL', true, 6, 8],
      ]) {
        const original = extension[method];
        if (!original) continue;
        extension[method] = function (...args) {
          const result = original.apply(this, args);
          const counts = indexed ? 1 : 3;
          for (let i = 0; i < args[atDraws]; i++) {
            if (args[counts][args[counts + 1] + i] <= 0) continue;
            if (atInst !== null) {
              if (args[atInst][args[atInst + 1] + i] <= 0) continue;
            }
            mark(context, indexed);
            break;
          }
          return result;
        };
      }
      return extension;
    };
  }
  wrap('bindBuffer', function (s, [target, object]) {
    if (target === 0x8893) s.elements.set(s.vao, object);
    else s.buffers.set(target, object);
  });
  const bindElements = gl.bindBuffer;
  gl.bindBuffer = function (target, object) {
    bindElements.call(this, target, object);
    if (target === 0x8893) use(this, of(this), 'elements', object);
  };
  wrap('bufferData', (s, [target, data, usage, offset, length]) => {
    const object = target === 0x8893 ? s.elements.get(s.vao) : s.buffers.get(target);
    if (!object) return;
    const bytes = typeof data === 'number' ? data : length ? length * data.BYTES_PER_ELEMENT : (data?.byteLength ?? 0) - (offset ?? 0) * (data?.BYTES_PER_ELEMENT ?? 1);
    // odkud se velký buffer nahrál, pro ty, které se nikdy nekreslí (čitelné s `vite build --minify false`)
    const from = bytes >= 512 * 1024 ? new Error().stack.split('\n').slice(2, 14).map((l) => l.trim().replace(/^at /, '').replace(/ \(?https?:\/\/[^/]+\//, ' ').replace(/:\d+\)?$/, '')).filter((l) => !/WebGL(Attributes|Objects|BindingStates|Geometries|Renderer)|^(updateBuffer|createBuffer|update|Object\.update)\b/.test(l)).slice(0, 4).join(' < ') : '';
    const previous = live.get(object);
    const record = { kind: 'geometrie', shape: '', from, source: typeof data === 'object' && data ? new WeakRef(data) : null, bytes: () => bytes };
    if (audit) {
      record.allocation = previous?.allocation;
      record.drawOwner = previous?.drawOwner;
      record.lastDraw = previous?.lastDraw;
      identify(record, 'bufferData', { target, usage, type: data?.constructor?.name ?? typeof data });
    }
    live.set(object, record);
  });
  wrap('deleteBuffer', (s, [object]) => live.delete(object));
  wrap('bindRenderbuffer', (s, [, object]) => { s.rb = object; });
  const renderbuffer = (s, samples, format, w, h) => {
    if (!s.rb) return;
    const bytes = w * h * perTexel(format) * Math.max(1, samples);
    const record = { kind: 'renderbuffery', shape: `${w}×${h}×${samples} vzorků`, bytes: () => bytes };
    identify(record, samples ? 'renderbufferStorageMultisample' : 'renderbufferStorage', { samples, format });
    live.set(s.rb, record);
  };
  wrap('renderbufferStorage', (s, [, format, w, h]) => renderbuffer(s, 0, format, w, h));
  wrap('renderbufferStorageMultisample', (s, [, samples, format, w, h]) => renderbuffer(s, samples, format, w, h));
  wrap('deleteRenderbuffer', (s, [object]) => live.delete(object));
}
