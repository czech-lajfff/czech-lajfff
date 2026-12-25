import * as THREE from 'three';
import { mulberry32 } from '../core/util';
import { DISPLAY_TO_SCENE, uHdrScene, uParticleCover } from '../render/displaySpace';
import { lampUniforms, lampVertexGlsl } from '../world/lampLight';
import { gravity } from './hose';

/** Statické čtverce s deterministickými semínky. Pohyb i měkký okraj počítá GPU. */
function batch(count: number, uniforms: Record<string, THREE.IUniform>, vertex: string, fragment: string) {
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  const seeds = new Float32Array(count * 4);
  const rnd = mulberry32(191);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = i;
    for (let k = 1; k < 4; k++) seeds[i * 4 + k] = rnd();
  }
  g.setAttribute('s', new THREE.InstancedBufferAttribute(seeds, 4));
  g.instanceCount = count;
  const m = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uHdrScene },
    transparent: true,
    depthWrite: false,
    // barva je vynásobená krytím: `glow` ubírá krytí, takže plamen pozadí prosvětlí místo zakrytí
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `attribute vec4 s; varying vec2 uv0; varying vec4 tint; varying float glow; ${vertex}`,
    fragmentShader: `varying vec2 uv0; varying vec4 tint; varying float glow; ${DISPLAY_TO_SCENE}
    void main(){ float r=dot(uv0,uv0); ${fragment}
      float a=tint.a*(1.-smoothstep(.05,1.,r));
      gl_FragColor=vec4(displayToScene(tint.rgb),1.);
      #include <colorspace_fragment>
      gl_FragColor=vec4(gl_FragColor.rgb*a,a*(1.-glow));
    }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.visible = false;
  // Ultra počítá zastínění koutů až z hotového obrazu a kreslilo by je i přes kouř. Krytí proto zapíše do alfy; na plátně musí alfa zůstat 1.
  mesh.onBeforeRender = () => {
    m.blendSrcAlpha = uHdrScene.value ? THREE.ZeroFactor : THREE.OneFactor;
    if (uHdrScene.value) uParticleCover.value = 1;
  };
  mesh.frustumCulled = false; // pozice instancí vznikají až v shaderu
  return mesh;
}

export function plume() {
  const u = {
    time: { value: 0 }, power: { value: 1 }, night: { value: 0 }, radius: { value: 0.45 },
    wind: { value: new THREE.Vector2() },
    fireWindows: { value: Array.from({ length: 4 }, () => new THREE.Vector3()) },
    fireWindowCount: { value: 0 },
    /** směr ven z průčelí (x, z); platí jen s okny */
    fireNormal: { value: new THREE.Vector2(0, 1) },
    /** hořící nádoba: výška otvoru nad zdrojem a počáteční síla ohně; 0 = volný oheň */
    vessel: { value: new THREE.Vector2(0, 1) },
    /** hořící auto: směr jízdy (x, z), polovina šířky a vzdálenost motoru od paty čelního skla (m); nulová šířka = nehoří auto */
    car: { value: new THREE.Vector4(0, 1, 0, 0) },
    /** pára z místa, kam do nádoby dopadá voda (vůči zdroji) */
    steam: { value: 0 }, steamAt: { value: new THREE.Vector3() },
  };
  const mesh = batch(
    144,
    u,
    `uniform float time,power,radius,night,fireWindowCount; uniform float steam; uniform vec4 car; uniform vec2 wind,fireNormal,vessel; uniform vec3 steamAt,fireWindows[4];
  // Kudy z auta šlehá oheň: do strany (polovina šířky), dopředu (délka kapoty za motorem), nahoru (m) a výška jazyka (m).
  // Spára pod čelním sklem, kraje kapoty, mřížka a otvory předních oken.
  const vec4 CAR_GAPS[10]=vec4[10](vec4(-.52,-.85,.04,1.70),vec4(.44,-.90,.04,1.95),vec4(-.04,-.62,.04,1.60),vec4(-.80,.10,-.02,1.10),vec4(.82,-.10,-.02,1.25),
    vec4(-.40,.92,-.06,1.00),vec4(.34,.80,-.04,1.15),vec4(-.86,-1.95,.18,1.05),vec4(.86,-1.85,.18,1.15),vec4(.10,-1.45,.30,1.20));
  void main(){
    bool smoke=s.x<76.; float a=fract(s.y+time*(smoke?.11:.75)*(.8+.4*s.w));
    float angle=s.z*6.2832, scale=sqrt(power), k=.35+.65*scale;
    vec2 side=vec2(cos(angle),sin(angle))*(.12+.72*s.w)*radius;
    vec3 p=vec3(0.), root=vec3(0.); float size;
    bool facade=fireWindowCount>.5; glow=smoke?0.:.35;
    vec3 outward=vec3(fireNormal.x,0.,fireNormal.y), along=vec3(-outward.z,0.,outward.x);
    float spread=0., bias=0.;
    if(facade){float n=smoke?s.x:s.x-76.;root=fireWindows[int(mod(floor(n),fireWindowCount))];
      // rovnoměrně po šířce okna, aby plamen nevycházel jen z jedné strany
      spread=fract(floor(n/fireWindowCount)*.618034+.3)-.5;}
    if(steam>0.&&smoke&&(facade||vessel.x>0.)&&mod(s.x,4.)<.5){
      // Pára vyrazí z místa dopadu vody a hned se rozptýlí; z okna jde ven a vzhůru.
      a=fract(s.y+time*.5*(.8+.4*s.w));
      p=steamAt+vec3(cos(angle),0.,sin(angle))*(.08+.5*a)*(.3+.7*s.w); p.y+=.05+2.8*a; p.xz+=wind*.9*a;
      if(facade){p+=outward*(.45+.8*a);bias=.4;}
      size=.14+.62*a;
      tint=vec4(vec3(.74,.76,.78)*(1.-.80*night)+vec3(.10,.035,.008)*night*min(1.,power/vessel.y),.5*steam*smoothstep(0.,.08,a)*(1.-smoothstep(.25,1.,a)));
    }else if(facade&&smoke){
      // Kouř se valí z horní části okna, stoupá podél průčelí a nad střechou řídne.
      p=root+along*(spread*(.8+3.*a)+(s.z-.5)*4.5*a)+outward*(.25+.5*smoothstep(0.,.12,a)+2.2*a*s.w);
      p.y+=(.85+22.*a*(.3+.7*a))*k; p.xz+=wind*(3.*a*a)+along.xz*sin(a*9.+time*.35+s.w*6.)*a*.7;
      size=(.62+3.4*a)*k; bias=size;
      vec3 lit=vec3(.09,.022,.006)*exp(-a*22.);
      tint=vec4(mix(vec3(.030,.027,.026),vec3(.17,.16,.155),a+s.w*.16)*(1.-.72*night)+lit,.92*smoothstep(0.,.03,a)*(1.-smoothstep(.3,1.,a))*scale);
    }else if(facade){
      // Samostatné jazyky: vyšlehnou z hloubky okna, ohnou se ven pod nadpražím a táhnou se podél zdi vzhůru.
      float n=s.x-76., wi=mod(n,fireWindowCount), m=floor(n/fireWindowCount), tongues=fireWindowCount>2.5?2.:3.;
      float t0=mod(m,tongues), k0=wi*3.+t0, h=fract(sin(k0*12.9898+4.1)*43758.5453);
      // Každé okno hoří jinak silně a pomalu se to mění, občas z něj šlehá jen nízký oheň.
      float draught=(.62+.5*fract(sin(wi*78.233+2.7)*43758.5453))*(.84+.16*sin(time*.43+wi*2.6))*(.86+.28*fract(k0*.37+.2));
      float beat=.74+.26*sin(time*(2.9+h*2.)+k0*2.1), tall=(1.9+1.9*h)*draught*beat*(.3+.7*scale);
      a=fract(floor(m/tongues)/ceil(68./fireWindowCount/tongues)+time*(.95+.3*h)+s.w*.06);
      p=root+along*(((t0+.5)/tongues-.5)*.9*(1.-.35*a)+.16*a*sin(time*3.6+a*5.+k0*1.7))+outward*(-.16+.62*smoothstep(0.,.42,a)+.16*a*h);
      p.y+=-.40+tall*a; p.xz+=wind*(.05*a*a);
      size=(.30+.13*fract(k0*.73+.1))*(1.-.68*a)*(.5+.5*scale); glow=.12; bias=.5;
      tint=vec4(mix(vec3(1.,.40,.035),vec3(.86,.085,.004),smoothstep(0.,.8,a*.9+s.z*.15)),.74*smoothstep(0.,.10,a)*(1.-smoothstep(.6,1.,a))*step(h*.8,scale+.12));
    }else if(car.z>0.){
      float sq=sqrt(power); vec3 ahead=vec3(car.x,0.,car.y), across=vec3(car.y,0.,-car.x);
      if(smoke){
        // Tři čtvrtiny kouře jdou od motoru, zbytek z kabiny; hustý a černý od špiček plamenů, se slábnoucím ohněm šedne a řídne.
        float cabin=step(2.5,mod(s.x,4.));
        root=across*((s.z-.5)*1.5*car.z)+ahead*mix((s.w-.6)*1.3,-1.9-.5*s.w,cabin)*car.w;
        p=root*(1.+a*2.2); p.y=.20+.40*cabin+.70*sq*(1.-.5*cabin)+17.*a*(.38+.62*a);
        p.xz+=wind*3.4*a+vec2(sin(a*9.+time*.35+s.w*4.),cos(a*8.+s.z*5.))*a*.9;
        size=.42+2.7*a;
        vec3 lit=vec3(.26,.070,.014)*exp(-a*18.)*power*(.15+.65*night);
        tint=vec4(mix(vec3(.34,.33,.32),mix(vec3(.018,.017,.017),vec3(.085,.081,.078),a+s.w*.12),smoothstep(.1,.6,power))*(1.-.82*night)+lit,
          mix(.32,.80,power)*smoothstep(0.,.03,a)*(1.-smoothstep(.3,1.,a)));
      }else{
        // Jazyky ze spár a mezi nimi nízký oheň po celé kapotě. Se slábnoucím ohněm klesají a ubývá jich, z oken nejdřív.
        int n=int(s.x-75.5), gi=n%10; float k0=float(gi), h=fract(k0*.618+.21); vec4 gap=CAR_GAPS[gi]; // celočíselně: mod() smí na některých kartách vrátit i 10.
        bool window=k0>6.5&&k0<8.5, low=n>=50;
        float beat=.70+.30*sin(time*(2.9+h*2.)+k0*2.1), tall=gap.w*beat*(.25+.75*sq), wide=.15+.12*gap.w;
        float turn=low?s.y+time*(1.5+.7*s.w):float(n/10)/5.+time*(1.15+.3*h)+s.w*.10; a=fract(turn);
        root=across*(gap.x*car.z)+ahead*(gap.y*car.w); root.y=gap.z;
        if(low){
          // nízké plamínky vyskakují pokaždé jinde
          float at=floor(turn), u0=fract(s.z+at*.618), v0=fract(s.w*7.+at*.755);
          root=across*((u0-.5)*1.5*car.z)+ahead*((v0-.5)*1.8*car.w); root.y=.02; tall=(.35+.45*s.w)*(.3+.7*sq); wide=.17+.08*s.z; window=false; h=s.w;
        }
        // z okna jazyk vyšlehne ven a ohne se podél střechy, plameny z kapoty se nahoře stahují k sobě
        p=root+across*(window?sign(gap.x)*.13*sin(a*2.6):low?0.:-gap.x*.24*a)+ahead*(.16*(s.z-.5));
        // u paty je jazyk úzký a sedí na plechu, nejširší je ve čtvrtině výšky
        size=wide*(.55+.45*smoothstep(0.,.25,a))*(1.-.68*a)*(.5+.5*sq);
        p.y+=1.15*size*(1.-a)+tall*a;
        p.xz+=vec2(sin(time*5.-a*5.5+k0*1.7),cos(time*4.1-a*4.6+k0*2.3))*.20*a+(vec2(s.y,s.w)-.5)*.16*a+wind*.07*a*a;
        glow=.12; bias=.25;
        tint=vec4(mix(vec3(1.,.44,.045),vec3(.86,.085,.004),smoothstep(0.,.8,a*.9+s.z*.22)),.62*smoothstep(0.,.10,a)*(1.-smoothstep(.55,1.,a))*step((window?.55:.8*h),power+.12));
      }
    }else if(vessel.x>0.){
      float q=min(1.,power/vessel.y), sq=sqrt(q);
      if(smoke){
        // Plast hoří hustým černým kouřem od špiček plamenů; jak oheň slábne, kouř řídne a šedne.
        p.y=vessel.x+.15+.55*sq+17.*a*(.38+.62*a);
        p.xz=side*.42*(1.+a*4.5)+wind*3.4*a+vec2(sin(a*9.+time*.35+s.w*4.),cos(a*8.+s.z*5.))*a*.8;
        size=.27+2.4*a;
        vec3 lit=vec3(.30,.085,.018)*exp(-a*16.)*q*(.15+.65*night);
        tint=vec4(mix(vec3(.30,.29,.28),mix(vec3(.016,.015,.015),vec3(.075,.072,.07),a+s.w*.12),smoothstep(.15,.7,q))*(1.-.80*night)+lit,
          mix(.34,.88,q)*smoothstep(0.,.025,a)*(1.-smoothstep(.3,1.,a)));
      }else{
        // Samostatné jazyky: šest z otvoru, tři z propálených míst ve stěně. Se slábnoucím ohněm jich ubývá.
        float n=s.x-76., k0=mod(n,9.), h=fract(k0*.618+.21), ang=k0*2.4+.6; bool side0=k0>5.5;
        float beat=.72+.28*sin(time*(3.1+h*2.)+k0*2.1), tall=(side0?.55:1.05+.85*h)*beat*(.25+.75*sq);
        a=fract(floor(n/9.)*.125+time*(1.15+.3*h)+s.w*.06);
        vec2 dir=vec2(cos(ang),sin(ang));
        root=side0?vec3(dir.x*.62,vessel.x*.42,dir.y*.72):vec3(dir.x*(.12+.26*h),vessel.x-.02,dir.y*(.18+.34*h));
        p=root+vec3(dir.x,0.,dir.y)*(side0?.10*sin(a*3.):-.10*a); p.y+=.10+tall*a;
        p.xz+=vec2(sin(time*4.+a*5.+k0*1.7),cos(time*3.3+a*4.+k0*2.3))*.11*a*a+wind*.07*a*a;
        size=(side0?.11:.20)*(1.-.68*a)*(.5+.5*sq); glow=.12;
        tint=vec4(mix(vec3(1.,.40,.035),vec3(.86,.085,.004),smoothstep(0.,.8,a*.9+s.z*.15)),.62*smoothstep(0.,.10,a)*(1.-smoothstep(.55,1.,a))*step(h*.8,q+.12));
      }
    }else if(smoke){
      p.y=root.y+(1.3+33.*a)*k;
      p.xz=root.xz+side*(1.+a*5.)+wind*(4.*a*a)+vec2(sin(a*9.+time*.35),cos(a*8.))*a*1.6;
      size=(.7+4.*a)*k;
      tint=vec4(mix(vec3(.032,.030,.029),vec3(.23,.22,.21),a+s.w*.16)*(1.-.91*night),.42*sin(a*3.14159)*scale);
    }else{
      p.y=root.y+(.4+a*(2.5+1.6*s.w))*k; p.xz=root.xz+side*(1.-.6*a)+wind*(.09*a*a);
      size=(.24+.65*(1.-a))*k;
      tint=vec4(mix(vec3(1.,.79,.16),vec3(.91,.065,.005),a*.8+s.z*.2),sin(a*3.14159)*scale);
    }
    vec4 mv=modelViewMatrix*vec4(p,1.); mv.xy+=position.xy*size*vec2(1.,smoke?1.:1.65);
    gl_Position=projectionMatrix*mv; uv0=position.xy;
    // Hloubka se posune ke kameře, aby zeď a římsa čtverce neuřízly rovnou hranou.
    vec4 near=projectionMatrix*vec4(mv.xyz*max(.3,1.-bias/length(mv.xyz)),1.);
    gl_Position.z=near.z/near.w*gl_Position.w;
  }`,
    `if(tint.r>.8){
        // Špička jazyka je užší než žluté jádro u paty.
        float x=uv0.x*(1.28+.58*uv0.y)+.11*sin(5.*uv0.y+tint.g*8.);
        r=x*x+uv0.y*uv0.y;
      }else{r+=.14*sin(uv0.x*8.+uv0.y*4.)*r;}`
  );
  return { mesh, u };
}

export function water() {
  const u = {
    time: { value: 0 },
    flight: { value: 1 },
    stream: { value: 0 },
    /** proud končí v okně nebo v nádobě: rozstřik zůstane uvnitř */
    enclosed: { value: 0 },
    wet: { value: 0 },
    origin: { value: new THREE.Vector3() },
    velocity: { value: new THREE.Vector3() },
    spot: { value: new THREE.Vector3() },
    spotNormal: { value: new THREE.Vector3(0, 1, 0) },
    ...lampUniforms,
  };
  const mesh = batch(
    81,
    u,
    `uniform float time,flight,stream,wet,enclosed; uniform vec3 origin,velocity,spot,spotNormal;
  ${lampVertexGlsl()}
  void main(){
    uv0=position.xy; glow=0.; vLampL=vec3(0.); vec4 mv;
    vec3 n=normalize(spotNormal), axis=abs(n.y)<.9?vec3(0.,1.,0.):vec3(0.,0.,1.);
    vec3 right=normalize(cross(n,axis)), up=normalize(cross(right,n));
    if(s.x<.5){
      mv=viewMatrix*vec4(spot+right*position.x*1.6+up*position.y*1.2+n*.045,1.);
      tint=vec4(.023,.037,.046,wet*.54);
    }else{
      vec3 p; float a;
      if(s.x<64.5){
        // Protažené čtverce se překrývají o celý rozestup, proto je proud souvislý a u proudnice úzký.
        float step0=flight/64., t=fract(s.x/64.+s.y*.006+time/flight)*flight, q=t/flight;
        vec3 v=velocity-vec3(0.,${gravity}*t,0.);
        p=origin+velocity*t; p.y-=${gravity / 2}*t*t; p+=(s.yzw-.5)*.34*q*q;
        mv=viewMatrix*vec4(p,1.); vec3 d=(viewMatrix*vec4(v,0.)).xyz;
        vec3 across=normalize(cross(d,-mv.xyz)+vec3(1e-5,0.,0.));
        float w=max(mix(.03,.13,q*q),.0011*length(mv.xyz));
        mv.xyz+=d*step0*1.25*position.y+across*w*position.x;
        a=step(t,time)*mix(.95,.46,smoothstep(0.,.5,q));
      }else{
        // Rozstřik u dopadu: tříšť odlétá od plochy a padá.
        float q=fract(s.y+time*(1.6+s.z)), angle=s.z*6.2832+s.x;
        p=origin+velocity*flight; p.y-=${gravity / 2}*flight*flight;
        p+=(n*(.08+.75*q*s.w)+(right*cos(angle)+up*sin(angle))*(.08+(.5+.6*s.w)*q))*mix(1.,.3,enclosed); p.y-=1.3*q*q*(1.-enclosed);
        mv=viewMatrix*vec4(p,1.); mv.xy+=position.xy*(.09+.26*q)*mix(1.,.6,enclosed);
        a=step(flight,time)*.42*(1.-q);
      }
      // Voda nesvítí: ve dne ji osvětlí obloha, v noci jen lampy, oheň a pracovní světla.
      // Tříšť rozptyluje světlo do bíla, proto je i v noci světlejší než zem pod ní.
      vec3 lamp=lampAt(p.xz); lamp=mix(lamp,vec3(max(lamp.r,max(lamp.g,lamp.b))),.6);
      vec3 light=mix(vec3(1.5),min(lamp*1.5+.2,vec3(.72)),min(uLampK.x,1.));
      tint=vec4(vec3(.47,.54,.58)*min(light,vec3(1.7)),stream*a);
    }
    gl_Position=projectionMatrix*mv;
  }`,
    ''
  );
  return { mesh, u };
}
