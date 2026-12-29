import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { soundOut } from '../audio/mixer';
import { toLocal } from '../geo/proj';
import type { FaunaActivity } from './faunaCalendar';

type Activity = FaunaActivity;
type Species = 'swift' | 'houseMartin' | 'swallow' | 'rook' | 'jackdaw' | 'kestrel' | 'bat';
function flock(kind: Species, lat: number, lon: number, height: number, size: number) {
  const [x, z] = toLocal(lat, lon);
  return { kind, x, z, height, size };
}
const sites = [
  flock('swift', 50.08755, 14.42145, 37, 12), // Staré Město
  flock('houseMartin', 50.08724, 14.42095, 29, 6),
  flock('swift', 50.0753, 14.4381, 34, 9), // Vinohrady
  flock('swallow', 50.0864, 14.4088, 12, 6), // na Kampě u Karlova mostu
  flock('kestrel', 50.0806, 14.4388, 22, 1), // Riegrovy sady
  flock('kestrel', 50.0875, 14.4231, 43, 1), // u Týna
  flock('rook', 50.1038, 14.3961, 40, 24), // pás Bubeneč–Dejvice
  flock('jackdaw', 50.1038, 14.3961, 37, 10),
  flock('bat', 50.10625, 14.41798, 8, 6), // Srpeček ve Stromovce, modelový lov nad vodou
];
const shape: Record<Species, [number, number, number]> = {
  // rozpětí (m), délka (m), barva siluety zespodu
  swift: [.47, .18, 0x383432], houseMartin: [.29, .13, 0xa8a5a0], swallow: [.34, .19, 0x928077],
  rook: [.96, .46, 0x22232a], jackdaw: [.69, .34, 0x464952], kestrel: [.76, .35, 0x986947],
  bat: [.31, .23, 0x242126],
};
const colours = Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, new THREE.Color(v[2])]));

function cry(ctx: GameCtx, level: number) {
  const ac = ctx.audio.context;
  if (!ac || ac.state !== 'running' || ctx.audio.muted || !ctx.audio.ambientVolume) return;
  const t = ac.currentTime, osc = ac.createOscillator(), gain = ac.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(3700, t);
  osc.frequency.exponentialRampToValueAtTime(5500, t + .055);
  osc.frequency.exponentialRampToValueAtTime(2900, t + .34);
  gain.gain.setValueAtTime(.00001, t);
  gain.gain.exponentialRampToValueAtTime(Math.max(.00002, .024 * ctx.audio.ambientVolume * level), t + .04);
  gain.gain.exponentialRampToValueAtTime(.00001, t + .34);
  osc.connect(gain).connect(soundOut(ac, 'city'));
  osc.onended = () => { osc.disconnect(); gain.disconnect(); };
  osc.start(t); osc.stop(t + .35);
}

