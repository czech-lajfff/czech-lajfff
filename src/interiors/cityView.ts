import * as THREE from 'three';

export interface CityViewPosition { x: number; z: number; y: number; heading: number; /** výška patra nad ulicí (m) */ lift?: number }

/** Live view through a room window, rendered from the actual outdoor scene at low resolution. */
export class CityWindowView {
  static readonly WIDTH = 448;
  static readonly HEIGHT = 348;
  static readonly REFRESH_MS = 400;
  readonly target = new THREE.WebGLRenderTarget(CityWindowView.WIDTH, CityWindowView.HEIGHT, {
    depthBuffer: true, stencilBuffer: false, generateMipmaps: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  readonly camera = new THREE.PerspectiveCamera(54, CityWindowView.WIDTH / CityWindowView.HEIGHT, 0.1, 900);
  readonly panel: THREE.Mesh;
  captures = 0;
  private lastCapture = -Infinity;

  constructor(scene: THREE.Scene, panel: { x: number; y: number; z: number; width: number; height: number; panes?: number }) {
    this.target.texture.name = 'lodging-city-view';
    this.target.texture.colorSpace = THREE.SRGBColorSpace;
    this.target.texture.generateMipmaps = false;
    const paneCount = panel.panes ?? 1;
    const gap = paneCount > 1 ? .08 : 0;
    const paneWidth = (panel.width - gap * (paneCount - 1)) / paneCount;
    const geometries = Array.from({ length: paneCount }, (_, i) => {
      const geometry = new THREE.PlaneGeometry(paneWidth, panel.height);
      const center = (i - (paneCount - 1) / 2) * (paneWidth + gap);
      geometry.translate(center, 0, 0);
      const uv = geometry.attributes.uv as THREE.BufferAttribute;
      for (let v = 0; v < uv.count; v++) uv.setX(v, (i + uv.getX(v)) / paneCount);
      return geometry;
    });
    const geometry = new THREE.BufferGeometry();
    const verticesPerPane = geometries[0].attributes.position.count;
    const positions = new Float32Array(paneCount * verticesPerPane * 3);
    const normals = new Float32Array(positions.length);
    const uvs = new Float32Array(paneCount * verticesPerPane * 2);
    const indices = new Uint16Array(paneCount * geometries[0].index!.count);
    for (let i = 0; i < paneCount; i++) {
      const g = geometries[i], offset = i * verticesPerPane;
      positions.set(g.attributes.position.array as Float32Array, offset * 3);
      normals.set(g.attributes.normal.array as Float32Array, offset * 3);
      uvs.set(g.attributes.uv.array as Float32Array, offset * 2);
      indices.set((g.index!.array as Uint16Array).map(n => n + offset), i * g.index!.count);
      g.dispose();
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeBoundingSphere();
    geometry.userData.shared = true;
    const material = new THREE.MeshBasicMaterial({ map: this.target.texture, toneMapped: false });
    material.userData.shared = true;
    this.panel = new THREE.Mesh(geometry, material);
    this.panel.name = 'lodging:window-view';
    this.panel.position.set(panel.x, panel.y, panel.z);
    scene.add(this.panel);
  }

  locate(point: CityViewPosition): void {
    const { x, y, z, heading } = point;
    this.camera.position.set(x, y, z);
    this.camera.lookAt(x + Math.sin(heading) * 220, y - 10, z + Math.cos(heading) * 220);
    this.camera.updateMatrixWorld(true);
  }

  /** `prepare` can temporarily move the sky and weather particles to the window camera. */
  capture(renderer: THREE.WebGLRenderer, city: THREE.Scene, prepare?: (camera: THREE.PerspectiveCamera) => () => void): boolean {
    const now = performance.now();
    if (now - this.lastCapture < CityWindowView.REFRESH_MS) return false;
    this.lastCapture = now;
    const previous = renderer.getRenderTarget();
    const restoreScene = prepare?.(this.camera);
    try {
      renderer.setRenderTarget(this.target);
      renderer.clear(true, true, true);
      renderer.render(city, this.camera);
      this.captures++;
      return true;
    } finally {
      renderer.setRenderTarget(previous);
      restoreScene?.();
    }
  }

  dispose(): void {
    this.panel.removeFromParent();
    this.panel.geometry.dispose();
    (this.panel.material as THREE.Material).dispose();
    this.target.dispose();
  }
}
