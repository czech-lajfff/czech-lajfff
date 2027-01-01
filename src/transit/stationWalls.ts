import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RepaintTexture } from '../render/repaintTexture';
import { routeColors } from './routePalette';
import { paintStationName } from './stationSignArt';

interface WallBox { x: number; y: number; z: number; sx: number; sy: number; sz: number }
export interface MetroWallLabel { name: string; line: string }

const ATLAS_WIDTH = 512, ATLAS_HEIGHT = 128;
const CELL_X = 4, CELL_WIDTH = 504, CELL_HEIGHT = 60;
const cellY = [2, 66];

/** Stěny a tabule sdílejí jeden mesh a atlas dvou jmen. Buňky mají mezi sebou rezervu pro lineární filtr. */
export function metroStationWalls(walls: readonly WallBox[], labels: readonly [MetroWallLabel, MetroWallLabel],
  concrete: THREE.MeshStandardMaterial): THREE.Mesh {
  const background = `#${concrete.color.getHexString()}`;
  const atlas = new RepaintTexture(canvas => {
    canvas.width = ATLAS_WIDTH; canvas.height = ATLAS_HEIGHT;
    const g = canvas.getContext('2d')!;
    g.fillStyle = background; g.fillRect(0, 0, ATLAS_WIDTH, ATLAS_HEIGHT);
    labels.forEach(({ name, line }, i) => {
      g.save();
      g.translate(CELL_X, cellY[i]);
      paintStationName(g, name, routeColors('metro', line).color, CELL_WIDTH, CELL_HEIGHT, true);
      g.restore();
    });
  }, { width: ATLAS_WIDTH, height: ATLAS_HEIGHT });
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.minFilter = THREE.LinearFilter;
  atlas.generateMipmaps = false;
  const geometry: THREE.BufferGeometry[] = [];
  walls.forEach(({ x, y, z, sx, sy, sz }, index) => {
    const wall = new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
    const uv = wall.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, .5 / ATLAS_WIDTH, 1 - .5 / ATLAS_HEIGHT);
    geometry.push(wall);
    const side = Math.sign(x), row = cellY[Math.floor(index / 2)];
    for (const offset of [-4, 4]) {
      const board = new THREE.PlaneGeometry(3.2, 0.53)
        .rotateY(-side * Math.PI / 2)
        .translate(x - side * (sx / 2 + 0.006), 2.75, z + offset);
      const uv = board.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (CELL_X + uv.getX(i) * CELL_WIDTH) / ATLAS_WIDTH,
        1 - (row + (1 - uv.getY(i)) * CELL_HEIGHT) / ATLAS_HEIGHT);
      geometry.push(board);
    }
  });
  const combined = mergeGeometries(geometry)!;
  for (const part of geometry) part.dispose();
  const material = concrete.clone();
  material.color.set('#ffffff');
  material.map = atlas;
  material.addEventListener('dispose', () => atlas.dispose());
  const mesh = new THREE.Mesh(combined, material);
  mesh.name = 'metro-station-wall';
  return mesh;
}