export class SkyBirds {
  readonly mesh: THREE.InstancedMesh;
  birds = 0;
  // Zblízka přidáme za zápěstí ruční letky a ocas. I ty zůstanou v jediné dávce.
  private parts = new THREE.InstancedBufferAttribute(new Float32Array(
    sites.reduce((n, s) => n + s.size, 0) * 3 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private pose = new THREE.Object3D();
  private t = { value: 0 };
  private nextCry = 0;
  private refresh = 0;
  private activity?: Activity;
  constructor(private ctx: GameCtx) {
    // Dvě lomená křídla sdílejí hřbet. Tmavá špička proti světlému břichu jiřičky.
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      0,0,.5, 0,0,-.55, -.5,.08,-.42, 0,0,.5, .5,.08,-.42, 0,0,-.55,
    ], 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute([
      1,1,1, 1,1,1, .17,.18,.2, 1,1,1, .17,.18,.2, 1,1,1,
    ], 3));
    g.setAttribute('birdPart', this.parts);
    g.setAttribute('sideSign', new THREE.Float32BufferAttribute([-1,-1,-1, 1,1,1],1));
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true });
    mat.onBeforeCompile = shader => {
      shader.uniforms.flightTime = this.t;
      shader.vertexShader = 'uniform float flightTime; attribute vec3 birdPart; attribute float sideSign;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>
        // Každý pár trojúhelníků má stejné tři vrcholy: přední a zadní kořen a hrot.
        float part = birdPart.x;
        vec3 wrist = vec3(.24*sideSign,.06,.36);
        vec3 tip = vec3(.5*sideSign,.01,birdPart.y);
        if (part < .5 && position.x != 0.) transformed = tip;
        else if (part == 1. && position.x != 0.) transformed = wrist;
        else if (part == 2.) transformed = position.x != 0. ? tip :
          (position.z > 0. ? wrist : position);
        else if (part == 3.) transformed = position.x != 0. ?
          vec3(.10*sideSign,0.,birdPart.z) : vec3(0.,0.,position.z > 0. ? -.20 : -.70);
        if (part < 3.) transformed.y += abs(transformed.x)*.58*sin(flightTime*24.+instanceMatrix[3].x*.24);`);
    };
    this.mesh = new THREE.InstancedMesh(g, mat, this.parts.count);
    // Už při předkompilaci potřebujeme variantu s barvami instancí, i když ještě žádný pták neletí.
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.name = 'Ptáci a netopýři';
    this.mesh.count = 0; this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    ctx.scene.add(this.mesh);
  }

  update(dt: number, inside: boolean, activity: FaunaActivity, viewDistance = 135, siteDistance = 250) {
    const {mesh, pose, ctx} = this, eye = ctx.camera.position, t = this.t.value += dt;
    this.birds = mesh.count = 0; mesh.visible = false;
    if (inside) return;
    if (!this.activity || t >= this.refresh) {
      this.activity = activity;
      this.refresh = t + .5;
    }
    const a = this.activity;
    let audible = 0;
    for (const s of sites) {
      if ((eye.x-s.x)**2 + (eye.z-s.z)**2 > siteDistance**2) continue;
      const base = ctx.terrain.heightAt(s.x,s.z) + s.height;
      const corvid = s.kind === 'rook' || s.kind === 'jackdaw';
      const n = Math.round(s.size * (corvid ? Math.max(a[s.kind]*.18,a.roostFlight) : a[s.kind]));
      const [span,length] = shape[s.kind];
      for (let i=0; i<n; i++) {
        const phase = i*2.4+s.height, u = t*.48+phase, radius = 12+i*.8;
        let x = s.x + radius*Math.cos(u), z = s.z + 8*Math.sin(u), y = base + 2*Math.sin(u*1.7);
        let yaw = Math.atan2(-radius*Math.sin(u), 8*Math.cos(u)), bank = .35*Math.cos(u);
        if (s.kind === 'bat') {
          const radius = 5 + i * 0.9;
          x = s.x + radius * Math.cos(u * 1.35);
          z = s.z + 3.5 * Math.sin(u * 2.1 + phase);
          y = base + 2.2 + 1.8 * Math.sin(u * 1.7 + phase);
          yaw = Math.atan2(-radius * 1.35 * Math.sin(u * 1.35), 7.35 * Math.cos(u * 2.1 + phase));
          bank = 0.5 * Math.sin(u * 1.35);
        } else if (corvid && a.roostFlight > .05) {
          // Z Bubenče severoseverozápadně ke Kralupům; jeden opakovaný průlet, ne kružení.
          const along = ((t*9 + i*4) % 320) - 160;
          x = s.x - along*.30 + 7*Math.sin(phase); z = s.z - along;
          yaw = Math.atan2(-.30,-1); bank *= .25;
        } else if (s.kind === 'kestrel') {
          x = s.x + Math.cos(u)*1.3; z = s.z + Math.sin(u)*.7;
          y = base + .4*Math.sin(u); yaw = .6+.12*Math.sin(u); bank *= .15;
        }
        const d2 = (eye.x-x)**2 + (eye.y-y)**2 + (eye.z-z)**2;
        if (d2 > viewDistance**2) continue;
        pose.position.set(x,y,z); pose.rotation.set(0,yaw,bank,'YXZ');
        pose.scale.set(span,span,length); pose.updateMatrix();
        const near = d2 < 60**2, sweep = s.kind === 'swift' ? -.95 : corvid ? -.18 : -.45;
        const tail = s.kind === 'swallow' ? -1.42 : s.kind === 'swift' ? -.91 : -.75;
        for (let part = near ? 1 : 0; part <= (near ? 3 : 0); part++) {
          this.parts.setXYZ(mesh.count, part, sweep, tail);
          mesh.setMatrixAt(mesh.count, pose.matrix);
          mesh.setColorAt(mesh.count++, colours[s.kind]);
        }
        this.birds++;
        if (s.kind === 'swift') audible = Math.max(audible,1-Math.sqrt(d2)/85);
      }
    }
    mesh.visible = mesh.count > 0;
    if (mesh.visible) { this.parts.needsUpdate = true; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; }
    if (audible > .02 && t >= this.nextCry) { cry(ctx,audible); this.nextCry = t + 5 + 6*(1-a.swift); }
  }
}
