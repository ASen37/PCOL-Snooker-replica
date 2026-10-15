# PCOL 引擎复刻进度文档

> 日期：2026-10-15
> 目标：分析 http://www.heyzxz.me/pcol/ （WebGL 斯诺克）的游戏引擎核心，并用 TypeScript 复刻
> 位置：`pcol-engine/`（TypeScript，零运行时依赖，Node 可跑）

## 当前进度总览

| 阶段 | 状态 |
|---|---|
| Bundle 结构分析（webpack 模块图、关键模块定位） | ✅ 完成 |
| 引擎核心深挖（物理 / 规则 / 游戏流程 / 瞄准几何） | ✅ 完成 |
| 物理引擎复刻 | ✅ 完成，已验证 |
| 规则层复刻（斯诺克裁判） | ✅ 完成，已验证 |
| 游戏流程层复刻（Simulator/GameModel/Player/球杆） | ✅ 完成，已验证 |
| 瞄准线预测（PredictionCtx） | ✅ 完成，已验证 |
| 渲染层 / 交互 UI（原版基于 Babylon.js） | ❌ 未复刻（分析产物在 `work/site/`） |
| AI 对手逻辑 | ❌ 未复刻 |
| 瞄准可视化防穿模修正（potential touches / 旋转绕障） | ❌ 未移植（见下文"球杆防穿模"） |

## 目录结构

```
pcol-engine/
├── src/
│   ├── math/          Vec3、Mat3（v·M 约定，与 bundle 逐位对齐）
│   ├── physics/       World、WorldClient、CCD、Solver、Contact、Islands、
│   │                  PendingStack、RigidBody、PhysicsSphere、MeshBody、Polygon
│   ├── rules/         Ref（抽象）、SnookerRef（std-sno 裁判）、RefRegistry、
│   │                  Plane、CircleArea、PolygonArea、SectionUtils、enums
│   ├── game/          Simulator、GameModel、Player、Ball、StickController、
│   │                  config（SCENES/DEFAULT_GAME_CONFIG）、Emitter
│   └── index.ts       公共 API 出口
├── demo/
│   ├── main.ts        22 球开球全流程（同步→瞄准→预测→击球→判罚→计分）
│   └── drop.ts        单球落台静止测试
└── table 数据         work/site/tiger-club-sno-rgb.json（原站球台网格）
```

## 验证方法与结果

```bash
node pcol-engine/dist/demo/main.js   # 开球全流程
node pcol-engine/dist/demo/drop.js   # 单球落台
npm run build                        # tsc 零错误
```

已验证的行为：
- 22 球同步、reset 后精确布位（spotY = 0.90625）
- 开球击散球堆，fk/ptd/ppt/oob 事件正确触发
- 裁判判罚：先触粉球（红球在台）→ score=-6，"ILLEGAL FIRST HIT"
- ballOn 位掩码推进（RED→COLOR_ALL→黄→…→黑→0）、inHand、换人轮转、brk 统计
- 预测器命中目标与实际模拟 first-kiss 一致（自洽）
- 全部球精确停在 y=0.906250 并触发能量睡眠

## 复刻中的关键引擎不变量（后续开发必读）

1. **acc 即重力**：`RigidBody.acc` 构造时 = `gravity.clone()`，`step()/reset()` 重置回重力；
   接触力在其上叠加。丢失该约定会导致球不落地。
2. **懒更新 getter**：Contact 的法线/空间变换/K 矩阵全靠脏标志 + getter 惰性计算。
   绕过 getter 直接读裸字段（如 `mWor2Loc`）会用陈旧矩阵算出错误 K（本次踩坑：
   Kinv 对角互换 → 球悬空无法入睡）。必须走 `spaceTransformW2L/L2W`、`transformLocVel2Imp` 等 getter。
3. **stepSize 哨兵**：`World.stepSizeValue` 初始为 0（非 0.0167），否则构造器里
   `setStepSize` 因相等短路，GT 弹跳阈值与睡眠能量永远不会初始化。
4. **kissPoint 在球后方**：球杆轴线与 (ballR+tipR) 球求交的代数结果恒为
   球心 − (ballR+tipR)·dir 处（杆头触球点），不是球前方。
5. **TipContact 复用**：`free()` 只清 `bi`，虚拟杆身对象（`bj`）跨击球保留。
6. **Ball 出生在原点**：位置由 `Simulator.reset(true)` 按球点布位，与 bundle 一致。

## 球杆与穿模（原引擎方案，未移植部分）

原引擎**不把球杆放进物理求解器**。击球 = 一次性冲量（TipContact 求解后即释放），
因此模拟期间不存在杆-球碰撞。防穿模全部在瞄准几何层完成：

1. **皮头偏移限制**：`maxTipOffset = min(0.6·ballR, 0.99·(ballR − midR))`，
   加塞偏移被约束在该圆内。
2. **潜在碰撞收集**（`_updatePotentialTouches`）：收集杆沿线附近
   （stickLen + ballR + 0.1）的活球与库边。
3. **穿透修正**（`_correctWorTipAndSupportWithDetection`）：对每颗阻挡球/库边
   计算垂直方向的 escape 量，把 tip+support 整体平移推开（上限 `_tipMaxEscape`）；
   不够时按角度旋转抬高球杆绕过障碍。
4. **防撞台**：`kissToTable` 限制出杆动画距离（`getSlowDownDistance` 取 min）。
5. 视觉上用 lerp 因子平滑，出杆时刻由 `_phxStrokeDelay` 与动画对齐后才施加冲量。

复刻版已移植 1（与 kiss 几何），2-5 属于视图/交互层，留待视图层建设时一并移植；
由于球杆不参与模拟，当前无模拟期穿模问题。球与球、球与台之间由 CCD/TOI
（`CCD.updateSSToi/updateSPToi` + PendingStack）保证不隧穿。

## 未移植范围说明

- **渲染层**：原版为 Babylon.js 场景（球台网格、光照、骨骼动画的人物角色、
  球杆网格）。引擎核心已把全部游戏状态（球位、事件、瞄准几何）暴露为可消费的 API，
  视图层可基于任意渲染栈另建。
- **AI**：原站 AI 走独立模块（te.getSelectedAIInstance），未分析/未复刻。
- **网络对战**：未涉及。
