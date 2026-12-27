import { preparedTest } from '../lib/preparedTest';
import { deepStrictEqual } from 'node:assert';
import { roofFile } from '../lib/ipr-catalog.mjs';
import { describe, expect, it } from 'vitest';
import { beforeD182 } from '../lib/ipr-before-d182.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { localRoofs } from '../../src/data/iprPreciseCut.mjs';
import { localLayer } from '../../src/data/iprLocal.mjs';

const view = b => new DataView(b.buffer, b.byteOffset, b.length);

describe.each([
  [-2, 0, '00da8a557583a6e09e4b7fd99316753ea0488631d705e6ccc2561d58b8276316'],
  [-2, -1, '5c6143f01b3a4eba7897a9b4aad5e42d2893681ab91b50904439d1e25ab83627'],
  [0, 1, 'ff7a9bf87766941109c014b3698928115c21ad9f8cacbeeee02d4192fdc38077'],
  [-3, 1, '47ad1113d80cc6862dc79e3b3f0bf3bd9feaf7eaa57ad8579fe728e2eb0db008'],
  [-4, 0, '2faca6860d409578c426cdf13bd5da7623157ef044ca89636b82d6106263eb42'],
  [-3, -1, '07c65acdbbc1def677e2fb5572a80568f761d752c40f38afc348047e51a87b76'],
  [-3, 0, 'bdbaf77f6c3d71e2cbbf334aab9b33e865de7bf3ffbe95eea565a99873584305'],
  [2, -2, '5fb8ff0153200068d5de22e2614c1452097119bab4c92342237021bd57836ff0'],
  [1, 0, '86d3a0152c06f40f49a220cb70873c0a60ffd9391a1eeb5d9171c6553ddd7442'],
  [-4, -1, '027171b5ea8c413785c9182bfbef1f4770e965465a67def62ac6dc7b5b3ec7ae'],
  [-5, -1, '44e32ae0a3362ed9aeb19e365ef98543031b6ae4950146e2fb1832814dbe5bb9'],
  [-1, -1, '8ff08893cca6ce6c206d5b317b3ea39d6a85544d6c48341d3cbdff12c666cfd5'],
  [-1, 0, 'dcf93f9d06bae6487e21a2a012b0bb9f54c185190109487ca51d9d905395b857'],
  [0, 0, 'cda73b4495945a83ea3a02da0cec4bee0ba8104f5c9d6b3c54b4ba393d70d3f9'],
  [1, -1, '49c7f0fbc5a0be80c853bf30b04bbe919de5074a188ecc1cabdd143d04a968b3'],
])('IPRP v12–22 %i/%i obnoví všechny původní bajty a odmítne neúplná data', (x, z, hash) => {
  let data;
  function tile() {
    if (data) return data;
    const b = beforeD182(readFileSync('public/data/ipr-3d/' + roofFile('t_' + x + '_' + z + '.bin')));
    const specs = localRoofs.filter(s => s.tx === x && s.tz === z);
    const { old, blocks } = localLayer(view(b), specs);
    const source = blocks.map(v => new Uint8Array(v.buffer));
    data = { b, specs, old, source };
    return data;
  }
  const decode = bytes => decodeIprTile(Uint8Array.from(bytes).buffer, x, z);
  it('obnova a všechny původní plochy', () => {
    const { b, specs, old, source } = tile();
    expect(createHash('sha256').update(old).digest('hex')).toBe(hash);
    const prev = decodeIprTile(old.buffer, x, z), current = decode(b);
    expect([...current.keys()]).toEqual([...prev.keys(), ...specs.map(s => s.slot)]);
    for (const [slot, faces] of prev) deepStrictEqual(current.get(slot), faces);
    expect(b.equals(localLayer(old, specs, source))).toBe(true);
  });
  if (x === -1 && z === -1) {
    it('odkazy IPRC a obnova D145 až D171', () => {
      const { b, old, specs, source } = tile();
      // IPRC v2, od první tabulky až po odkazy. Porušení zkoušíme
      // před výpočtem součtu, nikoli jen přepsáním hotového souboru.
      const count = old.getUint16(42, true);
      let refs = 44 + 6 * count;
      for (let i = 44; i < 44 + 6 * count; i += 6) {
        refs += 6 * old.getUint16(i + 2, true) + old.getUint16(i + 4, true);
      }
      for (const [pos, value] of [[42, 0], [47, 255], [49, 255], [refs, 254], [refs + 1, 0]]) {
        const bad = new DataView(old.buffer.slice(0));
        bad.setUint8(pos, value);
        expect(() => localLayer(bad, specs, source)).toThrow();
      }
      const d171 = localLayer(old, specs.slice(0, -1), source.slice(0, -1));
      expect(view(d171).getUint16(4, true)).toBe(21);
      expect(createHash('sha256').update(d171).digest('hex')).toBe('6d92608bd55d7d28f96e9d4d383360ef1eb904cf810cf529dfc04ff7f3842762');
      const d164 = localLayer(old, specs.slice(0, -2), source.slice(0, -2));
      expect(view(d164).getUint16(4, true)).toBe(19);
      expect(createHash('sha256').update(d164).digest('hex')).toBe('ede62af7a46062a8d51f189f966661c111aa9b7559a745b36d8ee5037e5591aa');
      const d145 = localLayer(old, specs.slice(0, -3), source.slice(0, -3));
      expect(view(b).getUint16(4, true)).toBe(22);
      expect(createHash('sha256').update(d145).digest('hex'))
        .toBe('11127dfcccc2c40521aa64f6f5b10e356530025bb2f417ce768d47abf31cb0a6');
    });
    it('jednotky, počty a starší verze', () => {
      const { b, old, specs, source } = tile();
      // Nepřenosná poloha, počet, index a záměna jednotek před zápisem.
      const last = specs.at(-1);
      for (const change of [
        d => d.setInt32(10, -2147483648, true),
        d => d.setUint8(6, last.vertices - 1),
        d => d.setUint8(d.byteLength - 1, last.vertices),
      ]) {
        const bad = source.map(a => a.slice());
        change(view(bad.at(-1)));
        expect(() => localLayer(old, specs, bad)).toThrow();
      }
      expect(() => localLayer(view(b), [...specs.slice(0, -1), { ...last, units: 10000 }])).toThrow();
      const d141 = localLayer(old, specs.slice(0, -4), source.slice(0, -4));
      expect(view(d141).getUint16(4, true)).toBe(17);
      expect(createHash('sha256').update(d141).digest('hex'))
        .toBe('dab0393e861af27988a3c479c9ee363e91c048de76bbfacf06ebc66214620651');
      const recovered = localLayer(old, specs.slice(0, -5), source.slice(0, -5));
      expect(createHash('sha256').update(recovered).digest('hex'))
        .toBe('1a0179a4a4e37d53485c9931a229104cde9e26690861180ecf386f56a8b2c57f');
      expect(view(recovered).getUint16(4, true)).toBe(15);
      expect(() => localLayer(view(recovered), specs)).toThrow();
      expect(() => localLayer(view(b), specs.slice(0, -3))).toThrow();
      const oversized = new Uint8Array(65537);
      oversized.set(b);
      expect(() => localLayer(view(oversized), specs)).toThrow();
      const wrongVersion = Uint8Array.from(b);
      view(wrongVersion).setUint16(4, 16, true);
      const v16 = specs.map(s => ({ ...s, topology: false, ordered: false, lattice: false }));
      expect(() => localLayer(view(wrongVersion), v16)).toThrow();
    });
    it('hranice proudů', () => {
      const { old, specs, source } = tile();
      // Hranice proudů musí souhlasit s každým bitem masky, i u posledního odkazu.
      const { vertices, faces } = specs.at(-5);
      const flags = 10 + vertices * 10;
      for (const change of [
        a => a[9]--,
        a => a[9]++,
        a => a[flags] ^= 1,
        a => a[flags + faces] = vertices,
        a => a[a.length - 1] = 255,
      ]) {
        const bad = source.map(a => a.slice());
        change(bad.at(-5));
        expect(() => localLayer(old, specs, bad)).toThrow();
      }
    });
  }
  // Pouze tyto tři dlaždice mají na offsetu 32 tabulku IPR3 v1.
  // Újezd má původní přílohy v nezměněném prefixu IPRP v11.
  if ((x === -3 && (z === -1 || z === 0)) || (x === 1 && z === 0)) it('starší otisky a tabulka IPR3', () => {
    const { old, specs, source } = tile();
    if (x === 1 && z === 0) {
      expect(specs.at(-1).slot).toBe(1334);
      const d140 = localLayer(old, specs.slice(0, -1), source.slice(0, -1));
      expect(createHash('sha256').update(d140).digest('hex')).toBe('6a413f6d07602cc4be07a5ce45a370063731d41731bc1ea733cdfe37a3303289');
    }
    if (x === -3 && z === -1) {
      expect(specs.at(-1).slot).toBe(3918);
      const d160 = localLayer(old, specs.slice(0, -1), source.slice(0, -1));
      expect(createHash('sha256').update(d160).digest('hex')).toBe('77dd68b07407f417d305bbdacdaab4c1330fd1a018a6cfeb6fded378d0b5077a');
    }
    const d134 = {
      '-3,-1': '054f85f4472d6258c9e3cd8568a8bc9a928a139cd7cbc3df5aae29c4ba68ddf8',
      '1,0': '2002f2691a9565d854341a8092dd529f14226b8a52cae2daf03c582efd90a521',
    }[[x, z].join()];
    if (d134) {
      const stop = -2;
      const restored = localLayer(old, specs.slice(0, stop), source.slice(0, stop));
      expect(createHash('sha256').update(restored).digest('hex')).toBe(d134);
    }
    if (x === -3 && z === 0) {
      const d171 = localLayer(old, specs.slice(0, -1), source.slice(0, -1));
      expect(createHash('sha256').update(d171).digest('hex')).toBe('7a9c61426dda34d39b185537118d6ac26d9fde710363eb21dcc9df44d8f375a3');
      const d153 = localLayer(old, specs.slice(0, -2), source.slice(0, -2));
      expect(createHash('sha256').update(d153).digest('hex')).toBe('24670cd32e4345eecba2ab96db2db416c09e1159556f90e2c9448c5fc34b3596');
      const d152 = localLayer(old, specs.slice(0, -3), source.slice(0, -3));
      expect(createHash('sha256').update(d152).digest('hex')).toBe('d303afb6efe1c35a5e8772ba2eacb72b0baa8e7dc47cb6c119ed485c0945ade3');
      const d137 = localLayer(old, specs.slice(0, -4), source.slice(0, -4));
      expect(createHash('sha256').update(d137).digest('hex')).toBe('1975970ce6a10ecc1f02dddcdd24bef58071dbb9fcfa43ec27333bed192eb93d');
      const d131 = localLayer(old, specs.slice(0, -5), source.slice(0, -5));
      expect(createHash('sha256').update(d131).digest('hex')).toBe('0eec2d23196ddd0347ef943938364722645225a63946abb45c5a82595a153bc8');
    }
    expect(old.getUint32(32)).toBe(0x49505233);
    const bad = new DataView(old.buffer.slice(0));
    const first = 44, n = bad.getUint16(first + 2, true);
    bad.setUint16(first + 6 + n * 6, 256, true);
    expect(() => localLayer(bad, specs, source)).toThrow();
    bad.setUint16(first + 2, 65535, true);
    expect(() => localLayer(bad, specs, source)).toThrow();
  });
  const d129 = {
    '0,0': '5bf1d7a518db9e9408336d10f647ec4d4365a69f9d8086e8388234f2dac8b670',
    '-3,0': '1c86255d4f9efd5e62e22f7ae481508c2f360152af2aa7487a60d91131ddbf4d',
    '1,0': '4cd022257a54f4366369c81fcf769dd2c5dfe72384f755d80bf51daa6de3d3c3',
  }[[x, z].join()];
  if (d129) it('obnova D129 a přesnost souřadnic', () => {
    const { b, old, specs, source } = tile();
    const stop = x === -3 ? -6 : x === 0 ? -4 : -3;
    const restored = localLayer(old, specs.slice(0, stop), source.slice(0, stop));
    expect(createHash('sha256').update(restored).digest('hex')).toBe(d129);
    if (x === 0) {
      const d163 = localLayer(old, specs.slice(0, -1), source.slice(0, -1));
      expect(createHash('sha256').update(d163).digest('hex')).toBe(
        '32a0257f6328f71df0301ed71bb168fbf4d3b159a23a33eae08464793367f55e');
      expect(view(d163).getUint16(4, true)).toBe(19);
      // v3 obsahuje postupně XZ po 10, 500 a 1000 µm. Ani odlišný
      // zbytek na konci bloku nesmí způsobit ztrátu přesnosti.
      const offset = 21489 + 6 + 35 * 10 + 31 * 4 + 6;
      const changed = new DataView(old.buffer.slice(0));
      changed.setUint32(offset, changed.getUint32(offset, true) + 1, true);
      const packed = localLayer(changed, specs, source);
      expect(Buffer.from(localLayer(view(packed), specs).old.buffer).equals(Buffer.from(changed.buffer))).toBe(true);
      changed.setUint32(offset, 50000001, true);
      expect(() => localLayer(changed, specs, source)).toThrow();
      const d147 = localLayer(old, specs.slice(0, -3), source.slice(0, -3));
      expect(view(d147).getUint16(4, true)).toBe(16);
      expect(createHash('sha256').update(d147).digest('hex')).toBe(
        '96864ede23c35d857df5c92dcc307a5a8594e7202d21d9681e642f0168cedb04');
      expect(view(restored).getUint16(4, true)).toBe(15);
      expect(() => localLayer(view(restored), specs)).toThrow();
      expect(() => localLayer(view(b), specs.slice(0, -1))).toThrow();
      expect(() => localLayer(view(new Uint8Array(65537)), specs)).toThrow();
    }
  });
  const d126 = {
    '0,0': 'f69b51ff79a75716c494ce9d194a161d4596f24ee6ee4b134128c739490c7d51',
    '-1,-1': '314ce8eb3771a2d5b33924b4e4ec929da0cf0335e81a50de74996b00da744e60',
    '-3,0': 'b863fe53b0fb3a30c0515883f5700cfebb02f8a2dde5c3621b2b86d3154c906c',
    '1,0': 'ab71826b9e7238e14038e554195465cd13272a8e81dd40137ac72bf45264ab65',
  }[[x, z].join()];
  if (d126) it('obnova D126 a sdílený proud', () => {
    const { b, old, specs, source } = tile();
    const stop = x === -3 ? -7 : x === -1 ? -6 : x === 0 ? -5 : -4;
    const restored = localLayer(old, specs.slice(0, stop), source.slice(0, stop));
    expect(createHash('sha256').update(restored).digest('hex')).toBe(d126);
    if (x === z) {
      // v15 sdílí proud i se staršími pokračováními. Měníme přímo
      // rozbalená pole, aby poškození nezastavil jen vnější otisk.
      const offset = 32 + old.getUint32(28, true);
      const n = old.getUint16(offset + 24, true);
      const damaged = (pos, value) => {
        const input = new DataView(old.buffer.slice(0));
        input.setUint16(offset + pos, value, true);
        expect(() => localLayer(input, specs, source)).toThrow();
      };
      damaged(6, 0);
      damaged(22, 65535);
      damaged(24, 2);
      damaged(26, 256);
      damaged(28 + n * 6, n);
      for (const change of [{ slot: specs[0].slot }, { x: specs.at(-1).x + 1 }, { units: 10 }, { segments: 99 }, { vertices: 2 ** 32 + specs.at(-1).vertices }]) {
        const altered = [...specs.slice(0, -1), { ...specs.at(-1), ...change }];
        expect(() => localLayer(view(b), altered)).toThrow();
      }
    }
  });
  const previousHash = {
    '1,-1': '5dc4553943fad0e23c4cb546c5de0f15bc2df8ef37d306ee6e4e9060c678f53f',
    '-1,-1': '6e8add012c49a0037e4762c0e41ad30445e5099f349f91d22f7fbac3eba84cf7',
    '0,0': '85492f8a78b77d03eec90b0a3b9233d18c995f9ba1ad6547a7de2071b74661b1',
  }[[x, z].join()];
  if (previousHash) it('obnova před hustými bloky', () => {
    const { b, old, specs, source } = tile();
    const n = specs.findIndex(s => s.dense);
    expect(view(b).getUint16(4, true)).toBe(x === 0 ? 20 : x === z ? 22 : 14);
    const prior = localLayer(old, specs.slice(0, n), source.slice(0, n));
    expect(createHash('sha256').update(prior).digest('hex')).toBe(previousHash);
    expect(() => localLayer(view(prior), specs)).toThrow();
    expect(() => localLayer(view(b), specs.slice(0, n))).toThrow();
  });
  if (previousHash) for (const { part, offsets } of [
    { part: 'hlavička', offsets: [0, 2, 4, 6] },
    { part: 'hlavička', offsets: [8, 10, 14, 18] },
    { part: 'souřadnice a odkazy', offsets: [] },
  ]) preparedTest(`poškozený hustý blok, ${part} ${offsets}`, 3, function* () {
    const { old, specs, source } = tile();
    yield;
    const n = specs.findIndex(s => s.dense);
    const damaged = change => {
      const blocks = source.map(u => u.slice());
      change(view(blocks[n]));
      expect(() => decode(localLayer(old, specs, blocks))).toThrow();
    };
    if (offsets.length) {
      for (const [i, pos] of offsets.entries()) {
        if (i % 2 === 0) yield;
        damaged(v => v.setUint8(pos, v.getUint8(pos) ^ 1));
      }
    } else {
      yield;
      damaged(v => v.setInt32(10, x * 50000000, true));
      damaged(v => v.setUint16(v.byteLength - 2, specs[n].vertices, true));
      damaged(v => v.setUint16(v.byteLength - 2, v.getUint16(v.byteLength - 4, true), true));
      yield;
      damaged(v => v.setUint8(10 + specs[n].vertices * 12, 9));
      damaged(v => v.setInt32(18, 2147483647, true));
    }
  });
  if (x === z && (x === -1 || x === 0)) {
    it('sdílené bloky v12 a v13', () => {
      const { b, old, specs, source } = tile();
      const n = specs.findIndex(s => s.shared);
      const restore = count => localLayer(old, specs.slice(0, count), source.slice(0, count));
      if (x === -1) {
        const d124 = restore(specs.findIndex(s => s.slot === 215));
        expect(createHash('sha256').update(d124).digest('hex')).toBe(
          '11c401ad528719821b49a4ad33a8a216048cf6e6c323c18e244c7fa784c6ddcf');
      }
      const prior = restore(n);
      expect(view(restore(specs.findIndex(s => s.dense))).getUint16(4, true)).toBe(13);
      expect(view(prior).getUint16(4, true)).toBe(12);
      expect(createHash('sha256').update(prior).digest('hex')).toBe(x === -1
        ? '327d2f9a1f8532ac5d7df2c6410e9135f23d2e136985b65f3307eb88e275156a'
        : '1ceab4a0cf169012a868c909bc366c583cf483821ff10759d6e172402dbf9ef5');
      expect(() => localLayer(view(prior), specs)).toThrow();
      expect(() => localLayer(view(b), specs.slice(0, n))).toThrow();
      if (x === 0) expect(createHash('sha256').update(restore(n - 1)).digest('hex')).toBe(
        '808483b55ec1307e82d8f76219d0dd0b67b8988a42fd8fe3ad05e4c5a665652b');
      for (const [pos, value] of x === -1 ? [[23462, 0], [23460 + 2040, 254]] : [[21491, 0], [21498, 255]]) {
        const bad = new DataView(old.buffer.slice(0));
        bad.setUint8(pos, value);
        expect(() => localLayer(bad, specs, source)).toThrow();
      }
    });
  }
  it('poškození a délka souboru', () => {
    const { b, old, specs, source } = tile();
    for (const at of [4, 6, 12, 31, b.length >>> 1, b.length - 5, b.length - 1]) {
      const changed = Buffer.from(b);
      changed[at] ^= 1;
      expect(() => decode(changed)).toThrow();
    }
    expect(() => decode(b.subarray(0, -1))).toThrow();
    expect(() => decode(Buffer.concat([b, Buffer.alloc(1)]))).toThrow();
    expect(() => localLayer(old, specs, source.slice(1))).toThrow();
  });
  it('kontrola po novém zabalení', () => {
    const { old, specs, source } = tile();
    // I po novém zabalení musí přežít vzájemná kontrola hlaviček a souřadnic.
    for (const at of [0, 2, 6, 8]) {
      const bad = source.map(u => u.slice());
      bad[0][at] ^= 1;
      expect(() => decode(localLayer(old, specs, bad))).toThrow();
    }
    if (specs[0].wideCut) {
      for (const pos of [9, 10 + specs[0].vertices * 10]) {
        const damaged = source.map(u => u.slice());
        damaged[0][pos] ^= 1;
        expect(() => decode(localLayer(old, specs, damaged))).toThrow();
      }
    }
    const badIndex = source.map(u => u.slice());
    badIndex[0][badIndex[0].length - 1] = specs[0].vertices;
    expect(() => localLayer(old, specs, badIndex)).toThrow();
    const wide = source.map(u => u.slice());
    view(wide[0]).setUint16(18, 65535, true);
    view(wide[0]).setUint16(28, 1, true);
    expect(() => localLayer(old, specs, wide)).toThrow();
    const invalid = source.map(u => u.slice());
    view(invalid[0]).setInt32(10, -2147483648, true);
    expect(() => localLayer(old, specs, invalid)).toThrow();
  });
});

