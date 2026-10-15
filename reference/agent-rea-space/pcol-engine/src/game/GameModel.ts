import { Vec3 } from "../math/Vec3.js";
import { GState } from "../rules/enums.js";
import { Emitter } from "./Emitter.js";
import { Player, UserInfo } from "./Player.js";
import { getRefInstance } from "../rules/RefRegistry.js";
import type { GContext, Ref, RefResult } from "../rules/Ref.js";
import type { Simulator } from "./Simulator.js";

export function makeGContext(): GContext {
  return { nRounds: 0, inHand: 0, playerIndex: -1, ballOn: 0 };
}

export function makeRefResult(): RefResult {
  return { score: 0, foulCode: 0 };
}

export interface LaunchOptions {
  refId: string;
  players: { info: UserInfo; type: number }[];
}

/**
 * Headless game-flow state machine (bundle 2557-2650): drives the
 * PENDING -> READY -> SIMULATING -> JUDGING cycle, owns the GContext and
 * the referee, applies round results to player scores and rotates turns.
 */
export class GameModel extends Emitter {
  private _players: Player[] = [];
  private _gContext = makeGContext();
  private _refResult = makeRefResult();
  private _gState: number = GState.NO_GAME;
  private _locRef: Ref | null = null;
  private _resetCounter = 0;

  get gState(): number {
    return this._gState;
  }

  get players(): Player[] {
    return this._players;
  }

  get nPlayers(): number {
    return this._players.length;
  }

  release(): void {
    this.removeAllListeners();
    this._changeState(GState.NO_GAME);
    this._locRef = null;
    for (let i = 0, n = this._players.length; i !== n; ++i) this._players[i].dispose();
    this._players.length = 0;
  }

  launch(opts: LaunchOptions): void {
    if (this._gState !== GState.NO_GAME) this.release();
    this._changeState(GState.PENDING);
    for (let i = 0, n = opts.players.length; i !== n; ++i) {
      const p = opts.players[i];
      this._players.push(new Player(p.info, p.type));
    }
    this._locRef = getRefInstance(opts.refId);
  }

  reqReset(sim: Simulator): void {
    if (this._gState & (GState.ERROR | GState.NO_GAME)) return;
    const needAreaSync = this._gState === GState.PENDING;
    this._changeState(GState.JUDGING);
    this._onResetResponse(sim, needAreaSync, this._resetCounter++ % this._players.length, 0);
  }

  private _onResetResponse(sim: Simulator, syncArea: boolean, playerIndex: number, nRounds: number): void {
    for (let i = 0, n = this._players.length; i !== n; ++i) this._players[i].clearScores();
    if (syncArea) this._locRef!.syncAreaWithSimulator(sim);
    this._gContext.playerIndex = playerIndex;
    this._gContext.nRounds = nRounds;
    this._locRef!.resetGContext(this._gContext);
    this._response(sim.reset(true, true), "restart");
  }

  reqEditorReset(sim: Simulator, playerIndex?: number, ballOn?: number): void {
    if (this._gState & (GState.SIMULATING | GState.READY)) {
      this._changeState(GState.JUDGING);
      this._gContext.playerIndex = playerIndex !== undefined ? playerIndex : 0;
      this._gContext.nRounds = 0;
      this._gContext.inHand = 1;
      this._gContext.ballOn = ballOn !== undefined ? ballOn : this._locRef!.sysReservedBallOn;
      this._response(sim.reset(false, true));
    }
  }

  reqRespotCueball(pos: Vec3, sim: Simulator): void {
    if (this._gState === GState.READY) {
      this._changeState(GState.JUDGING);
      if (
        this._locRef!.projectionInSideValidRegion(pos.x, pos.y, pos.z) &&
        ((pos.y = sim.spotY), !sim.touchBalls(0, pos))
      ) {
        this._onRespotCueballResponse(sim, pos.x, pos.y, pos.z);
      } else {
        this._response(sim);
      }
    }
  }

  private _onRespotCueballResponse(sim: Simulator, x: number, y: number, z: number): void {
    sim.respotIndexXYZ(0, x, y, z);
    if (this._gContext.inHand > 1) this._gContext.inHand = 1;
    this._response(sim);
  }

  reqRoundResult(sim: Simulator): void {
    if (this._gState === GState.SIMULATING) {
      this._changeState(GState.JUDGING);
      this._locRoundResultResponse(sim);
    }
  }

  private _locRoundResultResponse(sim: Simulator): void {
    const result = this._refResult;
    this._locRef!.checkResult(this._gContext, sim, result);
    const i = this._gContext.playerIndex;
    this._gContext.nRounds++;
    if (result.score > 0) {
      this._players[i].pts += result.score;
      this._players[i].scoreCount++;
      this._players[i].brk += result.score;
    } else {
      this._players[i].penalty += result.score;
      this._players[i].brk = 0;
      this._gContext.playerIndex = (i + 1) % this._players.length;
    }
    this._response(sim, result);
  }

  reportPlayerStroke(playerIndex: number): boolean {
    return (
      this._gState === GState.READY &&
      playerIndex === this._gContext.playerIndex &&
      (this._players[playerIndex].shootingCount++, this._changeState(GState.SIMULATING), true)
    );
  }

  isValidInHandPositionUnderRay(from: Vec3, dir: Vec3, sim: Simulator, out: Vec3): boolean {
    return (
      !!this._locRef &&
      !!this._locRef.intersectionRayValidRegionPlane(from, dir, out) &&
      !!this._locRef.projectionInSideValidRegion(out.x, out.y, out.z) &&
      ((out.y = sim.spotY), !sim.touchBalls(0, out))
    );
  }

  getLocValidRegionGeoCenter(): Vec3 | null {
    return this._locRef ? this._locRef.validRegionGeoCenter : null;
  }

  pointProjectionOnTable(x: number, y: number, z: number): boolean {
    return this._locRef!.projectionOnTable(x, y, z);
  }

  getContext(key: keyof GContext): number {
    return this._gContext[key];
  }

  getPlayer(i: number): Player {
    return this._players[i];
  }

  private _response(sim: Simulator, result?: unknown): void {
    let i = 0;
    for (; sim.nAwakened !== 0; ) {
      if (++i > 200) throw new Error("too much ff(>200), must be some error!");
      sim.step(0.1);
    }
    sim.save();
    this._changeState(GState.READY);
    result === undefined ? this.emit("response") : this.emit("response", result);
  }

  private _changeState(state: number): void {
    if (this._gState !== state) {
      this._gState = state;
      this.emit("gstate_change", state);
    }
  }
}
