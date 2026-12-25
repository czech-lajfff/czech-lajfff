// Těla mají počátek v kloubu kosti. Kolider leží podél úseku ke kloubu potomka.
import * as THREE from 'three';
import type * as Rapier from '@dimforge/rapier3d-compat';
import type { Avatar } from '../player/Avatar';
import { BONE_PARENT } from '../player/avatarPose';

type R = Pick<typeof Rapier, 'RigidBodyDesc' | 'ColliderDesc' | 'JointData'>;
const child = [1,2,3,-1,5,-1,7,-1,9,10,-1,12,13,-1];
const radius = [.13,.11,.14,.12,.065,.055,.065,.055,.085,.065,.055,.085,.065,.055];
const endY = [0,0,0,.2,0,-.23,0,-.23,0,0,0,0,0,0];

// Lokty, kolena, kyčle a trup mají meze v rovině ohybu; ramena jsou kulová.
const limits: (readonly [number, number] | null)[] = [
  null, [-.35,.55], [-.3,.4], [-.6,.6], null, [-2.4,.08], null, [-2.4,.08],
  [-1.6,.45], [-.08,2.4], [-.65,.55], [-1.6,.45], [-.08,2.4], [-.65,.55],
];
export class AvatarFall {
  readonly bodies: Rapier.RigidBody[] = [];
  private readonly colliders: Rapier.Collider[] = [];
  private v = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private worldRot = BONE_PARENT.map(() => new THREE.Quaternion());
  readonly start: THREE.Vector3;
  constructor(R: R, private world: Rapier.World, readonly avatar: Avatar, velocity: THREE.Vector3, start = avatar.root.position,
              /** živý počátek enginu (`PhysicsWorld.origin`) */ private origin: Readonly<{ x: number; z: number }> = { x: 0, z: 0 }) {
    this.start = start.clone();
    const bones = avatar.bones;
    avatar.root.updateWorldMatrix(true,true);
    for (const [i,b] of bones.entries()) {
      const v = b.getWorldPosition(this.v), q = b.getWorldQuaternion(this.q);
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(v.x-origin.x,v.y,v.z-origin.z)
        .setRotation(q).setLinvel(velocity.x,velocity.y,velocity.z).setLinearDamping(.7).setAngularDamping(1.8));
      this.bodies.push(body);
      const end = child[i] >= 0 ? bones[child[i]].position.clone() :
        new THREE.Vector3(0,endY[i],i === 10 || i === 13 ? .17 : 0);
      const len = end.length(), r = radius[i];
      const axis = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),end.clone().normalize());
      const collider = world.createCollider(R.ColliderDesc.capsule(Math.max(.01,len/2-r),r).setRotation(axis)
        .setTranslation(end.x/2,end.y/2,end.z/2).setMass(i <= 2 ? 7 : 2)
        .setCollisionGroups(0x0002fffd),body); // okolí ano, vlastní překrývající se končetiny ne
      this.colliders.push(collider);
      if (i) {
        const hinge = limits[i];
        const zero = {x:0,y:0,z:0};
        const params = hinge ? R.JointData.revolute(b.position,zero,{x:1,y:0,z:0})
          : R.JointData.spherical(b.position,zero);
        const joint = world.createImpulseJoint(params,this.bodies[BONE_PARENT[i]],body,true);
        if (hinge) (joint as Rapier.RevoluteImpulseJoint).setLimits(...hinge);
      }
    }
    // Při svislém dopadu nezůstane symetrická kostra balancovat na obou patách.
    this.bodies[0].setAngvel({x:1.6,y:0,z:.9},true);
  }

  setFriction(value: number): void {
    for (const collider of this.colliders) collider.setFriction(value);
  }

  /** Úder do trupu přidá společnou úhlovou složku a rychlost jednotlivým kloubům. */
  tipPedestrian(heading: number): void {
    const pelvis = this.bodies[0].translation();
    const rightX = Math.cos(heading), rightZ = -Math.sin(heading);
    const omega = new THREE.Vector3(2.1 * rightX + 3.2 * Math.sin(heading), 0,
      2.1 * rightZ + 3.2 * Math.cos(heading));
    for (const body of this.bodies) {
      const position = body.translation(), velocity = body.linvel();
      const tangent = this.v.set(position.x - pelvis.x, position.y - pelvis.y, position.z - pelvis.z)
        .crossVectors(omega, this.v).clampLength(0, 2.25);
      body.setAngvel(omega, true);
      body.setLinvel({ x: velocity.x + tangent.x, y: velocity.y + tangent.y, z: velocity.z + tangent.z }, true);
    }
  }

  pose(): void {
    const bones = this.avatar.bones;
    for (const [i,body] of this.bodies.entries()) {
      const b = bones[i], p = b.parent!;
      const parent = BONE_PARENT[i];
      if (parent < 0) {
        const at = this.v.copy(body.translation());
        at.x += this.origin.x; at.z += this.origin.z;
        b.position.copy(p.worldToLocal(at));
        p.getWorldQuaternion(this.q);
      } else this.q.copy(this.worldRot[parent]);
      // Světová orientace rodiče už přišla z Rapieru. Není třeba přepočítávat
      // celou větev matrixWorld znovu pro každé zápěstí a kotník.
      const rot = this.worldRot[i].copy(body.rotation());
      b.quaternion.copy(this.q.invert()).multiply(rot);
    }
  }

  dispose(): void {
    for (const b of this.bodies) this.world.removeRigidBody(b); // včetně připojených kloubů
  }
}
