import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { Polyline, wrap } from '../core/util';
import { ColorBatch } from '../world/colorBatch';
import { LOD_DIST, lodLevelHyst, lodScale } from '../world/viewLod';
import { CRUISE_SPEED, cruiseUnderway, paddleAngle, type CruiseKind } from './cruiseCalendar';
import { cruiseOutline, cruiseSegments } from './cruiseCollision';
import { Sightseeing, sightseeingPose, SIGHTSEEING_HEIGHT_SCALE } from './Sightseeing';
import { CRUISE_SIZE, cruiseHull, cruisePaddles, steamPuff } from './cruiseModels';

const KINDS = ['vysehrad', 'vltava', 'modern'] as const;
type Moving = Exclude<CruiseKind, 'vysehrad'>;

// Lokální metry. Krátké výřezy dvou různých tras; každý okruh zůstává mezi stejnými jezy
// a nevyžaduje průjezd komorou. Modelový obrat uvnitř výřezu, nikoliv skutečný itinerář.
const CHART: Record<Moving, [number, number][]> = {
  vltava: [[-610,1430], [-603,1485], [-620,1540], [-665,1550], [-706,1517], [-725,1452], [-704,1395], [-652,1384]],
  modern: [[-605,-130], [-595,-62], [-605,5], [-650,36], [-695,8], [-678,-67], [-676,-126], [-644,-161]],
};
const MOORING = [-570, 1395, .05] as const; // vnější bok u pontonu při Rašínově nábřeží, jižně od Jiráskova mostu
const PUFFS = 4;
const PUFF_LIFE = 5.2;
const VIEW = 1000;

function loop(points: [number, number][]): Polyline {
  const spline = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), true);
  return new Polyline(spline.getPoints(points.length * 12).flatMap(p => [p.x, p.z]));
}

export function cruisePaths() {
  return { vltava: loop(CHART.vltava), modern: loop(CHART.modern) };
}

function smokeMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, alphaHash: true });
  mat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <alphahash_fragment>', `
      // Stejná neprůhledná dávka; dither jen na instancích kouře označených zápornou barvou.
      if (vColor.r < 0.0) {
        diffuseColor.rgb = vec3(0.20, 0.215, 0.22);
        if (getAlphaHashThreshold(vPosition) > 0.23) discard;
      }
    `);
  };
  return mat;
}

export class Cruises {
  readonly sightseeing: Sightseeing;
  readonly batch = new ColorBatch(smokeMaterial(), {
    name: 'transit-cruises', instances: 12, vertices: 12288, castShadow: false, receiveShadow: false,
  });
  private readonly paths = cruisePaths();
  private readonly geos = new Map<CruiseKind, number[]>();
  private readonly models = KINDS.map(kind => ({
    kind, hull: -1, wheel: -1, lod: 2, sailed: 0,
    outline: cruiseOutline(CRUISE_SIZE[kind]), key: `cruise:${kind}`,
    colliderAt: undefined as { x: number; y: number; z: number; heading: number } | undefined,
  }));
  private readonly puffs: number[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();
  private readonly sightseeingScale = new THREE.Vector3(1, SIGHTSEEING_HEIGHT_SCALE, 1);

  constructor(private ctx: GameCtx) {
    this.sightseeing = new Sightseeing(ctx);
    // Statické trupy po úrovních LOD, pohyblivá kolesa až za nimi, obláčky se stejnou geometrií za sebou.
    for (const kind of KINDS) this.geos.set(kind, []);
    for (const lod of [2, 1, 0]) for (const kind of KINDS) {
      this.geos.get(kind)![lod] = this.addGeometry(cruiseHull(kind, lod));
    }
    for (const ship of this.models) ship.hull = this.addInstance(this.geos.get(ship.kind)![2]);
    for (const ship of this.models) if (ship.kind !== 'modern') ship.wheel = this.addInstance(this.addGeometry(cruisePaddles(ship.kind)));
    const puff = this.addGeometry(steamPuff());
    for (let i = 0; i < PUFFS; i++) this.puffs.push(this.addInstance(puff));
  }

  private addGeometry(g: THREE.BufferGeometry): number {
    const id = this.batch.addGeometry(g);
    g.dispose();
    return id;
  }

  private addInstance(g: number): number {
    const id = this.batch.addInstance(g);
    this.batch.setVisible(id, false);
    return id;
  }

  /** Poloha středu a směr podle tečny vyhlazené přes délku části trupu. */
  private pose(kind: CruiseKind, sailed: number): readonly [number, number, number] {
    if (kind === 'vysehrad') return MOORING;
    const track = this.paths[kind];
    const [x, z] = track.sample(wrap(sailed, track.length));
    const [ax, az] = track.sample(wrap(sailed - 8, track.length)), [bx, bz] = track.sample(wrap(sailed + 8, track.length));
    return [x, z, Math.atan2(bx - ax, bz - az)];
  }

  update(dt: number): void {
    const { camera: { position: cam }, terrain, time, outdoors, settings, collision } = this.ctx;
    const scale = lodScale(settings.drawDistance);
    this.sightseeing.update(dt);
    let smoking = false;
    for (const ship of this.models) {
      const { kind, hull, wheel } = ship;
      const speed = cruiseUnderway(kind, time.date, time.seconds) ? CRUISE_SPEED[kind] : 0;
      // Okruhy se v centru kříží. Při nástupu a plavbě použij stejný trup
      // i kolizní klíč jako na pozadí, ne druhou loď.
      const tour = kind === 'modern' ? this.sightseeing.progress : null;
      if (tour === null) ship.sailed += speed * dt; // jako u přívozů: pohyb na pozadí i při zastavených hodinách
      const [x, z, heading] = tour === null ? this.pose(kind, ship.sailed) : sightseeingPose(tour);
      const y = terrain.waterLevelAt(x, z), d = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
      // Kdy nepluje, je Vltava mimo výřez, nikoliv druhý stálý exponát na náplavce.
      const active = outdoors && (tour !== null || kind === 'vysehrad' || speed > 0) && terrain.isWater(x, z);
      // Pohyblivý obrys nahradíme ve stejné poloze jako model; kotvící trup se do mřížky zapisuje jen při změně hladiny.
      if (active) {
        const old = ship.colliderAt;
        if (!old || old.x !== x || old.y !== y || old.z !== z || old.heading !== heading) {
          collision.addSegs(ship.key, cruiseSegments(ship.outline, x, y, z, heading), true);
          ship.colliderAt = { x, y, z, heading };
        }
      } else if (ship.colliderAt) {
        collision.removeTile(ship.key);
        ship.colliderAt = undefined;
      }
      const show = active && d < VIEW * scale;
      this.batch.setVisible(hull, show);
      if (!show) {
        if (wheel >= 0) this.batch.setVisible(wheel, false);
        continue;
      }
      ship.lod = lodLevelHyst(d, LOD_DIST.cruises, scale, ship.lod);
      this.batch.setGeometry(hull, this.geos.get(kind)![ship.lod]);
      this.matrix.makeRotationY(heading).setPosition(x, y, z);
      if (tour !== null) this.matrix.scale(this.sightseeingScale);
      this.batch.setMatrix(hull, this.matrix);
      const showWheel = kind !== 'modern' && ship.lod === 0;
      if (wheel >= 0) this.batch.setVisible(wheel, showWheel);
      if (showWheel) {
        const { wheel: radius, axleY } = CRUISE_SIZE[kind];
        this.turn.makeRotationX(paddleAngle(ship.sailed, radius)).setPosition(0, axleY, 0);
        this.batch.setMatrix(wheel, this.matrix.multiply(this.turn));
      }
      if (kind === 'vltava' && speed > 0 && ship.lod === 0) {
        smoking = true;
        this.updateSmoke(ship.sailed, speed, y);
      }
    }
    if (!smoking) for (const id of this.puffs) this.batch.setVisible(id, false);
  }

  private updateSmoke(sailed: number, speed: number, waterY: number): void {
    const { funnelY, funnelZ } = CRUISE_SIZE.vltava;
    for (let i = 0; i < PUFFS; i++) {
      const age = (sailed / speed + i * PUFF_LIFE / PUFFS) % PUFF_LIFE;
      const [x, z, h] = this.pose('vltava', sailed - age * speed);
      const r = (.19 + age * .27) * Math.min(1, (PUFF_LIFE - age) * 2.4);
      this.matrix.makeScale(r, r * .78, r).setPosition(
        x + Math.sin(h) * funnelZ + .44 * age, waterY + funnelY + .61 * age, z + Math.cos(h) * funnelZ + .18 * age,
      );
      this.batch.setMatrix(this.puffs[i], this.matrix);
      this.batch.setVisible(this.puffs[i], true);
    }
  }
}
