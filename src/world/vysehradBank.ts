// Pravý břeh od železničního mostu k Podolí. © přispěvatelé OpenStreetMap, ODbL 1.0.
// Zjednodušený východní okraj vody 94126. Lomové body po řádcích desetimetrové sítě.
// Cyklistická stezka 78879997 je místy jen dva metry od hrany. Na původních
// trojúhelnících střídala výšku vozovky a svah k hladině podle polohy uzlu sítě.
const north = [[2390,-455],[2440,-446],[2510,-432],[2570,-417],[2600,-409],[2630,-399],[2660,-385]];
const south = [[2680,-384],[2690,-375],[2710,-373],[2730,-367],[2750,-357],[2770,-343],[2790,-323],[2820,-275]];

function edge(z: number) {
  const line = z <= 2660 ? north : south;
  let i = 1;
  while (i < line.length-1 && z > line[i][0]) i++;
  const [a,x] = line[i-1], [b,y] = line[i];
  return x + (y-x)*(z-a)/(b-a);
}

const cut = ({x,z}: {x:number; z:number}) => x-edge(z);
const foot = (p: {x:number; z:number}) => cut(p)+1.2;
// Obvod v násobcích 20 m lícuje i s druhým prstencem. Nad plochým dnem
// lze původní husté vějíře trojúhelníků sloučit.
export const vysehradBankAreas = [
  { x0:-560, x1:-360, z0:2380, z1:2660, cuts:[cut,foot] },
  { x0:-520, x1:-240, z0:2680, z1:2820, cuts:[cut,foot] },
];

/** Koruna sdílená terénem, vozovkou i chodcem. Výběžek mezi portály zůstává volný. */
export function bankHeight(x: number, z: number, ground: number) {
  if (x < -470 || x > -250 || z <= 2390 || z >= 2820 || (z >= 2660 && z <= 2680)) return ground;
  const d = x-edge(z);
  if (d < -1.201 || d > 16) return ground;
  const blend = Math.min(1, (z-2390)/10, (2820-z)/10, (Math.abs(z-2670)-10)/10, (16-d)/4);
  const level = d < 0 ? 6.4 + (6.9/1.2)*d : Math.max(6.4,ground);
  return ground + blend * (level-ground);
}

// Vrcholy na hraně sdílejí různě velké trojúhelníky dna, líce a koruny.
// Jejich plošně vážená normála by na rovném břehu vykreslila tmavé zuby.
export function bankNormal(x: number, z: number) {
  if (z < 2400 || z > 2810 || Math.abs(z-2670)<20) return;
  const d = x-edge(z);
  if (d < -1.201 || d > 0.001) return;
  const slope = (edge(z+1)-edge(z-1))/2;
  const length = Math.hypot(1,0.22,slope);
  return [-1/length,0.22/length,slope/length] as const;
}

// Barva hladiny se na téměř svislý líc nesmí vracet přes filtr sousedních
// texelů. Malý přesah je pod hladinou, nemění výšku vody ani kolize.
export function bankPaintHeight(x: number, z: number, ground: number) {
  if (x >= -470 && x <= -250 && z >= 2395 && z <= 2815 && Math.abs(z-2670)>15) {
    const d = x-edge(z);
    if (d>=-3 && d<=0) return 6.4;
  }
  return bankHeight(x,z,ground);
}

// Plošina mezi podélnou cestou a vnitřní hranou zídky.
export const terrace = [
  [2670,-355,-341], [2676,-342,-335], [2680,-334.8,-331],
  [2684,-333.55,-327], [2690,-325.6,-320],
];
export const lawn = 39.84;
export function terraceHeight(x: number,z: number,ground: number) {
  if (z<2670 || z>2690 || x< -355 || x> -320) return ground;
  let i=1;
  while (z>terrace[i][0]) i++;
  const [a,u,v]=terrace[i-1], [b,s,t]=terrace[i], f=(z-a)/(b-a);
  const end=v+(t-v)*f;
  if (x<u+(s-u)*f || x>end) return ground;
  return Math.max(ground, lawn-2*Math.max(0,x-end+1));
}


// Pod jižní stěnou bašty navazuje na skálu stráň. Barva patří přímo na
// zaměřený terén, aby u vozovky nevznikla druhá plocha nad chodníkem.
export const bastionLawn = [-369,2635,-357,2618,-334,2647,-330,2682,-315,2689,
  -303,2737,-238,2743,-245,2768,-280,2783,-302,2778,-319,2766,-334,2748,
  -349,2717,-357,2686,-372,2650];

export type BankPart = 'north' | 'south' | 'both';
export function bankPart(x:number,z:number,scale:number): BankPart | undefined {
  if (scale>1 || x< -640 || x> -160 || z<2240 || z>3040) return;
  return z<=2400 ? 'north' : z>=3040 ? 'south' : 'both';
}
