import * as T from 'three';
import { part, mergeParts } from '../attractions/common';
import { Avatar } from '../player/Avatar';
import { t } from '../i18n';
import type { BuiltInterior, InteriorSpot } from '../interiors/Interiors';
import { InteriorCollision, type Box } from '../interiors/InteriorCollision';
import { room, spawn, partitions, jamb, leaf } from '../interiors/missionPlan';
import { roomMaterial } from '../interiors/roomMaterials';
import type { UrnaExerciseRoom } from './urnaExercise';

export interface UrnaTrainingActions {
  isChecked(room: UrnaExerciseRoom): boolean;
  inspect(room: UrnaExerciseRoom): void;
  canReturnWithVolunteer(volunteerReady: boolean): boolean;
  returnWithVolunteer(volunteerReady: boolean): void;
  cancel(): void;
  onFigure(figure: Avatar): void;
  onVolunteerAtHandover(): void;
  keepVolunteerForReturn(): boolean;
}

/** Obecný, fiktivní dvoupokojový interiér; nevychází z reálné adresy ani neveřejného půdorysu. */
export function urnaTrainingInterior(actions: UrnaTrainingActions): BuiltInterior {
  const scene = new T.Scene();
  scene.background = new T.Color('#d8d8d0');
  scene.add(new T.HemisphereLight('#fff2dc', '#837c6d', 1.55));
  const keyLight = new T.DirectionalLight('#fff6e7', 0.7);
  keyLight.position.set(-3, 5, 2);
  scene.add(keyLight);

  const parts: T.BufferGeometry[] = [];
  const boxes: Box[] = [...partitions];
  const cameraWalls: Box[] = [...partitions];
  const spots: InteriorSpot[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, surface = 0) =>
    parts.push(part(new T.BoxGeometry(w, h, d), { pos: [x, y, z], color, extra: { surface: [surface] } }));
  const panel = (b: Box, y: number, h: number, color: string) =>
    box((b.x0 + b.x1) / 2, y, (b.z0 + b.z1) / 2, b.x1 - b.x0, h, b.z1 - b.z0, color, 1);

  const wall = '#e9e4d9', timber = '#876c52', corridor = '#8a9d94';
  box(0, -0.05, 0, 12, 0.1, 8, '#b08a67', 2);
  box(0, 0.008, 0, 2.8, 0.016, 8, '#bbb6a9', 3);
  box(0, 3.05, 0, 12, 0.1, 8, '#d5d2c8');
  for (const side of [-1, 1]) {
    box(6.05 * side, 1.5, 0, 0.1, 3, 8, wall, 1);
    box(0, 1.5, 4.05 * side, 12, 3, 0.1, wall, 1);
    box(0, 0.09, 3.98 * side, 12, 0.18, 0.04, '#b4a48d');
  }
  box(0, 1.08, 3.96, 1.28, 2.16, 0.08, timber);
  box(0.46, 1, 3.9, 0.15, 0.04, 0.08, '#c7b98d');
  for (const side of [-1, 1]) {
    const x = side * 4.2;
    box(x, 1.82, -3.92, 2.18, 1.48, 0.13, '#a88f71');
    box(x, 1.82, -3.835, 1.88, 1.18, 0.035, '#94afb5');
    box(x, 1.82, -3.805, 0.045, 1.16, 0.035, '#e8e3d8');
    box(x, 1.82, -3.805, 1.88, 0.045, 0.035, '#e8e3d8');
    box(x, 1.08, -3.75, 2.28, 0.12, 0.32, '#d6c7ae');
  }
  for (const b of partitions) {
    panel(b, 1.5, 3, wall);
    panel({ ...b, x0: b.x0 - 0.015, x1: b.x1 + 0.015 }, 0.55, 1.1, corridor);
  }

  for (const side of [-1, 1]) {
    const x = side * 1.4;
    box(x, 2.65, 0, 0.16, 0.7, 1.5, wall);
    box(x, 2.26, 0, 0.2, 0.08, 1.5, '#b4a48d');
    for (const z of [-jamb, jamb]) box(x, 1.12, z, 0.2, 2.24, 0.05, '#ad9476');
    const doorPart = (w: number, h: number, d: number, y: number, z: number, color: string) =>
      part(new T.BoxGeometry(w, h, d), { pos: [0, y, z], color, extra: { surface: [0] } });
    const door = new T.Mesh(mergeParts([
      doorPart(0.06, 2.22, 1.45, 1.11, jamb, timber),
      doorPart(0.072, 0.86, 1.14, 1.61, jamb, '#a08262'),
      doorPart(0.072, 0.72, 1.14, 0.55, jamb, '#a08262'),
      doorPart(0.18, 0.05, 0.16, 1.02, 1.32, '#c6b98d'),
    ]), roomMaterial);
    door.name = `urna-room-door-${side < 0 ? 'a' : 'b'}`;
    door.position.set(x, 0, -jamb);
    scene.add(door);
    const barrier = leaf(side, false);
    boxes.push(barrier);
    cameraWalls.push(barrier);
    let opened = false;
    const spot: InteriorSpot = {
      x, z: 0, radius: 1.7,
      label: () => t(opened ? 'urna.door.opened' : 'urna.door.open'),
      available: () => !opened,
      action: () => {
        if (opened) return;
        door.rotation.y = side * Math.PI / 2;
        Object.assign(barrier, leaf(side, true));
        opened = true;
      },
    };
    spots.push(spot);
  }

  // Dvě obyčejné místnosti: společný stůl a police, bez služebních znaků či specifického vybavení.
  box(-4.45, 0.76, 1.35, 1.5, 0.08, 0.82, '#866e55');
  for (const x of [-5.05, -3.85]) for (const z of [1.05, 1.65]) box(x, 0.36, z, 0.07, 0.72, 0.07, '#735c46');
  box(-4.45, 0.43, 0.55, 0.5, 0.08, 0.5, '#987a5d');
  box(-4.45, 0.72, 0.77, 0.46, 0.5, 0.06, '#80674e');
  boxes.push({ x0: -5.25, x1: -3.65, z0: 0.35, z1: 1.8 });

  box(4.85, 0.48, 1.3, 0.55, 0.96, 2.7, '#9aaba4');
  box(4.85, 0.98, 1.3, 0.6, 0.06, 2.76, '#d5c7ae');
  box(4.48, 1.11, 0.35, 0.22, 0.18, 0.16, '#647b72');
  box(5.22, 1.11, 0.35, 0.22, 0.18, 0.16, '#647b72');
  boxes.push({ x0: 4.55, x1: 5.15, z0: -0.1, z1: 2.7 });

  // Diskrétní obrazové značky a odkládací lavice usnadní orientaci bez spoléhání na barvu.
  box(-5.88, 2.05, -0.45, 0.08, 0.38, 0.52, '#9aaf9e');
  box(5.88, 2.05, -0.45, 0.08, 0.38, 0.52, '#9aabb4');
  box(0, 0.23, -2.85, 1.35, 0.46, 0.38, '#927659');
  for (const x of [-0.55, 0.55]) box(x, 0.23, -2.85, 0.08, 0.46, 0.4, '#705a44');
  // Podlahové značky jsou součástí sloučené geometrie, nikoli samostatný průhledný průchod.
  box(-4.35, 0.014, -2.15, 1.0, 0.02, 0.8, '#cdbd98', 1);
  box(4.35, 0.014, -2.15, 1.0, 0.02, 0.8, '#c5c9bd', 1);
  box(0, 0.017, 0.85, 1.25, 0.024, 0.78, '#9aac9e', 1);

  const figure = new Avatar({ shirt: '#aa7558', pants: '#58616a', skin: '#d5ae8c', hair: '#514338' });
  figure.root.name = 'urna-volunteer';
  figure.root.position.set(-4.55, 0, -2.4);
  figure.root.rotation.y = Math.PI / 2;
  figure.animate(1, 0, 'ground');
  scene.add(figure.root);
  actions.onFigure(figure);

  const route = [
    { x: -2.2, z: -2.4 },
    { x: -1.4, z: 0 },
    { x: -0.85, z: 0 },
    { x: 0, z: 0 },
    { x: 0, z: 0.85 },
  ];
  let following = false;
  let routeIndex = 0;
  let volunteerReady = false;
  let markerSent = false;
  const WALK_SPEED = 0.85;

  const inspect = (roomId: UrnaExerciseRoom) => {
    if (actions.isChecked(roomId)) return;
    actions.inspect(roomId);
    if (roomId === 'roomA') following = true;
  };
  const checkedSpot = (roomId: UrnaExerciseRoom, x: number): InteriorSpot => ({
    x, z: -2.15, radius: 1.25,
    label: () => t(roomId === 'roomA' ? 'urna.inspect.roomA' : 'urna.inspect.roomB'),
    available: () => !actions.isChecked(roomId),
    action: () => inspect(roomId),
  });
  spots.push(checkedSpot('roomA', -3.25), checkedSpot('roomB', 4.35));
  spots.push({
    x: 0, z: 3.62, radius: 1.3,
    label: () => t(actions.canReturnWithVolunteer(volunteerReady) ? 'urna.returnWithVolunteer' : 'interior.leave'),
    action: () => {
      if (actions.canReturnWithVolunteer(volunteerReady)) actions.returnWithVolunteer(volunteerReady);
      else actions.cancel();
    },
  });

  const update = (dt: number) => {
    if (following && !volunteerReady) {
      let remaining = WALK_SPEED * Math.max(0, dt);
      while (remaining > 0 && routeIndex < route.length) {
        const target = route[routeIndex];
        const dx = target.x - figure.root.position.x, dz = target.z - figure.root.position.z;
        const distance = Math.hypot(dx, dz);
        if (distance <= remaining + 1e-5) {
          figure.root.position.set(target.x, 0, target.z);
          remaining -= distance;
          routeIndex++;
        } else {
          figure.root.position.x += dx / distance * remaining;
          figure.root.position.z += dz / distance * remaining;
          remaining = 0;
        }
        if (distance > 1e-5) figure.root.rotation.y = Math.atan2(dx, dz);
      }
      if (routeIndex === route.length) {
        volunteerReady = true;
        if (!markerSent) { markerSent = true; actions.onVolunteerAtHandover(); }
      }
    }
    figure.animate(dt, following && !volunteerReady ? WALK_SPEED : 0, 'ground');
  };

  scene.add(new T.Mesh(mergeParts(parts), roomMaterial));
  return {
    scene,
    collision: new InteriorCollision(room, boxes, cameraWalls),
    spots,
    spawn,
    update,
    dispose: () => { if (!actions.keepVolunteerForReturn()) figure.dispose(); },
  };
}
