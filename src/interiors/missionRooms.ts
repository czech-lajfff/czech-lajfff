import * as T from 'three';
import { part, mergeParts } from '../attractions/common';
import { t } from '../i18n';
import type { BuiltInterior, InteriorSpot } from './Interiors';
import { InteriorCollision, type Box } from './InteriorCollision';
import { room, spawn, partitions, jamb, leaf } from './missionPlan';
import { roomMaterial } from './roomMaterials';

export type MissionRoomKind = 'ambulance' | 'fire';

export function missionRooms(kind: MissionRoomKind, exit: () => void, objective: () => void): BuiltInterior {
  const fire = kind === 'fire';
  const scene = new T.Scene();
  if (fire) scene.fog = new T.FogExp2('#67615d', .14);
  scene.background = new T.Color(fire ? '#67615d' : '#aaa698');
  scene.add(new T.HemisphereLight(fire ? '#dfc4a4' : '#fff1db', '#957c65', fire ? 1.05 : 1.65));
  const light = new T.DirectionalLight(fire ? '#f0a466' : '#dfedff', fire ? .55 : 1.1);
  light.position.set(4,3,-3);
  scene.add(light);

  const parts: T.BufferGeometry[] = [];
  const boxes = [...partitions];
  const cameraWalls = [...partitions];
  const spots: InteriorSpot[] = [{ x:0,z:3.74,radius:1.55, label: () => t('interior.leave'), action: exit }];
  const box = (x:number,y:number,z:number,w:number,h:number,d:number,color:string,surface=0) =>
    parts.push(part(new T.BoxGeometry(w,h,d), {pos:[x,y,z],color,extra:{surface:[surface]}}));
  const panel = (b:Box,y:number,h:number,color:string) =>
    box((b.x0+b.x1)/2,y,(b.z0+b.z1)/2,b.x1-b.x0,h,b.z1-b.z0,color,1);
  const wood = '#85654b', plaster = '#ece0c8', trim = '#ad926e';
  box(0,-.05,0,12,.1,8,'#b68c64',2);
  box(0,.007,0,2.8,.014,8,'#bab5a7',3);
  box(0,3.05,0,12,.1,8,plaster);
  for (const sign of [-1,1]) {
    box(6.05*sign,1.5,0,.1,3,8,plaster,1);
    box(0,1.5,4.05*sign,12,3,.1,plaster,1);
    box(0,.09,3.98*sign,12,.18,.04,trim);
  }
  box(0,1.08,3.96,1.28,2.16,.08,wood);
  box(.46,1,3.9,.15,.04,.08,'#bba568');
  for (const b of partitions) {
    panel(b,1.5,3,plaster);
    panel({...b,x0:b.x0-.015,x1:b.x1+.015},.55,1.1,'#93a69c');
  }
  for (const side of [-1,1]) {
    const x = side*1.4;
    box(x,2.65,0,.16,.7,1.5,plaster);
    box(x,2.26,0,.2,.08,1.5,trim);
    for (const z of [-jamb,jamb]) box(x,1.12,z,.2,2.24,.05,trim);
    // Jedna sloučená geometrie na pohyblivé křídlo včetně výplní a klik.
    const doorParts = (w:number,h:number,d:number,y:number,z:number,color:string) =>
      part(new T.BoxGeometry(w,h,d), {pos:[0,y,z],color,extra:{surface:[0]}});
    const door = new T.Mesh(mergeParts([
      doorParts(.06,2.22,1.45,1.11,jamb,wood),
      doorParts(.072,.86,1.14,1.61,jamb,'#99795b'),
      doorParts(.072,.72,1.14,.55,jamb,'#97775b'),
      doorParts(.18,.05,.16,1.02,1.32,'#c4b389'),
    ]), roomMaterial);
    door.position.set(x,0,-jamb);
    scene.add(door);
    const barrier = leaf(side,false);
    boxes.push(barrier);
    cameraWalls.push(barrier);
    let opened = false;
    spots.push({ x,z:0,label:()=>t('missionRoom.open'),available:()=>!opened,action:()=>{
      door.rotation.y = side*Math.PI/2;
      Object.assign(barrier,leaf(side,true));
      opened = true;
    }});
    // Dělené okno s ostěním, parapetem a radiátorem.
    const wx = side*3.9;
    box(wx,1.72,-3.95,2.05,1.58,.1,trim);
    for (const dx of [-.47,.47]) for (const dy of [-.34,.34])
      box(wx+dx,1.72+dy,-3.87,.88,.62,.06,fire?'#a29d94':'#b8cbd1');
    box(wx,.9,-3.82,2.2,.09,.36,'#eee4d0');
    for(let i=0;i<12;i++) box(wx-.78+i*.14,.48,-3.84,.11,.62,.16,'#dfd5c2');
    box(wx,2.94,0,.5,.1,.5,'#f3d9ae');
  }
  // Dvojí nátěr chodby, poštovní schránky a matné nástěnné svítidlo.
  box(0,.55,-3.96,2.8,1.1,.08,'#93a69c');
  for(const x of [-.56,0,.56]) for(const y of [1.14,1.51]) {
    box(x,y,-3.91,.51,.34,.15,'#737e79');
    box(x,y+.075,-3.825,.36,.025,.02,'#444a46');
    box(x,y-.05,-3.82,.15,.06,.02,'#dfd5ba');
  }
  box(0,2.55,-3.9,.45,.26,.18,'#d7c3a2');
  box(0,2.55,-3.79,.36,.19,.085,'#ffebc5');
  for(const x of [-3.88,4.2]) {
    box(x,.016,0,1.55,.026,2.68,'#926d5c');
    for(const z of [-1.23,-1.15,1.15,1.23]) box(x,.032,z,1.52,.012,.033,'#dbc89b');
  }
  // Ložnice s lůžkem, polštářem, přikrývkou a nočním stolkem.
  for (const x of [4.1,5.3]) for (const z of [-2.7,-.7]) box(x,.15,z,.14,.3,.14,wood);
  box(4.7,.39,-1.7,1.45,.24,2.3,wood);
  box(4.7,.60,-2.83,1.48,.93,.09,wood);
  box(4.7,.60,-1.7,1.41,.2,2.23,'#f1e8d6');
  box(4.7,.74,-2.46,.97,.15,.47,'#e3daca');
  box(4.7,.78,-1.42,1.38,.2,1.55,'#718f85');
  if (!fire) {
    parts.push(part(new T.SphereGeometry(.18,12,8),{pos:[4.7,.91,-2.42],scale:[.85,.88,1.12],color:'#cd9d80'}));
    // Silueta ramen a kolen pod látkou; obličej otočený ke stropu.
    const oval = (x:number,y:number,z:number,rx:number,ry:number,rz:number,color:string) =>
      parts.push(part(new T.SphereGeometry(1,8,4),{pos:[x,y,z],scale:[rx,ry,rz],color}));
    oval(4.7,.925,-2.51,.157,.14,.13,'#68554b');
    oval(4.7,.843,-2.05,.29,.145,.32,'#a1aabc');
    oval(4.7,.87,-1.58,.35,.15,.57,'#809e92');
    box(4.7,1.065,-2.4,.046,.039,.065,'#cc9479');
    for (const x of [4.643,4.757]) box(x,1.043,-2.45,.043,.013,.017,'#69584e');
  }
  box(5.65,.32,-2.45,.52,.64,.65,wood);
  parts.push(part(new T.CylinderGeometry(.13,.21,.23,10),{pos:[5.65,1.04,-2.45],color:'#dec192'}));
  box(5.65,.79,-2.45,.055,.3,.055,'#805d43');
  boxes.push({x0:3.96,x1:5.94,z0:-2.85,z1:-.55});
  // Kuchyňská linka, stůl a dvě židle.
  box(-5.59,.48,-1.35,.8,.96,3.3,'#9baba2');
  box(-5.59,.99,-1.35,.84,.07,3.36,'#dcccb1');
  box(-5.57,1.032,-1.8,.53,.025,.78,'#969fa0');
  boxes.push({x0:-6,x1:-5.16,z0:-3,z1:.33});
  box(-3.9,.76,1.95,1.6,.09,.85,wood);
  for(const x of [-4.56,-3.24]) for(const z of [1.64,2.26]) box(x,.36,z,.085,.72,.085,wood);
  for(const sign of [-1,1]) {
    const z=1.95+sign*.76;
    box(-3.9,.45,z,.5,.08,.5,'#9e7b5d');
    box(-3.9,.72,z+sign*.21,.48,.5,.06,wood);
    for(const dx of [-.19,.19]) for(const dz of [-.18,.18]) box(-3.9+dx,.21,z+dz,.06,.42,.06,wood);
  }
  boxes.push({x0:-4.7,x1:-3.1,z0:.94,z1:2.96});
  let done = false;
  spots.push({x:3.9,z:-2.25,label:()=>t(fire?'missionRoom.search':'missionRoom.patient'),
    available:()=>!done,action:()=>{ if (!done) { done=true; objective(); } }});
  scene.add(new T.Mesh(mergeParts(parts),roomMaterial));
  return {scene,collision:new InteriorCollision(room,boxes,cameraWalls),spots,spawn};
}
