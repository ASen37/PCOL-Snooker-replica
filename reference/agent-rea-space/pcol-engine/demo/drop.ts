import { World } from "../src/physics/World.js";
import { MeshBody } from "../src/physics/MeshBody.js";
import { Ball } from "../src/game/Ball.js";
import { TIGER_CLUB_SNO_TABLE } from "../src/table/tableData.js";

const meshBody = new MeshBody(TIGER_CLUB_SNO_TABLE, "mb");
const world = new World();
world.setMeshBody(meshBody);

const spotY = meshBody.ground.centerPosition.y + 0.02625;
const ball = new Ball(1, 0.02625, 1.5, 0, spotY, 0.5, 0);
world.addBall(ball);
world.reset();
ball.reset(0, spotY, 0.5);

console.log(`spotY=${spotY}, lowest=${meshBody.lowestPosition.y}`);
for (let i = 0; i < 400; i++) {
  world.step(1 / 60);
  if (i % 10 === 0 || i < 5) {
    console.log(
      `t=${(i / 60).toFixed(2)} y=${ball.position.y.toFixed(5)} vy=${ball.v.y.toFixed(4)} |v|=${ball.v.length().toFixed(4)} asleep=${ball.asleep} active=${ball.active} pene=${ball.penetration} islands=${world.cActings.nIslands} awakened=${world.nAwakened}`,
    );
  }
  if (ball.asleep) {
    console.log(`slept at t=${(i / 60).toFixed(3)} y=${ball.position.y.toFixed(6)}`);
    break;
  }
}
