import { crossings, eaves, paired, meshes, additions, patches } from './iprPreciseCut.mjs';

// IPRP v12. Hlavička IPRP a IPRC, původní mezilehlá data, potom
// jeden proud tabulek IPRC a přesných bloků včetně nových místních střech.
// Rozměry určují připnuté specifikace. Dekódování nerozbaluje další v12.
export const LOCAL_VERSION = 12;

function check(ok) {
  if (!ok) throw new Error('Neplatný místní blok IPRP.');
}

// Adaptivní aritmetický kód po bitech. Každý sloupec má vlastní
// strom četností podle již známého prefixu bajtu. Interval je uzavřený.
// Při společném nejvyšším bajtu jej zapíšeme a doplníme zprava 8 bitů.
function stream(input, shared, dense, prediction, context, lattice, opposite) {
  // v14. Trojice sdílejí hrany a často pokračují stejnou posloupností
  // odkazů. Pravděpodobnost z kratší historie je předpovědí pro delší
  // (váha 16 bitů). Řídká tabulka roste jen podle již přečtených bitů.
  const history = new Map();
  // Zápis i čtení v16 pracují se stejnou omezenou tabulkou. Při
  // kolizi ponecháme celý klíč a po osmi pokusech použijeme původní Map.
  const table = context ? new Float64Array(131072) : null;
  const counts = context ? new Uint32Array(2 * table.length) : null;
  let trail = 0, recent = 0, pairs = 0, horizontal = 0;
  // Jeden průchod řídkou tabulkou na bit. Čítače zvýšíme až po
  // určení bitu, při čtení i zápisu tedy využijeme totožný kontext.
  const counters = [];
  function predict(keys, path, value, i) {
    let prob = .5;
    contexts: for (let j = 0; j < keys.length; j++) {
      const key = keys[j], id = 256 * key + path;
      const weight = key < 48 ? 1 : !context ? 16 : key < 30000 ? 36 : 12;
      if (table) {
        let p = Math.imul(id ^ (id / 65536), 0x9e3779b1) >>> 15;
        for (let n = 0; n < 8; n++) {
          if (!table[p] || table[p] === id) {
            table[p] = id;
            const a = counts[2 * p], b = counts[2 * p + 1];
            if (a || b) prob = (a + weight * prob) / (a + b + weight);
            counters[j] = 2 * p;
            continue contexts;
          }
          p = (p + 1) & (table.length - 1);
        }
      }
      let pair = history.get(id);
      if (!pair) history.set(id, pair = [0, 0]);
      else {
        prob = (pair[0] + weight * prob) / (pair[0] + pair[1] + weight);
      }
      counters[j] = pair;
    }
    const mid = low + Math.floor((high - low) * prob);
    const bit = input ? Number(code > mid) : (value >>> i) & 1;
    for (let j = 0; j < keys.length; j++) {
      const pair = counters[j];
      if (typeof pair === 'number') counts[pair + bit]++;
      else pair[bit]++;
    }
    if (bit) low = mid + 1;
    else high = mid;
    return bit;
  }
  const zero = new Uint32Array((opposite ? 89 : lattice ? 49 : 48) * 256).fill(1), one = zero.slice();
  let low = 0, high = 0xffffffff, code = 0, at = 0;
  const out = [];
  function shift() {
    check(at < input.length);
    code = (code * 256 + input[at++]) >>> 0;
  }
  if (input) for (let i = 0; i < 4; i++) shift();
  function byte(column, value, rank = false, kind = 0) {
    // 255 (nový vrchol) je nejčastější symbol. Po přesunu na nulu
    // má společný prefix s odkazy na nejbližší vrcholy. Nový blok
    // už předává přímo pořadí s nulou pro první použití.
    const index = dense && column >= 13 && column <= 30;
    const phase = Math.floor((column - 13) / 6);
    // v15. U svislých hran se XZ často opakuje, zatímco Y se mění.
    // Pro každý odkaz rozlišujeme nový bod a tři třídy vzdálenosti
    // v tabulce. Dvě předchozí dvojice XZ/Y tedy zabírají osm bitů.
    // Klíče od 17000 výš nesdílejí historii s indexy trojúhelníků.
    const keys = prediction && column === 0 ? [0, 17000 + (pairs % 16), 18000 + pairs] :
      prediction && column === 1 ? [1, 20000 + horizontal, 21000 + (pairs % 16) * 4 + horizontal, 23000 + pairs * 4 + horizontal] :
      index ? [
        13, 50 + phase, 100 + column,
        200 + phase * 64 + recent % 64,
        500 + phase * 512 + recent % 512,
        2200 + phase * 4096 + recent
      ] : dense && column === 12 ? [12, 15000 + recent % 8] : null;
    if (index && !rank) value = (value + 1) & 255;
    // v16. Šest předchozích symbolů po čtyřech bitech, společně i
    // přes hranice bloků. Krátká historie navíc rozlišuje druh líce
    // IPRC. Řídké kontexty mají vlastní nesouvisející rozsahy klíčů.
    if (context && index) {
      keys.push(30000 + kind * 16384 + phase * 4096 + recent,
        100000 + phase * 65536 + (trail & 65535),
        300000 + phase * 16777216 + trail);
    } else if (context && column === 12) {
      keys.push(60000000 + (trail & 255), 61000000 + (trail & 65535));
    }
    if (opposite && column < 2 && byte.type !== undefined) {
      keys.splice(1, 0, 90000000 + column * 16 + byte.type);
      keys.splice(3, 0, 91000000 + column * 1024 + 64 * byte.type + pairs % 16 * 4 + horizontal);
    }
    let path = 1;
    for (let i = 7; i >= 0; i--) {
      if (keys) path = path * 2 + predict(keys, path, value, i);
      else {
        const p = 256 * column + path;
        // U spodních bitů souřadnic je rozdělení blízké rovnoměrnému.
        // Ve v13 má proto každá větev stromu navíc čtyři počáteční výskyty.
        const fine = column === 8 || column === 34 || column === 45 ||
          (i < 4 && (column === 42 || column === 35 || column === 9 || column === 36 || column === 31));
        // Spodní bajty XZ mají téměř rovnoměrné rozdělení i mezi bloky.
        const tail = column >= 80 && column <= 88 && path >= 1 << (88 - column);
        const weight = tail || (prediction && (column === 8 || column === 34 || column === 35)) ? 256 : shared && fine ? 8 : 0;
        const mid = low + Math.floor((high - low) * (zero[p] + weight) / (zero[p] + one[p] + 2 * weight));
        const bit = input ? Number(code > mid) : (value >>> i) & 1;
        if (bit) { low = mid + 1; one[p] += 2; }
        else { high = mid; zero[p] += 2; }
        path = path * 2 + bit;
      }
      while ((low >>> 24) === (high >>> 24)) {
        if (input) shift();
        else out.push(low >>> 24);
        low = (low << 8) >>> 0;
        high = ((high << 8) | 255) >>> 0;
      }
    }
    const result = path - 256;
    if (prediction && column === 0) horizontal = Math.min(result, 3);
    else if (prediction && column === 1) pairs = (pairs % 16) * 16 + 4 * horizontal + Math.min(result, 3);
    else if (keys) recent = (recent % 512) * 8 + Math.min(result, 7);
    if (context && keys) trail = (trail % 1048576) * 16 + Math.min(result, 15);
    return index && !rank ? (result + 255) & 255 : result;
  }
  function finish() {
    if (input) check(code === low && at === input.length);
    else return Uint8Array.from([...out, low >>> 24, low >>> 16, low >>> 8, low]);
  }
  byte.context = context;
  byte.shared = shared;
  byte.prediction = prediction;
  return { byte, finish };
}