it('IPRP v14 udrží přes 255 vrcholů i líců v jediném místním bloku', () => {
  const b = readFileSync('public/data/ipr-3d/t_-1_-1.bin');
  const specs = localRoofs.filter(s => s.tx === -1 && s.tz === -1);
  const { old, blocks } = localLayer(view(b), specs);
  // Přesah D125 za místním blokem má jiné záhlaví. Při zkoušce
  // dlouhých odkazů ho ponecháme v souboru včetně protějšího řezu.
  const dense = specs.findIndex(s => s.dense);
  expect(specs[dense].slot).toBe(214);
  // Dva pásy po 145 bodech. Nejprve zapíšeme obě strany od kraje,
  // pak se vrátíme k nejstaršímu odkazu. Stejná XZ mají dvě výšky.
  const vertices = 290, faces = 288;
  const block = new Uint8Array(10 + 12 * vertices + 7 * faces);
  const v = view(block);
  block.set(new Uint8Array(blocks[dense].buffer, 0, 6));
  v.setUint16(6, vertices, true);
  v.setUint16(8, faces, true);
  const flags = 10 + 12 * vertices;
  for (let i = 0; i < vertices; i++) {
    v.setInt32(10 + 12 * i, -1000000 + 1000 * (i >> 1), true);
    v.setInt32(14 + 12 * i, -1000000, true);
    v.setInt32(18 + 12 * i, 80000 + (i % 2) * 1000, true);
  }
  for (let i = 0; i < faces; i++) {
    block[flags + i] = 16;
    const ids = i % 2 ? [i + 1, i, i + 2] : [i, i + 1, i + 2];
    ids.forEach((id, j) => v.setUint16(flags + faces + 6 * i + 2 * j, id, true));
  }
  const spec = { ...specs[dense], vertices, faces };
  const layout = specs.slice();
  layout[dense] = spec;
  const pack = () => localLayer(old, layout, blocks.map((d, i) => i === dense ? block : new Uint8Array(d.buffer)));
  // Odkaz na nejstarší vrchol ověří i únikovou hodnotu 255.
  v.setUint16(v.byteLength - 4, 0, true);
  const packed = pack();
  const result = localLayer(view(packed), layout);
  expect(new Uint8Array(result.blocks[dense].buffer)).toEqual(block);
  expect(() => localLayer(view(packed), specs)).toThrow();
  v.setUint16(v.byteLength - 4, vertices, true);
  expect(pack).toThrow();
  for (const invalid of [{ vertices: 510 }, { faces: 1025 }, { faces: 0 }]) {
    const damaged = layout.slice();
    damaged[dense] = { ...spec, ...invalid };
    expect(() => localLayer(view(packed), damaged)).toThrow();
  }
});
