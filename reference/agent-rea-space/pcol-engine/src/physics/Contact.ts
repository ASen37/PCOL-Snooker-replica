import { Vec3, EPSILON } from "../math/Vec3.js";
import { Mat3 } from "../math/Mat3.js";
import { Polygon } from "./Polygon.js";
import { PhysicsSphere } from "./PhysicsSphere.js";
import { RigidBody } from "./RigidBody.js";

/**
 * Reference gravity-slop vector: contacts whose approach speed along the
 * normal is above `gt · normal` bounce; below it they are treated as resting.
 * Scaled with the step size by the world (2.3 * dt * gravity).
 */
export const GT = new Vec3();

const ST_A = new Vec3();
const ST_B = new Vec3();

type ContactPool = { freeIndex(i: number): void };

/**
 * Structural view of the dynamic sphere body of a contact. `bj` is this type
 * for sphere-sphere contacts; for sphere-polygon contacts the polygon is cast
 * to it (poly-specific fields are declared on top, see PolyBody).
 */
export interface ContactBodyI {
  uid: number;
  active: boolean;
  cdRound: number;
  vChangedCount: number;
  restitution: number;
  friction: number;
  position: Vec3;
  v: Vec3;
  w: Vec3;
  radius: number;
  radiusSq: number;
  invMass: number;
  invInertia: Mat3;
  steppedLenSq: number;
  predictionDirty: boolean;
  readonly vState: number;
  wakeUp(): void;
  applyImpulseAtPoint(impulse: Vec3, arm: Vec3, rollingFrictionPower: number): void;
  addPeneOffset(pene: number, offset: Vec3): void;
}

/** polygon playing the `bj` role of a sphere-polygon contact */
export type PolyBody = Polygon & ContactBodyI;

/**
 * Contact constraint base. Port of the bundle's contact:
 * normal (lazy), arms, orthonormal contact frame (loc2Wor / wor2Loc),
 * effective-mass matrices (locVel2Imp / imp2LocVel), resting bookkeeping,
 * TOI + life for the pending queue.
 */
export abstract class Contact {
  protected pool: ContactPool | null;
  static poolOf: ContactPool | null = null;

  poolIndex: number;
  inUse = false;
  next: Contact | null = null;
  prev: Contact | null = null;
  isSS = false;
  markedAsKilled = false;

  bi!: ContactBodyI;
  bj!: ContactBodyI;
  idi = NaN;
  idj = NaN;
  cdRoundI = NaN;
  cdRoundJ = NaN;

  restitution = 0;
  friction = 0;
  rollingFriction = 0.013;
  toi = 0;
  life = 0;
  penetration = 0;

  restingCheckPosI = new Vec3(0, 0, 0);
  normalUpdateHandler: (() => void) | null = null;
  normalDirty = false;
  normalValue = new Vec3(0, 0, 0);

  armDirty = false;
  armI = new Vec3(0, 0, 0);
  armLenI = 0;
  bounceThresholdDirty = false;
  bounceThresholdValue = 0;
  relVelDirty = false;
  relVelW = new Vec3();
  closeSpeedValue = 0;
  vChangedCountI = -1;

  spaceTransformDirty = false;
  mLoc2Wor = new Mat3();
  mWor2Loc = new Mat3();
  impulseTransformDirty = false;
  mLocVel2Imp = new Mat3();
  mImp2LocVel = new Mat3();
  mImp2WorVel = new Mat3();
  skewSymmetric = new Mat3();

  constructor(weakParent: ContactPool | null, poolIndex: number) {
    this.pool = weakParent;
    this.poolIndex = weakParent ? poolIndex : -1;
  }

  get label(): string {
    return `${this.idi}->${this.idj}`;
  }

  get normal(): Vec3 {
    if (this.normalDirty) this.normalUpdateHandler?.();
    return this.normalValue;
  }

  get bounceThreshold(): number {
    if (this.bounceThresholdDirty) {
      this.bounceThresholdDirty = false;
      this.bounceThresholdValue = GT.dot(this.normal);
    }
    return this.bounceThresholdValue;
  }

  updateForceArmIfDirty(): void {
    if (this.armDirty) this.updateForceArm();
  }

  protected abstract updateForceArm(): void;

  free(): void {
    this.bi = null!;
    this.bj = null!;
    this.inUse = false;
    this.pool?.freeIndex(this.poolIndex);
  }

  activate(): this {
    this.inUse = true;
    this.life = 0;
    this.toi = Number.MAX_VALUE;
    this.penetration = 0;
    return this;
  }

