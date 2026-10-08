/**
 * 碰撞网格加载器。
 *
 * 把 `assets/config/tiger-club-sno-rgb.json` 解析成物理世界需要的
 * `PolyGroup[]`（docs/06 §10 的 MeshBody 结构、docs/03 的 JSON 格式）。
 *
 * ## 数据格式（已实测确认）
 *
 * ```jsonc
 * {
 *   "side":   { "p": [...360 floats...], "q": [...60 面...], "nt": "rgbnt.png" },
 *   "tunnel": { "p": [...24 floats...],  "q": [...5 面...] },
 *   "ground": { "p": [...24 floats...],  "q": [...1 面...] }
 * }
 * ```
 *
 * - `p`：**顶点池**，stride = 3（x, y, z）。索引 `i` 对应
 *   `p[i*3], p[i*3+1], p[i*3+2]`
 * - `q`：多边形数组，每项：
 *   | 字段 | 含义 |
 *   |---|---|
 *   | `i` | 顶点索引（**四边形 4 个 / 台面 8 个**，依次相连） |
 *   | `n` | 面法线（**已归一化**，指向球所在的一侧） |
 *   | `f` | 特征标记，如 `["sidehard"]`、`["tunnel","end"]` |
 *   | `s` | 包围球 `[cx, cy, cz, r]`（仅 side 组有） |
 *   | `uv` | 纹理坐标（渲染用，物理忽略） |
 * - `nt`：库边法线贴图文件名，**渲染用，物理无关**
 *
 * ## 实测规模（2026-10，逐项核对过）
 *
 * | 组 | 顶点池 | 面的形状 | 面数 | 特征分布 |
 * |---|---:|---|---:|---|
 * | `side` | 120 | 四边形 ×60 | 60 | sidehard 22、sidesoft 20、pocket 18 |
 * | `tunnel` | 8 | 四边形 ×5 | 5 | tunnel 4、tunnel+end 1 |
 * | `ground` | 8 | **八边形 ×1** | 1 | ground 1 |
 * | **合计** | **136** | — | **66** | — |
 *
 * 已验证：
 * - `s` 的包围球中心与顶点**算术均值完全吻合**
 * - `ground` 组的 `y` 恰为台面高度 `0.88`
 * - 台面 x∈[-1.7969, 1.7969]、z∈[-0.8971, 0.8971]（略小于 `playArea` 的
 *   3.66 × 1.859，因为台面轮廓在角部有凹口——这是正确的几何）
 *
 * ## ⚠️ 两条必须记住的数据约定
 *
 * 1. **绕序是 CW（顺时针），法线朝外。** 因此「前三点叉积」与 `n` 的点积
 *    对全部 66 个面都约为 **-1**。**绝不能靠叉积推导或校验面法线，
 *    必须直接信任 JSON 的 `n`。** 边方向由「背离面中心」校正，绕序反向无影响。
 * 2. **多边形不都是四边形**，`ground` 是八边形。任何"假设 4 个顶点"的代码都会错。
 *
 * ## ⚠️ 为什么 `sim-core` 不自己读文件
 *
 * `sim-core` 必须**同构**（服务端 Node 与浏览器都能跑），所以不能碰
 * `node:fs`。本模块只接受**已解析好的 JSON 对象**，读取由调用方负责：
 * - 服务端：`readFileSync` 后 `JSON.parse`
 * - 客户端/测试：`import mesh from '...json'` 或 `fetch`
 */
import { Vec3 } from '../math/Vec3.js';
import { COLLISION_GROUP } from './constants.js';
import { PolyBody, PolyGroup, setPolyFrictionAndRestitution, type Edge } from './body/PolyBody.js';

/** JSON 中单个多边形的原始结构 */
interface RawPoly {
  /** 顶点索引（4 个） */
  i: number[];
  /** 面法线 */
  n: number[];
  /** 特征标记 */
  f: string[];
  /** 包围球 [cx, cy, cz, r]（仅 side 组有） */
  s?: number[];
  /** 纹理坐标（渲染用） */
  uv?: number[];
}

/** JSON 中单个碰撞组的原始结构 */
interface RawGroup {
  /** 顶点池（扁平 float，stride 3） */
  p: number[];
  /** 多边形数组 */
  q: RawPoly[];
  /** 库边法线贴图名（渲染用） */
  nt?: string;
}

