import { Vec3 } from "../math/Vec3.js";
import { PolygonArea } from "./Areas.js";

/** Game context mutated by the rules across strokes (bundle makeGContext). */
export interface GContext {
  nRounds: number;
  /** 0 = none, 1 = cue ball in hand (free placement), 2 = place in the D */
  inHand: number;
  playerIndex: number;
  /** ball-on bitmask; 0 = frame over; 65535 = sys-reserved free table */
  ballOn: number;
}

export interface RefResult {
  score: number;
  foulCode: number;
}

/** Minimal simulator surface the rules layer consumes (satisfied by Simulator). */
export interface RefSimulator {
  readonly ballRadius: number;
  readonly ground: {
    centerPosition: Vec3;
    normal: Vec3;
    readonly size: Vec3;
    edges: { va: Vec3 }[];
    edgeXNormals: Vec3[];
  };
  result: {
    nKissed: number;
    firstKissIndex: number;
    pottedIndices: number[];
    outOfBoundsIndices: number[];
  };
  getBalls(): RefBall[];
  getBallAtIndex(index: number): RefBall;
  touchBalls(index: number, pos: Vec3, margin?: number): boolean;
  respotIndexDefault(index: number): void;
  resetBallPosition(ball: RefBall, pos: Vec3 | null): void;
  resetBallXYZ(ball: RefBall, x: number, y: number, z: number): void;
}

export interface RefBall {
  index: number;
  number: number;
  active: boolean;
  position: Vec3;
  spot: Vec3;
  radius: number;
}

/** Scene geometry descriptor consumed by syncAreaWithSimulator (module 29). */
export interface SceneGeo {
  sceneId: string;
  ground: RefSimulator["ground"];
}

/**
 * Rules base (bundle 8192-8224): owns the full-table play area and defines
 * the referee contract. `sysReservedBallOn` selects free-table respot mode.
 */
export abstract class Ref {
  protected _sceneId = "";
  protected _playArea = new PolygonArea();

  abstract get validRegionGeoCenter(): Vec3;

  get sysReservedBallOn(): number {
    return 65535;
  }

  abstract syncAreaWithSimulator(sim: SceneGeo): void;

  abstract intersectionRayValidRegionPlane(from: Vec3, dir: Vec3, out: Vec3): boolean;

  abstract projectionInSideValidRegion(x: number, y: number, z: number): boolean;

  projectionOnTable(x: number, y: number, z: number): boolean {
    return this._playArea.projectionInside(x, y, z);
  }

  abstract resetGContext(ctx: GContext): void;

  abstract checkResult(ctx: GContext, sim: RefSimulator, result: RefResult): void;
}