  isOutdated(): boolean {
    return this.cdRoundI !== this.bi.cdRound || this.markedAsKilled;
  }

  startResting(): void {
    const bi = this.bi;
    const bj = this.bj;
    this.restingCheckPosI.copy(bi.position);
    // combined: softer restitution, grippier friction
    this.restitution = bi.restitution > bj.restitution ? bj.restitution : bi.restitution;
    this.friction = bi.friction > bj.friction ? bi.friction : bj.friction;
  }

  needsUpdateResting(): boolean {
    return !this.restingCheckPosI.almostEquals(this.bi.position);
  }

  stopResting(): void {
    this.bi.wakeUp();
  }

  resetRestingWithPeneNormal(pene: number, normal: Vec3): void {
    this.penetration = pene > -EPSILON ? 0 : pene;
    this.restingCheckPosI.copy(this.bi.position);
    this.normalDirty = false;
    if (!this.normalValue.almostEquals(normal)) {
      this.normalValue.copy(normal);
      this.markNormalRelatedDirty();
    }
  }

  resetWithBiBj(bi: ContactBodyI, bj: ContactBodyI): void {
    if (this.bi !== bi || this.bj !== bj) {
      this.bi = bi;
      this.idi = bi.uid;
      this.bj = bj as never;
      this.idj = bj.uid;
      this.markObjectChanged();
    }
  }

  getCloseSpeed(): number {
    if (this.relVelDirty || this.vChangedCountI !== this.bi.vChangedCount) {
      this.updateRelVelocity();
    }
    return this.closeSpeedValue;
  }

  getRelativeVelocity(): Vec3 {
    if (this.relVelDirty || this.vChangedCountI !== this.bi.vChangedCount) {
      this.updateRelVelocity();
    }
    return this.relVelW;
  }

  updateRelVelocity(): void {
    this.vChangedCountI = this.bi.vChangedCount;
    this.relVelDirty = false;
    this.relVelW.setCrossThenAdd(this.bi.w, this.armI, this.bi.v);
    this.closeSpeedValue = this.relVelW.dot(this.normal);
  }

  markNormalRelatedDirty(): void {
    this.bounceThresholdDirty = true;
    this.spaceTransformDirty = true;
    this.armDirty = true;
    this.relVelDirty = true;
    this.impulseTransformDirty = true;
  }

  markNormalDirty(): void {
    this.normalDirty = true;
    this.markNormalRelatedDirty();
  }

  markObjectChanged(): void {
    this.armDirty = true;
    this.relVelDirty = true;
    this.impulseTransformDirty = true;
  }

  updateSpaceTransform(): void {
    this.spaceTransformDirty = false;
    const n = this.normal;
    const a = ST_A;
    const o = ST_B;
    if (Math.abs(n.x) > Math.abs(n.y)) {
      const inv = 1 / Math.sqrt(n.z * n.z + n.x * n.x);
      a.set(n.z * inv, 0, -n.x * inv);
      o.set(n.y * a.z, n.z * a.x - n.x * a.z, -n.y * a.x);
    } else {
      const inv = 1 / Math.sqrt(n.z * n.z + n.y * n.y);
      a.set(0, -n.z * inv, n.y * inv);
      o.set(n.y * a.z - n.z * a.y, -n.x * a.z, n.x * a.y);
    }
    this.mLoc2Wor.setComponents(n, a, o);
    this.mWor2Loc.setTranspose(this.mLoc2Wor);
  }

  updateImpulseTransform(): void {
    this.impulseTransformDirty = false;
    this.updateForceArmIfDirty();
    const skew = this.skewSymmetric.setSkewSymmetric(this.armI);
    const imp2Wor = this.mImp2WorVel.copy(skew);
    imp2Wor.multiply(this.bi.invInertia);
    imp2Wor.multiply(skew);
    imp2Wor.multiplyScalar(-1);
    const k = this.mImp2LocVel.copy(this.spaceTransformW2L);
    k.multiply(imp2Wor);
    k.multiply(this.spaceTransformL2W);
    k.addToDiagonal(this.bi.invMass);
    this.mLocVel2Imp.setInverse(k);
  }

  get spaceTransformL2W(): Mat3 {
    if (this.spaceTransformDirty) this.updateSpaceTransform();
    return this.mLoc2Wor;
  }

  get spaceTransformW2L(): Mat3 {
    if (this.spaceTransformDirty) this.updateSpaceTransform();
    return this.mWor2Loc;
  }

  get transformLocVel2Imp(): Mat3 {
    if (this.impulseTransformDirty) this.updateImpulseTransform();
    return this.mLocVel2Imp;
  }