function indices(byte, data, at, length, flags) {
  let last = 0;
  for (let j = 0; j < length; j++) {
    // Pozice v trojici a předchozí odkaz. 255 označuje nový vrchol v IPRC v2.
    const column = 13 + (j % 3) * 6 + (last === 255 ? 5 : Math.min(last, 4));
    last = byte(column, data[at + j], false, flags ? flags[Math.floor(j / 3)] & 3 : 0);
    data[at + j] = last;
  }
}

// Vrcholy se opakují ve stejné vodorovné poloze i v několika výškách.
// Pozice i výšky se odkazují zvlášť, vždy jen uvnitř jednoho domu.
// Hodnota 255 u dlouhých tabulek uvádí druhý bajt. Rozsah
// 0 až 509 stačí i na odkaz na poslední opakovanou souřadnici.
function rankCode(byte, column, value, large) {
  if (!large) return byte(column, value);
  const low = byte(column, Math.min(value, 255), true);
  return low < 255 ? low : 255 + byte(44, value - 255);
}

// V22. Odkazy už mají původní pořadí líců. Po dvou lineárních
// průchodech má každý bod nejvýše jednu předpověď z dřívější trojice.
// Známe všechna tři čísla bodů, nikoli jejich souřadnice z jiného bloku.
function opposites(n, refs, types, wide) {
  const edges = new Map(), kind = new Uint8Array(n), basis = new Array(n);
  for (let j = 0; j < refs.length; j += 3) for (let k = 0; k < 3; k++) {
    const a = refs[j+k], b = refs[j+(k+1)%3], c = refs[j+(k+2)%3];
    check(a < n && a !== b && a !== c);
    edges.set(a*n + b, c);
    if ((types[j/3] >> (wide ? 3 : 0)) === 2) kind[c] |= 1;
    if (a < c && b < c) kind[c] |= 2;
  }
  for (const [key, c] of edges) {
    const a = Math.floor(key/n), b = key%n, d = edges.get(b*n + a);
    if (!basis[c] && c > a && c > b && c > d) basis[c] = [a, b, d];
  }
  return { kind, basis };
}

// Nejvyšší bit vyplývá z délky. Neúplný poslední bajt má vlastní sloupec.
function remainder(byte, column, zig, limit) {
  const length = byte(column, 32 - Math.clz32(zig));
  check(length <= limit);
  let value = length ? 2 ** (length - 1) : 0;
  for (let bit = length - 2; bit >= 0; bit -= 8) {
    const shift = Math.max(0, bit - 7), size = Math.min(8, bit + 1);
    const bits = byte(80 + size, (zig >>> shift) & ((1 << size) - 1));
    check(bits < 1 << size);
    value += bits * 2 ** shift;
  }
  return value;
}

