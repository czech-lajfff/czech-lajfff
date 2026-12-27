// Osa po průčelí od severu k jihu, d směrem na náměstí.
export const ANTONIN_NAVE = 463061255;
export const north = [968.8, -1262.1] as const, south = [966.7, -1241.4] as const;
const dx = south[0] - north[0], dz = south[1] - north[1], length = Math.hypot(dx,dz);
export const portalPoint = (s: number, d: number) => [
  (north[0]+south[0])/2 + (dx*s-dz*d)/length,
  (north[1]+south[1])/2 + (dz*s+dx*d)/length,
] as const;
export const portalRect = (l: number, r: number, back: number, face: number) =>
  [ ...portalPoint(l,back), ...portalPoint(r,back), ...portalPoint(r,face), ...portalPoint(l,face) ];

// Chodník před portálem leží 0,45 až 0,49 m nad nejnižší patou lodi.
export const steps = Array.from({ length: 5 }, (_, i) => ({ face: 4.8-.38*i, y: .62+.16*i }));
export const landing = steps[steps.length-1].y;
export const pillars = [-3.75,-1.34,1.34,3.75];
export const halfStep = 4.1, halfPillar = .21, porch = 2.45;

// Boční zídky brání vstupu do několika stupňů naráz z úzké mezery u věže.
export const cheeks = [-halfStep, halfStep].map(s => ({
  l: s-.16, r: s+.16, face: steps[0].face, top: landing+.68,
}));
