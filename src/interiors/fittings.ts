import type { InteriorType } from './Interiors';

export type Block = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => void;
const walnut = '#534034', oak = '#946c4c', brass = '#bd995e', linen = '#e3d8bd';

/** Stěnové obložení, členěné okenní niky a zavěšená mléčná světla. */
export function finishRoom(b: Block, type: InteriorType, W: number, D: number, H: number, pane: Block) {
  const panel = type === 'pub' || type === 'church' ? walnut : type === 'cafe' ? '#59776c' : '#887969';
  for (const sign of [-1, 1]) {
    const x = sign * (W / 2 - .045), z = sign * (D / 2 - .045);
    b(.09, .88, D, x, .44, 0, panel);
    b(W, .88, .09, 0, .44, z, panel);
    b(.16, .08, D, x, .9, 0, oak);
    b(W, .08, .16, 0, .9, z, oak);
    for (let k = -D / 2 + .75; k < D / 2; k += 1.15) b(.12, .8, .045, x, .42, k, oak);
    const stained = type === 'church', h = stained ? 6 : 1.55, w = stained ? 2.5 : 1.8;
    const y = stained ? 6 : 1.97;
    for (let k = -D / 2 + 3; k < D / 2 - 1; k += stained ? 7 : 4) {
      if (stained) {
        pane(.14,h,w,x-sign*.09,y,k,'#ffffff');
        b(.3,.09,w+.35,x,y-h/2,k,linen);
        continue;
      }
      b(.12,h+.18,w+.18,x,y,k,walnut);
      const n = 2;
      for (let i=0;i<n;i++) for (let j=0;j<n;j++)
        pane(.14,h/n-.045,w/n-.045,x,y-h/2+(j+.5)*h/n,k-w/2+(i+.5)*w/n,
          j ? '#b1c8cc' : '#a9aaa0');
      b(.3,.09,w+.35,x,y-h/2,k,linen);
    }
  }
  if (type === 'church') return;
  for (let z = -D / 2 + 3; z < D / 2 - 1; z += 5) {
    b(.035,.38,.035,0,H-.19,z,walnut);
    b(1.05,.14,.56,0,H-.45,z,brass);
    b(.95,.09,.46,0,H-.56,z,linen);
  }
}

/** Vybavení na desce pultu, podle jeho funkce. Střed před obsluhou zůstane volný. */
export function dressCounter(b: Block, type: InteriorType, W: number, z: number) {
  const w = W / 2;
  b(w+.12,.09,.92,0,1.08,z,walnut);
  for (let x = -w/2+.24; x < w/2; x += .48) b(.038,.84,.05,x,.52,z+.41,oak);
  if (type === 'pub' || type === 'restaurant') {
    for (const x of [-.54,.54]) b(.12,.48,.12,x,1.36,z,brass);
    b(1.32,.14,.14,0,1.62,z,brass);
    for (const x of [-.39,0,.39]) {
      b(.065,.14,.23,x,1.59,z-.08,brass);
      b(.07,.22,.07,x,1.74,z-.14,walnut);
    }
  } else if (type === 'cafe') {
    b(.94,.38,.34,-.6,1.49,z,'#58736f');
    b(.94,.06,.52,-.6,1.15,z,walnut);
    for (const x of [-.98,-.22]) b(.08,.38,.34,x,1.32,z,'#b1b8ab');
    for (const x of [-.8,-.52]) b(.14,.11,.14,x,1.24,z+.12,linen);
  } else if (type === 'bank') {
    for (const x of [-w/3,0,w/3]) {
      b(.055,.81,.19,x,1.52,z,brass);
      b(w/3-.09,.4,.05,x,1.72,z,'#99acaa');
    }
  } else {
    b(.34,.08,.28,-1,1.16,z,walnut);
    b(.08,.17,.08,-1,1.25,z,'#575451');
    b(.48,.31,.06,-1,1.42,z,'#464845');
    if (type === 'hotel') {
      b(.25,.045,.22,.7,1.15,z,walnut);
      b(.15,.085,.15,.7,1.2,z,brass);
      b(.055,.045,.055,.7,1.265,z,brass);
    }
  }
}

export function stockedShelf(b: Block, x: number, length: number, pharmacy: boolean, rand: () => number) {
  for (const end of [-1,1]) b(.86,1.65,.065,x,.825,end*(length/2-.035),oak);
  b(.08,1.63,length,x,.815,0,walnut);
  const palette = pharmacy ? ['#d3dfcc','#bacfd3','#e5dac9'] : ['#b77850','#c2a159','#718c75','#a65748','#e0cd9d'];
  for (let row=0; row<3; row++) {
    const y = .2 + row*.55;
    b(.86,.06,length,x,y,0,oak);
    for (const side of [-1,1]) for (let z=-length/2+.32; z<length/2-.18; z+=.55) {
      const h=.21+rand()*.15, c=palette[Math.floor(rand()*palette.length)];
      b(.23,h,.34,x+side*.24,y+.03+h/2,z,c);
      b(.235,.062,.28,x+side*.24,y+.09,z,linen);
    }
  }
}

/** Zadní stěna za obsluhou: police s lahvemi, rámovaná tabule nebo deska s klíči. */
export function backBar(b: Block, type: InteriorType, W: number, D: number) {
  const z = -D/2+.12;
  if (type === 'hotel') {
    b(2.85,1.18,.15,0,1.95,z,walnut);
    for (let i=0;i<8;i++) for (let j=0;j<3;j++) {
      const x = (i-3.5)*.33, y = 1.61+j*.33;
      b(.22,.2,.04,x,y,z+.09,oak);
      if ((i+j)%3) b(.045,.15,.06,x,y-.02,z+.12,brass);
    }
  } else if (['pub','restaurant','cafe'].includes(type)) {
    b(2.15,1.26,.14,0,2.14,z,oak);
    b(2,.99,.08,0,2.14,z+.06,'#394d44');
    for (const sign of [-1,1]) for (const y of [1.32,2.09]) {
      const x = sign*W*.27;
      b(2.15,.095,.35,x,y,z+.09,walnut);
      for (let i=0;i<7;i++) {
        const px=x-.83+i*.27, h=.21+(i%3)*.035;
        const c = ['#666d45','#895c39','#505f50'][i%3];
        b(.135,h,.14,px,y+.048+h/2,z+.1,c);
        b(.062,.11,.07,px,y+.1+h,z+.1,c);
        b(.112,.09,.015,px,y+.16,z+.174,linen);
      }
    }
  }
}

/** Podélné členění presbytáře: boční pilastry, římsy a stupně pod oltářem. */
export function sanctuary(b: Block, D: number) {
  const z = -D/2+.24;
  b(7.5, .15, 3.6, 0, .075, z+3.6, '#b7ab96');
  b(6.7, .14, 2.9, 0, .2, z+3.55, '#cabda7');
  b(4.6, 5.9, .34, 0, 3.45, z, '#976b59');
  b(3.9, 5.3, .18, 0, 3.45, z+.2, '#ddd1b9');
  for (const x of [-2.5,2.5]) {
    b(.54,6.1,.64,x,3.05,z,'#c7af94');
    b(.79,.34,.81,x,.3,z,'#d7c6a9');
    b(.83,.25,.82,x,6.08,z,'#dacaae');
  }
  for (let i=0;i<5;i++) b(6.1-i*.95,.23,.82,0,6.35+i*.21,z,'#d8c6a2');
}