function positions(byte, n, read, write, wide = false, links) {
  const prior = links ? [] : undefined;
  const horizontal = [], levels = [];
  const previous = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const point = [0, 1, 2].map(c => read(i, c));
    const same = p => p[0] === point[0] && p[2] === point[2];
    if (byte.opposite) byte.type = links ? links.kind[i] : 0;
    const h = rankCode(byte, 0, horizontal.findIndex(same) + 1, n > 255) - 1;
    const v = rankCode(byte, 1, levels.indexOf(point[1]) + 1, n > 255) - 1;
    check(h < horizontal.length && v < levels.length);
    let pred = previous;
    if (h < 0 && links && links.basis[i]) {
      const [a, b, d] = links.basis[i];
      const alt = previous.map((_, j) => prior[a][j] + prior[b][j] - prior[d][j]);
      const cost = p => Math.max(1, Math.abs(point[0] - p[0])) * Math.max(1, Math.abs(point[2] - p[2]));
      const use = byte(wide ? 50 : 51, Number(cost(alt) * 8 < cost(previous)));
      check(use <= 1);
      if (use) pred = alt;
    }
    for (let c = 0; c < 3; c++) {
      const y = Number(c === 1), rank = y ? v : h;
      if (rank >= 0) point[c] = y ? levels[v] : horizontal[h][c];
      else {
        const ref = y ? previous[c] : pred[c];
        const delta = point[c] - ref;
        const d = wide ? delta : (delta << 16) >> 16;
        const zig = (d << 1) ^ (d >> 31);
        let packed;
        if (byte.opposite && i) {
          const column = 52 + (wide ? 4 : 0) + 2*y + (byte.type & 1) + (pred !== previous && !y ? 8 : 0);
          packed = remainder(byte, column, zig, wide && !y ? 29 : 16);
        } else {
          const hi = byte(byte.shared && wide && !y ? 42 : (i ? 6 : 10) + y, zig >>> 8);
          packed = hi * 256 + byte(byte.context && !wide && !y && i ? 45 : 8 + y, zig);
          if (wide && !y) packed += byte(32, zig >>> 16) * 65536 + byte(33, zig >>> 24) * 16777216;
        }
        const value = ref + ((packed >>> 1) ^ -(packed & 1));
        point[c] = wide ? value : value & 65535;
      }
      write(i, c, point[c], previous[c]);
      previous[c] = point[c];
    }
    check(horizontal.findIndex(same) === h && levels.indexOf(point[1]) === v);
    if (h >= 0) horizontal.splice(h, 1);
    if (v >= 0) levels.splice(v, 1);
    prior?.push(point);
    horizontal.unshift(point);
    levels.unshift(point[1]);
  }
}

// v18. Staré IPRC čísluje body před triangulací. Převedeme odkazy
// do pořadí prvního použití jako u novějších bloků. Každý dům má
// vlastní permutaci, ale souřadnice a topologii předpovídáme společně.
// Při návratu obnovíme i původní značky 255 (následník maxima).
function orderedCompact(byte, bytes, rows, coords, flags, faces, encode) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let offset = flags + faces;
  const blocks = rows.map((n, i) => {
    const length = 3 * view.getUint16(6 * i + 4, true);
    const refs = bytes.subarray(offset, offset + length);
    offset += length;
    const remaining = Array.from({ length: n }, (_, j) => j);
    const order = new Uint8Array(n);
    const recent = Uint8Array.from(remaining);
    function remap() {
      const first = new Uint8Array(n).fill(255);
      let next = 0, top = 0;
      for (let j = 0; j < refs.length; j++) {
        const r = refs[j];
        const id = encode ? (r === 255 ? top : recent[r]) : order[r];
        check(id < n);
        const rank = recent.indexOf(id);
        const code = id === top ? 255 : rank;
        if (first[id] === 255) {
          if (encode) order[next] = id;
          first[id] = next++;
        }
        check(r === (encode ? code : first[id]));
        check(j % 3 === 0 || (id !== recent[0] && (j % 3 === 1 || id !== recent[1])));
        refs[j] = encode ? first[id] : code;
        recent.copyWithin(1, 0, rank);
        recent[0] = id;
        top = Math.max(top, id + 1);
      }
      check(next === n);
    }
    if (encode) remap();
    // Po odebrání prvního zbývajícího indexu často následuje další.
    let last = 0;
    for (let j = 0; j < n; j++) {
      last = byte(last ? 46 : 47, encode ? remaining.indexOf(order[j]) : 0);
      check(last < remaining.length);
      order[j] = remaining.splice(last, 1)[0];
    }
    return { order, refs, remap };
  });

  function topology() {
    for (let i = flags; i < flags + faces; i++) bytes[i] = byte(12, bytes[i]);
    for (const { order, refs, remap } of blocks) {
      encodeIndices(byte, encode && byte.opposite ? refs.slice() : refs, order.length, encode);
      if (!encode && !byte.opposite) remap();
    }
  }
  if (byte.opposite) topology();
  let face = flags;
  let at = rows.length * 6;
  for (const { order, refs, remap } of blocks) {
    const xyz = new Uint16Array(3 * order.length);
    // Rozdíly v IPRC jsou modulo 65536 v původním pořadí.
    if (encode) for (let j = 0; j < xyz.length; j++) {
      const code = bytes[at + j] + 256 * bytes[at + j + coords];
      xyz[j] = (j < 3 ? 0 : xyz[j - 3]) + ((code >>> 1) ^ -(code & 1));
    }
    positions(byte, order.length, (i, c) => xyz[3 * order[i] + c],
      (i, c, value) => { xyz[3 * order[i] + c] = value; }, false,
      byte.opposite && opposites(order.length, refs, bytes.subarray(face, face + refs.length / 3), false));
    face += refs.length / 3;
    if (byte.opposite && !encode) remap();
    if (!encode) for (let j = 0; j < xyz.length; j++) {
      const d = ((xyz[j] - (j < 3 ? 0 : xyz[j - 3])) << 16) >> 16;
      const code = (d << 1) ^ (d >> 15);
      bytes[at + j] = code;
      bytes[at + j + coords] = code >>> 8;
    }
    at += xyz.length;
  }
  if (!byte.opposite) topology();
}

