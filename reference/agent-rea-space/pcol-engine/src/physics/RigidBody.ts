import { Vec3, EPSILON } from "../math/Vec3.js";
import { Quaternion } from "../math/Quaternion.js";
import { Mat3 } from "../math/Mat3.js";
import { PHYS } from "./constants.js";

export const VState = {
  ZERO: 0,
  SLOWER: 1,
  FASTER: 2,
  DIR_CHANGE: 3,
} as const;
export type VState = (typeof VState)[keyof typeof VState];

/** bodies integrate gravity by default; contacts add extra force on top of it */
const GRAVITY = PHYS.gravity;
const IMPULSE_SCRATCH = new Vec3();

const SERIALIZED_PROPS = [
  "invMass",
  "restitution",
  "friction",
  "position",
  "orientation",
  "v",
  "w",
  "asleep",
] as const;

/**
 * Rigid body base. Port of the bundle's body class:
 * - energy-based sleeping: energy lerps toward motion with bias^dt
 * - velocity state machine (ZERO/SLOWER/FASTER/DIR_CHANGE) drives the CCD queues
 * - rolling-friction power (`rfPower`) decays angular velocity in predVelocities
 * - penetration offset accumulated by the solver, flushed in step()
 */
export class RigidBody {
  static baseSleepBias = 0.3;
  static minEnergy = NaN;
  static maxEnergy = NaN;
  static wakeUpEnergy = NaN;

  uid = -1;
  active = true;
  mass: number;
  invMass: number;
  acc: Vec3 = GRAVITY.clone();
  cdRound = 0;

  v: Vec3 = new Vec3();
  vPropDir: Vec3 = new Vec3();
  vPropSq = 0;
  vPropDirty = false;
  vChangedCount = 0;
  vProp0Dir: Vec3 = new Vec3();
  vProp0Sq = 0;
  vStateDirty = true;
  vStateValue: VState = VState.ZERO;

  w: Vec3 = new Vec3(0, 0, 0);
  wSqProp = 0;
  wSqDirty = false;
  invInertia = new Mat3();
  airAngularDamping = PHYS.airAngularDamping;

  rfPower = 0;
  rfDir: Vec3 = new Vec3(0, 0, 0);

  position: Vec3;
  orientation: Quaternion;

  predictionDirty = false;
  steppedLenSq = 0;
  canSleep = true;
  asleep = false;
  energy = RigidBody.minEnergy;

  userData: unknown = null;
  restitution = 0;
  friction = 0;
  peneOffset: Vec3 = new Vec3(0, 0, 0);
  penetration = 0;
  serializable = true;
  collisionGroup = 1;
  collisionMask = 0;

  constructor(mass: number, x = 0, y = 0, z = 0, eulerX = 0, eulerY = 0, eulerZ = 0) {
    this.mass = mass;
    this.invMass = mass > 0 ? 1 / mass : 0;
    this.position = new Vec3(x || 0, y || 0, z || 0);
    this.orientation = new Quaternion().setFromEuler(eulerX || 0, eulerY || 0, eulerZ || 0);
  }

  static configureSleepForStepSize(stepSize: number): void {
    // minEnergy derived from gravity so that resting balls sleep quickly
    RigidBody.minEnergy =
      Math.round(
        PHYS.gravity.length() *
          stepSize *
          (1 - Math.pow(RigidBody.baseSleepBias, stepSize)) *
          0.5 *
          1e3,
      ) / 1e3;
    RigidBody.maxEnergy = 4.5 * RigidBody.minEnergy;
    RigidBody.wakeUpEnergy = 1.4 * RigidBody.minEnergy;
  }

  serialize(arr: number[]): void {
    if (!this.serializable) {
      arr.push(-1 - Math.floor(10 * Math.random()));
      return;
    }
    arr.push(this.uid, this.active ? 1 : 0);
    if (!this.active) return;
    const props = SERIALIZED_PROPS;
    for (let i = 2; i < props.length; i++) {
      const value = this[props[i]] as unknown;
      switch (typeof value) {
        case "number":
          arr.push(value);
          break;
        case "boolean":
          arr.push(value ? 1 : 0);
          break;
        case "object":
          (value as Vec3 | Quaternion).toArray(arr, arr.length);
          break;
      }
    }
  }

  deserialize(arr: number[], offset: number): number {
    if (arr[offset] < 0) return offset + 1;
    if (arr[offset + 1] === 0) {
      this.active = false;
      return offset + 2;
    }
    this.active = true;
    offset += 2;
    const props = SERIALIZED_PROPS;
    for (let i = 2; i < props.length; i++) {
      const target = this[props[i]] as unknown;
      switch (typeof target) {
        case "number":
          (this[props[i]] as number) = arr[offset++];
          break;
        case "boolean":
          (this[props[i]] as boolean) = !!arr[offset++];
          break;
        case "object":
          offset += (target as Vec3 | Quaternion).fromArray(arr, offset);
          break;
      }
    }
    return offset;
  }

  dispose(): void {
    this.acc = null!;
    this.v = null!;
    this.w = null!;
    this.position = null!;
    this.orientation = null!;
  }

  setSleep(): void {
    if (this.asleep) return;
    this.asleep = true;
    this.energy = 0;
    this.vProp0Dir.set(0, 0, 0);
    this.vProp0Sq = 0;
    this.v.set(0, 0, 0);
    this.w.set(0, 0, 0);
    this.vStateDirty = true;
    this.vPropDirty = true;
    this.wSqDirty = true;
  }

