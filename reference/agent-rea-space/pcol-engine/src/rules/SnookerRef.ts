import { Vec3 } from "../math/Vec3.js";
import { CircleArea } from "./Areas.js";
import { Ref, type GContext, type RefBall, type RefResult, type RefSimulator, type SceneGeo } from "./Ref.js";
import { FoulCode } from "./enums.js";
import { SECTIONS } from "./SectionUtils.js";
import { SCENES } from "../game/config.js";

const RED = 2;
const YELLOW = 4;
const BLACK = 128;
const COLOR_ALL = 252;

/**
 * Standard snooker referee (bundle 8225-8343): foul detection + scoring +
 * live respotting of colours and the cue ball.
 */
export class SnookerRef extends Ref {
  private _dArea = new CircleArea();
  private _tmpArray: RefBall[] = [];
  private _tmpOccupiedSpots: number[] = [];
  private _tmpSections: number[] = [];
  private _tmpA = new Vec3();
  private _tmpB = new Vec3();
  private _respotColorBallsSortHandler = (a: RefBall, b: RefBall) => a.number - b.number;

  override get validRegionGeoCenter(): Vec3 {
    return this._dArea.geoCenter;
  }

  override syncAreaWithSimulator(sim: SceneGeo): void {
    if (this._sceneId !== sim.sceneId) {
      this._sceneId = sim.sceneId;
      const dArea = SCENES[this._sceneId].dArea;
      const ground = sim.ground;
      this._playArea.resetWithAtomPolygon(ground);
      this._dArea.resetWithCenterTopNormal(
        dArea.cx,
        ground.centerPosition.y,
        dArea.cz,
        dArea.sx,
        ground.centerPosition.y,
        dArea.sz,
        ground.normal,
      );
    }
  }

  override intersectionRayValidRegionPlane(from: Vec3, dir: Vec3, out: Vec3): boolean {
    return this._dArea.intersectionWithRay(from, dir, out, 10);
  }

  override projectionInSideValidRegion(x: number, y: number, z: number): boolean {
    return this._dArea.projectionInside(x, y, z);
  }

  override resetGContext(ctx: GContext): void {
    ctx.inHand = 2;
    ctx.ballOn = RED;
  }

  override checkResult(ctx: GContext, sim: RefSimulator, result: RefResult): void {
    const simResult = sim.result;
    result.score = 0;
    result.foulCode = 0;
    let gained = 0;
    const firstKissNumber = sim.getBallAtIndex(simResult.firstKissIndex).number;

    if (ctx.ballOn === this.sysReservedBallOn) {
      this._liveRespot(simResult.pottedIndices, simResult.outOfBoundsIndices, sim);
      ctx.inHand = 1;
      return;
    }

    let firstHitPenalty = 0;
    let legalTarget = 0;
    if (ctx.ballOn === COLOR_ALL) {
      if (firstKissNumber <= 1) {
        result.foulCode |= firstKissNumber === 0 ? FoulCode.MISS_TARGET : FoulCode.ILLEGAL_FIRST_HIT;
        firstHitPenalty = -7;
      } else {
        legalTarget = firstKissNumber;
      }
    } else if (Math.pow(2, firstKissNumber) !== ctx.ballOn) {
      result.foulCode |= firstKissNumber === 0 ? FoulCode.MISS_TARGET : FoulCode.ILLEGAL_FIRST_HIT;
      firstHitPenalty = Math.min(-firstKissNumber, -Math.log2(ctx.ballOn), -4);
    } else {
      legalTarget = firstKissNumber;
    }

    const oobs = simResult.outOfBoundsIndices;
    let oobPenalty = 0;
    for (let i = 0, n = oobs.length; i !== n; ++i) {
      const number = sim.getBallAtIndex(oobs[i]).number;
      oobPenalty = Math.min(oobPenalty, -number, -legalTarget, -4);
      result.foulCode |= FoulCode.OFF_TABLE;
    }

    const potted = simResult.pottedIndices;
    let potPenalty = 0;
    for (let i = 0, n = potted.length; i !== n; ++i) {
      const number = sim.getBallAtIndex(potted[i]).number;
      if (number !== 0 && number === legalTarget) {
        gained += number;
      } else {
        potPenalty = Math.min(potPenalty, -number, -legalTarget, -4);
        result.foulCode |= number === 0 ? FoulCode.POTTING_CUE_BALL : FoulCode.ILLEGAL_POTTING;
      }
    }

    const worst = Math.min(firstHitPenalty, oobPenalty, potPenalty);
    result.score = worst === 0 ? gained : worst;
    ctx.inHand = 0;

    if (ctx.ballOn === BLACK && result.score !== 0) {
      ctx.ballOn = 0;
    } else {
      if (result.score <= 0 || ctx.ballOn === RED || ctx.ballOn === COLOR_ALL) {
        if (!sim.getBallAtIndex(0).active) ctx.inHand = 2;
        this._liveRespot(simResult.pottedIndices, simResult.outOfBoundsIndices, sim);
      }
      if (result.score > 0) {
        if (ctx.ballOn === RED) ctx.ballOn = COLOR_ALL;
        else if (ctx.ballOn === COLOR_ALL) ctx.ballOn = this._nActiveReds(sim) === 0 ? YELLOW : RED;
        else ctx.ballOn = ctx.ballOn << 1;
      } else if (ctx.ballOn === RED || ctx.ballOn === COLOR_ALL) {
        ctx.ballOn = this._nActiveReds(sim) === 0 ? YELLOW : RED;
      }
    }
  }

