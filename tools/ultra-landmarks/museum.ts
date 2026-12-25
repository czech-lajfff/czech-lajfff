// Sochy Národního muzea pro sadu `muzeum` (statues.ts). Volná díla z konce 19. století: Čechie s Vltavou a Labem nad kašnou
// (Antonín Wagner, † 1895), géniové na atice a postavy ve výklencích. Postoje podle fotografií, řezba vlastní nad těly CC0.
import { add, ball, cap, hang, mix, sheet, union, type Pose, type Sdf } from './sculpt';
import { rough, slab, type Statue } from './dress';
import { person } from './charles';
import { THEATRE, seated } from './theatre';

/** ležící postava opřená o loket, nohama k +z: rouška přes boky a skála pod ní */
const river = (o: { body: string; seed: number; beard?: number; pose: Pose; more: Parameters<typeof person>[0]['more'] }): Statue => person({
  ...o, bare: true, arms: null, hair: o.body === 'woman' ? 'zenske' : 'dlouhe', ground: false, tris: 6400, h: 0.0095, min: [-0.75, -0.06, -0.95], max: [0.75, 1.15, 1.35], root: [0, -0.64, -0.12], lean: [-46, 0, 0],
  pose: { HEAD: [-20, 26, 0], CHEST: [10, 8, 0], SPINE: [8, 0, 0], L_THIGH: [-42, 0, 8], L_SHIN: [74, 0, 0], R_THIGH: [-20, 0, -8], R_SHIN: [34, 0, 0], ...o.pose },
  more: (f) => { const A = f.at; return [
    hang(union(0.05, sheet(add(A.L_THIGH, [0.06, 0.02, 0]), add(A.R_THIGH, [-0.06, 0.02, 0]), mix(A.R_THIGH, A.R_SHIN, 0.85), 0.13, 0.13, 0.1), sheet(add(A.L_THIGH, [0.06, 0.02, 0]), mix(A.L_THIGH, A.L_SHIN, 0.8), mix(A.R_THIGH, A.R_SHIN, 0.85), 0.13, 0.09, 0.1)), add(A.PELVIS, [0, 0.1, 0]), add(A.PELVIS, [0, -0.1, 0.6]), 11, 0.012, 0.03, o.seed + 5),
    rough(union(0.12, ball([0, -0.04, -0.42], 0.42, 1.15, 0.62, 0.9), ball([0, -0.1, 0.45], 0.62, 0.85, 0.28, 1.25)), 0.05, 6), ...(o.more?.(f) ?? [])]; },
});
/** džbán, z něhož řeka vytéká */
const jar = (c: [number, number, number]): Sdf => union(0.02, ball(c, 0.13, 1, 1.15, 1), cap(add(c, [0, 0.1, 0.06]), add(c, [0, 0.17, 0.12]), 0.055, 0.07));

export const MUSEUM: Record<string, Statue> = {
  // Čechie sedí na trůnu, pravicí drží prapor ovinutý kolem žerdi, na čele věnec
  cechie: seated({ body: 'woman', seed: 503, pose: { HEAD: [2, -8, 0], CHEST: [-4, 0, 0], L_THIGH: [-88, 0, 10], L_SHIN: [70, 0, 0], R_THIGH: [-74, 0, -12], R_SHIN: [74, 0, 0], R_UPPER_ARM: [-58, 0, -34], R_FOREARM: [-46, 0, 0], L_UPPER_ARM: [-10, 0, 18], L_FOREARM: [-62, -14, 0] }, tris: 7600, max: [0.95, 2.25, 0.95], min: [-0.95, -0.05, -0.65],
    more: (f) => { const h = f.at.R_HAND, x = h[0] - 0.02, z = h[2] + 0.05; return [cap([x, 0.02, z], [x, 2.05, z], 0.026), ball([x, 2.1, z], 0.05, 0.8, 1.5, 0.8), hang(cap([x, 0.65, z - 0.02], [x, 1.62, z - 0.02], 0.11, 0.055), [x, 1.6, z], [x, 0.5, z], 7, 0.03, 0.05, 11), rough(f.local('HEAD', (a, b, c) => Math.hypot(Math.hypot(a, c / 1.12) - 0.1, b - 0.21) - 0.022), 0.02, 30)]; } }),
  vltava: river({ body: 'woman', seed: 511, pose: { L_UPPER_ARM: [24, 0, 24], L_FOREARM: [-40, 0, 0], R_UPPER_ARM: [-32, 0, -10], R_FOREARM: [-52, 24, 0] }, more: (f) => [jar(add(f.at.L_HAND, [0.05, -0.02, 0.08]))] }),
  labe: river({ body: 'senior-man', seed: 523, beard: 0.2, pose: { HEAD: [-16, -24, 0], R_UPPER_ARM: [24, 0, -24], R_FOREARM: [-40, 0, 0], L_UPPER_ARM: [-34, 0, 10], L_FOREARM: [-54, -24, 0] }, more: (f) => [jar(add(f.at.R_HAND, [-0.05, -0.02, 0.08]))] }),
  // postavy ve výklencích pavilonů: učenec s knihou a muž v plášti
  ucenec: person({ body: 'senior-man', seed: 531, hair: 'dlouhe', beard: 0.15, tris: 4400, h: 0.009, coat: [0.05, 0.38, 0.32, 0.95], pose: { L_THIGH: [-18, 0, 3], L_SHIN: [28, 0, 0], HEAD: [10, -14, 0], L_UPPER_ARM: [-16, 0, 10], L_FOREARM: [-96, -30, 0], R_UPPER_ARM: [-10, 0, -14], R_FOREARM: [-66, 24, 0] }, more: (f) => [slab(add(f.at.L_HAND, [-0.04, 0.05, 0.05]), 0.1, 0.14, 0.022, 0.3)] }),
  knize: person({ body: 'man', seed: 541, hair: 'dlouhe', beard: 0.1, tris: 4400, h: 0.009, belt: 0.14, coat: [0.06, 0.4, 0.34, 1.2], pose: { R_THIGH: [-20, 0, -3], R_SHIN: [30, 0, 0], HEAD: [0, 18, 0], R_UPPER_ARM: [-28, 0, -16], R_FOREARM: [-80, 10, 0], L_UPPER_ARM: [4, 0, 18], L_FOREARM: [-50, -30, 0] }, more: (f) => { const h = f.at.R_HAND; return [cap([h[0], 0.05, h[2] + 0.05], [h[0], h[1] + 0.22, h[2] + 0.05], 0.022), cap([h[0] - 0.09, h[1] + 0.1, h[2] + 0.05], [h[0] + 0.09, h[1] + 0.1, h[2] + 0.05], 0.018)]; } }),
  genius: THEATRE.genius, 'sedici-zena': THEATRE['sedici-zena'], 'sedici-muz': THEATRE['sedici-muz'],
};
