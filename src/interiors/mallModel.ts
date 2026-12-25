import * as THREE from 'three';
import { mergeParts, part, vcMaterial } from '../attractions/common';
import { InteriorCollision, type Box } from './InteriorCollision';
import { ATRIUM, ESC_X, LIFT, RAMP_NORTH, RAMP_SOUTH, ROOM, SHOPS, UPPER_Y, yOf, type MallFloor } from './mallLayout';
import { mallSigns, type MallSign } from './mallSigns';

const GLAZING = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .21, depthWrite: false });
const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });
const TREADS = new THREE.MeshStandardMaterial({ color: '#475056', roughness: .8 });
GLAZING.userData.shared = GLOW.userData.shared = TREADS.userData.shared = true;

export class MallCollision extends InteriorCollision {
  floor: MallFloor = 0;
  rideY: number | null = null;
  private readonly cameraFloors: [InteriorCollision, InteriorCollision];
  constructor(private colliders: [Box[], Box[]], walls: [Box[], Box[]]) {
    super(ROOM, colliders[0]);
    this.cameraFloors = [new InteriorCollision(ROOM, [], walls[0]), new InteriorCollision(ROOM, [], walls[1])];
  }
  override resolve(x: number, z: number, r: number, y: number) {
    this.boxes = this.colliders[this.floor];
    return super.resolve(x, z, r, y);
  }
  override groundAt() { return { y: this.rideY ?? yOf(this.floor), water: false, bridge: false }; }
  override rayDistance(x0: number, z0: number, x1: number, z1: number, y: number): number {
    return this.cameraFloors[this.floor].rayDistance(x0, z0, x1, z1, y);
  }
}

