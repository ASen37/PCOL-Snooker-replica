/**
 * 世界装配：把「资产 + 球位数据 + 活参数」装成一个可跑的 `World`。
 *
 * ⚠️ `sim-core` 必须**同构**（Node 与浏览器都能跑），所以这里**不读文件**——
 *    调用方负责把碰撞网格 JSON 解析好传进来：
 * - 服务端：`JSON.parse(readFileSync(...))`
 * - 浏览器/测试：`import mesh from '...json'` 或 `fetch`
 */
import { PLAY_AREA } from '../data/playArea.js';
import { BALL_SET, parseBallSet } from '../data/ballSet.js';
import { getParams } from '../params.js';
import { BallBody } from './body/BallBody.js';
import { loadCollisionMesh, type CollisionMeshJson } from './meshLoader.js';
import { World } from './World.js';

export interface WorldSetupOptions {
  /** 已解析的碰撞网格（`assets/config/tiger-club-sno-rgb.json`） */
  mesh: CollisionMeshJson;
  /** 球位数据，默认用 `BALL_SET` */
  ballSet?: readonly number[];
  /** 台面高度（球心 = 台面 + 球半径），默认 `PLAY_AREA.position.y` */
  tableY?: number;
}

/**
 * 按标准开局摆好 22 个球并建立物理环境。
 *
 * 球号约定：0=母球, 1=红 ×15, 2=黄, 3=绿, 4=咖啡, 5=蓝, 6=粉, 7=黑
 */
export function createWorld(options: WorldSetupOptions): World {
  const world = new World();
  world.setMeshBody(loadCollisionMesh(options.mesh));

  const radius = getParams().ball.radius;
  const tableY = options.tableY ?? PLAY_AREA.position.y;
  const placements = parseBallSet(options.ballSet ?? BALL_SET);

  for (const pl of placements) {
    const ball = new BallBody(0, pl.number, radius);
    // 球心高度 = 台面 + 半径（这样台面接触的穿透深度恰好为 0）
    ball.position.set(pl.x, tableY + radius, pl.z);
    world.addBall(ball);
  }

  world.reset();
  return world;
}

/**
 * 只放一个母球的极简世界（单元测试与调参沙盒用）。
 *
 * @param mesh 碰撞网格
 * @param x/z 母球位置（y 自动取台面 + 半径）
 */
export function createCueOnlyWorld(mesh: CollisionMeshJson, x = 0, z = 0): World {
  const world = new World();
  world.setMeshBody(loadCollisionMesh(mesh));

  const radius = getParams().ball.radius;
  const ball = new BallBody(0, 0, radius);
  ball.position.set(x, PLAY_AREA.position.y + radius, z);
  world.addBall(ball);

  world.reset();
  return world;
}
