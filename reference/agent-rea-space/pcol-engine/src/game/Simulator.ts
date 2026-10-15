import { Vec3, EPSILON } from "../math/Vec3.js";
import { WorldClient } from "../physics/WorldClient.js";
import { MeshBody } from "../physics/MeshBody.js";
import { PhysicsSphere } from "../physics/PhysicsSphere.js";
import { SpherePolyContact, SphereSphereContact } from "../physics/Contact.js";
import { Ball } from "./Ball.js";
import { Emitter } from "./Emitter.js";
import { BallEvents, RefEvents, SState } from "../rules/enums.js";
import { SCENES, type GameConfig } from "./config.js";

export interface SimulatorResult {
  nKissed: number;
  firstKissIndex: number;
  pottedIndices: number[];
  outOfBoundsIndices: number[];
}

export function makeSimulatorResult(): SimulatorResult {
  return { nKissed: 0, firstKissIndex: 0, pottedIndices: [], outOfBoundsIndices: [] };
}

export interface SyncOpts {
  sceneId?: string;
  ballSet?: number[];
  ballRadius?: number;
  ballMass?: number;
}

export interface MeshBodyCacheEntry {
  meshBody: MeshBody | null;
  isError: boolean;
  message: string;
}

/** Provides MeshBody per scene rgb key; null while loading. */
export interface MeshBodyCache {
  getCache(rgb: string): MeshBodyCacheEntry | null;
}

type TouchContact = SphereSphereContact | SpherePolyContact;

/**
 * Game-facing simulator (bundle 7949-8110): owns the World, syncs scene +
 * ball layout, forwards first-kiss / potted / prepot / out-of-bounds events,
 * strokes the cue ball and tracks the per-stroke result the referee reads.
 */
export class Simulator extends Emitter {
  private _id: string;
  private _world: WorldClient;
  private _sceneId = "";
  private _mbCache: MeshBodyCache;
  private _spotY = NaN;
  private _syncList = {
    ballSet: [] as number[],
    ballRadius: 0,
    ballMass: 0,
    sceneId: "",
  };
  private _nPhxAwakened = 0;
  private _state = NaN;
  private _result = makeSimulatorResult();
  private _checkSyncTimerId: ReturnType<typeof setTimeout> | -1 = -1;

  constructor(id: string, world: WorldClient, mbCache: MeshBodyCache) {
    super();
    this._id = id;
    this._world = world;
    this._mbCache = mbCache;
    this._setState(SState.NO_SCENE);

    this._world.onTouchPresolve((c: TouchContact) => {
      const result = this._result;
      if (c.isSS) {
        const ss = c as SphereSphereContact;
        let other: Ball | null = null;
        if ((ss.bi as Ball).number === 0) {
          result.nKissed++;
          other = ss.bj as Ball;
        } else if ((ss.bj as Ball).number === 0) {
          result.nKissed++;
          other = ss.bi as Ball;
        }
        if (result.nKissed === 1 && other !== null) {
          result.firstKissIndex = other.index;
          this.emit(BallEvents.FIRST_KISS, other.index);
        }
      } else if ((c as SpherePolyContact).bj.end) {
        const ball = (c as SpherePolyContact).bi as Ball;
        this._world.inactivateBall(ball);
        result.pottedIndices.push(ball.index);
        this.emit(BallEvents.POTTED, ball.index);
      } else if ((c as SpherePolyContact).bj.tunnel) {
        this.emit(BallEvents.PREPOT, ((c as SpherePolyContact).bi as Ball).index);
      }
    });
    this._world.onOutOfBounds((ball: PhysicsSphere) => {
      this._result.outOfBoundsIndices.push((ball as Ball).index);
      this.emit(BallEvents.OUT_OF_BOUNDS, (ball as Ball).index);
    });
  }

  get sceneId(): string {
    return this._sceneId;
  }
  get id(): string {
    return this._id;
  }
  get state(): number {
    return this._state;
  }
  get nAwakened(): number {
    return this._nPhxAwakened;
  }
  get ground() {
    return this._world.meshBody!.ground;
  }
  get sidePolyGroups() {
    return this._world.meshBody!.getGroupByName("side");
  }
  get ballRadius(): number {
    return this._syncList.ballRadius;
  }
  get spotY(): number {
    return this._spotY;
  }
  get evolution(): number {
    return this._world.evolution;
  }
  get stepSize(): number {
    return this._world.stepSize;
  }
  get result(): SimulatorResult {
    return this._result;
  }

  sync(opts: SyncOpts): void {
    this._setState(SState.LOADING);
    const list = this._syncList;
    if (opts.sceneId !== undefined) list.sceneId = opts.sceneId;
    if (opts.ballSet !== undefined) {
      for (let i = 0, n = opts.ballSet.length; i !== n; ++i) list.ballSet[i] = opts.ballSet[i];
      list.ballSet.length = opts.ballSet.length;
    }
    if (opts.ballRadius !== undefined) list.ballRadius = opts.ballRadius;
    if (opts.ballMass !== undefined) list.ballMass = opts.ballMass;
    if (this._checkSyncTimerId === -1) this._checkSyncList();
  }

