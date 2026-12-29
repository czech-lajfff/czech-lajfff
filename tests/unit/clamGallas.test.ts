import { readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry } from '../../src/world/buildingGeometry';
import { expect, it } from 'vitest';
import { Color, Mesh, Raycaster, Vector3 } from 'three';
import { TowerKit } from '../../src/world/towerModels';
import { clamGallas } from '../../src/world/clamGallas';
import { APEX, RISALIT, CLAM_DATUM, CLAM_GALLAS, CLAM_WINDOWS, clamGallasPanes, clamPoint } from '../../src/world/clamGallasPlan';
import { MODEL_PANE } from '../../src/world/shopRooms';

it('Clam-Gallas: siluety a portály se vejdou do rozpočtu, skla nezakryje vzdálená náhrada', () => {
  for (const lod of [0,1,2]) {
    const k = new TowerKit();
    k.lod = lod;
    clamGallas(k);
    k.group.updateMatrixWorld();
    const triangles = (k.group.children as Mesh[]).reduce((sum,m) =>
      sum + (m.geometry.index?.count ?? m.geometry.attributes.position.count)/3, 0);
    console.log({lod, triangles});
    expect(triangles).toBeLessThanOrEqual(2600);
    if (!lod) continue;
    for (const w of CLAM_WINDOWS) {
      const [x,z] = clamPoint(w,0,1);
      const ray = new Raycaster(new Vector3(x,(w.y0+w.y1)/2,z),w.side ? new Vector3(1,0,0) : new Vector3(0,0,-1),0,.85);
      expect(ray.intersectObject(k.group),String(w.u)).toHaveLength(0);
    }
  }
});

it('37 tabulí zachová polohu a ve vzdálené dávce povolí noční okna', () => {
  function panes(tile?: [number,number]) {
    const points: number[][] = [];
    clamGallasPanes({ setColor() {}, tri() {}, vert(x,y,z,nx,ny,nz,u,v,code) {
      if (tile) expect([u,v,code]).toEqual([...tile,0]);
      else expect(code).toBe(MODEL_PANE);
      return points.push([x,y,z])-1;
    } },new Color(),MODEL_PANE,tile);
    return points;
  }
  expect(panes()).toHaveLength(37*4);
  expect(panes([-1,0])).toEqual(panes());
  const tile = decodeTile(readFileSync('public/data/world/t_-1_0.bin'));
  const b = tile.buildings.find(rec => rec.id === CLAM_GALLAS)!;
  const g = buildLodGeometry([{ b, base: CLAM_DATUM, tx: -1, tz: 0 }])!;
  const visible = new Set<string>();
  for (const i of g.index) {
    if (g.extra[i*4] === -1 && g.extra[i*4+1] === 0 && g.extra[i*4+2] === 0)
      visible.add(g.position.subarray(i*3,i*3+3).join());
  }
  for (const point of panes()) expect(visible.has(point.map(Math.fround).join())).toBe(true);
});

it('vrcholová socha LOD1 má tělo i hlavu viditelnou ze dvora i z boku', () => {
  const k = new TowerKit();
  k.lod = 1;
  clamGallas(k);
  k.group.updateMatrixWorld();
  for (const h of [1,1.71]) {
    const centre = new Vector3(0,APEX-.1+h,RISALIT-.3);
    for (const direction of [new Vector3(0,0,1),new Vector3(-1,0,0)]) {
      const ray = new Raycaster(centre.clone().addScaledVector(direction,-1),direction,0,1);
      expect(ray.intersectObject(k.group).length).toBeGreaterThan(0);
    }
  }
});
