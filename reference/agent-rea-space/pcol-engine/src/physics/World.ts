import { Vec3 } from "../math/Vec3.js";
import { PHYS, setBallFrictionAndRestitution } from "./constants.js";
import { RigidBody, VState } from "./RigidBody.js";import type { PhysicsSphere } from "./PhysicsSphere.js";
import type { MeshBody } from "./MeshBody.js";
import { Solver } from "./Solver.js";
import { CCD } from "./CCD.js";
import { Islands } from "./Islands.js";
import { PendingContactStack } from "./PendingStack.js";
import { ObjectPool } from "./ObjectPool.js";
import { SphereSphereContact, SpherePolyContact, TipContact, GT } from "./Contact.js";

export interface SerialData {
  balls: number[];
  mbid: string;
  evolution: number;
}

const MAX_VALUE = Number.MAX_VALUE;

/**
 * Physics world. Port of the bundle's world:
 * - fixed-timestep accumulator (stepSize, maxSteps) over a variable-TOI
 *   internal step loop (advance to the earliest impact, resolve, repeat)
 * - energy sleeping short-circuits the loop when everything comes to rest
 * - `shoot` applies the cue strike through a virtual tip contact
 */
export class World {
  accumulator = 0;
  meshBody: MeshBody | null = null;
  balls: PhysicsSphere[] = [];
  qCDSP: PhysicsSphere[] = [];
  qCDSS: PhysicsSphere[] = [];
  ssSkips: number[] = [];
  p2a: (SphereSphereContact | SpherePolyContact)[] = [];
  rechecks: (SphereSphereContact | SpherePolyContact)[] = [];
  nRechecks = 0;
  cActings = new Islands(44);
  cPendings = new PendingContactStack();
  spPool = new ObjectPool<SpherePolyContact>("sp", SpherePolyContact, 70);
  ssPool = new ObjectPool<SphereSphereContact>("ss", SphereSphereContact, 70);
  environmentReady = false;
  internalStep: () => void = () => this.throwNotReady();
  nAwakened = 0;
  touchPresolveHandler: (c: SphereSphereContact | SpherePolyContact) => void = () => {};
  outOfBoundsHandler: (b: PhysicsSphere) => void = () => {};
  useStrictMode = true;
  solver = Solver.sharedInstance;
  lowestBoundY = -MAX_VALUE;
  maxSteps = 10;
  /** sentinel 0 so the constructor's setStepSize actually applies GT + sleep energies */
  stepSizeValue = 0;
  evolution = 0;
  tipContact: TipContact | null = null;

  constructor() {
    this.setStepSize(0.0167);
  }

  get stepSize(): number {
    return this.stepSizeValue;
  }

  set stepSize(t: number) {
    this.setStepSize(t);
  }

  private setStepSize(t: number): void {
    if (this.stepSizeValue === t) return;
    this.stepSizeValue = t;
    RigidBody.minEnergy =
      Math.round(PHYS.gravity.length() * t * (1 - Math.pow(RigidBody.baseSleepBias, t)) * 0.5 * 1e3) / 1e3;
    RigidBody.maxEnergy = 4.5 * RigidBody.minEnergy;
    RigidBody.wakeUpEnergy = 1.4 * RigidBody.minEnergy;
    GT.scaleVector(2.3 * t, PHYS.gravity);
  }

  static makeSerialData(): SerialData {
    return { balls: [], mbid: "", evolution: 0 };
  }

  static copySerialDataAToB(a: SerialData, b: SerialData): void {
    b.evolution = a.evolution;
    b.mbid = a.mbid;
    for (let i = 0, n = a.balls.length; i !== n; ++i) b.balls[i] = a.balls[i];
    b.balls.length = a.balls.length;
  }

  onTouchPresolve(handler: (c: SphereSphereContact | SpherePolyContact) => void): void {
    if (handler !== undefined) this.touchPresolveHandler = handler;
  }

  onOutOfBounds(handler: (b: PhysicsSphere) => void): void {
    if (handler !== undefined) this.outOfBoundsHandler = handler;
  }

  clearCallbacks(): void {
    this.touchPresolveHandler = () => {};
    this.outOfBoundsHandler = () => {};
  }

  /** strikes `ball` with the cue: strokeVars = [tipPos(3), dir(3), power, tipRadius] */
  shoot(ball: PhysicsSphere, strokeVars: ArrayLike<number>): void {
    if (!this.tipContact) this.tipContact = new TipContact(0.15);
    this.tipContact.resetTip(ball, strokeVars);
    this.solver.solveContact(this.tipContact);
    this.tipContact.free();
    ball.wakeUp();
  }

  protected breakEnvironment(): void {
    this.environmentReady = false;
    this.internalStep = () => this.throwNotReady();
    this.cPendings.freeAll();
    this.cActings.freeAll();
    this.spPool.freeAll();
    this.ssPool.freeAll();
    this.qCDSP.length = 0;
    this.qCDSS.length = 0;
    this.ssSkips.length = 0;
    this.p2a.length = 0;
  }

