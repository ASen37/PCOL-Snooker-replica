import { Vec3 } from "../math/Vec3.js";
import { World, type SerialData } from "./World.js";
import { Solver } from "./Solver.js";
import { PredictorSolver } from "./PredictorSolver.js";
import type { PhysicsSphere } from "./PhysicsSphere.js";
import type { MeshBody } from "./MeshBody.js";
import type { SphereSphereContact, SpherePolyContact } from "./Contact.js";

/** result of a guideline prediction run */
export class PredictionCtx {
  p0 = new Vec3(0, 0, 0);
  p1 = new Vec3(0, 0, 0);
  cue = new Vec3(0, 0, 0);
  cueVSq = 0;
  impactV1 = new Vec3(0, 0, 0);
  targetNumber = 0;
  p2 = new Vec3(0, 0, 0);
  target = new Vec3(0, 0, 0);
  targetVSq = 0;
  b1: PhysicsSphere | null = null;
  b2: PhysicsSphere | null = null;
  impactOccured = false;
  hasImpactTarget = false;

  onPredictionStart(cue: PhysicsSphere): void {
    this.b1 = cue;
    this.b2 = null;
    this.impactOccured = false;
    this.hasImpactTarget = false;
    this.p0.copy(cue.position);
    this.cue.copy(this.p0);
  }

  /** returns the distance travelled this internal step */
  onStepped(): number {
    const dist = this.cue.distanceTo(this.b1!.position);
    this.cue.copy(this.b1!.position);
    return dist;
  }

  onImpact(target: PhysicsSphere | null): void {
    this.impactOccured = true;
    this.p1.copy(this.b1!.position);
    this.b1!.collisionMask = 12;
    if (target) {
      this.hasImpactTarget = true;
      this.b2 = target;
      this.p2.copy(target.position);
      target.collisionMask = 12;
      this.targetNumber = target.number;
    }
  }

  onPredictionEnd(): void {
    this.cueVSq = this.b1!.vSq;
    this.b1!.collisionMask = 0;
    this.b1 = null;
    if (this.b2) {
      this.target.copy(this.b2.position);
      this.targetVSq = this.b2.vSq;
      this.b2.collisionMask = 0;
      this.b2 = null;
    }
  }
}

const noop = () => {};

/**
 * World with guideline prediction support: caches serial state, swaps in a
 * ground-only simplified table and stops at the first ball impact.
 */
export class WorldClient extends World {
  predictionCtx = new PredictionCtx();
  predictorSolver = PredictorSolver.sharedInstance;
  serialData: SerialData = World.makeSerialData();
  predictorCallback: (c: SphereSphereContact | SpherePolyContact) => boolean;
  simplifiedMeshBody: MeshBody | null = null;
  originMeshBody: MeshBody | null = null;

  constructor() {
    super();
    this.predictorCallback = WorldClient.makePredictorCallback(this);
  }

  private static makePredictorCallback(client: WorldClient) {
    return function (contact: SphereSphereContact | SpherePolyContact): boolean {
      const ctx = client.predictionCtx;
      if (ctx.impactOccured || (contact.bj as { ground?: boolean }).ground) return false;
      let moving: PhysicsSphere;
      let other: PhysicsSphere | (SpherePolyContact["bj"] & { ground?: boolean });
      if (contact.idi === ctx.b1!.uid) {
        moving = contact.bi as PhysicsSphere;
        other = contact.bj as never;
      } else {
        moving = contact.bj as PhysicsSphere;
        other = contact.bi as never;
      }
      client.meshBody = client.simplifiedMeshBody;
      ctx.onImpact(contact.isSS ? (other as PhysicsSphere) : null);
      const balls = client.balls;
      for (let i = 0, n = balls.length; i !== n; ++i) {
        const b = balls[i];
        if (b !== moving && b !== other) client.inactivateBall(b);
      }
      return true;
    };
  }

  override setMeshBody(meshBody: MeshBody): void {
    super.setMeshBody(meshBody);
    this.originMeshBody = meshBody;
    this.simplifiedMeshBody = meshBody.slice("ground");
  }

  override emptyMeshBody(): void {
    this.simplifiedMeshBody = null;
    this.originMeshBody = null;
    super.emptyMeshBody();
  }

  save(): void {
    this.serialize(this.serialData);
  }

  restore(data?: SerialData): void {
    if (!this.environmentReady) this.rebuildEnvironment();
    if (data !== undefined) World.copySerialDataAToB(data, this.serialData);
    this.deserialize(this.serialData);
  }

  override step(dt: number): number {
    const stepped = super.step(dt);
    const balls = this.balls;
    let alpha = this.accumulator;
    if (alpha > this.stepSizeValue) alpha = 0;
    for (let i = 0, n = balls.length; i !== n; ++i) balls[i].syncStates(alpha);
    return stepped;
  }

  /** runs the guideline prediction; `maxDistance` limits the traced path length */
  predict(cue: PhysicsSphere, strokeVars: ArrayLike<number>, maxDistance: number): PredictionCtx {
    const savedPresolve = this.touchPresolveHandler;
    const savedOutOfBounds = this.outOfBoundsHandler;
    const ctx = this.predictionCtx;
    let distance = 0;
    let iterations = 0;

    this.solver = this.predictorSolver;
    this.touchPresolveHandler = noop as never;
    this.outOfBoundsHandler = noop as never;
    this.useStrictMode = false;
    this.predictorSolver.reset(this.predictorCallback as never);
    ctx.onPredictionStart(cue);
    this.shoot(cue, strokeVars);
    ctx.impactV1.copy(cue.v);
    while (distance < maxDistance && ++iterations < 70) {
      this.predictorSolver.interrupt = false;
      this.internalStep();
      distance += ctx.onStepped();
      if (!ctx.impactOccured) ctx.impactV1.copy(cue.v);
      if (cue.getMotion() < 1) break;
    }
    this.meshBody = this.originMeshBody;
    this.touchPresolveHandler = savedPresolve;
    this.outOfBoundsHandler = savedOutOfBounds;
    this.predictorSolver.reset(null);
    this.solver = Solver.sharedInstance;
    this.useStrictMode = true;
    ctx.onPredictionEnd();
    this.restore();
    return ctx;
  }
}