  toString(): string {
    return `${this.label}: {toi:${this.toi}, life:${this.life}, isSS:${this.isSS}}`;
  }
}

export type SpherePair = { bi: PhysicsSphere; bj: PhysicsSphere };

/** Sphere-sphere contact. */
export class SphereSphereContact extends Contact {
  declare bi: PhysicsSphere;
  declare bj: ContactBodyI;

  cdRoundJ = NaN;
  vChangedCountJ = -1;
  armJ = new Vec3(0, 0, 0);
  armLenJ = 0;
  restingCheckPosJ = new Vec3(0, 0, 0);
  relVelWJ = new Vec3();
  mImp2LocVel2 = new Mat3();

  constructor(pool: ContactPool | null, index: number) {
    super(pool, index);
    this.isSS = true;
    this.rollingFriction = 0; // ball-ball rolling friction disabled, as in the original
    this.normalUpdateHandler = () => {
      this.normalDirty = false;
      this.normalValue.subVectors(this.bi.position, this.bj.position);
      const l = this.normalValue.length();
      if (l < EPSILON) this.normalValue.set(0, 1, 0);
      else this.normalValue.scale(1 / l);
    };
  }

  isOutdated(): boolean {
    return (
      this.cdRoundI !== this.bi.cdRound ||
      this.cdRoundJ !== this.bj.cdRound ||
      this.markedAsKilled
    );
  }

  override startResting(): void {
    this.restingCheckPosJ.copy(this.bj.position);
    super.startResting();
  }

  override needsUpdateResting(): boolean {
    return (
      !this.restingCheckPosI.almostEquals(this.bi.position) ||
      !this.restingCheckPosJ.almostEquals(this.bj.position)
    );
  }

  resetRestingWithPeneNormal(pene: number, normal: Vec3): void {
    this.restingCheckPosJ.copy(this.bj.position);
    super.resetRestingWithPeneNormal(pene, normal);
  }

  resetPendingWithToiPene(bi: PhysicsSphere, bj: PhysicsSphere, toi: number, pene: number): void {
    this.resetWithBiBj(bi, bj);
    this.toi = toi;
    this.penetration = pene > -EPSILON ? 0 : pene;
    this.cdRoundI = bi.cdRound;
    this.cdRoundJ = bj.cdRound;
    this.life = 0;
    this.markNormalDirty();
  }

  stopResting(): void {
    this.bi.wakeUp();
    this.bj.wakeUp();
  }

  protected updateForceArm(): void {
    this.armDirty = false;
    this.armLenI = this.bi.radius;
    this.armLenJ = this.bj.radius;
    this.armI.scaleVector(-this.armLenI, this.normal);
    this.armJ.scaleVector(this.armLenJ, this.normal);
  }

  override updateRelVelocity(): void {
    this.vChangedCountI = this.bi.vChangedCount;
    this.vChangedCountJ = this.bj.vChangedCount;
    this.relVelDirty = false;
    this.relVelW.setCrossThenAdd(this.bi.w, this.armI, this.bi.v);
    this.relVelWJ.setCrossThenAdd(this.bj.w, this.armJ, this.bj.v);
    this.relVelW.sub(this.relVelWJ);
    this.closeSpeedValue = this.relVelW.dot(this.normal);
  }

  override updateImpulseTransform(): void {
    this.impulseTransformDirty = false;
    this.updateForceArm();
    const skewI = this.skewSymmetric.setSkewSymmetric(this.armI);
    const imp2Wor = this.mImp2WorVel.copy(skewI);
    imp2Wor.multiply(this.bi.invInertia);
    imp2Wor.multiply(skewI);
    imp2Wor.multiplyScalar(-1);
    const skewJ = this.skewSymmetric.setSkewSymmetric(this.armJ);
    const imp2WorJ = this.mImp2LocVel2.copy(skewJ);
    imp2WorJ.multiply(this.bj.invInertia);
    imp2WorJ.multiply(skewJ);
    imp2WorJ.multiplyScalar(-1);
    const k = this.mImp2LocVel.copy(this.spaceTransformW2L);
    k.multiply(imp2Wor);
    k.multiply(this.spaceTransformL2W);
    k.add(imp2WorJ);
    k.addToDiagonal(this.bi.invMass + this.bj.invMass);
    this.mLocVel2Imp.setInverse(k);
  }
}

/** Sphere-polygon (static world) contact. */
export class SpherePolyContact extends Contact {
  declare bi: PhysicsSphere;
  declare bj: PolyBody;

