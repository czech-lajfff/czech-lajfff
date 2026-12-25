// Jediný kinematický jezdec. Jednotky m, s, rad; poloha je na spodku koleček.
export interface GrindEdge { ax:number; az:number; bx:number; bz:number; top:number; endTop?:number }
export interface SkateWorld {
  ground(x:number,z:number,y:number):{y:number;water:boolean};
  blocked(x:number,z:number,y:number):boolean;
  edges(x:number,z:number):GrindEdge[];
  /** tráva, hlína, štěrk nebo sníh: kolečka se boří a není se od čeho odrazit */
  soft?(x:number,z:number,y:number):boolean;
}
/** Zpomalení na měkké zemi (m/s²): ze 4 m/s zastaví asi za 2,5 m. */
const SOFT_DRAG=3.2;
export function edgeContact(e:GrindEdge,x:number,y:number,z:number,h:number) {
  const dx=e.bx-e.ax,dz=e.bz-e.az,len=Math.hypot(dx,dz);
  if(len<.32) return null;
  const u=((x-e.ax)*dx+(z-e.az)*dz)/(len*len);
  if(u<0 || u>1) return null;
  const px=e.ax+dx*u,pz=e.az+dz*u,py=e.top+((e.endTop??e.top)-e.top)*u;
  const along=(Math.sin(h)*dx+Math.cos(h)*dz)/len;
  if(Math.abs(along)<.89 || Math.hypot(px-x,pz-z)>.18 || Math.abs(y-py)>.10) return null;
  return {x:px,y:py,z:pz,h:Math.atan2(dx*Math.sign(along),dz*Math.sign(along))};
}
/** Triky ve vzduchu: prkno se překlopí nebo otočí, koloběžce se protočí řídítka nebo stupátko. */
export type AirTrick='kickflip'|'shuvit'|'barspin'|'tailwhip';
export const AIR_TRICKS:Readonly<Record<AirTrick,number>>={kickflip:150,shuvit:120,barspin:120,tailwhip:180};
/** Délka otočky; ollie trvá asi 0,7 s, pozdě začatý trik se nestihne dotočit. */
export const AIR_TRICK_TIME=.42;
export interface SkateInput { push:boolean; brake:boolean; steer:number; jump:boolean; trick?:AirTrick|null }
export const STEP=1/60;

export class SkateMotion {
  phase:'roll'|'air'|'grind'|'fall'='roll';
  speed=0; vy=0; pending=0; multiplier=1; total=0; lastAward=0;
  /** Triky od odrazu; platí až při čistém dopadu (`lastAward` > 0). */
  tricks:('ollie'|'grind'|AirTrick)[]=[];
  spin:{type:AirTrick;progress:number}|null=null;
  /** Kolečka jsou na měkké zemi. */
  soft=false;
  private kickIn=0;
  constructor(public x:number,public y:number,public z:number,public h:number){}
  /** Odraz nohou 0–1 po stisku, 0 = obě nohy na prkně. */
  get kick():number{ return this.phase==='roll' && this.kickIn>0 ? 1-this.kickIn/.58 : 0; }
  private fall() { this.phase='fall'; this.tricks=[]; this.spin=null; this.pending=0; this.multiplier=1; this.speed=this.vy=0; }
  step(input:SkateInput,world:SkateWorld) {
    if(this.phase==='fall') return;
    if(this.phase==='roll') this.tricks=[];
    this.lastAward=0;
    this.kickIn=Math.max(0,this.kickIn-STEP);
    this.soft=this.phase==='roll' && !!world.soft?.(this.x,this.z,this.y);
    if(this.phase==='roll' && input.push && this.kickIn<=0){
      this.speed+=Math.max(0,(this.soft?.5:1.5)*(1-this.speed/7)); this.kickIn=.58;
    }
    if(this.phase!=='air'){
      this.speed=Math.max(0,this.speed-STEP*(.22+.007*this.speed*this.speed+(input.brake?3.5:0)+(this.soft?SOFT_DRAG:0)));
    }
    if(this.phase==='roll') this.h+=input.steer*STEP*Math.min(this.speed,1.8);
    if(input.jump && this.phase==='roll' && !this.soft){
      this.vy=3.45; this.phase='air'; this.pending=100; this.multiplier=1; this.tricks=['ollie'];
    }
    let nx=this.x+Math.sin(this.h)*this.speed*STEP, nz=this.z+Math.cos(this.h)*this.speed*STEP;
    const floor=world.ground(nx,nz,this.y);
    if(floor.water){ this.fall(); return; }
    if(this.phase==='roll'){
      const delta=floor.y-this.y;
      if(delta>.16){ this.fall(); return; }
      if(delta < -.10) this.phase='air';
      else {
        this.speed=Math.sqrt(Math.min(14*14,Math.max(0,this.speed*this.speed-2*9.81*delta)));
        this.y=floor.y;
      }
    }
    if(this.spin && (this.spin.progress+=STEP/AIR_TRICK_TIME)>=1){
      const {type}=this.spin; this.spin=null;
      this.pending+=AIR_TRICKS[type]; if(!this.tricks.includes(type)) this.multiplier++;
      this.tricks.push(type);
    }
    if(this.phase==='air' && input.trick && !this.spin) this.spin={type:input.trick,progress:0};
    if(this.phase==='air') this.vy-=9.81*STEP;
    let ny=this.y+this.vy*STEP;
    if((this.phase==='air' && this.vy<=0 || this.phase==='grind') && this.speed>.65 && !this.spin){
      let contact=null;
      for(const edge of world.edges(nx,nz)){
        const c=edgeContact(edge,nx,ny,nz,this.h);
        if(c && c.y>floor.y+.06 && (!contact || c.y>contact.y)) contact=c;
      }
      if(contact){
        if(this.phase!=='grind' && !this.tricks.includes('grind')){ this.pending+=150; this.multiplier++; this.tricks.push('grind'); }
        this.phase='grind'; this.vy=0;
        nx=contact.x; ny=contact.y; nz=contact.z; this.h=contact.h;
      } else if(this.phase==='grind') this.phase='air';
    } else if(this.phase==='grind') this.phase='air';
    if(world.blocked(nx,nz,ny)){
      if(this.speed>2 || this.phase!=='roll'){ this.fall(); return; }
      this.speed=0; return;
    }
    if(this.phase==='air' && ny<=floor.y && this.vy<=0){
      if(this.vy < -5.8 || this.spin){ this.fall(); return; }
      this.phase='roll'; ny=floor.y; this.vy=0;
      this.lastAward=this.pending*this.multiplier; this.total+=this.lastAward;
      this.pending=0; this.multiplier=1;
    }
    this.x=nx; this.y=ny; this.z=nz;
  }
}
