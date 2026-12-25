import * as THREE from 'three';

/**
 * One small CC0 color atlas shared by existing surface materials. Sampling it does not add a mesh or draw call.
 * Each 256² tile occupies a 260² cell with a two-texel wrap gutter; cells are plaster, cobble and asphalt.
 */
let atlas: THREE.Texture | undefined;

export function surfaceAtlasTexture(): THREE.Texture {
  if (!atlas) {
    // Unit tests construct materials in Node without a DOM; only the browser needs the image-loader side effect.
    atlas = typeof document === 'undefined'
      ? new THREE.Texture()
      : new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/surface-atlas.webp`);
    atlas.name = 'CC0 surface atlas';
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.wrapS = atlas.wrapT = THREE.ClampToEdgeWrapping;
    atlas.magFilter = THREE.LinearFilter;
    atlas.minFilter = THREE.LinearMipmapLinearFilter;
    atlas.generateMipmaps = true;
    atlas.anisotropy = 4;
  }
  return atlas;
}

/** Shared shader code: the texture tile size is in world metres and texture colors only modulate the base material. */
export const surfaceAtlasGlsl = `
uniform sampler2D uSurfaceAtlas;
vec2 surfaceAtlasUv(float slot, vec2 world, float tileSize) {
  vec2 p = fract(world / tileSize);
  vec2 inner = vec2(2.5) + p * 255.0;
  return vec2((slot * 260.0 + inner.x) / 780.0, inner.y / 260.0);
}
vec3 surfaceGrain(float slot, vec2 world, float tileSize, vec3 meanColor, float strength) {
  vec3 color = texture2D(uSurfaceAtlas, surfaceAtlasUv(slot, world, tileSize)).rgb;
  vec3 variation = clamp(color / max(meanColor, vec3(0.001)), vec3(0.58), vec3(1.5));
  return mix(vec3(1.0), variation, strength);
}`;

/** Linear RGB means of source color maps, measured before atlas downsampling; keep the chosen material's base color. */
export const SURFACE_MEAN_LINEAR = {
  plaster: 'vec3(0.6797, 0.653214, 0.630002)',
  cobble: 'vec3(0.201628, 0.169985, 0.113757)',
  asphalt: 'vec3(0.195169, 0.195138, 0.195065)',
} as const;