  wakeUp(): void {
    if (!this.asleep) return;
    this.asleep = false;
    this.energy = RigidBody.wakeUpEnergy;
  }

  applyForce(f: Vec3): void {
    this.acc.addScaled(f, this.invMass);
    this.wakeUp();
  }

  applyForce2(f: Vec3, scale: number): void {
    this.acc.addScaled(f, this.invMass * scale);
    this.wakeUp();
  }

  /** integrate velocity for the upcoming step (gravity already folded into acc), damp spin */
  predVelocities(dt: number): void {
    this.predictionDirty = false;
    if (this.asleep) return;
    this.v.addScaled(this.acc, dt);
    if (this.rfPower !== 0) {
      // rolling friction: subtract a fixed magnitude along the angular velocity direction
      const rf = this.rfDir.normalize().scale(this.rfPower);
      const rx = Math.abs(rf.x),
        ry = Math.abs(rf.y),
        rz = Math.abs(rf.z);
      const n = this.w;
      n.x = n.x > rx ? n.x - rx : n.x < -rx ? n.x + rx : 0;
      n.y = n.y > ry ? n.y - ry : n.y < -ry ? n.y + ry : 0;
      n.z = n.z > rz ? n.z - rz : n.z < -rz ? n.z + rz : 0;
      this.rfPower = 0;
      rf.set(0, 0, 0);
    }
    this.w.scale(this.airAngularDamping);
    this.vStateDirty = true;
    this.vPropDirty = true;
    this.vChangedCount++;
  }

  applyImpulseAtPoint(impulse: Vec3, arm: Vec3, rollingFrictionPower: number): void {
    this.v.addScaled(impulse, this.invMass);
    const torque = IMPULSE_SCRATCH.setCrossVectors(arm, impulse);
    this.invInertia.transform(torque, torque);
    this.w.add(torque);
    if (rollingFrictionPower > this.rfPower) this.rfPower = rollingFrictionPower;
    this.rfDir.add(torque);
    this.vStateDirty = true;
    this.vPropDirty = true;
    this.wSqDirty = true;
    this.vChangedCount++;
    this.wakeUp();
    this.canSleep = true;
  }

  /** returns true when the body fell asleep this step */
  step(dt: number): boolean {
    if (this.asleep) {
      this.steppedLenSq = 0;
      this.penetration = 0;
      return true;
    }
    this.position.addScaled(this.v, dt);
    if (this.penetration !== 0) {
      this.position.add(this.peneOffset);
      this.penetration = 0;
      this.canSleep = false;
    }
    this.orientation.integrate(this.w, dt);
    this.acc.copy(GRAVITY);
    this.steppedLenSq = this.vSq * dt;

    const bias = Math.pow(RigidBody.baseSleepBias, dt);
    let energy = bias * this.energy + (1 - bias) * this.getMotion();
    if (energy > RigidBody.maxEnergy) {
      energy = RigidBody.maxEnergy;
    } else if (energy < RigidBody.minEnergy && this.canSleep) {
      this.setSleep();
      return true;
    }
    this.energy = energy;
    this.vProp0Dir.copy(this.vDir);
    this.vProp0Sq = this.vSq;
    return false;
  }

  addPeneOffset(pene: number, offset: Vec3): void {
    if (pene < this.penetration) {
      this.penetration = pene;
      this.peneOffset.copy(offset);
      if (pene < -0.001) this.wakeUp();
    }
  }

  reset(x: number, y: number, z: number): void {
    this.position.set(x, y, z);
    this.vProp0Dir.set(0, 0, 0);
    this.vProp0Sq = 0;
    this.acc.copy(GRAVITY);
    this.v.set(0, 0, 0);
    this.w.set(0, 0, 0);
    this.vStateDirty = true;
    this.vPropDirty = true;
    this.wSqDirty = true;
    this.wakeUp();
  }

  get vDir(): Vec3 {
    if (this.vPropDirty) this.updateVProps();
    return this.vPropDir;
  }

  get vSq(): number {
    if (this.vPropDirty) this.updateVProps();
    return this.vPropSq;
  }

  get vState(): VState {
    if (this.vStateDirty) this.updateVState();
    return this.vStateValue;
  }

  get wSq(): number {
    if (this.wSqDirty) {
      this.wSqDirty = false;
      this.wSqProp = this.w.lengthSq();
    }
    return this.wSqProp;
  }

  updateVProps(): void {
    this.vPropDirty = false;
    this.vPropSq = this.v.lengthSq();
    const dir = this.vPropDir;
    if (this.vPropSq < EPSILON) {
      this.vPropSq = 0;
      dir.set(0, 0, 0);
      this.v.set(0, 0, 0);
    } else {
      dir.scaleVector(1 / Math.sqrt(this.vPropSq), this.v);
    }
  }

  updateVState(): void {
    this.vStateDirty = false;
    const sq = this.vSq;
    if (sq === 0) {
      this.vStateValue = VState.ZERO;
    } else if (sq > this.vProp0Sq) {
      this.vStateValue = VState.FASTER;
    } else {
      this.vStateValue =
        1 - EPSILON > this.vDir.dot(this.vProp0Dir)
          ? VState.DIR_CHANGE
          : VState.SLOWER;
    }
  }

  getMotion(): number {
    return this.vSq + this.wSq;
  }
}