/** 碰撞网格文件的顶层结构 */
export interface CollisionMeshJson {
  side?: RawGroup;
  tunnel?: RawGroup;
  ground?: RawGroup;
  [group: string]: RawGroup | undefined;
}

/**
 * 多边形最大顶点数（用于校验）。
 *
 * 实测：`side`/`tunnel` 都是四边形，`ground` 是**八边形**（台面轮廓含角部凹口）。
 */
const MAX_POLY_VERTICES = 16;

/**
 * 组名 → 碰撞组编号。
 *
 * 来源：docs/06 §3.3 `const collisionGroups = { ground: 2, side: 4, tunnel: 8 }`
 *
 * ⚠️ 这个映射**必须正确**，否则预测器的掩码切换（12 = side|tunnel）会失效：
 *    掩码按位与之后若滤不掉台面，瞄准预测线就会在球离台时被地面接住。
 */
const GROUP_COLLISION: Readonly<Record<string, number>> = {
  ground: COLLISION_GROUP.ground,
  side: COLLISION_GROUP.side,
  tunnel: COLLISION_GROUP.tunnel,
};

/**
 * 把 JSON 解析为物理世界可用的碰撞体。
 *
 * @param json 已解析的碰撞网格对象
 * @param uidBase 多面体 uid 起始值（默认从 1000 开始，避免与球体 uid 冲突）
 */
export function loadCollisionMesh(json: CollisionMeshJson, uidBase = 1000): PolyGroup[] {
  const groups: PolyGroup[] = [];
  let uid = uidBase;

  for (const [groupName, raw] of Object.entries(json)) {
    if (!raw) continue;

    // 防御：JSON 结构不符时立刻报出组名，而不是在深处报 "reading '258'"
    if (!Array.isArray(raw.p) || !Array.isArray(raw.q)) {
      throw new Error(
        `碰撞组 "${groupName}" 结构异常：期望 { p: number[], q: object[] }，` +
          `实际 p=${typeof raw.p} q=${typeof raw.q}`,
      );
    }

    const collisionGroup = GROUP_COLLISION[groupName];
    if (collisionGroup === undefined) {
      // 不静默忽略：未知组意味着物理世界会漏掉一类碰撞面
      throw new Error(`未知的碰撞组名: "${groupName}"（期望 ground / side / tunnel）`);
    }

    const group = new PolyGroup(groupName);
    group.collisionGroup = collisionGroup;
    for (const rawPoly of raw.q) {
      const poly = buildPolyBody(rawPoly, uid++, raw.p, collisionGroup);
      group.add(poly);
    }
    if (group.polys.length > 0) groups.push(group);
  }

  return groups;
}