function compact(byte, bytes, count, encode) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const end = count * 6;
  let coords = 0, faces = 0;
  const rows = [];
  for (let i = 0; i < end; i += 6) {
    for (let j = 0; j < 6; j++) {
      // Ve v13 odvozujeme spodní bajt slotu od předchozího slotu
      // a počet líců od počtu vrcholů, vždy modulo 256.
      const prev = !byte.shared ? 0 : j === 0 && i ? bytes[i - 6] : j === 4 ? bytes[i + 2] : 0;
      bytes[i + j] = byte(byte.shared && j >= 4 ? j + 36 : j + 2, (bytes[i + j] - prev) & 255) + prev;
    }
    const nv = data.getUint16(i + 2, true), nt = data.getUint16(i + 4, true);
    check(nv >= 3 && nv <= 255 && nt > 0);
    coords += nv * 3;
    faces += nt;
    rows.push(nv);
  }
  const flags = end + coords * 2;
  check(flags + faces * 4 === bytes.length);
  if (byte.ordered) return orderedCompact(byte, bytes, rows, coords, flags, faces, encode);
  let at = end;
  for (const n of rows) {
    const last = [0, 0, 0];
    positions(byte, n, (i, c) => {
      const p = at + i * 3 + c;
      const z = bytes[p] + 256 * bytes[p + coords];
      return last[c] = (last[c] + ((z >>> 1) ^ -(z & 1))) & 65535;
    }, (i, c, value, prev) => {
      const p = at + i * 3 + c;
      const d = ((value - prev) << 16) >> 16;
      const zig = (d << 1) ^ (d >> 15);
      bytes[p] = zig;
      bytes[p + coords] = zig >>> 8;
    });
    at += n * 3;
  }
  for (let i = flags; i < flags + faces; i++) bytes[i] = byte(12, bytes[i]);
  indices(byte, bytes, flags + faces, 3 * faces, bytes.subarray(flags, flags + faces));
}

// Rozšířený místní blok bez řezu. Za slotem a dlaždicí jsou
// dva počty u16, XYZ po 32 bitech a indexy vrcholů u16.
function blockLength({ vertices, faces, dense }) {
  if (dense) check(vertices >= 3 && vertices <= 509 && faces > 0 && faces <= 1024);
  return 10 + (dense ? 12 * vertices + 7 * faces : 10 * vertices + 4 * faces);
}

// v19. Předpověď místních souřadnic ze zdrojové mm mřížky S-JTSK.
// Kvadratický rozdíl projekce v okolí zaokrouhleného ORIGIN (krok 300 m,
// dvě iterace převodu). Koeficienty jsou pevné i pro zpětné čtení.
// Každá souřadnice má vlastní přesný zbytek v původních jednotkách.
function projectGrid(a, b) {
  const x = a / 1000, z = b / 1000;
  return [
    -0.1799779083 + 0.9907562716*x - 0.1363375237*z + 2.511845613e-8*x*x - 2.511971044e-8*z*z + 1.798268942e-7*x*z,
    -0.4651027435 - 0.136337484*x - 0.9907559786*z + 9.166653023e-8*x*x + 2.659768664e-9*z*z - 2.476054545e-8*x*z,
  ];
}

function gridPoint(x, z) {
  let a = 0, b = 0;
  for (let i = 0; i < 3; i++) {
    const [s, t] = projectGrid(a, b);
    a += 1000 * (0.9907562716 * (x - s) - 0.136337484 * (z - t));
    b -= 1000 * (0.1363375237 * (x - s) + 0.9907559786 * (z - t));
  }
  return [Math.round(a), Math.round(b)];
}

// Mřížka prochází stejným prediktorem rozdílů jako dřív XZ. Zbytky
// následují až za celým blokem poloh, mimo proud hran a výšek.
function latticePositions(byte, data, n, stride, units, encode) {
  const bias = 2000000;
  check(units === 10000 || units === 100000);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  const residuals = encode && new Uint8Array(2 * n);
  for (let i = 0, at = 10; i < n; i++, at += stride) {
    const x = data.getInt32(at, true), z = data.getInt32(at + 4, true);
    const grid = encode ? gridPoint(x / units, z / units) : [x - bias, z - bias];
    check(grid.every(c => Math.abs(c) <= bias));
    const predicted = projectGrid(...grid);
    for (let k = 0; k < 2; k++) {
      const p = Math.round(predicted[k] * units);
      if (encode) {
        const d = (k ? z : x) - p;
        check(Math.abs(d) <= 100);
        residuals[2 * i + k] = (d << 1) ^ (d >> 31);
        data.setInt32(at + k * 4, grid[k] + bias, true);
      } else {
        const r = byte(48, 0);
        check(r <= 200);
        const value = p + ((r >>> 1) ^ -(r & 1));
        check((value | 0) === value);
        data.setInt32(at + k * 4, value, true);
      }
    }
    // Původní mez pro rozpětí se vztahuje na obnovené souřadnice.
    const u = encode ? x : data.getInt32(at, true);
    const v = encode ? z : data.getInt32(at + 4, true);
    minX = Math.min(minX, u);
    minZ = Math.min(minZ, v);
    maxX = Math.max(maxX, u);
    maxZ = Math.max(maxZ, v);
  }
  check(Math.max(maxX - minX, maxZ - minZ) <= 1000 * units);
  return residuals;
}