  contactPoint = new Vec3(0, 0, 0);

  constructor(pool: ContactPool | null, index: number) {
    super(pool, index);
    this.isSS = false;
  }

  // mirrors the bundle's `normalUpdateCP`: custom (cloth) handler wins,
  // otherwise the normal points from the contact point to the ball center
  private normalUpdateCP = (): void => {
    this.normalDirty = false;
    const poly = this.bj;
    if (poly.hasCustomNormalHandler) {
      poly.customNormalHandler!(this.contactPoint, this.normalValue);
    } else {
      this.normalValue.subVectors(this.bi.position, this.contactPoint);
      const l = this.normalValue.length();
      if (l < EPSILON) this.normalValue.copy(poly.normal);
      else this.normalValue.scale(1 / l);
    }
  };

  resetRestingWithPeneCP(pene: number, closestPoint: Vec3): void {
    this.penetration = pene > -EPSILON ? 0 : pene;
    this.restingCheckPosI.copy(this.bi.position);
    this.contactPoint.copy(closestPoint);
    this.normalUpdateHandler = this.normalUpdateCP;
    this.markNormalDirty();
  }

  resetPendingWithToiPeneNormal(bi: PhysicsSphere, poly: Polygon, toi: number, pene: number, normal: Vec3): void {
    this.resetWithBiBj(bi, poly as never);
    this.toi = toi;
    this.penetration = pene > -EPSILON ? 0 : pene;
    this.cdRoundI = bi.cdRound;
    this.life = 0;
    this.normalDirty = false;
    if (!this.normalValue.almostEquals(normal)) {
      this.normalValue.copy(normal);
      this.markNormalRelatedDirty();
    }
  }

  resetPendingWithToiPeneCP(bi: PhysicsSphere, poly: Polygon, toi: number, pene: number, closestPoint: Vec3): void {
    this.resetWithBiBj(bi, poly as never);
    this.toi = toi;
    this.penetration = pene > -EPSILON ? 0 : pene;
    this.cdRoundI = bi.cdRound;
    this.life = 0;
    this.contactPoint.copy(closestPoint);
    this.normalUpdateHandler = this.normalUpdateCP;
    this.markNormalDirty();
  }

  protected updateForceArm(): void {
    this.armDirty = false;
    this.armLenI = this.bi.radius;
    this.armI.scaleVector(-this.armLenI, this.normal);
  }
}

/** Cue-tip contact: virtual cue body strikes the ball. */
export class TipContact extends SphereSphereContact {
  declare bj: ContactBodyI;

  constructor(cueMass: number) {
    super(null, -1);
    this.isSS = false;
    this.restitution = 0;
    this.friction = 0.9;
    this.rollingFriction = 0;
    this.bj = {      uid: -999,
      active: true,
      cdRound: 0,
      vChangedCount: 0,
      restitution: 0,
      friction: 0,
      position: new Vec3(0, 0, 0),
      v: new Vec3(0, 0, 0),
      w: new Vec3(0, 0, 0),
      radius: 0,
      radiusSq: 0,
      invMass: cueMass > 0 ? 1 / cueMass : 0,
      invInertia: new Mat3().set(0, 0, 0, 0, 0, 0, 0, 0, 0),
      steppedLenSq: 0,
      predictionDirty: false,
      vState: 0,
      wakeUp() {},
      applyImpulseAtPoint() {},
      addPeneOffset() {},
    };
  }

  // the virtual cue body survives reuse (bundle TipContact.free only clears bi)
  override free(): void {
    this.bi = null!;
  }

  /**
   * @param strokeVars [tipX, tipY, tipZ, dirX, dirY, dirZ, power, tipRadius]
   */
  resetTip(ball: PhysicsSphere, strokeVars: ArrayLike<number>): void {
    this.bi = ball;
    const cue = this.bj;
    cue.radius = strokeVars[7];
    cue.radiusSq = cue.radius * cue.radius;
    cue.v.set(strokeVars[3], strokeVars[4], strokeVars[5]).scale(strokeVars[6]);
    cue.w.set(0, 0, 0);
    const p = ball.position;
    this.normalValue
      .set(p.x - strokeVars[0], p.y - strokeVars[1], p.z - strokeVars[2])
      .normalize();
    this.markNormalRelatedDirty();
  }

  protected updateForceArm(): void {
    this.armDirty = false;
    this.armLenI = this.bi.radius;
    this.armLenJ = this.bj.radius;
    this.armI.scaleVector(-this.armLenI, this.normal);
    this.armJ.scaleVector(this.armLenJ, this.normal);
  }
}