  private _liveRespot(potted: number[], oobs: number[], sim: RefSimulator): void {
    const colors = this._tmpArray;
    let cueInvolved = false;
    for (let i = 0, n = potted.length; i !== n; ++i) {
      const ball = sim.getBallAtIndex(potted[i]);
      if (ball.number > 1) colors.push(ball);
      else if (ball.number === 0) cueInvolved = true;
    }
    for (let i = 0, n = oobs.length; i !== n; ++i) {
      const ball = sim.getBallAtIndex(oobs[i]);
      if (ball.number > 1) colors.push(ball);
      else if (ball.number === 0) cueInvolved = true;
    }
    if (colors.length !== 0) {
      this._liveRespotColorBalls(colors, sim);
      colors.length = 0;
    }
    if (cueInvolved) this._liveRespotCueBall(sim);
  }

  private _nActiveReds(sim: RefSimulator): number {
    const balls = sim.getBalls();
    let n = 0;
    for (let i = 0, len = balls.length; i !== len; ++i) {
      if (balls[i].number === 1 && balls[i].active) n++;
    }
    return n;
  }

  private _liveRespotColorBalls(pending: RefBall[], sim: RefSimulator): void {
    const margin = 1.05 * sim.ballRadius;
    const occupiedSpots = this._tmpOccupiedSpots;
    occupiedSpots.length = 0;
    for (let i = pending.length - 1; i >= 0; --i) {
      const ball = pending[i];
      if (!sim.touchBalls(ball.index, ball.spot, margin)) {
        pending.splice(i, 1);
        sim.respotIndexDefault(ball.index);
      }
      occupiedSpots[ball.number] = 1;
    }
    if (pending.length === 0) return;
    pending.sort(this._respotColorBallsSortHandler);

    const balls = sim.getBalls();
    for (let i = balls.length - 1; i >= 0; --i) {
      const onTable = balls[i];
      if (onTable.number < 2) break;
      const pendingBall = pending[pending.length - 1];
      if (!occupiedSpots[onTable.number] && !sim.touchBalls(pendingBall.index, onTable.spot, margin)) {
        sim.resetBallPosition(pending.pop()!, onTable.spot);
        if (pending.length === 0) return;
      }
    }

    const ground = sim.ground;
    const a = this._tmpA;
    const b = this._tmpB;
    const sections = this._tmpSections;
    const unitZ = Vec3.UNIT_Z;
    for (let i = pending.length - 1; i >= 0; --i) {
      const ball = pending[i];
      const spot = ball.spot;
      a.set(ground.centerPosition.x - ground.size.x / 2 + margin, spot.y, spot.z);
      b.set(ground.centerPosition.x + ground.size.x / 2 - margin, spot.y, spot.z);
      let slides = 10;
      for (; slides > 0 && !SECTIONS.sectionsBallsAB(balls, ball, margin, a, b, sections, unitZ); ) {
        a.addScaled(unitZ, sections[0]);
        b.addScaled(unitZ, sections[0]);
        slides--;
      }
      if (slides > 0) {
        const t = SECTIONS.findClosestTInSections(spot.x - a.x, sections);
        sim.resetBallXYZ(ball, a.x + t, a.y, a.z);
      } else {
        sim.resetBallPosition(ball, ball.spot);
      }
    }
  }

  private _liveRespotCueBall(sim: RefSimulator): void {
    const margin = 1.05 * sim.ballRadius;
    const cue = sim.getBallAtIndex(0);
    if (!sim.touchBalls(0, cue.spot, margin)) {
      sim.respotIndexDefault(0);
      return;
    }
    const balls = sim.getBalls();
    const d = this._dArea;
    const a = this._tmpA.copy(d.diameterA);
    const b = this._tmpB.copy(d.diameterB);
    const sections = this._tmpSections;
    let traveled = 0;
    const radius = d.radius;
    a.y = cue.spot.y;
    b.y = cue.spot.y;
    for (; !SECTIONS.sectionsBallsAB(balls, cue, margin, a, b, sections, d.arcDir); ) {
      traveled += sections[0];
      if (traveled > radius) {
        sim.respotIndexDefault(0);
        return;
      }
      const chordInset = radius - Math.sqrt(radius * radius - traveled * traveled);
      a.addScaled(d.arcDir, sections[0]).addScaled(d.diameterDir, chordInset);
      b.addScaled(d.arcDir, sections[0]).addScaled(d.diameterDir, -chordInset);
    }
    const t = SECTIONS.findCenterOfLongestInSections(sections);
    sim.resetBallPosition(cue, a.addScaled(d.diameterDir, t));
  }
}
