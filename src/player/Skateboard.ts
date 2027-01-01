import type { Group, Mesh } from 'three';
import type { RideTrick } from '../sports/freestyleLogic';
import type { GameCtx } from '../core/ctx';
import { t } from '../i18n';
import { AIR_TRICKS, SkateMotion, STEP, type AirTrick, type SkateWorld } from './skateMotion';
import { SkateEdges } from './skateEdges';
import { softGround } from '../world/softGround';
import { skateModel } from './skateModel';
import { BAR_Y, DECK_Y, STEM_Z, stuntScooterModel, type StuntScooter } from './stuntScooterModel';

/** Horní plocha prkna nad koly: počátek postavy, která na něm stojí. */
const DECK_TOP=.107;
/** Stupátko je počátek postavy; řídítka se drží vůči němu. */
const GRIP:[number,number,number]=[.2,BAR_Y-DECK_Y,STEM_Z+.2];
const SCOOTER_RIG={crank:null,crankR:0,grip:null,wheelGrip:GRIP};

/** Prkno nebo freestyle koloběžka: stejný pohyb, jiné triky a postoj. */
export class Skateboard {
  motion:SkateMotion|null=null;
  kind:'skateboard'|'scooter'='skateboard';
  /** Trik z čistě dokončeného skoku; `onBail` = pád. */
  onTrick?:(trick:RideTrick,points:number)=>void;
  onBail?:()=>void;
  private mesh?:Mesh;
  private scooter?:StuntScooter;
  private trick:AirTrick|null=null;
  private recovery=0;
  private airborne=false;
  private landing=0;
  private padIndex=-1;
  private padJump=false;
  private acc=0;
  private jump=false;
  private world:SkateWorld;
  /** Poslední odpověď na povrch; ptá se znovu až po 20 cm jízdy. */
  private softAt={x:Infinity,z:Infinity,snow:0,soft:false};
  private softNoted=false;
  /** `ground` dává pokrytí sněhem a povrch nejbližší cesty podle OSM (null = neznámý). */
  constructor(private ctx:GameCtx,roads:Group,private ground:{snow():number;unpaved(x:number,z:number):boolean|null}={snow:()=>0,unpaved:()=>null}){
    window.addEventListener('gamepadconnected',e=>{
      if(e.gamepad.mapping==='standard') this.padIndex=e.gamepad.index;
    });
    window.addEventListener('gamepaddisconnected',e=>{
      if(e.gamepad.index===this.padIndex){ this.padIndex=-1; this.padJump=false; }
    });
    const col=ctx.collision, edges=new SkateEdges(roads,col);
    this.world={ground:(x,z,y)=>col.groundAt(x,z,y),blocked:(x,z,y)=>col.resolve(x,z,.19,y).hit,edges:(x,z)=>edges.near(x,z),soft:(x,z,y)=>this.softGround(x,z,y)};
  }
  private softGround(x:number,z:number,y:number):boolean{
    const last=this.softAt,snow=this.ground.snow();
    if(Math.hypot(x-last.x,z-last.z)<.2 && snow===last.snow) return last.soft;
    const {collision,world}=this.ctx,floor=collision.groundAt(x,z,y);
    // most, rampa, schody a střecha nejsou kreslená zem pod nimi
    const built=floor.bridge || collision.sportSurface?.(x,z)!==undefined || floor.y>collision.terrain.heightAt(x,z)+.06;
    this.softAt={x,z,snow,soft:!built && softGround(world.tilesNear(x,z,1),x,z,snow,this.ground.unpaved)};
    return this.softAt.soft;
  }
  stop(){
    this.recovery=0; this.airborne=false; this.landing=0; this.motion=null; this.acc=0; this.jump=false; this.trick=null;
    this.show(false);
  }
  /** Model se staví až při prvním použití. */
  private show(on:boolean){
    const board=on && this.kind==='skateboard', scooter=on && !board;
    if(board && !this.mesh){ this.mesh=skateModel(); this.mesh.name='skateboard'; this.mesh.rotation.order='YXZ'; this.ctx.scene.add(this.mesh); }
    if(scooter && !this.scooter){ this.scooter=stuntScooterModel(); this.ctx.scene.add(this.scooter.root); }
    if(this.mesh) this.mesh.visible=board;
    if(this.scooter) this.scooter.root.visible=scooter;
  }
  /** Nasednutí bez klávesy B (režim Jízda): hráč už musí stát na místě startu. */
  mount(kind:'skateboard'|'scooter'):boolean{
    const p=this.ctx.player, floor=this.world.ground(p.pos.x,p.pos.z,p.pos.y);
    if(!this.ctx.canTravel || p.swimming || floor.water) return false;
    this.stop();
    this.kind=kind;
    this.motion=new SkateMotion(p.pos.x,floor.y,p.pos.z,p.heading);
    p.pos.y=floor.y;
    this.show(true); this.help();
    return true;
  }
  /** true: krok pěšího řadiče je tento snímek nahrazen prknem. */
  update(dt:number){
    const {player:p,input:i,hud}=this.ctx;
    const pad=this.padIndex<0 ? null : navigator.getGamepads()[this.padIndex];
    const jump=!!pad?.buttons[0]?.pressed, ollie=jump && !this.padJump;
    this.padJump=jump;
    if(!this.ctx.canTravel || p.swimming || p.skating || p.godMode){
      this.stop(); return false;
    }
    if(this.recovery>0){
      this.recovery=Math.max(0,this.recovery-dt);
      const ground=this.world.ground(p.pos.x,p.pos.z,p.pos.y).y;
      p.vel.y-=9.81*dt; p.pos.y=Math.max(ground,p.pos.y+p.vel.y*dt);
      p.onGround=p.pos.y<=ground;
      p.speed=0; p.ride(dt); p.sync();
      p.avatar.root.rotation.z=.95*Math.sin(Math.PI*this.recovery/.55);
      return true;
    }
    let m=this.motion;
    if(m && Math.hypot(p.pos.x-m.x,p.pos.y-m.y,p.pos.z-m.z)>.25){ this.stop(); return false; }
    if(i.pressed('KeyB') && !i.uiOpen){
      if(m){ this.stop(); return false; }
      if(!p.onGround) return false;
      const floor=this.world.ground(p.pos.x,p.pos.z,p.pos.y);
      if(floor.water) return false;
      m=this.motion=new SkateMotion(p.pos.x,floor.y,p.pos.z,p.heading);
      this.show(true); this.help();
    }
    if(!m) return false;
    if(!i.uiOpen){
      if(i.pressed('KeyR')){
        if(m.phase==='roll' && m.speed<.6){ this.kind=this.kind==='scooter'?'skateboard':'scooter'; this.show(true); this.help(); }
        else hud.notify(t('skate.swapStop'),'info',2200);
      }
      const scooter=this.kind==='scooter';
      if(i.pressed('KeyX')) this.trick=scooter?'barspin':'kickflip';
      if(i.pressed('KeyQ')) this.trick=scooter?'tailwhip':'shuvit';
    }
    if(!m.soft) this.softNoted=false;
    else if(!this.softNoted && !i.uiOpen && (i.isDown('KeyW') || i.pressed('Space') || ollie)){ this.softNoted=true; hud.notify(t('skate.soft'),'info',3500); }
    this.acc=Math.min(this.acc+dt,STEP*3);
    this.jump ||= !i.uiOpen && (i.pressed('Space') || ollie);
    while(this.acc+1e-10>=STEP){
      this.acc-=STEP;
      const axis=pad?.axes[0]??0;
      const steer=i.axis('KeyD','KeyA') || (!i.uiOpen && Math.abs(axis)>.15 ? -axis : 0); // kladné řízení zatáčí doleva
      m.step({push:i.isDown('KeyW') || (!i.uiOpen && !!pad?.buttons[7]?.pressed),
        brake:i.isDown('KeyS') || (!i.uiOpen && !!pad?.buttons[6]?.pressed),steer,jump:this.jump,trick:this.trick},this.world);
      this.jump=false; this.trick=null;
      if(m.phase==='fall'){
        hud.notify(t(this.kind==='scooter'?'skate.fallScooter':'skate.fall')); this.onBail?.(); this.stop(); this.recovery=.55; p.vel.set(0,Math.min(0,p.vel.y),0); p.onGround=false; return true;
      }
      if(m.lastAward) for(const id of m.tricks){
        this.onTrick?.(id==='ollie' && this.kind==='scooter'?'hop':id, id==='ollie'?100:id==='grind'?150:AIR_TRICKS[id]);
      }
    }
    p.pos.set(m.x,m.y,m.z); p.vel.set(Math.sin(m.h)*m.speed,m.vy,Math.cos(m.h)*m.speed);
    p.heading=m.h; p.speed=m.speed; p.onGround=m.phase!=='air'; p.ride(dt);
    const turn=m.spin ? m.spin.progress*Math.PI*2 : 0;
    if(this.kind==='scooter'){
      const {root,deck,bars}=this.scooter!;
      // Při tailwhipu stupátko podjede pod nohama: postava se nadlehčí, ruce zůstanou na řídítkách.
      const lift=m.spin?.type==='tailwhip' ? .12*Math.sin(turn/2) : 0;
      GRIP[1]=BAR_Y-DECK_Y-lift;
      p.avatar.animate(dt,m.speed,'scooter',SCOOTER_RIG); p.sync();
      p.avatar.root.position.y+=DECK_Y+lift;
      p.avatar.root.position.x-=Math.sin(m.h)*.2; p.avatar.root.position.z-=Math.cos(m.h)*.2;
      root.position.copy(p.viewPos); root.rotation.y=m.h;
      deck.rotation.y=m.spin?.type==='tailwhip'?turn:0;
      bars.rotation.y=m.spin?.type==='barspin'?turn:0;
      return true;
    }
    const air=m.phase==='air';
    if(!air && this.airborne) this.landing=1;
    this.airborne=air; this.landing=Math.max(0,this.landing-dt/.35);
    // Ve vrcholu skoku jsou kolena nejvýš; při triku musí být nohy nad točícím se prknem celou otočku.
    const tuck=air ? Math.max(1-Math.min(1,Math.abs(m.vy)/3.4),m.spin?Math.sin(m.spin.progress*Math.PI):0) : 0;
    p.avatar.setSport({push:m.kick,crouch:air?0:Math.max(this.landing,m.phase==='grind'?.45:.1),tuck});
    p.avatar.animate(dt,m.speed,'skateboard'); p.sync();
    p.avatar.root.position.y+=DECK_TOP;
    const board=this.mesh!, flip=m.spin?.type==='kickflip'?turn:0;
    // Kickflip se točí kolem podélné osy prkna, ne kolem koleček.
    board.position.set(p.pos.x+Math.cos(m.h)*Math.sin(flip)*.07,p.viewPos.y+.07*(1-Math.cos(flip)),p.pos.z-Math.sin(m.h)*Math.sin(flip)*.07);
    board.rotation.set(0,m.h+(m.spin?.type==='shuvit'?turn/2:0),flip);
    return true;
  }
  private help(){
    const scooter=this.kind==='scooter', touch=this.ctx.input.touchMode;
    this.ctx.hud.notify(t(touch?(scooter?'skate.helpScooter.touch':'skate.help.touch'):(scooter?'skate.helpScooter':'skate.help')),'info',8000);
  }
}