/** 由原始多边形构造 PolyBody */
function buildPolyBody(
  raw: RawPoly,
  uid: number,
  vertexPool: number[],
  collisionGroup: number,
): PolyBody {
  const poly = new PolyBody(uid);
  poly.serializable = false; // 多面体是静态体，不参与状态序列化
  poly.collisionGroup = collisionGroup;
  /** 碰撞掩码为 0：多面体不主动检测，只作为球的被动碰撞对象 */
  poly.collisionMask = 0;

  // ---- 静态体：逆质量与逆惯量必须为 0 ----
  //
  // 🔴 **这一步绝对不能省。** `Body` 的默认值是 `mass = 1 / invMass = 1`，
  //    如果照默认值走，台面与库边就会**参与冲量分配**：
  //    - 接触求解里 `denom = invMass_sum + ...` 会凭空变大，球获得的冲量少一半，
  //      重力压不住 → 球会直接**穿过台面掉下去**
  //    - 穿透分离会把台面本身往下推 → 球位自己漂移
  //    这个 bug 在开发期真实发生过（表现为「静置的球缓慢下沉」与
  //    「出杆后母球两帧内掉出台面」）。
  poly.mass = 0;
  poly.invMass = 0;
  poly.invInertiaScalar = 0;
  poly.invInertia.zero();

  // ---- 特征标记 → 布尔位 ----
  for (const tag of raw.f) {
    switch (tag) {
      case 'ground': poly.ground = true; break;
      case 'sidehard': poly.sidehard = true; break;
      case 'sidesoft': poly.sidesoft = true; break;
      case 'pocket': poly.pocket = true; break;
      case 'tunnel': poly.tunnel = true; break;
      case 'end': poly.end = true; break;
      default:
        // 未知标记不静默忽略——数据出问题时应当暴露
        throw new Error(`未知的碰撞面特征标记: ${tag}`);
    }
  }

  // ---- 面法线（JSON 中已归一化，但仍防御性归一化一次）----
  poly.normal.set(raw.n[0] ?? 0, raw.n[1] ?? 0, raw.n[2] ?? 0).normalize();

  // ---- 顶点 ----
  const verts = raw.i.map(() => new Vec3());
  for (let k = 0; k < raw.i.length; k++) {
    const idx = raw.i[k];
    if (idx === undefined) throw new Error(`多边形索引缺失（uid=${uid}）`);
    verts[k].set(
      vertexPool[idx * 3] ?? 0,
      vertexPool[idx * 3 + 1] ?? 0,
      vertexPool[idx * 3 + 2] ?? 0,
    );
  }

  // ---- 包围球：**只有 JSON 提供时才设置**，否则留 null ----
  //
  // ⚠️ 实测（2026-10）：只有 54/66 个面带 `s`。
  //    - `side`：54 个有，6 个 `sidehard` **没有**
  //    - `tunnel`：5 个全没有
  //    - `ground`：1 个没有
  //    原版 `detectContacts` 里有 `if (!poly.bCenter) continue;`，与此吻合。
  //    所以这里如实置 null，由使用方决定「无包围球」时怎么处理。
  if (raw.s && raw.s.length >= 4) {
    poly.bCenter = new Vec3(raw.s[0] ?? 0, raw.s[1] ?? 0, raw.s[2] ?? 0);
    poly.bR = raw.s[3] ?? 0;
    poly.bRSq = poly.bR * poly.bR;
  } else {
    poly.bCenter = null;
    poly.bR = 0;
    poly.bRSq = 0;
  }

  // ---- 平面方程 ax + by + cz + d = 0 ----
  // 取第一个顶点代入：d = -(n · v0)
  const v0 = verts[0];
  poly.a = poly.normal.x;
  poly.b = poly.normal.y;
  poly.c = poly.normal.z;
  poly.d = -poly.normal.dot(v0);

  // ---- 面中心（顶点均值）----
  poly.centerPosition.set(0, 0, 0);
  for (const v of verts) poly.centerPosition.add(v);
  poly.centerPosition.scale(1 / verts.length);

  // ---- 自检：包围球（若有）必须真的包住所有顶点 ----
  if (poly.bCenter) {
    for (const v of verts) {
      const dsq = v.distanceToSquared(poly.bCenter);
      if (dsq > poly.bRSq + 1e-6) {
        throw new Error(
          `包围球没包住顶点（uid=${uid}）：顶点距中心 ${Math.sqrt(dsq).toFixed(6)} > 半径 ${poly.bR.toFixed(6)}`,
        );
      }
    }
  }

  // ---- 边（含边法线）----
  poly.edges = buildEdges(verts, poly.normal, poly.centerPosition);

  // ---- 纹理坐标（渲染用）----
  if (raw.uv) poly.uv = [...raw.uv];

  setPolyFrictionAndRestitution(poly);
  return poly;
}

/**
 * 构造多边形的边及边法线。
 *
 * 边法线 = (面法线 × 有向边) 归一化，方向取**背离面中心**的一侧。
 * 这样在多边形内部测试与边角最近点计算里方向是确定的。
 */
function buildEdges(verts: Vec3[], normal: Readonly<Vec3>, center: Readonly<Vec3>): Edge[] {
  const edges: Edge[] = [];
  const n = verts.length;

  for (let k = 0; k < n; k++) {
    const v0 = verts[k];
    const v1 = verts[(k + 1) % n];

    // 有向边
    const vab = new Vec3().subVectors(v1, v0);

    // 边法线 = n × vab
    const edgeNormal = new Vec3().crossVectors(normal, vab).normalize();

    // 方向校正：让边法线背离面中心
    const mid = new Vec3()
      .add(v0)
      .add(v1)
      .scale(0.5);
    const outward = new Vec3().subVectors(mid, center);
    if (edgeNormal.dot(outward) < 0) edgeNormal.scale(-1);

    edges.push({ v0, v1, vab: edgeNormal });
  }

  return edges;
}