function local(byte, block, spec, encode) {
  const data = new DataView(block.buffer, block.byteOffset, block.length);
  const { vertices: n, faces } = spec;
  const stride = spec.dense ? 12 : 10;
  check(block.length === blockLength(spec));
  if (byte.prediction && spec.slot !== undefined) {
    // v15. Opakované údaje z připnutého popisu nejsou druhou kopií
    // v proudu. Při zápisu se musí shodovat po bajtech, při čtení
    // je do ověřeného součtu zahrneme ve stejném pořadí.
    const header = new DataView(new ArrayBuffer(10));
    check(spec.slot > 0 && spec.slot <= 65535 && spec.x >= -32768 && spec.x <= 32767 &&
      spec.z >= -32768 && spec.z <= 32767);
    header.setUint16(0, spec.slot, true);
    header.setInt16(2, spec.x, true);
    header.setInt16(4, spec.z, true);
    if (spec.dense) {
      header.setUint16(6, n, true);
      header.setUint16(8, faces, true);
    } else {
      check(spec.segments >= 0 && spec.segments <= 255);
      header.setUint8(6, n);
      header.setUint8(7, faces);
      const count = spec.segments ? byte(31, block[9]) : faces * 3 > 255 ? 0 : faces * 3;
      header.setUint8(8, spec.segments);
      header.setUint8(9, count);
    }
    const fixed = new Uint8Array(header.buffer);
    if (encode) check(fixed.every((b, i) => b === block[i]));
    else block.set(fixed);
  } else {
    for (let i = 0; i < 10; i++) block[i] = byte(31, block[i]);
  }
  const offset = (i, c) => 10 + i * stride + [0, 8, 4][c];
  const get = (i, c) => c === 1 && !spec.dense ? data.getUint16(offset(i, c), true) : data.getInt32(offset(i, c), true);
  // Rozdíly XZ v rámci domu mohou překročit 16 bitů, proto mají
  // dva další sloupce. U kót stačí rozdíl i16 od předchozího bodu,
  // i když absolutní kóta v mm potřebuje u16 nebo i32.
  const lattice = byte.lattice && spec.units >= 10000;
  const residuals = lattice && encode && latticePositions(byte, data, n, stride, spec.units, true);
  const refs = byte.opposite && localIndices(byte, block, spec, encode, data, stride);
  const flags = 10 + n * stride;
  const origin = [0, 1, 2].map(c => {
    const value = Math.min(...Array.from({ length: n }, (_, i) => get(i, c)));
    let result = 0;
    for (let j = 0; j < 32; j += 8) result |= byte(31, value >>> j) << j;
    return result;
  });
  const min = [Infinity, Infinity, Infinity];
  positions(byte, n, (i, c) => {
    const value = get(i, c) - origin[c];
    if (encode) check(value >= 0 && value <= (c === 1 ? 32767 : 1000 * spec.units));
    return value;
  }, (i, c, d) => {
    check(d >= 0 && d <= (c === 1 ? 32767 : 1000 * spec.units));
    const value = d + origin[c];
    min[c] = Math.min(min[c], d);
    if (c === 1 && !spec.dense) data.setUint16(offset(i, c), value, true);
    else data.setInt32(offset(i, c), value, true);
    check(get(i, c) === value);
  }, true, refs && spec.slot !== undefined && opposites(n, refs, block.subarray(flags, flags + faces), true));
  check(min.every(d => d === 0));
  if (residuals) {
    for (const r of residuals) byte(48, r);
  } else if (lattice) {
    latticePositions(byte, data, n, stride, spec.units, false);
  }
  if (!byte.opposite) localIndices(byte, block, spec, encode, data, stride);
}

function localIndices(byte, block, spec, encode, data, stride) {
  const { vertices: n, faces } = spec;
  const flags = 10 + n * stride;
  for (let i = flags; i < flags + faces; i++) block[i] = byte(12, block[i]);
  if (spec.dense) {
    const recent = Uint16Array.from({ length: n }, (_, i) => i);
    let next = 0, last = 0;
    for (let j = 0; j < faces * 3; j++) {
      const offset = flags + faces + 2 * j;
      const id = data.getUint16(offset, true);
      // Nula znamená nový vrchol v pořadí prvního použití.
      const rank = id === next ? 0 : recent.indexOf(id) + 1;
      const column = 13 + (j % 3) * 6 + (last ? Math.min(last - 1, 4) : 5);
      const code = rankCode(byte, column, rank, true);
      const vertex = code ? recent[code - 1] : next;
      check(vertex < n && (!code || vertex < next) && (!encode || vertex === id));
      data.setUint16(offset, vertex, true);
      recent.copyWithin(1, 0, code ? code - 1 : next);
      if (!code) next++;
      recent[0] = vertex;
      last = code;
    }
    check(next === n);
    if (byte.opposite) return Array.from({ length: 3 * faces }, (_, j) => data.getUint16(flags + faces + 2*j, true));
    return;
  }
  const refs = block.subarray(flags + faces);
  if (!byte.topology || !spec.segments) {
    encodeIndices(byte, byte.opposite && encode ? refs.slice() : refs, n, encode);
    return refs;
  }

  // v17. U přesahu rozdělil původní zápis odkazy podle strany řezu.
  // Před predikcí vrátíme trojice do pořadí líců. Při čtení tytéž
  // masky obnoví oba proudy i pořadí prvního použití bez další tabulky.
  const ordered = new Uint8Array(refs.length);
  const split = spec.countAway ? refs.length - block[9] : block[9];
  check(!spec.wideCut && split > 0 && split < refs.length);
  function transfer() {
    let home = 0, away = split;
    for (let j = 0; j < ordered.length; j++) {
      const mask = block[flags + Math.floor(j / 3)];
      const index = mask & (1 << (j % 3)) ? away++ : home++;
      check(home <= split && away <= refs.length);
      if (encode) ordered[j] = refs[index];
      else refs[index] = ordered[j];
    }
    check(home === split && away === refs.length);
  }
  if (encode) transfer();
  encodeIndices(byte, byte.opposite && encode ? ordered.slice() : ordered, n, encode);
  if (!encode) transfer();
  return ordered;
}