  protected rebuildEnvironment(): void {
    this.environmentReady = true;
    const balls = this.balls;
    let uid = this.meshBody!.nPolygons;
    const ssIdStart = uid;
    for (let i = 0, n = balls.length; i !== n; ++i) {
      balls[i].uid = uid++;
      setBallFrictionAndRestitution(balls[i]);
    }
    this.cActings.resize(uid, ssIdStart);
    this.internalStep = () => this.__internalStep__();
  }

  emptyMeshBody(): void {
    if (this.environmentReady) this.breakEnvironment();
    this.meshBody = null;
  }

  emptyBalls(): void {
    if (this.environmentReady) this.breakEnvironment();
    for (let i = 0, n = this.balls.length; i !== n; ++i) this.balls[i].dispose();
    this.balls.length = 0;
  }

  reset(): void {
    if (this.environmentReady) {
      this.cPendings.freeAll();
      this.cActings.freeAll();
      this.spPool.freeAll();
      this.ssPool.freeAll();
      if (this.nRechecks !== 0) throw new Error("logic error: nRechecks not zero when reset");
    } else {
      this.rebuildEnvironment();
    }
    CCD.initIslands(this.balls, this.meshBody!, this.cActings, this.ssPool, this.spPool);
    this.evolution++;
  }

  serialize(target: SerialData): SerialData {
    if (!this.environmentReady) throw new Error("serialize should be called after environmentReady");
    target.balls.length = 0;
    const balls = this.balls;
    for (let i = 0, n = balls.length; i !== n; ++i) balls[i].serialize(target.balls);
    target.evolution = this.evolution;
    target.mbid = this.meshBody!.id;
    return target;
  }

  deserialize(data: SerialData): void {
    if (!this.environmentReady) throw new Error("deserialize should be called after environmentReady");
    if (data.mbid !== this.meshBody!.id) {
      throw new Error(`deserialize data error: mbid not match: ${data.mbid}, ${this.meshBody!.id}`);
    }
    const balls = this.balls;
    this.nAwakened = 0;
    let offset = 0;
    for (let i = 0, n = balls.length; i !== n; ++i) {
      offset = balls[i].deserialize(data.balls, offset);
      if (balls[i].active && !balls[i].asleep) this.nAwakened++;
    }
    this.reset();
    this.evolution = data.evolution;
  }

  addBall(ball: PhysicsSphere): void {
    if (this.environmentReady) throw new Error("addBall after environmentReady");
    this.balls.push(ball);
  }

  setMeshBody(meshBody: MeshBody): void {
    if (this.environmentReady) throw new Error("setMeshBody after environmentReady");
    this.meshBody = meshBody;
    this.lowestBoundY = meshBody.lowestPosition.y;
  }

  inactivateBall(ball: PhysicsSphere): void {
    if (!ball.active) return;
    const uid = ball.uid;
    ball.active = false;
    this.cActings.removeAllContactsWithId(uid);
    const pendings = this.cPendings.stack;
    for (let i = 0, n = pendings.length; i !== n; ++i) {
      const c = pendings[i];
      if (c.idi === uid || c.idj === uid) c.markedAsKilled = true;
    }
  }

  /** advances up to maxSteps fixed steps; returns simulated time */
  step(dt: number): number {
    const stepSize = this.stepSizeValue;
    const maxSteps = this.maxSteps;
    let steps = 0;
    this.accumulator += dt;
    while (this.accumulator >= stepSize && steps < maxSteps) {
      this.accumulator -= stepSize;
      steps++;
      this.internalStep();
    }
    if (steps === 0) {
      this.nAwakened = 0;
      const balls = this.balls;
      for (let i = 0, n = balls.length; i !== n; ++i) {
        if (balls[i].active && !balls[i].asleep) this.nAwakened++;
      }
    }
    return steps * stepSize;
  }

  markRecheck(contact: SphereSphereContact | SpherePolyContact): void {
    this.nRechecks++;
    this.rechecks.push(contact);
  }

  private flushRechecks(queue: PhysicsSphere[], toiBudget: number): void {
    const rechecks = this.rechecks;
    const pendings = this.cPendings;
    for (let i = 0, n = rechecks.length; i !== n; ++i) {
      const c = rechecks[i];
      if (c.isOutdated()) {
        c.free();
        continue;
      }
      if (c.isSS) {
        const ss = c as SphereSphereContact;
        const skip =
          !ss.bi.active ||
          !ss.bj!.active ||
          queue.indexOf(ss.bi as PhysicsSphere) !== -1 ||
          queue.indexOf(ss.bj as PhysicsSphere) !== -1 ||
          (ss.bi.vState === VState.ZERO && ss.bj!.vState === VState.ZERO) ||
          !CCD.ccdSS(ss.bi, ss.bj as PhysicsSphere, toiBudget, ss);
        if (skip) {
          c.free();
          continue;
        }
        pendings.add(c);
      } else {
        const sp = c as SpherePolyContact;
        if (
          sp.bi.active &&
          sp.bi.vState !== VState.ZERO &&
          CCD.ccdSP(sp.bi, sp.bj as never, MAX_VALUE, sp)
        ) {
          pendings.add(c);
        } else {
          c.free();
        }
      }
    }
    rechecks.length = 0;
    this.nRechecks = 0;
  }

