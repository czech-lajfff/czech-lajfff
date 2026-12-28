// Mýtnice u Železné lávky. Pohled z řeky a původ viz LICENSE-DATA.md.
import { NIGHT_MODEL_PANE } from './shopRooms';
import { Color } from 'three';
import { hash01 } from '../core/util';
import { COVER } from './roofDetails';
import { portalParts, type PortalMesh, type P } from './portalParts';
import { floorY, landing, quaySteps, shed, southRail, southWall, tollhouse, tollPoint, tollWing } from './tollhousePlan';

const timber = new Color('#243c32'), plaster = new Color('#e5c27e'), roof = new Color('#804f44');
const stone = new Color('#59534a'), mortar = new Color('#786f62'), coping = new Color('#a39581');
const rock = ['#493f36','#5c554c','#675f52','#4e4b45','#726552'].map(c=>new Color(c));
const brick = new Color('#99583f'), frame = new Color('#e8d8b8'), glass = new Color('#303435');

export function drawTollhouse(g:PortalMesh,id:number,tile?:[number,number],part:'all'|'body'|'detail'|'shadow'|'roof'='all') {
  const {l,r,b,eave,rise}=tollWing(id);
  let material: 'tiles'|'plaster'|'portal' = 'tiles';
  const mesh: PortalMesh = {
    setColor:c=>g.setColor(c),tri:(a,b,c)=>g.tri(a,b,c),
    vert(x,y,z,nx,ny,nz,u,v,side,mark) {
      if(tile) return g.vert(x,y,z,nx,ny,nz,...tile,1);
      if(side===NIGHT_MODEL_PANE) return g.vert(x,y,z,nx,ny,nz,u,v,side,mark);
      if(material==='tiles') {
        const slope=Math.hypot(nx,nz);
        return g.vert(x,y,z,nx,ny,nz,(x*nz-z*nx)/slope,-1-(y-eave)/slope,COVER.tile,-1-(y-eave));
      }
      // Omítka průjezdu používá výšku nad patou + 1. Kámen označuje portalParts.
      return g.vert(x,y,z,nx,ny,nz,u,v,side,material==='plaster' ? y-floorY+1 : mark);
    },
  };
  const {quad,flat,surface,pane} = portalParts(mesh,0,tollPoint(-1,0),tollPoint(1,0));
  const mid=id===shed ? b : b/2;
  const ridge=eave+rise;
  function solid(a:number,c:number,lo:number,hi:number,back:number,front:number,top=true,left=true,right=true) {
    flat(a,c,lo,hi,front);
    quad([a,lo,back],[c,lo,back],[c,hi,back],[a,hi,back],[0,0,-1]);
    if(left) quad([a,lo,back],[a,lo,front],[a,hi,front],[a,hi,back],[-1,0,0]);
    if(right) quad([c,lo,back],[c,lo,front],[c,hi,front],[c,hi,back],[1,0,0]);
    if(top) quad([a,hi,back],[c,hi,back],[c,hi,front],[a,hi,front],[0,1,0]);
  }
  if(part!=='detail' && part!=='shadow') {
    g.setColor(roof);
    function slope(a:number,y:number,d:number,h:number) {
      quad([l,y,a],[r,y,a],[r,h,d],[l,h,d],[0,1,0]);
    }
    slope(0,eave,mid,ridge);
    if(id!==shed) slope(mid,ridge,b,eave);
    if(part==='roof') return;
    material='portal';
    surface('plain');
    g.setColor(tile ? stone : mortar);
    // V přehledu tvoří zeď s podezdívkou jeden blok.
    const joined = !!tile && id===tollhouse;
    // Boky spojovacího krčku pod podlahou zakrývají sousední křídla.
    const link=id!==tollhouse && id!==shed;
    solid(joined ? southWall.l : l,r,-2.5,floorY,b,0,joined,!link,!link);
    surface();
    material='plaster';
    g.setColor(plaster);
    solid(l,r,floorY,eave,b,0,false);
    if(id===shed) quad([l,eave,b],[r,eave,b],[r,ridge,b],[l,ridge,b],[0,0,-1]);
    for(const s of [l,r]) {
      const peak:P=[s,ridge,mid];
      quad([s,eave,0],[s,eave,b],peak,peak,[s===l?-1:1,0,0]);
    }
    material='portal';
    surface('plain');
    if(!tile && id===tollhouse) {
      const {l:a,r:c,b:back,f,y}=southWall;
      g.setColor(mortar);
      solid(a,c,-2,y,back,f,true,true,false);
    }
    if(tile || part==='body') return;
  }
  material='portal';
  surface('plain');

  // Nosné části leží v indexu hned za tělem domu i ve stínovém průchodu.
  if(part==='shadow' || part==='all') {
    if(id===tollhouse) {
      surface();
      g.setColor(timber);
      const rail=southRail;
      for(const y of [rail.y-.06,rail.y-.52]) {
        const {l,r,b,f}=rail;
        solid(l,r,y,y+.05,b,f);
        quad([l,y,b],[r,y,b],[r,y,f],[l,y,f],[0,-1,0]);
      }
      for(let i=0;i<=6;i++) {
        const s=rail.l+.04+(rail.r-rail.l-.08)*i/6;
        solid(s-.03,s+.03,southWall.y,rail.y-.06,rail.b+.01,rail.f-.01,false);
      }
      surface('plain');
    } else if(id===shed) {
      const {l:a,r:c,b:back,f,y}=landing;
      surface('plain');
      g.setColor(mortar);
      solid(a,c,-2,y,back,f);
      g.setColor(coping);
      for(const t of quaySteps) solid(t.l,t.r,-2,t.y,t.b,t.f);
      g.setColor(stone);
      solid(a,20.6,-1,2.48,back-.28,back);
      g.setColor(coping);
      solid(a,20.6,2.48,2.58,back-.31,back+.04);
    }
    if(part==='shadow') return;
  }

  // Líc tělesa tvoří přímo maltu. Původní tři vrstvy po 9 mm se při
  // pohledu přes řeku slévaly v hloubkovém bufferu. Kameny vystupují 6 cm.
  function rubble(a:number,c:number,d:number,rows:number,h:number) {
    const n=Math.round((c-a)/.68);
    const seed=10000+Math.round(a*100);
    // Společné rohy sousedů se posunují v obou osách, spára vzniká
    // stažením každého rohu k těžišti jeho kamene.
    const corner=(i:number,j:number):P=>{
      const k=seed+53*j+i;
      const x=i===0||i===n ? i : i+.46*(hash01(2*k)-.5);
      const y=j===0||j===rows ? j : j+.46*(hash01(2*k+1)-.5);
      return [a+(c-a)*x/n,h*y/rows,d+.06];
    };
    const bank=new Color('#9c896e');
    for(let j=0;j<rows;j++) for(let i=0;i<n;i++) {
      const corners=[corner(i,j),corner(i+1,j),corner(i+1,j+1),corner(i,j+1)];
      const x=corners.reduce((sum,p)=>sum+p[0],0)/4, y=corners.reduce((sum,p)=>sum+p[1],0)/4;
      for(const p of corners) {
        p[0]+=(x-p[0])*.038;
        p[1]+=(y-p[1])*.055;
      }
      const k=3*seed+53*j+i;
      const tint=(key:number)=>{
        const color=rock[Math.floor(hash01(key)*rock.length)];
        const fade=Math.max(0,1-(x-southWall.l)/2.8);
        g.setColor(fade ? color.clone().lerp(bank,fade*.74) : color);
      };
      tint(k);
      const [p,q,u,v]=corners;
      if(hash01(k+1000)<.31) {
        quad(p,q,u,u,[0,0,1]);
        tint(k+2000);
        quad(p,u,v,v,[0,0,1]);
      } else quad(p,q,u,v,[0,0,1]);
    }
  }
  rubble(id===tollhouse?southWall.l:l,r,0,11,floorY);
  surface();
  function windowAt(s:number,y:number,w:number,h:number,below=false) {
    const a=s-w/2,c=s+w/2;
    const depth=below ? .11 : .055;
    function panel(color:Color,pad:number,z:number) {
      g.setColor(color);
      const top=y+h+pad;
      flat(a-pad,c+pad,y-pad,top,z);
      if(!below) return;
      const apex=(i:number):P=>[a-pad+(w+2*pad)*i/8,top+.125*i*(8-i)/16,z];
      for(let i=1;i<8;i++) quad(apex(0),apex(i),apex(i+1),apex(i+1),[0,0,1]);
    }
    panel(below?brick:timber,.09,depth);
    panel(frame,0,depth+.04);
    g.setColor(glass);
    const cols=w>1?4:2;
    pane(Math.round(s*10), below ? 2 : 4, r-l, () => {
      for(let i=0;i<cols;i++) {
        const left=a+i*w/cols+.025,right=a+(i+1)*w/cols-.025,z=depth+.08;
        flat(left,right,y+.04,y+h*.69,z);
        const crown=(x:number):P=>[x,y+h-.04+(below ? .125*(1-((x-s)*2/w)**2) : 0),z];
        quad([left,y+h*.69+.04,z],[right,y+h*.69+.04,z],crown(right),crown(left),[0,0,1]);
      }
    });
  }
  g.setColor(timber);
  flat(l,r,floorY,floorY+.17,.03);
  flat(l,r,eave-.15,eave,.03);
  if(id===tollhouse) {
    for(const x of [.1,1.08,2.77,3.46,5.15,6.1]) flat(x-.074,x+.074,floorY,eave,.024);
    flat(l,r,6.11,6.24,.032);
    for(const x of [.18,2.84,5.22]) for(const dir of [-1,1]) {
      const y=dir===1?6.24:7.01,v=13.25-y,w=x===2.84?.55:.8;
      quad([x,y,.04],[x+.12,y,.04],[x+w,v,.04],[x+w-.12,v,.04],[0,0,1]);
    }
    for(const x of [1.92,4.3]) {
      windowAt(x,4.78,1.35,1.24);
      windowAt(x,2.57,.82,.86,true);
    }
  } else if(id!==shed) {
    for(const x of [6.3,7.7]) flat(x-.07,x+.07,floorY,eave,.024);
    windowAt(7,4.86,.56,1.16);
  } else {
    for(const x of [8.52,10.96]) windowAt(x,4.23,.66,.68);
    surface('plain');
    rubble(landing.l,landing.r,landing.f,5,landing.y);
  }
}