function encodeIndices(byte, refs, n, encode) {
  const recent = Uint8Array.from({ length: n }, (_, i) => i);
  let next = 0;
  function reorder() {
    for (let j = 0; j < refs.length; j++) {
      const code = refs[j];
      const id = encode ? code : code === 255 ? next : recent[code];
      check(id < n);
      const rank = recent.indexOf(id);
      const packed = id === next ? 255 : rank;
      check(encode || packed === code);
      refs[j] = encode ? packed : id;
      recent.copyWithin(1, 0, rank);
      recent[0] = id;
      if (id === next) next++;
    }
  }
  if (encode) reorder();
  indices(byte, refs, 0, refs.length);
  if (!encode) reorder();
}

// V původním IPR3 v1 jsou souřadnice i indexy proložené po domech.
// Pro tyto tři tabulky stačí bajt na index. Horní bajt ověřujeme
// před zabalením a obnovujeme i původní pořadí všech trojic.
function interleaved(byte, bytes, count, encode) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let at = 0;
  for (let row = 0; row < count; row++) {
    check(at + 6 <= bytes.length);
    for (let j = 0; j < 6; j++) bytes[at + j] = byte(j + 2, bytes[at + j]);
    const n = view.getUint16(at + 2, true), faces = view.getUint16(at + 4, true);
    at += 6;
    check(n >= 3 && n <= 255 && faces && at + 6 * n + 7 * faces <= bytes.length);
    positions(byte, n, (i, c) => view.getUint16(at + 6 * i + 2 * c, true),
      (i, c, value) => view.setUint16(at + 6 * i + 2 * c, value, true));
    at += 6 * n;
    at = triangles(byte, bytes, view, at, n, faces, encode);
  }
  check(at === bytes.length);
}

function triangles(byte, bytes, view, at, n, faces, encode) {
  const refs = new Uint8Array(faces * 3);
  for (let i = 0; i < faces; i++) {
    const start = at + i * 7;
    bytes[start + 6] = byte(12, bytes[start + 6]);
    if (encode) for (let j = 0; j < 3; j++) {
      const index = view.getUint16(start + j * 2, true);
      check(index < n);
      refs[3 * i + j] = index;
    }
  }
  encodeIndices(byte, refs, n, encode);
  if (!encode) for (let i = 0; i < faces; i++) {
    for (let j = 0; j < 3; j++) view.setUint16(at + i * 7 + j * 2, refs[3 * i + j], true);
  }
  return at + faces * 7;
}

// IPRP v13. Staré přesné tabulky za IPRB sdílejí statistiky
// s místními bloky. Žádné souřadnice se znovu nekvantují.
export const SHARED_VERSION = 13;
export const DENSE_VERSION = 14;
export const PREDICT_VERSION = 15;
export const CONTEXT_VERSION = 16;
export const TOPOLOGY_VERSION = 17;
export const ORDERED_VERSION = 18;
export const LATTICE_VERSION = 19;
export const FACTOR_VERSION = 20;
export const COLUMN_GRID_VERSION = 21;
export const OPPOSITE_VERSION = 22;

// D127. Přílohy IPRB mají každá jediný IPR3 se stejnou dlaždicí
// a slotem jako vnější záznam. Společný proud ukládá jen jednu
// kopii klíče, délku odvozujeme z ověřených počtů vrcholů a líců.
function fragments(byte, bytes, encode) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let at = 0;
  while (at < bytes.length) {
    check(at + 28 <= bytes.length);
    for (let j = 0; j < 6; j++) bytes[at + j] = byte(31, bytes[at + j]);
    const n = bytes[at + 24] = byte(4, bytes[at + 24]);
    const faces = bytes[at + 26] = byte(40, bytes[at + 26]);
    const size = 18 + n * 6 + faces * 7;
    const end = at + 10 + size;
    check(n >= 3 && faces && end <= bytes.length);
    const header = new DataView(new ArrayBuffer(18));
    header.setUint32(0, size, true);
    header.setUint32(4, 0x49505233);
    header.setUint16(8, 1, true);
    header.setUint32(10, view.getUint32(at + 2));
    header.setUint16(14, 1, true);
    header.setUint16(16, view.getUint16(at));
    const fixed = new Uint8Array(header.buffer);
    if (encode) check(fixed.every((b, j) => bytes[at + 6 + j] === b) &&
      !bytes[at + 25] && !bytes[at + 27]);
    else bytes.set(fixed, at + 6);
    at += 28;
    positions(byte, n, (i, c) => view.getUint16(at + 6 * i + 2 * c, true),
      (i, c, value) => view.setUint16(at + 6 * i + 2 * c, value, true));
    at = triangles(byte, bytes, view, at + 6 * n, n, faces, encode);
    check(at === end);
  }
}

// V21. V5 má vlastní pořadí prvních výskytů a u každé tabulky začíná
// od rohu −500/−500 m. Obnovit XZ před predikcí, pak rozdíly v mm
// číst ve stejných čtyřech proudech jako široké body v positions().
// Zbytek v původních jednotkách 0,01 mm je součástí souboru.
const gridStreams = [8, 42, 32, 33];
const zig = d => (d << 1) ^ (d >> 31);
const signed = d => (d >>> 1) ^ -(d & 1);
function gridColumn(byte, view, at, previous, grid, encode) {
  const local = previous.map((v, k) => v + signed(view.getUint32(at + 4*k, true)));
  const next = encode ? gridPoint(local[0] / 100000 - 500, local[1] / 100000 - 500) : grid;
  for (let k = 0; k < 2; k++) {
    const delta = zig(next[k] - grid[k]);
    let packed = 0;
    for (let j = 0; j < 4; j++) packed |= byte(gridStreams[j], delta >>> (8*j)) << (8*j);
    grid[k] += signed(packed);
    check(Math.abs(grid[k]) <= 2000000);
  }
  const point = projectGrid(...grid);
  for (let k = 0; k < 2; k++) {
    const prediction = Math.round((point[k] + 500) * 100000);
    const residual = byte(48, zig(local[k] - prediction));
    const value = prediction + signed(residual);
    check(residual <= 200 && value >= 0 && value <= 50000000 && (!encode || value === local[k]));
    view.setUint32(at + 4*k, zig(value - previous[k]), true);
    previous[k] = value;
  }
}

