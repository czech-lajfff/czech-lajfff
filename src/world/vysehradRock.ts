// Vyšehradská skála, západní kurtina a bašta sv. Ludmily.
// Silueta podle pohledu z Císařské louky, podélné profily podle místního terénu.
// https://commons.wikimedia.org/wiki/File:Vysehrad_as_seen_over_the_Vltava_from_Cisarska_louka_732.jpg
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import { buildBore, north, south } from './vysehradTunnel';
import type { StoneTextures } from './ultra/landmarks/stone';
import type { Collision } from './Collision';
import { lawn, terrace } from './vysehradBank';
import { applySnow, surfaceUniforms } from './surfaceWeather';
import { floodUniforms, LAMP_FALL_GLSL, UPLIGHT_GLSL } from './floodlight';
import { lampFragmentGlsl, lampUniforms } from './lampLight';
import { nightOnly, withNightVariant } from './nightVariant';

type Point = [x:number, y:number, z:number];
// z, pata, výška paty, horní hrana, výška hrany, přesah do svahu
const profiles = [
  [2610,-361,13,-339,30,-332], [2635,-366,8,-350,37,-335],
  [2646,-368,6,-351,38,-339],
  [north.z,north.east,4,-352,39,-341], [north.z,north.west,4,-352,39,-341],
  [2656,-380,4,-354,39,-342],
  [2661,-383.5,4,-356,40,-343], [2665,-384.5,-1,-357,41,-343],
  [2669,-384.5,-1,-355,40,-342],
  [2673,-384.5,-1,-354,40,-341], [2678,-384.0,-1,-349,39,-337],
  [2681,-381.0,4,-345,39.6,-330], [2685,-375,4,-341,39,-326],
  [south.z,south.west,4,-339,39,-325], [south.z,south.east,4,-339,39,-325],
  [2695,-357,5,-334,38.5,-318], [2705,-354,5,-330,35,-314],
  [2716,-348,5,-325,36,-310], [2728,-343,5,-324,31,-305],
  [2738,-337,5,-317,34,-299], [2749,-330,5,-311,30,-295],
  [2755,-326,5,-301,27,-287], [2762,-317,5,-298,20,-282], [2770,-312,6,-290,13,-271],
];

type Obstacles = Pick<Collision,'addSeg'|'addNavigationObstacle'>;
const stone = new Color('#494745'), grass = new Color('#85925c');
const brick = new Color('#c5947c'), plaster = new Color('#d8b798');
const coping = new Color('#dfcdad'), corner = new Color('#e0c397');