  private throwNotReady(): void {
    throw new Error("Reset should be called explicitly before any simulation start");
  }

  __internalStep__(): void {
    const balls = this.balls;
    const actings = this.cActings;
    const pendings = this.cPendings;
    const solver = this.solver;
    const ssPool = this.ssPool;
    const spPool = this.spPool;
    const p2a = this.p2a;
    const qCDSP = this.qCDSP;
    const qCDSS = this.qCDSS;
    const ssSkips = this.ssSkips;
    const islandUpdMinDisSq = PHYS.islandUpdMinDisSq;
    let baseState: VState = VState.ZERO;
    const slower = VState.SLOWER;
    const strict = this.useStrictMode;
    let elapsed = 0;
    let iterations = 0;
    const stepSize = this.stepSizeValue;

    if (strict) pendings.removeAllSS();
    else baseState = VState.SLOWER;

    CCD.updateIslands(actings, true);
    for (let i = 0, n = balls.length; i !== n; ++i) {
      if (balls[i].active) balls[i].predVelocities(stepSize);
    }
    solver.solveList(actings, true);

    for (let i = 0, n = balls.length; i !== n; ++i) {
      const ball = balls[i];
      if (!ball.active) continue;
      if (ball.vState > slower) {
        ball.cdRound++;
        qCDSP.push(ball);
        qCDSS.push(ball);
      } else if (ball.vState > baseState) {
        qCDSS.push(ball);
      }
    }

    while (elapsed < stepSize || qCDSP.length !== 0) {
      let remaining = stepSize - elapsed;
      const budget = strict ? remaining : MAX_VALUE;
      if (++iterations > 100) throw new Error(`Loop overflow: ${iterations}`);

      if (qCDSP.length !== 0) {
        for (let i = 0, n = qCDSP.length; i < n; ++i) {
          CCD.updateSPToi(qCDSP[i], this.meshBody!, spPool, actings, pendings);
        }
        qCDSP.length = 0;
      }

      if (this.nRechecks !== 0) this.flushRechecks(qCDSS, budget);

      if (qCDSS.length !== 0) {
        for (let i = 0, n = qCDSS.length; i < n; ++i) {
          CCD.updateSSToi(qCDSS[i], balls, ssPool, actings, ssSkips, budget, pendings);
          ssSkips.push(qCDSS[i].uid);
        }
        qCDSS.length = 0;
        ssSkips.length = 0;
      }

      remaining = pendings.step2(remaining, p2a);

      if (p2a.length === 0) {
        this.nAwakened = 0;
        const lowestY = this.lowestBoundY;
        for (let i = 0, n = balls.length; i !== n; ++i) {
          const ball = balls[i];
          if (!ball.active) continue;
          if (!ball.step(remaining)) this.nAwakened++;
          if (ball.position.y < lowestY) {
            this.inactivateBall(ball);
            this.outOfBoundsHandler(ball);
          }
        }
        if (this.nAwakened === 0) {
          pendings.freeAll();
          this.accumulator = 0;
        }
        break;
      }

      if (remaining > 0) {
        elapsed += remaining;
        this.nAwakened = 0;
        for (let i = 0, n = balls.length; i !== n; ++i) {
          if (balls[i].active && !balls[i].step(remaining)) this.nAwakened++;
        }
        for (let i = 0, n = p2a.length; i !== n; ++i) {
          const c = p2a[i];
          if (c.bi.steppedLenSq > islandUpdMinDisSq) actings.markReupdate(c.idi);
          if (c.isSS && c.bj!.steppedLenSq > islandUpdMinDisSq) actings.markReupdate(c.idj);
        }
        CCD.updateIslands(actings, false);
        for (let i = 0, n = balls.length; i !== n; ++i) {
          const ball = balls[i];
          if (ball.active && ball.predictionDirty) ball.predVelocities(stepSize - elapsed);
        }
      }

      for (let i = 0, n = p2a.length; i !== n; ++i) {
        const c = p2a[i];
        if (!c.bi.active || (c.isSS && !c.bj!.active)) {
          c.free();
        } else if (c.life === 0) {
          actings.add(c);
          c.startResting();
          this.touchPresolveHandler(c);
        } else {
          this.markRecheck(c);
        }
      }
      p2a.length = 0;

      solver.solveList(actings, false);

      for (let i = 0, n = balls.length; i !== n; ++i) {
        const ball = balls[i];
        if (!ball.active) continue;
        if (ball.vState > slower) {
          ball.cdRound++;
          qCDSP.push(ball);
          qCDSS.push(ball);
        } else if (ball.vState > baseState) {
          pendings.outdateAllSSWithId(ball.uid);
          qCDSS.push(ball);
        }
      }
    }
  }
}
