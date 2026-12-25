// Pevné kamery pro povrchy Ultra (ultra-surface-shots.mjs): výšky jsou nad terénem v daném bodě.
import { toLocal } from '../../../tools/lib/proj.mjs';

const date = '2026-06-10';
export const STATES = [
  { label: 'den', date, hour: 14 },
  { label: 'nizke', date, hour: 18.6 },
  { label: 'noc', date, hour: 22.6 },
  { label: 'dest', date, hour: 15, weather: 'rain', wet: 1 },
  // vánoční trh stojí i na snímcích: prosinec, ať mají lidé zimní oblečení
  { label: 'zima', date: '2026-12-15', hour: 12.5 },
  { label: 'zima-noc', date: '2026-12-15', hour: 18 },
  { label: 'zima-dest', date: '2026-12-15', hour: 13, weather: 'rain', wet: 1 },
  { label: 'snih', date: '2026-12-23', hour: 12, snow: 1 },
  { label: 'snih-noc', date: '2026-12-23', hour: 19, snow: 1 },
  { label: 'snih-soumrak', date: '2026-12-23', hour: 16.4, snow: 1 },
  { label: 'snezi', date: '2026-12-23', hour: 13, weather: 'snow', snow: 1 },
];
const view = (name, from, h, to, th, fov = 60) => ({ name, from, to, h, th, fov, a: toLocal(...from), b: toLocal(...to) });
export const VIEWS = [
  // sníh podle provozu: rušná Ječná a boční Londýnská, souřadnice v metrech od počátku mapy
  { name: 'rusna', a: [305, 1334.5], b: [378, 1333], h: 1.7, th: 0.2, fov: 60 },
  { name: 'bocni', a: [833, 1244], b: [859, 1330], h: 1.7, th: 0.2, fov: 60 },
  view('ulice', [50.07777, 14.442], 1.7, [50.0783316, 14.4381353], 9),
  view('zblizka', [50.07782, 14.44165], 1.7, [50.07796, 14.44145], 4.5),
  view('karlova', [50.08585, 14.4163], 1.7, [50.0857, 14.4187], 6),
  view('stopy', [50.08725, 14.42075], 1.7, [50.0873, 14.42085], 0, 60),
  view('cesta', [50.08370, 14.40762], 1.7, [50.08366, 14.40775], 0, 60),
  view('namesti', [50.08725, 14.42075], 1.7, [50.0876, 14.4226], 9),
  view('stanky', [50.087272, 14.420848], 1.9, [50.087323, 14.42089], 0.5, 55),
  view('namesti-domy', [50.0872, 14.4212], 6, [50.08688, 14.4221], 9),
  view('namesti-sever', [50.08715, 14.4215], 1.7, [50.08795, 14.4204], 10),
  view('mostecka', [50.08765, 14.4066], 1.7, [50.0879, 14.4048], 9),
  view('vaclavske', [50.0821, 14.42625], 1.7, [50.079, 14.4309], 14),
  view('celetna', [50.08716, 14.4243], 1.7, [50.08728, 14.4236], 3),
  view('okna', [50.07777, 14.442], 1.7, [50.07768, 14.4413], 9, 32),
  view('rimsa', [50.08585, 14.4163], 1.7, [50.08597, 14.41655], 14, 50),
  // země: kostky náměstí, vozovka, chodník a koleje
  view('kostky', [50.08725, 14.42075], 1.7, [50.08729, 14.42080], 0, 60),
  view('vozovka', [50.07777, 14.442], 1.7, [50.07785, 14.44155], 0, 60),
  view('chodnik', [50.08585, 14.4163], 1.7, [50.08583, 14.41636], 0, 60),
  view('koleje', [50.0814, 14.4172], 1.7, [50.08143, 14.4166], 0, 60),
  // střechy: přes ulici z výšky okapu, z ptačí perspektivy a obytná čtvrť s komíny
  view('strecha', [50.0871, 14.4204], 27, [50.0867, 14.4193], 13, 50),
  view('strechy', [50.0866, 14.4040], 26, [50.0880, 14.4060], 8, 60),
  view('kominy', [50.0772, 14.4420], 20, [50.0778, 14.4408], 14, 55),
  // zeleň: park na Kampě, letenská pláň, les na Petříně a nábřeží
  view('park', [50.08385, 14.40755], 1.7, [50.0833, 14.4078], 0.5),
  view('trava', [50.08385, 14.40755], 1.7, [50.08381, 14.40759], 0, 60),
  view('letna', [50.0958, 14.4170], 1.7, [50.0962, 14.4205], 1),
  view('petrin', [50.0832, 14.3985], 1.7, [50.0836, 14.3965], 3),
  view('nabrezi', [50.0838, 14.4131], 1.7, [50.0858, 14.4133], 0.5),
  view('nabrezni-zed', [50.0838, 14.4124], 5, [50.0846, 14.4133], 2),
  view('nadhled', [50.0862, 14.4150], 55, [50.0872, 14.4211], 5),
  view('stare-mesto', [50.0843, 14.4172], 95, [50.0872, 14.4212], 5, 60),
  // skoro kolmo dolů, pro srovnání podílu červených a šedých střech s ortofotem
  view('shora-mala-strana', [50.0874, 14.4052], 190, [50.0878, 14.4054], 0, 55),
  view('shora-namesti', [50.0862, 14.4200], 190, [50.0866, 14.4202], 0, 55),
];
/** v prohlížeči: kamera pevně z bodu `a` do bodu `b` */
export const aim = ({ a, b, h, th, fov }) => {
  const g = window.game, ya = g.terrain.heightAt(a[0], a[1]) + h, yb = g.terrain.heightAt(b[0], b[1]) + th;
  g.rig.update = () => {
    if (g.camera.fov !== fov) { g.camera.fov = fov; g.camera.updateProjectionMatrix(); }
    g.camera.position.set(a[0], ya, a[1]);
    g.camera.lookAt(b[0], yb, b[1]);
  };
  g.player.avatar.root.visible = false;
};
