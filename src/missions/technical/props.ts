import { BufferAttribute, type BufferGeometry, Color } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function paint(g: BufferGeometry, hex: number) {
  if (g.index) { const indexed = g; g = indexed.toNonIndexed(); indexed.dispose(); }
  const color = new Color(hex), rgb = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i);
  g.setAttribute('color', new BufferAttribute(rgb, 3));
  g.clearGroups();
  return g;
}

export function assembled(parts: BufferGeometry[]) {
  const result = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return result;
}
