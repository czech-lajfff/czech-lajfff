import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { t } from '../i18n';
import { archetypeIndex, CUT } from '../people/archetypes';
import type { CastleUniform } from '../people/ultra/ultraGearLook';
import { generatePerson } from '../people/generator';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import { advancePhase, STATE } from '../people/rig';
import { GUARD_AT, guardLook, guardPhase, guardPlace, guardUniform, lightUniform, type GuardPhase } from './castleGuard';

const { x: X, z: Z } = GUARD_AT;

// Žerď i stylizovaná trikolóra v jediné geometrii s barvami vrcholů.
function banner() {
  const pos: number[] = [], colors: number[] = [];
  function triangle(rgb: number, ...xyz: number[]) {
    pos.push(...xyz);
    const c = new THREE.Color(rgb);
    for (let i=0;i<3;i++) colors.push(c.r,c.g,c.b);
  }
  for (let i=0;i<4;i++) {
    const x=.025*Math.cos(i*Math.PI/2), z=.025*Math.sin(i*Math.PI/2);
    const nx=-z, nz=x;
    triangle(0xbd995a,x,0,z,nx,0,nz,nx,2.85,nz);
    triangle(0xbd995a,x,0,z,nx,2.85,nz,x,2.85,z);
  }
  for (const [y,color] of [[2.8,0xf5f2ea],[2.12,0xc83535]]) {
    triangle(color,0,y,0,1.02,y-.08,.13,.51,2.43,.04);
    triangle(color,1.02,y-.08,.13,1.02,2.38,.13,.51,2.43,.04);
  }
  triangle(0x235496,0,2.12,0,0,2.8,0,.51,2.43,.04);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  return new THREE.Mesh(geo,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}));
}

export class CastleGuardScene {
  phase: GuardPhase = 'off';
  private ids: number[] = [];
  private light = false;
  private uniform: CastleUniform = 'dark';
  private flag?: ReturnType<typeof banner>;
  private sounded = -1;
  constructor(private ctx: GameCtx, private people: PeopleRenderer) {}

  update(): void {
    const {ctx,people} = this, {time} = ctx, pos = ctx.player.pos;
    const near = ctx.outdoors && (pos.x-X)**2 + (pos.z-Z)**2 < 85**2 && Math.abs(pos.y-ctx.terrain.heightAt(X,Z)) < 65;
    const phase = near ? guardPhase(time) : 'off';
    if (phase === 'off' && !this.ids.length) return;
    const light = lightUniform(time.date), uniform = guardUniform(time.date);
    const march = phase === 'noon' ? 8 : phase === 'change' ? 2 : 0;
    const total = phase === 'off' ? 0 : 2 + march + (phase === 'noon' ? 5 : 0);
    const fresh = phase !== this.phase || light !== this.light;
    if (fresh) {
      this.phase = phase; this.light = light;
      for (const id of this.ids) people.remove(id);
      this.ids.length = 0;
      for (let i=0;i<total;i++) {
        const spectator = i >= 2+march;
        // Společný střih družstva, obecenstvo se liší barvou oděvu v paletě instance.
        const look = spectator ? generatePerson(203+i,{temp:light?21:8}) : guardLook(i,light);
        if (spectator) look.arch = archetypeIndex(0,CUT.CASUAL);
        this.ids.push(people.add(look,X,0,Z,0));
      }
      if (phase === 'noon' && !this.flag) { this.flag = banner(); ctx.scene.add(this.flag); }
      if (this.flag) this.flag.visible = phase === 'noon';
    }
    if (uniform !== this.uniform || fresh) {
      // podrobný stejnokroj jen v Ultra; dnešní postavy se nemění
      this.uniform = uniform;
      this.ids.slice(0, 2 + march).forEach((id) => people.setUltraGear(id, { castle: uniform }));
    }
    const sec = time.seconds % 3600;
    if (phase === 'noon' && sec < 3 && this.sounded !== time.day) {
      this.sounded = time.day;
      ctx.audio.fanfare(); ctx.hud.notify(t('attr.castleNoon'));
    }
    // Přicházejí od Matyášovy brány, zastaví na náměstí a po předání odpochodují (rozestavění guardPlace).
    const end = phase === 'noon' ? 90 : 30;
    this.ids.forEach((id,i)=>{
      const { x, z, heading, walking, distance } = guardPlace(i, march, sec, end);
      if (march && i < 2 + march) {
        people.setState(id, walking ? STATE.WALK : STATE.STAND);
        people.setGait(id, advancePhase(0, distance, 1.79), walking ? 1 : 0);
      }
      const y=ctx.collision.groundAt(x,z).y;
      people.setTransform(id,x,y,z,heading);
      if (i===2 && phase==='noon' && this.flag) this.flag.position.set(x,y+.12,z+.31);
    });
  }
}
