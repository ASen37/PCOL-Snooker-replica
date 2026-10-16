import { Vec3 } from '../../math/Vec3.js';
import { getParams } from '../../params.js';
import { Body } from './Body.js';

/** 碰撞面的边（库边多边形的一条边） */
export interface Edge {
  /** 边的两个端点 */
  v0: Vec3;
  v1: Vec3;
  /** 边所在直线在水平面上的法线 */
  vab: Vec3;
}

/**
 * 多面体刚体：库边 / 台面 / 袋口 / 袋道。
 *
 * 来源：docs/06 §3.2、docs/03（碰撞网格 JSON 结构）
 *
 * 碰撞几何来自 `assets/config/tiger-club-sno-rgb.json`（12 KB），
 * 分三组：ground（台面 1 面）、side（库边 60 面）、tunnel（袋道 5 面）。
 * 这些是**平面多边形**，不是网格三角形——所以碰撞检测是「球心到平面距离」，
 * 而不是逐三角形求交（docs/09 §3.3）。
 */
export class PolyBody extends Body {
  /** 是否台面 */
  ground = false;
  /** 是否软库边 */
  sidesoft = false;
  /** 是否硬库边 */
  sidehard = false;
  /** 是否袋口 */
  pocket = false;
  /** 是否袋道 */
  tunnel = false;
  /** 是否袋道末端 */
  end = false;

  /** 面法线 */
  normal = new Vec3();
  /** 边列表 */
  edges: Edge[] = [];
  /** 各边的法线 */
  edgeXNormals: Vec3[] = [];

  /** 面中心 */
  centerPosition = new Vec3();

  /** 平面方程 ax + by + cz + d = 0 的系数 */
  a = 0;
  b = 0;
  c = 0;
  d = 0;

  /** 包围球中心（快速排斥用） */
  bCenter: Vec3 | null = null;
  /** 包围球半径 */
  bR = 0;
  /** 包围球半径平方 */
  bRSq = 0;

  /** 纹理坐标（8 个值 = 4 个顶点） */
  uv: number[] = [];

  /**
   * 是否有自定义接触法线处理器（原版 `Polygon.hasCustomNormalHandler`）。
   *
   * 原版用它给**台布**做卷边法线（`customNormalHandler`）；本工程的台布是纯平面，
   * 所以恒为 `false`。保留这个字段是为了让 `SPContact.resetPending` 的分支
   * 与原版 `resetPendingWithToiPeneCP / ...Normal` 的结构一一对应。
   */
  hasCustomNormalHandler = false;

  /** AABB 尺寸（懒计算） */
  size: Vec3 | null = null;

  override updateDerived(): void {
    /* 多面体是静态体，无需更新 */
  }

  /** 点到平面的有符号距离（docs/06 §9.2 使用） */
  distanceFromPointToPlane(p: Readonly<Vec3>): number {
    return this.a * p.x + this.b * p.y + this.c * p.z + this.d;
  }
}

/**
 * 按特征标记分配弹性系数与摩擦。
 *
 * 来源：docs/06 §3.2 `setPolyFrictionAndRestitution`（原文逻辑）
 *
 * ⚠️ 读的是**活参数** `getParams()`，因此调参页面改弹性系数后立即生效。
 */
export function setPolyFrictionAndRestitution(poly: PolyBody, friction?: number): void {
  const p = getParams();
  poly.friction = friction ?? p.frictionP;
  if (poly.ground) poly.restitution = p.restitution.ground;
  else if (poly.sidehard) poly.restitution = p.restitution.sidehard;
  else if (poly.sidesoft) poly.restitution = p.restitution.sidesoft;
  else if (poly.tunnel) poly.restitution = p.restitution.tunnel;
  else if (poly.pocket) poly.restitution = p.restitution.pocket;
  else poly.restitution = p.restitution.default;
}

/**
 * 多面体组：按碰撞组聚合碰撞面，并统一分配摩擦/弹性。
 *
 * 来源：docs/06 §10（MeshBody 的 PolyGroup 结构）
 */
export class PolyGroup {
  readonly id: string;
  readonly polys: PolyBody[] = [];

  /**
   * 本组对应的碰撞组编号（docs/06 §3.3：ground=2 / side=4 / tunnel=8）。
   *
   * ⚠️ 球的 `collisionMask` 就是按这个编号做按位与过滤的，
   *    预测器把掩码切成 12（= side|tunnel）来忽略台面。
   */
  collisionGroup = 0;

  constructor(id: string) {
    this.id = id;
  }

  add(poly: PolyBody): void {
    this.polys.push(poly);
    setPolyFrictionAndRestitution(poly);
  }
}
