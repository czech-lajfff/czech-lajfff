import * as T from 'three';

// Vrcholy se stejnou polohou na hraně mohou mít odlišnou normálu nebo odstín.
// Porovnáváme proto všech sedm 32bitových slov a lámeme dávky na hranici trojúhelníků.
export function compact(mesh) {
  const { position, normal, color } = mesh.geometry.attributes;
  const colors = new Uint32Array(color.array.buffer);
  const words = new Uint32Array(7), floats = new Float32Array(words.buffer);
  const index = mesh.geometry.index.array;
  const output = new T.Group(), a = new T.Vector3(), b = a.clone(), c = a.clone();
  const ids = new Map(), packed = [], indices = [];
  function flush() {
    if (!indices.length) return;
    const g = new T.BufferGeometry();
    for (const [name, attr] of Object.entries(mesh.geometry.attributes)) {
      const data = new attr.array.constructor(packed.length * attr.itemSize);
      packed.forEach((v, i) => {
        for (let k = 0; k < attr.itemSize; k++) data[i * attr.itemSize + k] = attr.array[v * attr.itemSize + k];
      });
      g.setAttribute(name, new T.BufferAttribute(data, attr.itemSize, attr.normalized));
    }
    g.setIndex(new T.Uint16BufferAttribute(indices, 1));
    output.add(new T.Mesh(g, mesh.material));
    ids.clear();
    packed.length = indices.length = 0;
  }
  for (let i = 0; i < index.length; i += 3) {
    a.fromBufferAttribute(position, index[i]);
    b.fromBufferAttribute(position, index[i+1]);
    c.fromBufferAttribute(position, index[i+2]);
    if (b.sub(a).cross(c.sub(a)).lengthSq() === 0) continue;
    if (packed.length > 65532) flush();
    for (let j = i; j < i + 3; j++) {
      const v = index[j];
      for (let k = 0; k < 3; k++) {
        floats[k] = position.array[v*3+k];
        floats[k+3] = normal.array[v*3+k];
      }
      words[6] = colors[v];
      const key = words.join(',');
      if (!ids.has(key)) ids.set(key, packed.push(v) - 1);
      indices.push(ids.get(key));
    }
  }
  flush();
  return output;
}