export function rockGeometry(level: number, collision?: Obstacles) {
  const pos:number[] = [], rgb:number[] = [], kinds:number[] = [], lining:number[] = [];
  // 0 skála, 1 porost, 2 líc zdi, 3 hrubé nároží, 4 koruna, 5 ostění.
  function emit(a:Point,b:Point,c:Point,color:Color,kind:number,uv?:[number,number][]) {
    pos.push(...a,...b,...c);
    for (let i=0;i<3;i++) {
      rgb.push(color.r,color.g,color.b);
      kinds.push(kind);
      lining.push(uv?.[i][0] ?? 0,uv?.[i][1] ?? 0);
    }
  }
  function quad(a:Point,b:Point,c:Point,d:Point,color:Color,kind:number) {
    emit(a,b,c,color,kind);
    emit(a,c,d,color,kind);
  }
  function barrier([ax,y,az]:Point,[bx,v,bz]:Point,top:number,water=false) {
    if (!collision) return;
    const seg = {ax,az,bx,bz,base:Math.min(y,v)-1,top,id:-1};
    collision.addSeg(seg);
    if (water) collision.addNavigationObstacle(seg);
  }
  buildBore(level,emit,collision);
  // Nízké skupiny přímo ve skalní dávce, bez samostatného materiálu či volání.
  function boulder([x,y,z]:Point,r:number) {
    y-=r*0.52;
    const n = level===0 ? 7 : 5;
    const ring = (k:number,h:number):Point => {
      const a = k*2*Math.PI/n, d=r*(1+0.19*Math.sin(3*a+z));
      return [x+Math.cos(a)*d*(0.8-0.32*h), y+d*h, z+Math.sin(a)*d*(1.12-0.44*h)];
    };
    for (let k=0;k<n;k++) {
      const a = ring(k,0), b = ring(k+1,0), c = ring(k+1,0.59), d = ring(k,0.59);
      quad(a,b,c,d,stone,0);
      emit(c,d,[x-r*0.27,y+r*0.83,z+r*0.09],stone,0);
      emit(b,a,[x+r*0.45,y-r*0.52,z],stone,0);
    }
  }
  let previous:Point[] | undefined;

  const far = level===2;
  for (let i=1;i<profiles.length;i++) {
    const prev = profiles[i-1], next = profiles[i];
    const entry = next[0]===prev[0];
    const steps = far || entry ? 1 : Math.ceil(Math.hypot(next[0]-prev[0],next[1]-prev[1])/(level===0 ? 2.3 : 5));
    for (let j=i===1?0:1;j<=steps;j++) {
      const [z,x,y,u,v,end] = prev.map((a,k)=>a+(next[k]-a)*j/steps);
      const rib = Math.cos(z*1.1)*0.65+Math.sin(z*0.42)*1.3;
      const shelf = Math.sin(z*0.48)+0.58*Math.cos(z*1.17);
      const nose = z>=north.z && z<=south.z;
      const tail = z>=2749;
      const crest = nose ? Math.min(v,39.55-Math.max(0,1-Math.abs(z-2681)/9)*3.1) : v+0.55*shelf;
      const heights = far ? [0,nose ? 0.61 : 0.46,1] : [0,0.15,0.34,0.59,0.78,1];
      const rim = z===north.z ? north : z===south.z ? south : undefined;
      const column:Point[] = heights.map(t=>{
        // Na obou bocích ústí začíná horní svah přesně na koruně portálu.
        // Pod ní vedou dvě oddělené paty. Nad tratí je vždy celistvá skála.
        if (rim && t<0.7) return [x,y+(rim.top-y)*t/(far?0.61:0.59),z];
        if (nose && t<0.7) {
          // Nad boční zdí se výběžek sklání k vodě. Čtyři různě široká
          // žebra se sbíhají k hřebeni, v patě oddělují mělké zářezy.
          const f=t/(far?0.61:0.59);
          const ridge=Math.sin((z-2654)*0.72+f*0.8)+0.48*Math.sin(z*1.14-f);
          const west=z<2662 ? -379+(z-2652)*0.45 : -374.5+Math.min(3.2,(z-2662)*0.3);
          const knee=Math.min(west,x+14.5+ridge*2.7);
          return [x+(knee-x)*f+rib*Math.sin(f*Math.PI),
            y+(20.2+ridge*2.9-y)*f+Math.sin(z*1.4+t*8)*f,z];
        }
        if (z>2635 && z<2705 && t<0.7) {
          // Jižní roh terénu nad zídkou předpolí (dříve zakrytý balvany) vyčníval zpod svahu.
          const tuck = z>south.z && t>0 && t<0.3 ? -2.4*Math.min(1,(2705-z)/8) : 0;
          return [x+(u-x)*t*0.48+tuck,y+(crest-y)*t,z];
        }
        const offset = t===0 || t===1 ? 0 : Math.sin(z*0.8+t*9)*0.042;
        const px=x+(u-x)*t-Math.sin(t*Math.PI)*(3.4+rib)+offset*14;
        return [px,y+(crest-y)*(t+offset),z+offset*6];
      });
      // Návrat do svahu pod rovinou vyhlídky. Žádné žebro nepřesáhne nad cestu.
      const rise = Math.max(0,Math.min(5,(z-2690)*0.25,2759-z));
      if (!far) column.push([end-3,crest+rise,z]);
      column.push([end+2,v-5,z]);
      if (previous) {
        if (!entry) barrier(previous[0],column[0],crest,y<0 || previous[0][1]<0);
        for (let k=0;k<column.length-1;k++) {
          if (entry && heights[k]<0.58) continue;
          const green = (heights[k] ?? 1)===1;
          const shade = 0.94+0.13*Math.sin(z*1.13)+0.10*Math.cos(k*9+z);
          const color = (green ? grass : stone).clone().multiplyScalar(shade);
          quad(previous[k],column[k],column[k+1],previous[k+1],color,+green);
          const southApproach = z>=south.z && z<=2716;
          if (!far && !nose && !southApproach && !tail && k===1 && (Math.cos(z*0.91)>0.42 || (j===steps && i%3===0))) {
            boulder(column[k],1.7+0.5*Math.sin(z));
          }
        }
      }
      previous = column;
    }
  }
  for (let i=1;i<terrace.length;i++) {
    const row = ([z,x,end]:number[]):Point[] => [[x,lawn,z],[end-1,lawn,z],[end,lawn-2,z]];
    const a=row(terrace[i-1]), b=row(terrace[i]);
    for (let k=0;k<2;k++) quad(a[k],b[k],b[k+1],a[k+1],grass,1);
  }
  function wall(points:Point[],height:number,thickness:number) {
    const bastion = height>10;
    for (let i=1;i<points.length;i++) {
      const [x,y,z] = points[i-1], [u,v,w] = points[i];
      const len = Math.hypot(u-x,w-z);
      const p = (t:number,d:number,h:number):Point => [
        x+(u-x)*t+(w-z)*d/len,y+(v-y)*t+h,z+(w-z)*t-(u-x)*d/len,
      ];
      const color=bastion ? brick : plaster;
      for (const d of far ? [0] : [0,thickness]) quad(p(0,d,-height),p(1,d,-height),p(1,d,0),p(0,d,0),color,2);
      quad(p(0,0,0),p(1,0,0),p(1,thickness,0),p(0,thickness,0),coping,4);
      if (!far) for (const d of [-0.025,thickness+0.025]) {
        quad(p(0,d,-0.18),p(1,d,-0.18),p(1,d,0),p(0,d,0),coping,4);
      }
      for (const t of [0,1]) {
        if (!far) quad(p(t,0,-height),p(t,thickness,-height),p(t,thickness,0),p(t,0,0),color,2);
        if (bastion) {
          const s = t+(1-2*t)*1.45/len;
          quad(p(t,-0.05,-height),p(s,-0.05,-height),p(s,-0.05,0),p(t,-0.05,0),corner,3);
        }
      }
      barrier(p(0,thickness,-height),p(1,thickness,-height),Math.max(y,v));
    }
  }
  wall([[-338,38,2625],[-349,41,2643],[-354,42,2657],[-350,42,2658]],8,0.9);
  wall([...terrace.map(([z,x]):Point=>[x,lawn+1.04,z]),[-320,44,2694],[-318,44,2689]],8,0.66);
  wall([[-318,46,2689],[-310,45,2751],[-244,47,2745],[-213,46,2734]],16,2);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(pos,3));
  geometry.setAttribute('color',new Float32BufferAttribute(rgb,3));
  geometry.setAttribute('kind',new Float32BufferAttribute(kinds,1));
  geometry.setAttribute('uv',new Float32BufferAttribute(lining,2));
  geometry.computeVertexNormals();
  return geometry;
}

