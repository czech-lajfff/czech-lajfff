// Jediná výjimka pro vykreslení silnice, chodníku, obou kolejí a vedení pod skálou.
// Platí pouze při stavbě povrchu. Původní příznak tunelu zůstává pro ostatní vrstvy.
export const vysehradWays = new Set([4890563,78879996,462183789,462183790]);
export function tunnelSurface<T extends { id:number; tunnel?:1 }>(way:T): T {
  return way.tunnel && vysehradWays.has(way.id) ? {...way,tunnel:undefined} : way;
}

// z, západní a východní líc ostění. Přesahy mimo portály sledují navazující ulici.
export const passage = [
  [2652,-377.9,-366.8], [2656,-376.3,-364.6], [2662,-372.3,-362.2],
  [2670,-369.95,-360.9], [2680,-369.1,-359.7], [2688,-370.2,-359.4],
];

// Výřez přesahuje na obou koncích desetimetrové předpolí portálu.
export const streetRows = [[2630,-389,-379],[2640,-384,-373],...passage,[2700,-368,-357],[2710,-367,-356]];

/** Obal stání včetně převisů vozu proti každému úseku výřezu a přilehlé zdi. */
export function withoutTunnelParking(cars:Float32Array) {
  const kept:number[]=[];
  for (let i=0;i<cars.length;i+=3) {
    const x=cars[i], z=cars[i+1], h=cars[i+2];
    const c=Math.abs(Math.cos(h)), s=Math.abs(Math.sin(h));
    const dx=1.15*c+2.9*s, dz=2.9*c+1.15*s;
    let blocked=false;
    for (let j=1;j<streetRows.length;j++) {
      const [a,l,r]=streetRows[j-1], [b,u,v]=streetRows[j];
      if (z+dz<a || z-dz>b) continue;
      const lo=Math.max(0,(z-dz-a)/(b-a)), hi=Math.min(1,(z+dz-a)/(b-a));
      const west=l+Math.min((u-l)*lo,(u-l)*hi), east=r+Math.max((v-r)*lo,(v-r)*hi);
      if (x+dx>=west-1.6 && x-dx<=east+1.6) { blocked=true; break; }
    }
    if (!blocked) kept.push(x,z,h);
  }
  return new Float32Array(kept);
}

// Z řezu po délce ulice. Západní okraj stezky, obruba a přesah pod
// vozovku jsou v každém profilu vedle sebe, včetně rozšíření před ústím.
export const portalWalks = [
  [[2635,-392,-389,-385],[2643,-387.6,-384.5,-380.5],[2646,-385.7,-382.35,-379],
   [2651.5,-382,-377.2,-375.4],[2652,-378.55,-376.75,-375],
   [2652.5,-378.1,-376.45,-374.8],[2652.7,-377.5,-376.35,-374.7],[2654.5,-377.45,-375.4,-374],
   [2655.5,-376.5,-374.7,-373.5],[2657,-375.2,-373.5,-372.8]],
  [[2684,-369.6,-367,-366.8],[2688,-370.7,-367.4,-366.9],[2696,-371.55,-367.3,-366.7],
   [2703,-371.5,-366.65,-365.8],[2710,-370.5,-365.3,-364.6]],
];

// Obrys pro barvu podkladu nepotřebuje výšku klenby ani kolize.
export const tunnelPaving = [...passage.flatMap(([z,x])=>[x-0.8,z]),
  ...passage.slice().reverse().flatMap(([z,,x])=>[x+0.8,z])];