  private _checkSyncList(): void {
    const list = this._syncList;
    if (list.sceneId !== this._sceneId) {
      const scene = SCENES[list.sceneId];
      if (!scene) {
        this._err(`env not found: "${list.sceneId}"`);
        return;
      }
      const rgb = scene.rgb;
      if (!rgb || rgb.length === 0) {
        this._err(`rgb not found in env: "${list.sceneId}"`);
        return;
      }
      const entry = this._mbCache.getCache(rgb);
      if (!entry) {
        this._checkSyncTimerId = setTimeout(() => {
          this._checkSyncTimerId = -1;
          this._checkSyncList();
        }, 100);
        return;
      }
      if (entry.isError) {
        this._err(entry.message);
        return;
      }
      this._world.emptyMeshBody();
      this._world.setMeshBody(entry.meshBody!);
      this._sceneId = list.sceneId;
    }

    const ballSet = list.ballSet;
    const balls = this._world.balls;
    if (
      balls.length === 0 ||
      balls.length !== ballSet.length / 3 ||
      balls[0].radius !== list.ballRadius ||
      balls[0].mass !== list.ballMass
    ) {
      this._world.emptyBalls();
      if (list.ballRadius <= 0 || list.ballMass <= 0) {
        this._err(`invalid simulator sync opts: mass, radius: ${list.ballMass}, ${list.ballRadius}`);
        return;
      }
      if (ballSet.length === 0 || ballSet.length % 3 !== 0) {
        this._err(`invalid simulator sync opts: ballSet.length: ${ballSet.length}`);
        return;
      }
      const ground = this._world.meshBody!.ground;
      this._spotY = ground.centerPosition.y + list.ballRadius;
      for (let i = 0, n = ballSet.length / 3; i !== n; ++i) {
        const ball = new Ball(
          ballSet[3 * i],
          list.ballRadius,
          list.ballMass,
          ballSet[3 * i + 1],
          this._spotY,
          ballSet[3 * i + 2],
          i,
        );
        this._world.addBall(ball);
      }
    }
    this._setState(SState.SYNCHRONIZED);
    this.emit(RefEvents.SYNCHRONIZED);
  }

  reset(resetPositions?: boolean, clearResult?: boolean): this {
    if (resetPositions) {
      const balls = this._world.balls;
      for (let i = 0, n = balls.length; i !== n; ++i) this.resetBallPosition(balls[i] as Ball, (balls[i] as Ball).spot);
    }
    if (clearResult) this.clearResult();
    this._world.reset();
    return this;
  }

  getBalls(): Ball[] {
    return this._world.balls as Ball[];
  }

  getBallAtIndex(index: number): Ball {
    return this._world.balls[index] as Ball;
  }

  getCueBallPosition(): Vec3 {
    return this._world.balls[0].position;
  }

  respotIndexDefault(index: number): void {
    const balls = this._world.balls;
    this.resetBallPosition(balls[index] as Ball, (balls[index] as Ball).spot);
  }

  respotIndexXYZ(index: number, x: number, y: number, z: number): void {
    this.resetBallXYZ(this._world.balls[index] as Ball, x, y, z);
  }

  resetBallPosition(ball: Ball, pos: Vec3 | null): void {
    if (pos) this.resetBallXYZ(ball, pos.x, pos.y, pos.z);
    else {
      this._world.inactivateBall(ball);
      this._nPhxAwakened++;
    }
  }

  step(dt: number): number {
    const evolved = this._world.step(dt);
    this._nPhxAwakened = this._world.nAwakened;
    return evolved;
  }

  save(): void {
    this._world.save();
  }

  predict(strokeVars: ArrayLike<number>, maxDistance: number) {
    return this._world.predict(this._world.balls[0], strokeVars, maxDistance);
  }

  getPredictionCtx() {
    return this._world.predictionCtx;
  }

  stroke(strokeVars: ArrayLike<number>): void {
    this.clearResult();
    this._world.shoot(this._world.balls[0], strokeVars);
    this._nPhxAwakened++;
  }

  clearResult(): void {
    const result = this._result;
    result.nKissed = 0;
    result.firstKissIndex = 0;
    result.pottedIndices.length = 0;
    result.outOfBoundsIndices.length = 0;
  }

  touchBalls(index: number, pos: Vec3, margin?: number): boolean {
    if (margin === undefined) margin = 1.02 * this.ballRadius;
    const sumR = margin + this.ballRadius;
    const sumRSq = sumR * sumR;
    const balls = this._world.balls;
    for (let i = 0, n = balls.length; i !== n; ++i) {
      const ball = balls[i];
      if (i !== index && ball.active && ball.position.distanceToSq(pos) < sumRSq - EPSILON) return true;
    }
    return false;
  }

  private _setState(state: number): void {
    if (this._state !== state) this._state = state;
  }

  private _err(message: string): void {
    this._setState(SState.ERROR);
    this.emit(RefEvents.ERROR, new Error(message));
  }

  resetBallXYZ(ball: Ball, x: number, y: number, z: number): void {
    ball.reset(x, y, z);
    ball.active = true;
    this._nPhxAwakened++;
  }
}
