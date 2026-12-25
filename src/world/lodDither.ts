import * as THREE from 'three';

/** Kladná hodnota vynechá prvních N pixelů, záporná ponechá prvních N. Nula = plné krytí. */
export const SCREEN_DOOR = `
if (vLodDoor != 0.0) {
  ivec2 p = ivec2(gl_FragCoord.xy) & 3;
  ivec2 q = p >> 1;
  int rank = 4 * (2 * ((p.x ^ p.y) & 1) + (p.y & 1)) + 2 * (q.x ^ q.y) + q.y;
  if (vLodDoor > 0.0 ? float(rank) < vLodDoor : float(rank) >= -vLodDoor) discard;
}`;

/** Samostatný bajt na vrchol funguje i v kompaktním indexovém kreslení Firefoxu. */
export function addDoor(g: THREE.BufferGeometry): void {
  g.setAttribute('lodDoor', new THREE.Int8BufferAttribute(g.attributes.position.count, 1).setUsage(THREE.DynamicDrawUsage));
}

export function paintDoor(g: THREE.BufferGeometry, start: number, count: number, steps: number): void {
  const a = g.attributes.lodDoor as THREE.BufferAttribute | undefined;
  // Shared bridge batches keep their bridge material and therefore do not carry the landmark door-mask attribute.
  if (!a) return;
  if (a.array[start] === steps) return;
  a.array.fill(steps, start, start + count);
  a.addUpdateRange(start, count);
  a.needsUpdate = true;
}

export function withDoor(mat: THREE.Material): void {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + '|lodDoor';
  mat.onBeforeCompile = function(sh, renderer) {
    prev.call(this, sh, renderer);
    sh.vertexShader = 'attribute float lodDoor; flat varying float vLodDoor;\n' +
      sh.vertexShader.replace('void main() {', 'void main() {\nvLodDoor = lodDoor;');
    sh.fragmentShader = 'flat varying float vLodDoor;\n' +
      sh.fragmentShader.replace('void main() {', 'void main() {\n' + SCREEN_DOOR);
  };
}

/** Obě blízké siluety památky nemají vrhat dva překryté stíny.
 * Stínová textura není obrazovka: uprostřed pásma předáme celý stín. */
export const doorDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
doorDepth.onBeforeCompile = sh => {
  sh.vertexShader = 'attribute float lodDoor;\n' + sh.vertexShader.replace('void main() {', `void main() {
    if (lodDoor >= 8.0 || (lodDoor < 0.0 && lodDoor > -8.0)) {
      gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return;
    }`);
};