function precise(byte, bytes, columns, encode) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const sizes = columns ? [[79, 95], [63, 66], [173, 228], [29, 33]] : [[35, 31], [89, 101], [76, 77]];
  let at = 0;
  // Josefov (v5) má rozdíly XZ pouze pro první výskyt bodu, poté
  // odkazy na společné XZ, výšky, druhy a indexy jednotlivých domů.
  let xy = 24, ref = xy + 252 * 8, y = ref + 344, kind = y + 344 * 2, index = kind + 422;
  for (const [n, faces] of sizes) {
    for (let j = 0; j < 6; j++, at++) bytes[at] = byte(j + 2, bytes[at]);
    check(view.getUint16(at - 4, true) === n && view.getUint16(at - 2, true) === faces);
    if (columns) {
      const levels = [];
      let seen = 0;
      const previous = [0, 0], grid = [0, 0];
      for (let i = 0; i < n; i++) {
        const id = bytes[ref] = byte(43, bytes[ref]);
        ref++;
        if (id === 255) {
          seen++;
          if (byte.columnGrid) {
            check(xy + 8 <= 24 + 252 * 8);
            gridColumn(byte, view, xy, previous, grid, encode);
            xy += 8;
          } else for (let j = 0; j < 8; j++, xy++) bytes[xy] = byte(34 + j % 4, bytes[xy]);
        } else check(id < seen);
        const value = view.getUint16(y, true);
        const rank = byte(1, levels.indexOf(value) + 1) - 1;
        check(rank < levels.length);
        const h = rank < 0 ? byte(38, value) + byte(39, value >>> 8) * 256 : levels[rank];
        check(levels.indexOf(h) === rank);
        if (rank >= 0) levels.splice(rank, 1);
        levels.unshift(h);
        view.setUint16(y, h, true);
        y += 2;
      }
      for (let i = 0; i < faces; i++, kind++) bytes[kind] = byte(12, bytes[kind]);
      encodeIndices(byte, bytes.subarray(index, index + faces * 3), n, encode);
      index += faces * 3;
    } else {
      // Havelská (v3) ukládá XZ v setinách milimetru a Y v dm.
      // D164. Starší tabulky ukládají různé kroky ve stejných jednotkách.
      // Před rozdíly vyjmout pouze společný dělitel všech XZ dané tabulky.
      let step = 1;
      if (byte.factor) {
        if (encode) {
          step = 100;
          for (let p = at; p < at + 10 * n && step > 1; p += 10) {
            for (const off of [p, p + 6]) {
              let v = view.getUint32(off, true);
              while (v) [step, v] = [v, step % v];
            }
          }
        }
        step = byte(31, step);
        check(step > 0 && 100 % step === 0);
      }
      positions(byte, n, (i, c) => {
        const p = at + i * 10;
        const v = c === 1 ? view.getUint16(p + 4, true) : view.getUint32(p + 3 * c, true);
        check(v <= (c === 1 ? 32767 : 50000000));
        return c === 1 ? v : v / step;
      }, (i, c, value) => {
        const p = at + i * 10;
        if (c !== 1) value *= step;
        check(value >= 0 && value <= (c === 1 ? 32767 : 50000000));
        if (c === 1) view.setUint16(p + 4, value, true);
        else view.setInt32(p + 3 * c, value, true);
      }, true);
      at += 10 * n;
      at = triangles(byte, bytes, view, at, n, faces, encode);
    }
  }
  if (columns) {
    check(xy === 2040 && ref === 2384 && y === 3072 && kind === 3494 && index === 4760);
    local(byte, bytes.subarray(index), { vertices: 27, faces: 36, units: 100000 }, encode);
  } else check(at === bytes.length);
}

// Pevné rozměry již vydaných tabulek IPRC v2 a IPR3 v1. Ostatní části
// včetně starších přesahů zůstávají po bajtech, bez dalšího vnoření.
const layouts = {
  '0_1': [32, 17082, 72],
  '-3_-1': [32, 17075, 67, true],
  '-3_0': [32, 19466, 63, true],
  '1_0': [32, 12274, 35, true],
  // Bez IPRC v2, celý původní prefix zůstane beze změny.
  '-2_-1': [0, 12, 0],
  '2_-2': [0, 12, 0],
  '1_1': [0, 12, 0],
  '-2_0': [0, 12, 0],
  '-3_1': [0, 12, 0],
  '-4_0': [0, 12, 0],
  '-4_-1': [0, 12, 0],
  '-5_-1': [0, 12, 0],
  '-1_-1': [32, 23016, 69],
  '-1_0': [32, 27764, 118],
  '0_0': [32, 21168, 82],
  '1_-1': [16, 17752, 69],
};