// Jedna kresba pro celé návrší. Světlo lamp slábne nad vozovkou, koruna
// a zdivo mají samostatné teplé nasvícení. Na skále zůstává pouze světlo ulic.
function rockMaterial() {
  const mat = new MeshStandardMaterial({vertexColors:true,side:DoubleSide,flatShading:true});
  // Prostorové skvrny přecházejí přes hranice trojúhelníků a nemění se při přepnutí LOD.
  const strata = `
uniform vec3 uTurf;
float vyHash(vec2 p) {
  vec3 q=fract(p.xyx*vec3(0.1031,0.1030,0.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float vyNoise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.0-2.0*f);
  return mix(mix(vyHash(i),vyHash(i+vec2(1,0)),f.x),
             mix(vyHash(i+vec2(0,1)),vyHash(i+vec2(1)),f.x),f.y);
}
`;
  const boreLight = `
if (kind>5.5 && kind<6.5) totalEmissiveRadiance+=vec3(1.25,1.0,0.68);
else if (kind>4.5 && kind<5.5) {
  float along=mod(pRock.z-2652.0,9.0)-4.5;
  float glow=1.0/(1.0+0.19*along*along+0.12*pow(max(0.0,12.9-pRock.y),2.0));
  float upper=smoothstep(8.2,11.4,pRock.y);
  float portalDist=min(pRock.z-2652.0,2688.0-pRock.z);
  float portalDay=(1.0-uFloodNight)*(1.0-smoothstep(0.5,9.5,portalDist));
  totalEmissiveRadiance+=diffuseColor.rgb*vec3(0.95,0.96,1.0)*(1.35*portalDay);
  totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.0,0.83,0.63)*uFloodNight*(0.42+1.25*glow)*(0.62+0.38*upper);
}`;
  // Použijeme první vrstvu obou již nahraných polí památek. Vzorkuje se
  // podle převládajícího sklonu stěny, v metrech a nezávisle na LOD.
  let stoneMaps:StoneTextures | undefined;
  const grain = `
if (kind<0.5 && detail>0.0) {
  vec3 n=abs(inverseTransformDirection(normal,viewMatrix));
  bool side=n.x>n.z && n.x>n.y, shelf=n.y>n.z && !side;
  vec2 uv=side?pRock.zy:(shelf?pRock.xz:pRock.xy);
  vec2 q=uv*0.46;
  vec3 grain=texture(vyColor,vec3(q,0.0)).rgb/vyMean;
  vec3 det=texture(vyDetail,vec3(q,0.0)).rgb;
  // Šikmé pásy po vrstevnatosti skály. V každé výšce má puklina
  // jedinou příčnou polohu, lomenou mezi uzly a zúženou na obou koncích.
  float across=uv.x-0.31*uv.y;
  float aa=max(fwidth(across)+0.32*fwidth(uv.y),0.002);
  float band=floor(across);
  float h=uv.y+5.0*vyHash(vec2(band,17.0));
  vec2 cell=vec2(band,floor(h*0.2));
  float span=0.11+0.36*vyHash(cell+7.3);
  float endFade=1.0-smoothstep(span-0.07,span,abs(fract(h*0.2)-0.5));
  float stepY=h*2.35;
  vec2 knot=vec2(band,floor(stepY));
  float bend=mix(vyHash(knot),vyHash(knot+vec2(0,1)),fract(stepY));
  float axis=0.23+0.32*vyHash(cell+31.7)+0.25*bend;
  float seam=abs(fract(across)-axis);
  float width=(0.009+0.016*vyHash(cell+12.1))*endFade;
  float split=(1.0-smoothstep(max(0.0,width-aa*0.5),width+aa*0.5,seam))
              *min(1.0,2.0*width/aa);
  float amount=detail*(1.0-tuftCover)*(1.0-smoothstep(0.07,0.24,aa));
  float lum=clamp(dot(grain,vec3(0.299,0.587,0.114)),0.42,1.45);
  diffuseColor.rgb*=mix(vec3(1),vec3(lum)*(1.0-0.48*split),amount);
  roughnessFactor=mix(roughnessFactor,0.58+0.4*det.z,amount);
  vec2 bump=(det.xy*2.0-1.0)*0.82;
  vec3 slope=side?vec3(0,bump.yx):(shelf?vec3(bump.x,0,bump.y):vec3(bump,0));
  normal=normalize(normal+mat3(viewMatrix)*slope*amount);
}`;
  mat.onBeforeCompile = sh => {
    if (stoneMaps) {
      Object.assign(sh.uniforms,{vyColor:{value:stoneMaps.color},vyDetail:{value:stoneMaps.detail},vyMean:{value:stoneMaps.means[0]}});
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform mediump sampler2DArray vyColor, vyDetail; uniform vec3 vyMean;')
        .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>'+grain);
    }
    Object.assign(sh.uniforms,lampUniforms,{uTurf:surfaceUniforms.uTurf,uFloodNight:floodUniforms.uFloodNight});
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float kind; varying vec4 vRock; varying vec2 vLining; uniform vec3 uTurf;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvRock=vec4(position,kind); vLining=uv; if(kind==1.0) vColor.rgb*=uTurf;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vRock; varying vec2 vLining;\nuniform float uFloodNight;\n'+strata+nightOnly(
        lampFragmentGlsl()+UPLIGHT_GLSL+LAMP_FALL_GLSL))
      .replace('#include <color_fragment>', `#include <color_fragment>
float kind=vRock.w;
vec3 pRock=vRock.xyz;
float tuftCover=0.0;
float detail=1.0-smoothstep(42.0,170.0,distance(cameraPosition,pRock));
if (detail>0.0 && kind>6.5) {
  vec2 rp=vec2(pRock.x+pRock.z,pRock.y)*3.05;
  vec2 ri=floor(rp), rf=fract(rp);
  float d1=9.0, d2=9.0, id=0.0;
  for (int oy=-1;oy<=1;oy++) for (int ox=-1;ox<=1;ox++) {
    vec2 g=vec2(float(ox),float(oy));
    vec2 o=vec2(vyHash(ri+g),vyHash(ri+g+19.7))*0.72+0.14;
    vec2 v=g+o-rf; float dd=dot(v,v);
    if (dd<d1) { d2=d1; d1=dd; id=vyHash(ri+g+37.1); }
    else if (dd<d2) d2=dd;
  }
  float edge=sqrt(d2)-sqrt(d1);
  float mortar=1.0-smoothstep(0.015,0.055,edge);
  vec3 rubbleCol=mix(diffuseColor.rgb,diffuseColor.rgb*(0.78+0.44*id),detail);
  diffuseColor.rgb=mix(rubbleCol,vec3(0.16,0.15,0.135),mortar*detail);
} else if (detail>0.0 && kind>1.5 && (kind<3.5 || (kind>4.5 && kind<5.5))) {
  bool bore=kind>4.5 && kind<5.5;
  float row=bore ? vLining.y*1.9 : pRock.y*(kind>2.5?1.9:3.7)+0.08*sin(pRock.z*2.7+pRock.x);
  float shift=fract(sin(floor(row)*13.17)*789.2);
  vec2 block=vec2((bore ? vLining.x*1.1 : (pRock.x+pRock.z)*(kind>2.5?1.1:1.75))+shift,row);
  float shade=fract(sin(dot(floor(block),vec2(12.13,27.5)))*423.8);
  vec2 d=min(fract(block),1.0-fract(block));
  float joint=1.0-smoothstep(0.0,0.07,min(d.x,d.y));
  diffuseColor.rgb*=1.0+detail*((shade-0.5)*0.27-joint*0.18);
} else if (kind<0.5) {
  vec2 uvRock=vec2(pRock.z+0.29*pRock.x, pRock.y-0.18*pRock.x);
  float large=vyNoise(uvRock*vec2(0.13,0.17));
  float small=vyNoise(uvRock*vec2(0.55,0.44));
  float rift=vyNoise(uvRock*vec2(0.64,0.079)+small*0.33);
  diffuseColor.rgb*=0.56+0.44*rift+0.16*small;
  ${stoneMaps?'':'diffuseColor.rgb*=2.35;'}
  float rockUp=abs(normalize(cross(dFdx(pRock),dFdy(pRock))+vec3(1e-6)).y);
  float shelf=smoothstep(26.0,34.0,pRock.y);
  tuftCover=smoothstep(0.55,0.85,rockUp)*shelf*smoothstep(0.45,0.82,large*0.62+small*0.38);
  vec3 dry=mix(vec3(0.075,0.09,0.055),vec3(0.10,0.105,0.068),small);
  diffuseColor.rgb=mix(diffuseColor.rgb,dry,tuftCover*(1.0-smoothstep(0.0,0.3,uSnowTop)));
} else if (kind<1.5) {
  diffuseColor.rgb*=0.89+0.22*vyNoise(pRock.xz*1.17);
}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>'+boreLight+nightOnly(`
if ((kind>1.5 && kind<4.5) || kind>6.5) totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.0,0.8,0.56)*uFloodNight*0.085;
if ((kind<4.5 || kind>6.5) && pRock.y<23.0 && uLampK.x+uLampK.y>0.001)
  totalEmissiveRadiance+=diffuseColor.rgb*lampAt(pRock.xz)*lampFall(pRock.y-6.4,diffuseColor.rgb,0.0);`));
  };
  mat.customProgramCacheKey = ()=>'vysehrad-rock';
  applySnow(mat,0.95,false,undefined,false,
    'kind>4.5 && kind<6.5 ? 0.0 : kind<0.5 ? max(tuftCover,smoothstep(0.72,0.94,dot(normal,viewMatrix[1].xyz))) : 1.0');
  withNightVariant(mat);
  const key=mat.customProgramCacheKey();
  mat.customProgramCacheKey=()=>key+(stoneMaps?'|stone':'');
  return Object.assign(mat,{setStone(maps?:StoneTextures) {
    if (maps===stoneMaps) return;
    stoneMaps=maps;
    mat.needsUpdate=true;
  }});
}

export function vysehradRock(collision: Obstacles) {
  const levels = [rockGeometry(0,collision),rockGeometry(1),rockGeometry(2)];
  const mesh = new Mesh(levels[2],rockMaterial());
  mesh.name = 'vysehrad-skala';
  mesh.castShadow = mesh.receiveShadow = true;
  // Ultra mění kamenné mapy, a tím program. Přeloží se předem, až když se ke skále blíží (kreslí se do 2,4 km).
  let warm: ((o: typeof mesh) => unknown) | undefined;
  function setStone(maps?: StoneTextures, prepare?: (o: typeof mesh) => unknown) {
    mesh.material.setStone(maps);
    warm = maps ? prepare : undefined;
  }
  function updateLod({x,y,z}:{x:number;y:number;z:number},forced:number|null) {
    const d = Math.hypot(x+353,y-25,z-2684);
    const level = forced===null ? d<100 ? 0 : d<176 ? 1 : 2 : Math.min(2,forced);
    mesh.geometry = levels[level];
    mesh.visible = d<2400;
    if (warm && d<3000) { void warm(mesh); warm = undefined; }
  }
  return Object.assign(mesh,{updateLod,setStone});
}
