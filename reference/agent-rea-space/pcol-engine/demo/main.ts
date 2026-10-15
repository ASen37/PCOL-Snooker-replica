import { Vec3 } from "../src/math/Vec3.js";
import { WorldClient } from "../src/physics/WorldClient.js";
import { MeshBody } from "../src/physics/MeshBody.js";
import { Simulator, type MeshBodyCache, type MeshBodyCacheEntry } from "../src/game/Simulator.js";
import { DEFAULT_GAME_CONFIG } from "../src/game/config.js";
import { TIGER_CLUB_SNO_TABLE } from "../src/table/tableData.js";
import { GameModel } from "../src/game/GameModel.js";
import { StickController } from "../src/game/StickController.js";
import { BallEvents, SState } from "../src/rules/enums.js";
import type { RefResult } from "../src/rules/Ref.js";

const GStateName: Record<number, string> = {
  0: "ERROR",
  1: "NO_GAME",
  2: "PENDING",
  4: "READY",
  8: "SIMULATING",
  16: "JUDGING",
};

const meshBody = new MeshBody(TIGER_CLUB_SNO_TABLE, "tiger-club-sno-rgb");
console.log(
  `table: ${meshBody.nPolygons} polys, ground y=${meshBody.ground.centerPosition.y}, lowest y=${meshBody.lowestPosition.y.toFixed(4)}`,
);

const cache: MeshBodyCache = {
  getCache(rgb: string): MeshBodyCacheEntry | null {
    if (rgb !== "tiger-club-sno-rgb.json") return null;
    return { meshBody, isError: false, message: "" };
  },
};

const world = new WorldClient();
const sim = new Simulator("sim0", world, cache);

const events: string[] = [];
sim.on(BallEvents.FIRST_KISS, (i) => events.push(`fk ball#${i}`));
sim.on(BallEvents.POTTED, (i) => events.push(`ptd ball#${i} (number ${sim.getBallAtIndex(i as number).number})`));
sim.on(BallEvents.PREPOT, (i) => events.push(`ppt ball#${i}`));
sim.on(BallEvents.OUT_OF_BOUNDS, (i) => events.push(`oob ball#${i}`));

const game = new GameModel();
game.on("gstate_change", (s) => console.log(`gstate -> ${GStateName[s as number] ?? s}`));

game.launch({
  refId: DEFAULT_GAME_CONFIG.refId,
  players: [
    { info: { userId: 1, displayName: "P1", stickName: "default" }, type: 0 },
    { info: { userId: 2, displayName: "P2", stickName: "default" }, type: 1 },
  ],
});

sim.sync({
  sceneId: DEFAULT_GAME_CONFIG.sceneId,
  ballSet: DEFAULT_GAME_CONFIG.ballSet,
  ballRadius: DEFAULT_GAME_CONFIG.ballRadius,
  ballMass: DEFAULT_GAME_CONFIG.ballMass,
});
console.log(
  `state: ${sim.state === SState.SYNCHRONIZED ? "SYNCHRONIZED" : sim.state}, balls: ${sim.getBalls().length}, spotY: ${sim.spotY}`,
);

game.reqReset(sim);
console.log(
  `after reset: gstate=${GStateName[game.gState]}, ballOn=${game.getContext("ballOn")} (reds), inHand=${game.getContext("inHand")} (place in D), player=${game.getContext("playerIndex")}`,
);

const cue = sim.getBallAtIndex(0);
const stick = new StickController();
stick.bind(sim.ballRadius, { tipRadius: 0.005, buttRadius: 0.015, len: 1.45 });
stick.resetAimPoint(cue.position);
const packCenter = new Vec3(0.915125, sim.spotY, 0);
stick.setAim(Math.atan2(-(packCenter.z - cue.position.z), packCenter.x - cue.position.x), 0);
const kd = stick.getKissDir();
console.log(`aim: angleH=${stick.angleH.toFixed(4)}, dir=(${kd.x.toFixed(3)}, ${kd.y.toFixed(3)}, ${kd.z.toFixed(3)})`);

const power = 0.45;
const strokeVars = stick.getStrokeVars(power);
console.log(`striking: power=${power}, strokeSpd=${strokeVars[6].toFixed(2)}`);

// 1.6 is the in-game guideline length (stops short of the pack from the D);
// 3.0 exercises the impact path against the reds
const pred = sim.predict(strokeVars, 3.0);
console.log(
  `predict: impact=${pred.impactOccured}, target=#${pred.targetNumber}, cue path ${pred.p0.x.toFixed(2)},${pred.p0.z.toFixed(2)} -> ${pred.cue.x.toFixed(2)},${pred.cue.z.toFixed(2)}`,
);

if (!game.reportPlayerStroke(0)) throw new Error("reportPlayerStroke rejected");
sim.stroke(strokeVars);

const dt = 1 / 60;
let elapsed = 0;
let ticks = 0;
while (sim.nAwakened !== 0 && elapsed < 45) {
  sim.step(dt);
  elapsed += dt;
  ticks++;
}
console.log(`settled after ${ticks} ticks (${elapsed.toFixed(2)}s sim), awakened=${sim.nAwakened}`);
console.log("events:", events.length ? events : "(none)");

let roundResult: RefResult | null = null;
game.on("response", (r) => {
  roundResult = r as RefResult;
});
game.reqRoundResult(sim);
const rr = roundResult as RefResult | null;
if (rr) {
  console.log(`judge: score=${rr.score}, foulCode=${rr.foulCode}`);
  const p = game.getPlayer(0);
  console.log(
    `P1: pts=${p.pts} penalty=${p.penalty} brk=${p.brk} (max ${p.maxbrk}) accuracy=${p.accuracy.toFixed(2)}; next player=${game.getContext("playerIndex")}, ballOn=${game.getContext("ballOn")}, inHand=${game.getContext("inHand")}, rounds=${game.getContext("nRounds")}`,
  );
}

for (const b of sim.getBalls()) {
  const s = b.active
    ? `pos(${b.position.x.toFixed(3)}, ${b.position.y.toFixed(3)}, ${b.position.z.toFixed(3)}) |v|=${b.v.length().toFixed(3)}`
    : "inactive";
  console.log(`ball[${b.index}] #${b.number}: ${s}`);
}