export function localLayer(data, specs, source) {
  const { tx, tz, base, version } = specs[0];
  const layout = layouts[tx + '_' + tz];
  check(layout && version < LOCAL_VERSION);
  const [offset, size, count, plain] = layout;
  const start = offset + 12, skip = size - 12;
  const previous = !count ? [] : [...crossings, ...eaves, ...paired, ...meshes, ...additions, ...patches]
    .filter(s => s.tx === tx && s.tz === tz);
  const end = previous[0]?.base ?? base;
  const shared = specs.some(s => s.shared);
  const dense = specs.some(s => s.dense);
  const prediction = specs.some(s => s.prediction);
  if (prediction) check(shared && dense);
  const context = specs.some(s => s.context);
  if (context) check(prediction && specs.length <= 128 && data.byteLength <= 65536 && base <= 65536);
  const topology = specs.some(s => s.topology);
  if (topology) check(context);
  const ordered = specs.some(s => s.ordered);
  if (ordered) check(topology && count && !plain && count + specs.length <= 128);
  const lattice = specs.some(s => s.lattice);
  if (lattice) check(ordered);
  const factor = specs.some(s => s.factor);
  if (factor) check(lattice && tx === 0 && tz === 0);
  const columnGrid = specs.some(s => s.columnGrid);
  if (columnGrid) check(lattice && shared && tx === -1 && tz === -1);
  const opposite = specs.some(s => s.opposite);
  if (opposite) check(columnGrid);
  const format = opposite ? OPPOSITE_VERSION : columnGrid ? COLUMN_GRID_VERSION : factor ? FACTOR_VERSION : lattice ? LATTICE_VERSION : ordered ? ORDERED_VERSION :
    topology ? TOPOLOGY_VERSION : context ? CONTEXT_VERSION : prediction ? PREDICT_VERSION :
    dense ? DENSE_VERSION : shared ? SHARED_VERSION : LOCAL_VERSION;
  const boundary = shared ? 16 + data.getUint32(12, true) : end;
  if (shared) check(tx === tz && (tx === -1 && boundary === 23460 || tx === 0 && boundary === 21489));
  const prefix = prediction ? start : boundary - skip;
  const input = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  check(data.getUint32(0) === 0x49505250 && data.getInt16(6, true) === tx &&
    data.getInt16(8, true) === tz && data.getUint16(4, true) === (source ? version : format));
  if (count) check(data.getUint32(offset) === (plain ? 0x49505233 : 0x49505243) &&
    data.getUint16(offset + 4, true) === (plain ? 1 : 2) &&
    data.getUint16(offset + 10, true) === count && data.getUint32(offset - 4, true) === size);
  check(source ? input.length === base && source.length === specs.length : input.length > prefix + 7);
  // Otisk chrání i nezabalené přílohy. Katalog navíc ověřuje SHA-256.
  function checksum(bytes, v = 2166136261) {
    for (const b of bytes) v = Math.imul(v ^ b, 16777619);
    return v >>> 0;
  }
  // Popisy u starších verzí nejsou součástí součtu.
  let seed = context ? 2166136261 ^ format : 2166136261;
  if (prediction) {
    for (const s of [...previous, ...specs]) {
      const fields = [s.slot ?? -1, s.x ?? s.tx, s.z ?? s.tz, s.vertices, s.faces, s.segments ?? 0, s.units ?? 100000, s.heightScale ?? 1000];
      check(fields.every(n => Number.isInteger(n) && n === (n | 0)));
      check(s.vertices >= 3 && s.vertices <= (s.dense ? 509 : 255) &&
        s.faces > 0 && s.faces <= (s.dense ? 1024 : 255));
      for (const n of fields) seed = Math.imul(seed ^ n, 16777619) >>> 0;
    }
  }
  if (!source) check(data.getUint32(input.length - 4) === checksum(input.subarray(0, -4), seed));
  const { byte, finish } = stream(source ? null : input.subarray(prefix, -4), shared, dense, prediction, context, lattice, opposite);
  byte.topology = topology;
  byte.ordered = ordered;
  byte.lattice = lattice;
  byte.factor = factor;
  byte.columnGrid = columnGrid;
  byte.opposite = opposite;
  const old = new Uint8Array(base);
  old.set(input.subarray(0, start));
  if (source || !prediction) old.set(input.subarray(source ? start + skip : start, source ? boundary : boundary - skip), start + skip);
  if (count) {
    const part = old.subarray(start, start + skip);
    if (source) part.set(input.subarray(start, start + skip));
    if (plain) interleaved(byte, part, count, !!source);
    else compact(byte, part, count, !!source);
  }
  if (prediction) fragments(byte, old.subarray(start + skip, boundary), !!source);
  if (shared) {
    if (source) old.set(input.subarray(boundary, end), boundary);
    precise(byte, old.subarray(boundary, end), tx === -1, !!source);
  }
  let pos = end;
  for (const spec of previous) {
    const next = pos + 10 + 10 * spec.vertices + 4 * spec.faces;
    const block = old.subarray(pos, next);
    if (source) block.set(input.subarray(pos, next));
    local(byte, block, spec, !!source);
    pos = next;
  }
  check(pos === base);
  const blocks = specs.map((s, i) => {
    const bytes = new Uint8Array(blockLength(s));
    if (source) {
      check(bytes.length === source[i].length);
      bytes.set(source[i]);
    }
    local(byte, bytes, s, !!source);
    return new DataView(bytes.buffer);
  });
  const encoded = finish();
  if (!source) {
    const view = new DataView(old.buffer);
    view.setUint16(4, version, true);
    return { old: view, blocks };
  }
  const out = new Uint8Array(prefix + encoded.length + 4);
  out.set(old.subarray(0, start));
  if (!prediction) out.set(old.subarray(start + skip, boundary), start);
  out.set(encoded, prefix);
  new DataView(out.buffer).setUint16(4, format, true);
  new DataView(out.buffer).setUint32(out.length - 4, checksum(out.subarray(0, -4), seed));
  return out;
}
