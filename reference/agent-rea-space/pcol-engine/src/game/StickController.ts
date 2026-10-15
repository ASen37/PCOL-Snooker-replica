import { Vec3, EPSILON } from "../math/Vec3.js";

export interface StickSpecs {
  tipRadius: number;
  buttRadius: number;
  len: number;
}

const FWD = new Vec3();
const UP = new Vec3();
const SIDE = new Vec3();

/**
 * Headless stroke geometry + power mapping (bundle stick controller Ci and
 * the owning player controller). The stick position tracks the cue-ball
 * center; kissDir is the stick axis (yaw angleH, butt elevation angleV tilted
 * down toward the ball), offset by the tip contact point; kissPoint is the
 * surface point at ballRadius + tipRadius from the cue center along that axis.
 * Obstruction correction (potential touches / cushion detection) is a
 * rendering-side aim aid and is intentionally not ported.
 */
export class StickController {
  ballRadius = NaN;
  buttRadius = NaN;
  tipRadius = NaN;
  midRadius = NaN;
  stickLen = NaN;
  ballNTipRadiusSq = NaN;
  maxTipOffset = NaN;
  maxTipOffsetSq = NaN;

  angleVRange = { min: 0, max: 0.25 * Math.PI };

  angleH = NaN;
  angleV = 0;
  locTipY = 0;
  locTipZ = 0;
  leadingSpace = 0;

  worTarget = new Vec3(0, 0, 0);
  kissPoint = new Vec3(0, 0, 0);
  kissDir = new Vec3(0, 0, 0);

  private _dirty = true;
  private _strokeVars = new Float32Array(8);

  bind(ballRadius: number, specs: StickSpecs): void {
    if (
      ballRadius !== this.ballRadius ||
      specs.tipRadius !== this.tipRadius ||
      specs.buttRadius !== this.buttRadius ||
      specs.len !== this.stickLen
    ) {
      this.ballRadius = ballRadius;
      this.buttRadius = specs.buttRadius;
      this.tipRadius = specs.tipRadius;
      this.midRadius = 0.5 * (specs.tipRadius + specs.buttRadius);
      this.stickLen = specs.len;
      this.ballNTipRadiusSq = Math.pow(ballRadius + specs.tipRadius, 2);
      this.maxTipOffset = Math.min(0.6 * ballRadius, 0.99 * (ballRadius - this.midRadius));
      this.maxTipOffsetSq = this.maxTipOffset * this.maxTipOffset;
      this._dirty = true;
    }
  }

  resetAimPoint(p: Vec3): void {
    const t = this.worTarget;
    if (t.x !== p.x || t.y !== p.y || t.z !== p.z) {
      t.copy(p);
      this._dirty = true;
    }
  }

  setAim(angleH: number, angleV: number): void {
    const v = Math.min(Math.max(angleV, this.angleVRange.min), this.angleVRange.max);
    if (angleH !== this.angleH || v !== this.angleV) {
      this.angleH = angleH;
      this.angleV = v;
      this._dirty = true;
    }
  }

  setTipOffset(y: number, z: number): void {
    let ty = y;
    let tz = z;
    if (ty * ty + tz * tz > this.maxTipOffsetSq) {
      const a = Math.atan2(ty, tz);
      ty = this.maxTipOffset * Math.cos(a);
      tz = this.maxTipOffset * Math.sin(a);
    }
    if (ty !== this.locTipY || tz !== this.locTipZ) {
      this.locTipY = ty;
      this.locTipZ = tz;
      this._dirty = true;
    }
  }

  getKissPoint(): Vec3 {
    if (this._dirty) this._updateKissProps();
    return this.kissPoint;
  }

  getKissDir(): Vec3 {
    if (this._dirty) this._updateKissProps();
    return this.kissDir;
  }

  getKissToTable(): number {
    const d = this.getKissDir();
    if (d.y > -EPSILON) return Number.MAX_VALUE;
    return -(this.getKissPoint().y - this.worTarget.y + this.ballRadius - this.tipRadius) / d.y;
  }

  getTouchSpdWithPower(p: number): number {
    return 0.5 + 11 * p;
  }

  getKissSpdMulWithPower(p: number): number {
    return 3.2 + 6 * p;
  }

  getStrokeSpdWithPower(p: number): number {
    return this.getTouchSpdWithPower(p) * this.getKissSpdMulWithPower(p);
  }

  getSlowDownDistance(power: number, mul: number): number {
    const d = 0.015 + power * mul * 0.9;
    const kissToTable = this.getKissToTable();
    return d > kissToTable ? kissToTable : d;
  }

  getTipRadius(): number {
    return this._strokeVars[7];
  }

  getStrokeVars(power: number): Float32Array {
    const t = this._strokeVars;
    const kp = this.getKissPoint();
    const kd = this.getKissDir();
    t[0] = kp.x;
    t[1] = kp.y;
    t[2] = kp.z;
    t[3] = kd.x;
    t[4] = kd.y;
    t[5] = kd.z;
    t[6] = this.getStrokeSpdWithPower(power);
    t[7] = this.tipRadius;
    return t;
  }

  isReadyToStroke(): boolean {
    return !this._dirty;
  }

  /** stick basis: columns of the bundle's yaw/pitch world transform */
  private _updateBasis(): void {
    const cH = Math.cos(this.angleH);
    const sH = Math.sin(this.angleH);
    const cV = Math.cos(this.angleV);
    const sV = Math.sin(this.angleV);
    FWD.set(cH * cV, -sV, -cV * sH);
    UP.set(cH * sV, cV, -sV * sH);
    SIDE.set(sH, 0, cH);
  }

  private _updateKissProps(): void {
    this._dirty = false;
    this._updateBasis();
    const c = this.worTarget;
    const supportY = 0.5 * this.ballRadius + this.midRadius;
    const offY = this.locTipY - supportY;
    const kdir = this.kissDir;
    kdir.set(
      FWD.x * 0.66 + UP.x * offY + SIDE.x * this.locTipZ,
      FWD.y * 0.66 + UP.y * offY + SIDE.y * this.locTipZ,
      FWD.z * 0.66 + UP.z * offY + SIDE.z * this.locTipZ,
    ).normalize();
    // support point relative to the cue center, then intersect the stick axis
    // with the (ballRadius + tipRadius) sphere around the cue center (bundle di)
    const sx = -0.66 * FWD.x + supportY * UP.x;
    const sy = -0.66 * FWD.y + supportY * UP.y;
    const sz = -0.66 * FWD.z + supportY * UP.z;
    const a = sx * kdir.x + sy * kdir.y + sz * kdir.z;
    const o = sx * sx + sy * sy + sz * sz - this.ballNTipRadiusSq;
    let hit = Number.MAX_VALUE;
    if (!(o > 0 && a > 0)) {
      const h = a * a - o;
      if (h > 0) {
        hit = -a - Math.sqrt(h);
        if (hit < EPSILON) hit = 0;
      }
    }
    const kp = this.kissPoint;
    kp.set(
      c.x + sx + hit * kdir.x,
      c.y + sy + hit * kdir.y,
      c.z + sz + hit * kdir.z,
    );
  }
}
