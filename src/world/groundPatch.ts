import { BufferAttribute, BufferGeometry, Float32BufferAttribute } from 'three';

/**
 * Přidá do clipmapy plochy s hotovou výškou (vějíře z prvního rohu, body x, y, z). Záporný aMorph.z říká shaderu terénu,
 * že poloha i normála jsou hotové. Společné rohy mají společnou normálu. Indexy jdou na začátek, platí tak pro každý
 * počet kreslených úrovní.
 */
export function addGroundPatch(geo: BufferGeometry, faces: readonly (readonly number[][])[], cx: number, cz: number, scale: number): BufferGeometry {
  const points: number[][] = [], normals: number[][] = [], tris: number[] = [], ids = new Map<string, number>();
  const id = (p: number[]) => {
    const key = p.map((v) => v.toFixed(3)).join();
    let i = ids.get(key);
    if (i === undefined) { ids.set(key, i = points.length); points.push(p); normals.push([0, 0, 0]); }
    return i;
  };
  for (const face of faces) for (let k = 2; k < face.length; k++) {
    const t = [face[0], face[k - 1], face[k]], [a, b, c] = t, u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]);
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (n[1] < 0) { n = n.map((w) => -w); t.reverse(); }
    for (const p of t) { const i = id(p); tris.push(i); normals[i] = normals[i].map((w, j) => w + n[j]); }
  }
  const n = geo.getAttribute('position').count, src = geo.index!.array;
  if (n + points.length > 65535) throw Error('Příliš velká clipmapa.');
  const rows: Record<string, number[]> = {
    position: points.flatMap(([x, y, z]) => [(x - cx) / scale, y, (z - cz) / scale]),
    normal: normals.flatMap((w) => { const l = Math.hypot(...w); return w.map((v) => v / l); }),
    aMorph: points.flatMap(() => [0, 0, -1]),
  };
  const out = new BufferGeometry();
  for (const name in rows) {
    const array = new Float32Array((n + points.length) * 3);
    array.set(geo.getAttribute(name).array); array.set(rows[name], n * 3);
    out.setAttribute(name, new Float32BufferAttribute(array, 3));
  }
  const index = new Uint16Array(src.length + tris.length);
  index.set(tris.map((i) => n + i)); index.set(src, tris.length);
  out.setIndex(new BufferAttribute(index, 1));
  out.boundingSphere = geo.boundingSphere;
  out.userData.levelEnd = (geo.userData.levelEnd as number[]).map((i) => i + tris.length);
  geo.dispose();
  return out;
}
