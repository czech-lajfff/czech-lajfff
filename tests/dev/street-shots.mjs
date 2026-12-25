// Zabydlené ulice (#213): Mánesova, Karlovo, Staroměstské a Václavské náměstí, Dělnická, Vinohradská a zastávky v Žitné a na Karlově náměstí ze země
// a dopravní značky, zahrádky kaváren a sedící lidé zblízka
// v poledne, s pohybem (chodci, provoz). Pevná kamera, 15. 6. 2026 ve 13 h, jasno, kvalita medium.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/street-shots.mjs [výstupní složka] [filtr míst]
//   [--date=2026-06-15] [--hour=13] [--settle=20] [--quality=medium] [--assert-parter-audit]; PW_SWIFTSHADER=1 → softwarové WebGL (cloud)
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

const assertParterAudit = process.argv.includes('--assert-parter-audit');

await shootViews({
  out: pos[0] ?? 'test-results/street', only: pos[1]?.split(','), cols: 3, moving: true, settle: +arg('settle', 20),
  states: [{ label: 'den', date: arg('date', '2026-06-15'), hour: +arg('hour', 13) }],
  // Srovnávací pohledy jsou z výšky očí; kamera se neposouvá orbitou ani kolizí, ať odpovídá místu fotografie.
  // Dvě kamery také ověří, že nový obecný profil hal a kanceláří z dat dlaždice skutečně dorazí do hry.
  prepareView: (page, name) => page.evaluate(async ({ firstPerson, name, assertParterAudit }) => {
    const g = window.game;
    g.rig.firstPerson = firstPerson;
    if (!assertParterAudit || !['parter-karlin', 'parter-trznice', 'parter-trznice-hall'].includes(name)) return;
    const { buildingStyle } = await import('/src/world/buildingGeometry.ts');
    const { classifyBuilding } = await import('/src/world/buildingClass.ts');
    const { cladStyle, HALL_STYLE, MARKET_HALL_PROFILE_CODE, OFFICE_STYLE } = await import('/src/world/facade.ts');
    const { PROFILE_FLAG } = await import('/src/world/modernFacadeProfile.ts');
    const area = (p) => {
      let sum = 0;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) sum += p[j] * p[i + 1] - p[i] * p[j + 1];
      return Math.abs(sum) * 0.5;
    };
    const buildings = [...g.world.tiles.values()].flatMap((tile) => tile.data.buildings);
    const distance = (b) => {
      let x = 0, z = 0;
      for (let i = 0; i < b.p.length; i += 2) { x += b.p[i]; z += b.p[i + 1]; }
      return Math.hypot(x / (b.p.length / 2) - g.player.pos.x, z / (b.p.length / 2) - g.player.pos.z);
    };
    if (name === 'parter-karlin') {
      const b = buildings.find((b) => b.t === 'commercial' && b.h >= 12 && b.roof === 'flat' && b.holes?.length && distance(b) < 100);
      if (!b) throw new Error('Chybí kancelářský blok s dvorem v okolí Karlína.');
      const a = area(b.p), style = buildingStyle(b, a);
      if (classifyBuilding(b, a) !== 'office' || cladStyle(b, style.kind, style.roofShape, a) !== OFFICE_STYLE)
        throw new Error('Kancelářský plášť zůstal zařazený jako činžovní.');
    } else {
      const sourceTile = [...g.world.tiles.values()].find((tile) => tile.data.buildings.some((b) =>
        ['warehouse', 'industrial'].includes(b.t) && b.h >= 6 && b.h <= 14 && distance(b) < 100));
      const b = sourceTile?.data.buildings.find((b) => ['warehouse', 'industrial'].includes(b.t) && b.h >= 6 && b.h <= 14 && distance(b) < 100);
      if (!b) throw new Error('Chybí nízká hala v okolí Holešovické tržnice.');
      const a = area(b.p), style = buildingStyle(b, a);
      const x0 = Math.min(...Array.from(b.p).filter((_, i) => i % 2 === 0)) - 0.1;
      const x1 = Math.max(...Array.from(b.p).filter((_, i) => i % 2 === 0)) + 0.1;
      const z0 = Math.min(...Array.from(b.p).filter((_, i) => i % 2 === 1)) - 0.1;
      const z1 = Math.max(...Array.from(b.p).filter((_, i) => i % 2 === 1)) + 0.1;
      const tileGeometry = sourceTile && g.buildings.tiles.get(sourceTile.key);
      let profileVertices = 0;
      for (const mesh of tileGeometry?.meshes ?? []) {
        const position = mesh.geometry.attributes.position?.array, facade = mesh.geometry.attributes.aFac?.array;
        if (!position || !facade) continue;
        for (let i = 0; i < position.length / 3; i++) {
          const x = position[i * 3], z = position[i * 3 + 2], packed = facade[i * 4 + 2];
          if (x < x0 || x > x1 || z < z0 || z > z1 || packed >= 2 ** 31) continue;
          if (Math.floor(packed / PROFILE_FLAG) === MARKET_HALL_PROFILE_CODE) profileVertices++;
        }
      }
      if (style.roofShape !== 'gabled' || cladStyle(b, style.kind, style.roofShape, a) !== HALL_STYLE || !profileVertices)
        throw new Error('Tržní hala nedostala zděný profil a sedlovou střechu.');
    }
  }, { name, firstPerson: name.startsWith('parter-'), assertParterAudit }),
  views: [
    // Audit parteru a typů fasád (#209): pevné body na místě referenčních fotografií.
    // Kamera je ve výšce očí (vzdálenost 0,08 m, postava se skryje); cílový bod určuje směr záběru.
    ['parter-vaclavske', 50.083128, 14.425028, 50.0794, 14.4289, 0.02, 0.08],
    ['parter-prikope', 50.085045, 14.424827, 50.0869, 14.4256, 0.02, 0.08],
    ['parter-vinohradska', 50.077818, 14.457973, 50.07843, 14.45990, 0.02, 0.08],
    ['parter-letna', 50.099144, 14.417453, 50.09905, 14.4153, 0.02, 0.08],
    ['parter-karlin', 50.092161, 14.458896, 50.09235, 14.45795, 0.02, 0.08],
    ['parter-andel', 50.072215, 14.403403, 50.07221, 14.40535, 0.02, 0.08],
    ['parter-vrsovice', 50.070591, 14.451493, 50.0713, 14.4495, 0.02, 0.08],
    ['parter-dejvice', 50.114732, 14.386083, 50.11582, 14.38735, 0.02, 0.08],
    ['parter-jizni-spojka', 50.049722, 14.476528, 50.05065, 14.4751, 0.02, 0.08],
    ['parter-trznice', 50.098251, 14.444570, 50.09854, 14.44251, 0.02, 0.08],
    // Druhý, přesnější kontrolní pohled na nízkou halu ze stejného areálu; ověřuje nový obecný profil bez další fotopředlohy.
    ['parter-trznice-hall', 50.09830, 14.44445, 50.09875, 14.44445, 0.02, 0.08],
    ['manesova', 50.07777, 14.442, 50.0783316, 14.4381353, 0.02, 6],
    ['karlovo', 50.07665, 14.41935, 50.0742, 14.4187, 0.02, 6],
    ['staromestske', 50.08725, 14.42075, 50.0876, 14.4226, 0.02, 6],
    ['staromestske-orloj', 50.08738, 14.42105, 50.08700, 14.42068, 0.05, 6],
    ['vaclavske', 50.0821, 14.42625, 50.079, 14.4309, 0.02, 6],
    ['delnicka', 50.10322, 14.4488, 50.10326, 14.4521, 0.02, 6],
    ['vinohradska', 50.07702, 14.4455, 50.07716, 14.4489, 0.02, 6],
    ['zitna-zastavka', 50.077288, 14.426127, 50.077327, 14.426061, 0.08, 5],
    ['karlovo-zastavka', 50.076627, 14.419293, 50.076677, 14.419347, 0.08, 5],
    // dopravní značky a chodecké semafory z pohledu chodce (tests/dev/signs.mjs)
    ['znacky-karlovo-semafor', 50.07567, 14.41898, 50.075642, 14.419102, 0.08, 0.08],
    ['znacky-vinohrady-p4', 50.077566, 14.439408, 50.077491, 14.439354, 0.08, 0.08],
    ['znacky-vinohrady-b2', 50.076158, 14.44017, 50.076153, 14.440298, 0.08, 0.08],
    ['znacky-delnicka-ip6', 50.103197, 14.447199, 50.103214, 14.447073, 0.08, 0.08],
    // povrchy (#211): dlažba u Novotného lávky, Národní, pás trati ve Vinohradské (tests/dev/ground-spots.mjs)
    ['povrchy-smetanovo', 50.08452, 14.41362, 50.08560, 14.41340, 0.12, 4],
    ['povrchy-narodni', 50.08172, 14.41690, 50.08229, 14.41885, 0.12, 4],
    ['povrchy-vinohradska', 50.07702, 14.4455, 50.07716, 14.4489, 0.15, 6],
    ['povrchy-koleje', 50.07702, 14.4455, 50.07716, 14.4489, 0.45, 4],
    // hustota chodců na Královské cestě (tests/dev/crowd-places.mjs): Celetná od Prašné brány k Staroměstskému náměstí
    // provoz na hlavních třídách v nadhledu: Karlovo náměstí k jihu (Ječná, Resslova); auta potřebují --settle=40
    ['provoz-karlovo', 50.0766, 14.4197, 50.0742, 14.4187, 0.3, 45],
    ['hustota-celetna', 50.08714, 14.4251, 50.08722, 14.4232, 0.05, 0.08],
    // zahrádky kaváren podél fasády, 11 m od nejbližšího stolku (tests/dev/furniture.mjs)
    ['zahradky-manesova', 50.077201, 14.440128, 50.077211, 14.439974, 0.05, 0.08],
    ['zahradky-staromestske', 50.088132, 14.421601, 50.088228, 14.421641, 0.05, 0.08],
    ['zahradky-kampa', 50.083816, 14.408651, 50.083916, 14.408668, 0.05, 0.08],
    ['zahradky-jiriho', 50.078244, 14.448425, 50.078146, 14.448446, 0.05, 0.08],
    // sedící lidé na lavičkách v parku na Karlově náměstí (tests/dev/seated.mjs)
    ['sedici-karlovo-lavicky', 50.075503, 14.419493, 50.07557, 14.419474, 0.1, 0.08],
    // sedící na obrubě záhonu u Husova pomníku (src/city/stepSeats.ts), odpoledne: --hour=16.5
    ['sedici-hus', 50.087573, 14.421206, 50.087726, 14.421125, 0.08, 6],
  ],
});
