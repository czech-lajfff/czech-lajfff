import * as THREE from 'three';
import { applyLampLight } from '../world/lampLight';
import { BONE, type AvatarDims } from './avatarPose';

/** Původní pracovní výstroj pro C1a; žádné znaky ani tvary převzaté z cizích postav. */
export class HeroCostume {
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly objects: THREE.Object3D[] = [];
  private readonly tails = new THREE.Group();
  private readonly boots: THREE.Mesh[] = [];
  private readonly headwear: THREE.Object3D[] = [];
  private readonly goggles: THREE.Object3D[] = [];
  private time = 0;
  private spread = 0;
  private readonly cuff = new THREE.Vector3();
  private readonly panels: THREE.BufferGeometry;
  private readonly foldedPanels: Float32Array;

  constructor(private readonly bones: THREE.Bone[], dims: AvatarDims) {
    const cloth = this.material({ color: '#ffffff', roughness: 0.94, side: THREE.DoubleSide, vertexColors: true, forceSinglePass: true });
    const hood = this.material({ color: '#465c66', roughness: 0.95, side: THREE.DoubleSide });
    const frame = this.material({ color: '#80613d', roughness: 0.65, metalness: 0.18 });
    const spring = this.material({ color: '#c4aa69', roughness: 0.42, metalness: 0.52 });
    const headRadius = (dims.height - dims.chinY) / 2.01;
    const headCenter = dims.height - headRadius * 1.06 - dims.neckY;

    const cap = this.mesh(new THREE.SphereGeometry(headRadius * 1.15, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.43), hood);
    cap.scale.y = 0.58;
    cap.position.set(0, headCenter + headRadius * 0.65, 0);
    this.attach(this.bones[BONE.HEAD], cap);
    const brim = this.mesh(new THREE.BoxGeometry(headRadius * 1.75, 0.012, headRadius * 0.74), hood);
    brim.position.set(0, headCenter + headRadius * 0.79, headRadius * 0.85);
    this.attach(this.bones[BONE.HEAD], brim);
    const collar = this.mesh(new THREE.CylinderGeometry(headRadius * 0.65, headRadius * 0.78, 0.05, 12, 1, true), hood);
    collar.position.y = -0.035;
    this.attach(this.bones[BONE.HEAD], collar);
    for (const bone of [BONE.L_FOREARM, BONE.R_FOREARM]) {
      const glove = this.mesh(new THREE.SphereGeometry(0.048, 8, 6), frame);
      glove.scale.set(0.82, 1.32, 0.74);
      glove.position.y = -dims.forearm - dims.handLen * 0.37;
      this.attach(this.bones[bone], glove);
      this.headwear.push(glove);
    }

    this.headwear.push(cap, brim, collar);

    // Čiré dílenské brýle jsou vyjádřené jen vlastními tenkými obroučkami.
    const ring = this.geometry(new THREE.TorusGeometry(headRadius * 0.34, headRadius * 0.065, 4, 12));
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(ring, frame);
      lens.position.set(side * headRadius * 0.38, headCenter - headRadius * 0.04, headRadius * 0.79);
      lens.scale.set(1.05, 0.78, 1);
      this.attach(this.bones[BONE.HEAD], lens);
    }
    const bridge = this.mesh(new THREE.BoxGeometry(headRadius * 0.2, headRadius * 0.09, headRadius * 0.08), frame);
    bridge.position.set(0, headCenter - headRadius * 0.04, headRadius * 0.8);
    this.attach(this.bones[BONE.HEAD], bridge);

    for (const o of this.objects) if (o instanceof THREE.Mesh && (o.geometry === ring || o === bridge)) { o.userData.place = o.position.clone(); this.goggles.push(o); }

    // Krátké boční díly pracovního kabátu, ne samostatný plášť. V letu se rozevřou a ve větru zavlají.
    this.panels = this.geometry(this.makeTails());
    const positions = this.panels.getAttribute('position');
    this.foldedPanels = new Float32Array(positions.array);
    const tail = new THREE.Mesh(this.panels, cloth);
    tail.castShadow = true;
    tail.frustumCulled = false;
    this.tails.name = 'hero-coat-panels';
    this.tails.add(tail);
    this.attach(this.bones[BONE.PELVIS], this.tails);

