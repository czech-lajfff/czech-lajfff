// IPRA: připojená vrstva nových střech pro dlaždice se zmrazeným základem.
// Celý dosavadní soubor zůstává bajt po bajtu beze změny (včetně všech vrstev
// IPRP a jejich pinů), za ním následují nové sloty dlaždice.
// Hlavička: magic, verze u16, tx i16, tz i16, počet nových slotů u16,
// délka dosavadního souboru u32. Vrstva se nevnořuje.
// v1: nové sloty jako běžný IPR3 v1. v2 (D189): tytéž bajty IPR3 v1 v proudech
// pro gzip, viz expandAppendBody. Převodník zapisuje jen v2, čtečka přijme obě.
export const APPEND_MAGIC = 0x49505241;
export const APPEND_VERSION = 1;
export const APPEND_PACKED_VERSION = 2;

// Sloty vrstvy po dlaždicích, ve vzestupném pořadí. Otisk dosavadního
// souboru a důkazy zdrojů drží převodník (tools/ipr-3d/append-layer.mjs).
export const appendedLayers = [
  { tx: -5, tz: -2, slots: [4716] },
  { tx: -5, tz: -1, slots: [4663, 4715, 4768, 4769, 4770, 4771, 4772, 4773, 4774, 4775, 4802, 4803, 4804, 4805, 4814, 4815, 4816, 4850, 4851, 4852, 4853, 4876] },
  { tx: -5, tz: 0, slots: [4630, 4631, 4655, 4656, 4717, 4718, 4719, 4720, 4721, 4722, 4723, 23000, 23001, 23002, 23003, 23004, 23005, 23006, 23007, 23008, 23009] },
  { tx: -5, tz: 1, slots: [4854] },
  { tx: -4, tz: -2, slots: [4664, 4697, 4698, 4855, 16000, 16001, 16002, 16003, 16004, 16005, 16006, 16007, 16008, 16009, 16010, 16011, 16012] },
  { tx: -4, tz: -1, slots: [4544, 4632, 4633, 4760, 4761, 4762, 4763, 4764, 4765, 4766, 4767, 4801, 4817, 4818, 4819, 4820, 4856, 4857, 4858] },
  { tx: -4, tz: 0, slots: [4699, 4700, 4701, 4703, 4704, 4705, 4706, 4707, 4738, 4859] },
  { tx: -4, tz: 1, slots: [4708, 4709, 4710, 4711, 4712, 4713, 4714, 4860, 4861] },
  { tx: -3, tz: -2, slots: [4689, 4821, 4871, 4872, 4873, 16128, 16129, 16130, 16131, 16132, 16133, 16134, 16135, 16136, 16137, 16138, 16139, 16140, 16141, 16142, 16143, 16144, 16145, 16146, 16147, 16148] },
  { tx: -3, tz: -1, slots: [3920, 4634, 4636, 4665, 4666, 4668, 4688] },
  { tx: -3, tz: 0, slots: [4691, 4735, 4736, 4737] },
  { tx: -3, tz: 1, slots: [426, 4640, 4641, 4758, 4759, 4822, 4823, 4824, 4825, 4862] },
  { tx: -2, tz: -2, slots: [4643, 4644, 16256, 16257, 16258, 16259, 16260, 16261, 16262, 16263, 16264, 16265, 16266, 16267, 16268, 16269, 16270, 16271] },
  { tx: -2, tz: -1, slots: [4388, 4389, 4646, 4647, 4740, 4741, 4742, 4743, 4794, 4795, 4796, 4826, 4827, 4828, 4829, 4830, 4831, 4832, 4833, 4863, 4864, 4865, 4878] },
  { tx: -2, tz: 0, slots: [4135, 4649, 4687, 4744, 4745, 4746, 4747, 4748, 4749, 4750, 4751, 4752, 4753, 4754, 4755, 4797, 4798, 4799, 4800, 4834, 4835, 4836, 4866, 4877] },
  { tx: -2, tz: 1, slots: [4651, 4652, 4756, 4757] },
  { tx: -2, tz: 2, slots: [4837, 4838, 4839] },
  { tx: -1, tz: 2, slots: [4867] },
  { tx: 0, tz: -2, slots: [4724, 4725, 4726, 4727, 4728, 4729, 4739, 4874, 4875] },
  { tx: 0, tz: 1, slots: [1245, 1246, 4776, 4777, 4778, 4779, 4780, 4781] },
  { tx: 0, tz: 2, slots: [1588, 4730, 4782, 4783, 4784, 4785, 4786, 4806, 4840, 4841, 4842, 4843, 4844, 4868, 4869, 4881, 4882, 4883, 4884] },
  { tx: 1, tz: -2, slots: [4885, 4886, 4887, 4888, 4889, 4890, 4891, 4892, 4893, 4894] },
  { tx: 1, tz: -1, slots: [2408, 2409, 2410] },
  { tx: 1, tz: 0, slots: [1335, 1341, 4787, 4788, 4789, 4790, 4791, 4845, 4846] },
  { tx: 1, tz: 1, slots: [4807, 4808, 4809, 4810, 4811, 4812, 4847, 4848, 4870, 4879, 4880] },
  { tx: 1, tz: 2, slots: [4672, 4673, 4674, 23010] },
  { tx: 2, tz: -1, slots: [4792, 4793, 4813, 4849] },
  { tx: 2, tz: 0, slots: [4731, 4732, 4733, 4734] },
];