// ---------------------------------------------------------------- 自检

/** 加载后的网格统计，用于自检与调试面板 */
export interface MeshStats {
  groups: number;
  vertices: number;
  polys: number;
  /** 各特征标记的面数 */
  byTag: Record<string, number>;
}

/** 统计碰撞网格规模（测试与调试用） */
export function meshStats(groups: readonly PolyGroup[]): MeshStats {
  const byTag: Record<string, number> = {};
  let vertices = 0;
  let polys = 0;

  for (const g of groups) {
    for (const p of g.polys) {
      polys++;
      vertices += p.edges.length;
      const tag = featureTagOf(p);
      byTag[tag] = (byTag[tag] ?? 0) + 1;
    }
  }
  return { groups: groups.length, vertices, polys, byTag };
}

/** 取多面体的主特征标记（用于统计与调试） */
export function featureTagOf(p: PolyBody): string {
  if (p.ground) return 'ground';
  if (p.sidehard) return 'sidehard';
  if (p.sidesoft) return 'sidesoft';
  if (p.pocket) return 'pocket';
  if (p.tunnel) return p.end ? 'tunnel+end' : 'tunnel';
  return 'unknown';
}

/**
 * 校验一个多面体的几何自洽性。
 *
 * 检查项：
 * 1. 顶点数在合法范围（3..MAX_POLY_VERTICES）
 * 2. 平面方程对每个顶点都成立（`n·v + d ≈ 0`）
 * 3. 包围球中心与顶点均值一致（容差内）
 * 4. 面法线**不应**与顶点绕序的叉积同向
 *
 * ## ⚠️ 关于第 4 条（2026-10 实测修正）
 *
 * 原始数据用的是 **CW 绕序 + 向外法线**，因此「前三点叉积」与 `n` 的点积
 * 对**全部 66 个面都约等于 -1**。这条检查把该事实固化为断言：
 * **绝不能靠叉积去推导或校验面法线，必须直接信任 JSON 里的 `n`。**
 *
 * 边方向仍然由「背离面中心」校正，所以绕序反向不影响碰撞检测。
 */
export function validatePolyBody(p: PolyBody): string[] {
  const problems: string[] = [];
  const verts = p.edges.map((e) => e.v0);
  const n = verts.length;

  // 1. 顶点数
  if (n < 3 || n > MAX_POLY_VERTICES) {
    problems.push(`顶点数异常（uid=${p.uid}，${n} 个）`);
    return problems;
  }

  // 2. 平面方程：每个顶点都应落在平面上
  for (const v of verts) {
    const dist = p.a * v.x + p.b * v.y + p.c * v.z + p.d;
    if (Math.abs(dist) > 1e-5) {
      problems.push(`平面方程对顶点不成立（uid=${p.uid}，距离=${dist.toExponential(2)}）`);
      break;
    }
  }

  // 3. 包围球中心 vs 顶点均值
  const mean = new Vec3();
  for (const v of verts) mean.add(v);
  mean.scale(1 / n);
  const dev = p.bCenter ? mean.distanceTo(p.bCenter) : 0;
  if (dev > 1e-4) {
    problems.push(`包围球中心与顶点均值偏差过大（uid=${p.uid}，偏差=${dev.toExponential(2)}）`);
  }

  // 4. 绕序应为 CW（叉积与法线反向）
  const e1 = new Vec3().subVectors(verts[1], verts[0]);
  const e2 = new Vec3().subVectors(verts[2], verts[0]);
  const cross = new Vec3().crossVectors(e1, e2).normalize();
  if (cross.dot(p.normal) > 0) {
    problems.push(
      `绕序与预期不符（uid=${p.uid}）：数据约定为 CW 绕序 + 向外法线，` +
        `叉积·法线=${cross.dot(p.normal).toFixed(4)}，期望为负`,
    );
  }

  return problems;
}