    // Každá bota je jediná sloučená geometrie: kožený nárt, viditelná pružina a široká podrážka.
    const bootGeo = this.geometry(this.makeBoot(dims));
    for (const bone of [BONE.L_FOOT, BONE.R_FOOT]) {
      const boot = new THREE.Mesh(bootGeo, spring);
      boot.castShadow = true;
      boot.frustumCulled = false;
      this.attach(this.bones[bone], boot);
      this.boots.push(boot);
    }
  }

  private material(options: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial(options);
    applyLampLight(material, 'object');
    this.materials.push(material);
    return material;
  }

  private geometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
    this.geometries.push(geometry);
    return geometry;
  }

  private attach(parent: THREE.Object3D, object: THREE.Object3D): void {
    object.name = 'hero-costume';
    parent.add(object);
    this.objects.push(object);
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
    return new THREE.Mesh(this.geometry(geometry), material);
  }

  private makeTails(): THREE.BufferGeometry {
    const p: number[] = [], color: number[] = [], index: number[] = [];
    const panels = [
      [[0.085, -0.07, -0.04], [0.14, -0.16, -0.08], [0.12, -0.46, -0.13], [0.045, -0.42, -0.12]],
      [[-0.085, -0.07, -0.04], [-0.14, -0.16, -0.08], [-0.12, -0.46, -0.13], [-0.045, -0.42, -0.12]],
    ];
    const blue = new THREE.Color('#526b75'), ochre = new THREE.Color('#b08145');
    for (const corners of panels) {
      const base = p.length / 3;
      for (let i = 0; i < corners.length; i++) {
        p.push(...corners[i]);
        const c = i === 1 || i === 2 ? ochre : blue;
        color.push(c.r, c.g, c.b);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  }

  private makeBoot(dims: AvatarDims): THREE.BufferGeometry {
    const sole = new THREE.BoxGeometry(dims.ankleY * 2.45, 0.05, dims.height * 0.17)
      .translate(0, -0.235, dims.height * 0.035);
    const instep = new THREE.BoxGeometry(dims.ankleY * 2.1, 0.075, dims.height * 0.13)
      .translate(0, -0.015, dims.height * 0.04);
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 32; i++) {
      const t = i / 32, a = t * Math.PI * 8;
      points.push(new THREE.Vector3(Math.cos(a) * dims.ankleY * 0.75,
        -0.05 - t * 0.16, Math.sin(a) * dims.ankleY * 0.75 + dims.height * 0.035));
    }
    const coil = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, 0.014, 6, false);
    return this.merge([sole, instep, coil]);
  }

  private merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const positions: number[] = [], normals: number[] = [], indices: number[] = [];
    for (const geometry of parts) {
      geometry.computeVertexNormals();
      const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal'), base = positions.length / 3;
      for (let i = 0; i < p.count; i++) {
        positions.push(p.getX(i), p.getY(i), p.getZ(i));
        normals.push(n.getX(i), n.getY(i), n.getZ(i));
      }
      const index = geometry.getIndex();
      if (index) for (let i = 0; i < index.count; i++) indices.push(base + index.getX(i));
      else for (let i = 0; i < p.count; i++) indices.push(base + i);
      geometry.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    merged.setIndex(indices);
    merged.computeBoundingSphere();
    return merged;
  }

  /** Přidá drobné zavlnění a rozevření při plachtění; boty stlačí při tlumeném dopadu. */
  update(dt: number, gliding: boolean, windX: number, windZ: number, compression: number): void {
    this.time += Math.max(0, dt);
    this.spread += ((gliding ? 1 : 0) - this.spread) * (1 - Math.exp(-7 * dt));
    const flutter = Math.sin(this.time * 8) * (0.055 + Math.min(0.09, Math.hypot(windX, windZ) * 0.012));
    const positions = this.panels.getAttribute('position');
    for (const [panel, bone] of [BONE.L_FOREARM, BONE.R_FOREARM].entries()) {
      const sign = panel === 0 ? 1 : -1;
      this.bones[bone].localToWorld(this.cuff.set(0, -0.23, 0));
      this.tails.worldToLocal(this.cuff);
      for (let vertex = 0; vertex < 4; vertex++) {
        const index = panel * 4 + vertex;
        const x = this.foldedPanels[index * 3], y = this.foldedPanels[index * 3 + 1], z = this.foldedPanels[index * 3 + 2];
        const open = vertex === 1 ? this.cuff : vertex === 2 ? this.cuff.set(sign * 0.25, -0.48, -0.32 + flutter) : null;
        positions.setXYZ(index, x + ((open?.x ?? x) - x) * this.spread,
          y + ((open?.y ?? y) - y) * this.spread, z + ((open?.z ?? z) - z) * this.spread);
      }
    }
    positions.needsUpdate = true;
    this.panels.computeVertexNormals();
    const y = 1 - Math.max(0, Math.min(1, compression)) * 0.13;
    for (const boot of this.boots) boot.scale.y = y;
  }

  /** Podrobná hlava úrovně Ultra má vlastní čepici a ruce; brýle se posunou před její oči (`eye` = levé oko vůči hlavě). */
  fitUltra(eye: THREE.Vector3 | null): void {
    for (const o of this.headwear) { if (eye) o.layers.disableAll(); else o.layers.set(0); }
    for (const o of this.goggles) {
      const place = o.userData.place as THREE.Vector3;
      if (eye) o.position.set(Math.sign(place.x) * eye.x * 1.02, eye.y, eye.z + (place.x ? 0.024 : 0.03));
      else o.position.copy(place);
      if (place.x) o.scale.set(1.05, 0.78, 1).multiplyScalar(eye ? 0.74 : 1);
    }
  }

  dispose(): void {
    this.objects.forEach(object => object.removeFromParent());
    this.geometries.forEach(geometry => geometry.dispose());
    this.materials.forEach(material => material.dispose());
  }
}