export function appendedSlots(tx, tz) {
  return appendedLayers.find(l => l.tx === tx && l.tz === tz)?.slots;
}

// IPRA v2: pět délek proudů (varint): tabulka, x, y, z, indexy. Pak tabulka
// (po objektu varint přírůstek slotu, nv, nt), souřadnice po osách, druhy ploch
// (u8, celkem nt) a indexy. Souřadnice: ZigZag varint rozdílu i16 od předchozího
// vrcholu objektu, první vrchol od prvního vrcholu předchozího objektu. Index:
// 0–2 = vrchol na téže pozici předchozího trojúhelníku objektu (jeho pořadí),
// jinak 3 + ZigZag(nejvyšší dosavadní index + 1 − index). Výsledkem jsou přesně
// bajty IPR3 v1 (hlavička s tx, tz a počtem), které ověří decodeV1.
export function expandAppendBody(data, tx, tz, count) {
  let at = 0;
  const fail = () => { throw new Error('Neplatné tělo IPRA v2.'); };
  const varint = end => {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      if (at >= end) fail();
      const byte = data.getUint8(at++);
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value > 0xffffffff ? fail() : value;
    }
    return fail();
  };
  const zag = code => (code % 2 ? -(code + 1) / 2 : code / 2);
  const lengths = [];
  for (let i = 0; i < 5; i++) lengths.push(varint(data.byteLength));
  const starts = [at];
  for (const length of lengths) starts.push(starts.at(-1) + length);
  const table = { at: starts[0], end: starts[1] };
  at = table.at;
  const objects = [];
  let slot = 0, vertices = 0, triangles = 0;
  for (let i = 0; i < count; i++) {
    slot += varint(table.end);
    const nv = varint(table.end), nt = varint(table.end);
    if (slot > 0xffff || nv > 0xffff || nt > 0xffff || !nv || !nt) fail();
    objects.push([slot, nv, nt]);
    vertices += nv;
    triangles += nt;
  }
  if (at !== table.end || !count || count > 128) fail();
  // Každý varint má aspoň bajt: velikost výsledku je omezena délkou vstupu.
  const kinds = starts[4], idx = kinds + triangles;
  if (vertices > lengths[1] || triangles * 3 > lengths[4] || idx + lengths[4] !== data.byteLength) fail();
  const out = new DataView(new ArrayBuffer(12 + count * 6 + vertices * 6 + triangles * 7));
  out.setUint32(0, 0x49505233);
  out.setUint16(4, 1, true);
  out.setInt16(6, tx, true);
  out.setInt16(8, tz, true);
  out.setUint16(10, count, true);
  const axes = [1, 2, 3].map(k => ({ at: starts[k], end: starts[k + 1] }));
  const first = [0, 0, 0];
  let o = 12, kind = kinds, index = idx;
  for (const [s, nv, nt] of objects) {
    out.setUint16(o, s, true);
    out.setUint16(o + 2, nv, true);
    out.setUint16(o + 4, nt, true);
    o += 6;
    const point = first.slice();
    for (let j = 0; j < nv; j++, o += 6) {
      for (let a = 0; a < 3; a++) {
        at = axes[a].at;
        point[a] = ((point[a] + zag(varint(axes[a].end))) << 16) >> 16;
        axes[a].at = at;
        out.setInt16(o + 2 * a, point[a], true);
      }
      if (!j) first.splice(0, 3, ...point);
    }
    let max = -1, previous = null;
    for (let j = 0; j < nt; j++, o += 7) {
      const face = [];
      at = index;
      for (let k = 0; k < 3; k++) {
        const code = varint(data.byteLength);
        const vertex = code < 3 ? (previous ? previous[code] : fail()) : max + 1 - zag(code - 3);
        if (vertex < 0 || vertex >= nv) fail();
        face.push(vertex);
        if (vertex > max) max = vertex;
        out.setUint16(o + 2 * k, vertex, true);
      }
      index = at;
      previous = face;
      out.setUint8(o + 6, data.getUint8(kind++));
    }
  }
  if (axes.some((axis, a) => axis.at !== starts[a + 2]) || index !== data.byteLength) fail();
  return out;
}