/** Kapesní scéna: jediná neprůhledná dávka, světelné pásy, sklo, atlas nápisů, pohyblivé stupně a sezónní dávka. */
export function buildMallModel() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#a5b2b4');
  const opaque: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], lights: THREE.BufferGeometry[] = [], decor: THREE.BufferGeometry[] = [];
  const colliders: [Box[], Box[]] = [[], []], walls: [Box[], Box[]] = [[], []];
  const signs: MallSign[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, dest = opaque, rx = 0) =>
    dest.push(part(new THREE.BoxGeometry(w, h, d), { color, pos: [x, y, z], rot: [rx, 0, 0] }));
  const block = (f: MallFloor, x: number, z: number, w: number, d: number, wall = false) => {
    const b = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
    colliders[f].push(b);
    if (wall) walls[f].push(b);
  };
  const beam = '#d5c9b8', metal = '#495964', wood = '#a07754', stone = '#e2d5bf';
  box(30.4, .26, 28.4, 0, -.13, 0, stone);
  // Horní ochoz ze čtyř desek: skutečný průhled do přízemí, ne namalovaný strop.
  for (const s of [-1, 1]) {
    box(11.6, .32, 28, s * 9.2, UPPER_Y - .16, 0, stone);
    box(6.8, .32, 8, 0, UPPER_Y - .16, s * 10, stone);
    box(.11, .26, 11.9, s * 3.4, UPPER_Y - .13, 0, beam);
  }
  colliders[1].push(ATRIUM);
  for (const f of [0, 1] as const) {
    const y = yOf(f);
    for (const s of [-1, 1]) {
      box(.26, 4.65, 28.25, s * 15.1, y + 2.325, 0, '#d7cbbb');
      box(30.25, 4.65, .26, 0, y + 2.325, s * 14.1, '#d7cbbb');
      // Obvod z odolné dlažby, tenké spáry jen v hlavních pásech.
      box(1.0, .011, 27.8, s * 5.2, y + .002, 0, '#b8af9e');
      for (let z = -12; z <= 12; z += 2)
        box(1, .013, .018, s * 5.2, y + .009, z, '#7b7971');
      box(.25, .085, 23.8, s * 5.2, y + 4.13, 0, '#ffefc9', lights);
      for (const z of [-12.7, -4.35, 4.35, 12.7]) {
        box(.48, 4.42, .48, s * 7.7, y + 2.21, z, beam);
        block(f, s * 7.7, z, .48, .48);
      }
    }
    // Prosklené posuvné dveře výtahu a tlačítkový panel.
    box(3.2, 3.05, .26, LIFT.x, y + 1.52, -13.91, metal);
    box(2.53, 2.65, .16, LIFT.x, y + 1.35, -13.69, '#a9b5b6');
    box(.036, 2.65, .03, LIFT.x, y + 1.35, -13.58, '#3e4348');
    box(.24, .45, .08, LIFT.x + 1.52, y + 1.3, -13.67, '#40525a');
    box(.09, .09, .03, LIFT.x + 1.52, y + 1.35, -13.62, '#6fe8df', lights);
    signs.push({ text: f === 0 ? 'mall.liftGround' : 'mall.liftUpper', x: LIFT.x, y: y + 2.99, z: -13.76, yaw: 0, width: 3.15 });
    // Posezení v neobsazeném severovýchodním poli.
    for (const z of [-7.8, -10.8]) {
      box(1.2, .08, .9, 10.1, y + .75, z, wood);
      box(.14, .7, .14, 10.1, y + .36, z, metal);
      block(f, 10.1, z, 1.2, .9);
      for (const s of [-1, 1]) {
        const x = 10.1 + s * 1.05;
        box(.54, .12, .72, x, y + .4, z, '#658181');
        box(.12, .51, .72, x + s * .23, y + .71, z, '#658181');
        box(.42, .35, .50, x, y + .18, z, wood);
        block(f, x, z, .56, .72);
      }
    }
  }

  box(30.5, .28, 28.5, 0, 9.3, 0, '#c6d0cc');
  // Kazetový světlík a nosníky. Svítí povrch, žádné další světlo ani stínový průchod.
  box(6.6, .09, 20.8, 0, 9.13, 0, '#cfe6ed', lights);
  for (let z = -11; z <= 11; z += 2.2) box(7.25, .19, .13, 0, 9.03, z, metal);
  for (const x of [-3.35, 0, 3.35]) box(.13, .18, 22.4, x, 9.03, 0, metal);

  const rail = (x: number, z: number, w: number, d: number) => {
    box(w, .84, d, x, UPPER_Y + .48, z, '#80b3b8', glass);
    box(w + .035, .07, d + .035, x, UPPER_Y + .95, z, metal);
  };
  rail(-3.4, 0, .07, 12); rail(3.4, 0, .07, 12);
  rail(0, 6, 6.8, .07); rail(-2.75, -6, 1.3, .07); rail(2.75, -6, 1.3, .07);
  for (const x of [-3.4, 3.4]) for (const z of [-6, -3, 0, 3, 6]) box(.085, .95, .085, x, UPPER_Y + .47, z, metal);

  // Vstupní dveře v přízemí, výloha a rohož bez značky.
  box(6.6, 3.33, .28, 0, 1.65, 13.91, metal);
  for (const x of [-2.4, -.8, .8, 2.4]) box(1.49, 2.57, .09, x, 1.42, 13.72, '#9eb6bd');
  box(5.4, .018, 2.5, 0, .007, 12.7, '#64676a');
  signs.push({ text: 'mall.exit', x: 0, y: 3.04, z: 13.75, yaw: Math.PI, width: 3.3 });

  SHOPS.forEach(({ floor, side: s, z, key, tint, product }, i) => {
    const y = yOf(floor);
    signs.push({ text: key, x: s * 7.65, y: y + 3.03, z, yaw: -s * Math.PI / 2, width: 5.3 });
    box(.27, .7, 7.8, s * 7.8, y + 3.08, z, tint);
    box(7.1, 4.1, .18, s * 11.3, y + 2.05, z + 4.05, '#e5ddd0');
    box(7.1, 4.1, .18, s * 11.3, y + 2.05, z - 4.05, '#e5ddd0');
    box(.14, 3.2, 7.9, s * 14.82, y + 1.6, z, tint);
    box(7.07, .018, 8, s * 11.34, y + .006, z, i % 2 ? '#c1ad97' : '#b3b7ac');
    block(floor, s * 11.3, z + 4.05, 7.1, .18, true);
    block(floor, s * 11.3, z - 4.05, 7.1, .18, true);
    for (const w of [-2.94, 2.94]) {
      box(.07, 2.52, 1.95, s * 7.84, y + 1.37, z + w, '#a4c4ca', glass);
      for (const e of [-1, 1]) box(.12, 2.74, .07, s * 7.83, y + 1.37, z + w + e, metal);
      block(floor, s * 7.84, z + w, .13, 2);
    }
    const display = s * 9.05, caseZ = z + 2.85;
    box(1.02, .75, 1.65, display, y + .375, caseZ, tint);
    box(1.10, .055, 1.7, display, y + .75, caseZ, '#d7c8ac');
    block(floor, display, caseZ, 1.1, 1.7);
    if (key === 'mall.clothes' || key === 'mall.sports') {
      // Náznak stojanu s textilním zbožím: vodorovná tyč a řada barev na ramínkách.
      box(.08, 1.31, .06, display, y + 1.39, caseZ - .65, metal);
      box(.08, 1.31, .06, display, y + 1.39, caseZ + .65, metal);
      box(.065, .065, 1.36, display, y + 2.025, caseZ, metal);
      for (let j = -2; j <= 2; j++) {
        const c = ['#714c5e', '#e6bf89', '#76928d', '#af6753', '#3b536c'][j + 2];
        box(.45, .49, .084, display, y + 1.69, caseZ + j * .23, c);
        box(.62, .18, .092, display, y + 1.87, caseZ + j * .23, c);
      }
    } else if (key === 'mall.electronics') {
      for (const dz of [-.4, .4]) {
        box(.24, .12, .38, display, y + .81, caseZ + dz, metal);
        box(.09, .54, .69, display + s * .13, y + 1.12, caseZ + dz, '#2e3b46');
        box(.013, .47, .62, display + s * .08, y + 1.12, caseZ + dz, '#80a9bc');
      }
    } else {
      for (let j = -2; j <= 2; j++)
        box(.35, .29 + .06 * (j % 2), .21, display, y + .89, caseZ + j * .27,
          ['#ae6756', '#bad0ba', '#e6c997', '#6f929e', '#c19e79'][j + 2]);
    }
    // Rozdílné výklady: regály zboží versus nápojový bar/pult, stoly s rozloženým zbožím.
    const foodBar = key === 'mall.cafe' || key === 'mall.fastFood';
    if (product) {
      box(.76, 1, 3.65, s * 12.62, y + .50, z, tint);
      box(.84, .09, 3.72, s * 12.62, y + 1.02, z, wood);
      box(.34, .27, .39, s * 12.57, y + 1.21, z - 1.36, metal);
      block(floor, s * 12.62, z, .84, 3.72);
    }
    for (const w of [-2.8, 2.8]) {
      const fixtureX = s * 12.35;
      const shelf = !foodBar && key !== 'mall.clothes' && key !== 'mall.electronics';
      const levels = shelf ? [.42, .82, 1.22, 1.62] : [.84];
      box(.88, shelf ? 1.78 : .84, 1.38, fixtureX, y + (shelf ? .89 : .42), z + w, shelf ? '#7a6457' : wood);
      block(floor, fixtureX, z + w, shelf ? 1.25 : .88, 1.38);
      for (const top of levels) {
        box(shelf ? 1.24 : .96, .05, 1.4, fixtureX, y + top, z + w, '#dbccb8');
        for (let j = -2; j <= 2; j++) {
          const h = key === 'mall.books' ? .19 + .025 * (j + 2) : .13 + .045 * ((j + i + 2) % 4);
          const productColor = ['#7d9a95', '#c38257', '#e6c982', '#b86663', '#c3b9ab'][(i + j + 2) % 5];
          box(.23, h, .16, fixtureX - s * (shelf ? .54 : .12), y + top + .025 + h / 2, z + w + j * .24, productColor);
        }
      }
    }
  });

  // Dvojice protisměrných eskalátorů; pevné bočnice a skleněné madlo v dávkách.
  const length = Math.hypot(RAMP_SOUTH - RAMP_NORTH, UPPER_Y), tilt = Math.atan2(UPPER_Y, RAMP_SOUTH - RAMP_NORTH);
  const mid = (RAMP_SOUTH + RAMP_NORTH) / 2;
  for (const x of ESC_X) {
    box(1.85, .4, length, x, UPPER_Y / 2 - .24, mid, metal, opaque, tilt);
    for (const dx of [-.9, .9]) {
      box(.085, .67, length, x + dx, UPPER_Y / 2 + .49, mid, '#7dabad', glass, tilt);
      box(.128, .12, length, x + dx, UPPER_Y / 2 + .84, mid, '#364349', opaque, tilt);
    }
    box(1.85, .034, 1.34, x, .026, RAMP_SOUTH + .61, '#8e9690');
    box(1.85, .034, 1.34, x, UPPER_Y + .026, RAMP_NORTH - .61, '#8e9690');
  }
  // Na eskalátor se nastupuje interakcí; spodní kolize také zabrání průchodu pod nízkým podhledem.
  block(0, 0, mid, 4.05, RAMP_SOUTH - RAMP_NORTH);
  const stepsPerLane = 36;
  const steps = new THREE.InstancedMesh(new THREE.BoxGeometry(1.51, .15, .37), TREADS, stepsPerLane * 2);
  steps.userData.shared = true; // mesh uvolní model.dispose; geometrii pak disposeInteriorScene
  steps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  steps.frustumCulled = false;
  const matrix = new THREE.Matrix4();
  const animateSteps = (travel: number) => {
    for (const lane of [0, 1] as const) for (let i = 0; i < stepsPerLane; i++) {
      const u = (i / stepsPerLane + (lane === 0 ? travel : 1 - travel)) % 1;
      matrix.makeTranslation(ESC_X[lane], UPPER_Y * u - .075, THREE.MathUtils.lerp(RAMP_SOUTH, RAMP_NORTH, u));
      steps.setMatrixAt(lane * stepsPerLane + i, matrix);
    }
    steps.instanceMatrix.needsUpdate = true;
  };
  animateSteps(0);
  scene.add(steps);

  // Obecná prosincová výzdoba: stylizovaný strom, dárkové krabice a řada koulí nad ochozem.
  const tree = { x: 4.55, z: 10.45 };
  box(.36, .9, .36, tree.x, .51, tree.z, wood, decor);
  const cone = (g: THREE.BufferGeometry, color: string, x: number, y: number, z: number) =>
    decor.push(part(g, { color, pos: [x, y, z] }));
  for (let i = 0; i < 5; i++) {
    cone(new THREE.ConeGeometry(1.37 - i * .235, 1.26, 12), i % 2 ? '#427150' : '#275b47', tree.x, 1.0 + i * .58, tree.z);
    for (let j = 0; j < 8; j++) {
      const a = j * Math.PI / 4 + i * .63, r = 1.21 - i * .214;
      cone(new THREE.IcosahedronGeometry(.085), j % 2 ? '#d3a657' : '#bd574b',
        tree.x + Math.cos(a) * r, .52 + i * .58, tree.z + Math.sin(a) * r);
    }
  }
  cone(new THREE.OctahedronGeometry(.235), '#ffcd68', tree.x, 4.15, tree.z);
  for (const [dx, dz, c] of [[-.85, .5, '#ab5344'], [.64, .5, '#d5a255'], [.6, -.42, '#678883']] as const)
    box(.52, .45, .55, tree.x + dx, .225, tree.z + dz, c, decor);
  for (const x of [-3, 3]) for (let i = 0; i < 9; i++) {
    const y = 7.6 - Math.sin(Math.PI * i / 8) * .55, z = -5.6 + i * 1.4;
    box(.016, 9.1 - y, .016, x, (9.1 + y) / 2, z, metal, decor);
    cone(new THREE.IcosahedronGeometry(.16, 1), i % 2 ? '#bd574b' : '#edbb64', x, y, z);
  }
  const treeBox: Box = { x0: tree.x - 1.42, x1: tree.x + 1.42, z0: tree.z - 1.42, z1: tree.z + 1.42 };
  const christmas = new THREE.Mesh(mergeParts(decor), vcMaterial());
  christmas.name = 'mall-christmas';
  christmas.visible = false;
  const setChristmas = (visible: boolean) => {
    if (christmas.visible === visible) return;
    christmas.visible = visible;
    if (visible) colliders[0].push(treeBox);
    else colliders[0].splice(colliders[0].indexOf(treeBox), 1);
  };

  const labels = mallSigns(signs);
  // Atlas nápisů (texturu, materiál i geometrii) uvolňuje jen model.dispose, ne průchod scény.
  (labels.mesh.material as THREE.Material).userData.shared = true;
  labels.mesh.geometry.userData.shared = true;
  scene.add(new THREE.Mesh(mergeParts(opaque), vcMaterial(.82)));
  scene.add(new THREE.Mesh(mergeParts(lights), GLOW));
  scene.add(new THREE.Mesh(mergeParts(glass), GLAZING), christmas, labels.mesh);
  scene.add(new THREE.HemisphereLight('#fff8e9', '#b0b3c2', 2.1));
  const fill = new THREE.DirectionalLight('#fff5df', 1.28);
  fill.position.set(-4, 8, 6);
  scene.add(fill);
  return {
    scene, collision: new MallCollision(colliders, walls), animateSteps, setChristmas, updateSigns: labels.update,
    dispose: () => { labels.dispose(); labels.mesh.geometry.dispose(); steps.dispose(); },
  };
}
