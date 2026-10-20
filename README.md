# PCOL - SNOOKER 复刻工程

对网页斯诺克游戏 [PCOL - SNOOKER](http://www.heyzxz.me/pcol/)（作者 Zhengxi Zhang）的**逆向分析与复刻实现**。

工程把原版「纯前端单机」改造为 **C/S 架构 + 局域网双人对战**：服务端权威模拟并广播关键帧，客户端只负责渲染与输入。

> 本仓库为**技术研究性质**的复刻工程，上游作品的代码与美术版权归原作者所有。使用限制见[版权与使用](#版权与使用)。

---

## 上游作品

| 项 | 信息 |
|---|---|
| 作者 | Zhengxi Zhang（GitHub [@heyzxz](https://github.com/heyzxz)） |
| 作品 | PCOL - SNOOKER（又名 NOYES） |
| 在线版 | <http://www.heyzxz.me/pcol/> |
| 上游仓库 | <https://github.com/heyzxz/all-about-pcol>（仅发布信息与收集反馈，**不含源码与许可证**） |
| 技术栈 | WebGL · 深度定制 Babylon.js 3.2.0 · 完全自研的刚体物理引擎 |
| 发布 | 2018-06（资源 `Last-Modified: 2018-06-20`） |
| 参照版本 | `pcol_1_0_0`（经核验为唯一且最终的线上版本） |

---

## 现状

| 里程碑 | 内容 | 状态 |
|---|---|---|
| M0 | 4 包 pnpm monorepo 骨架、共享 tsconfig、ESLint 红线（内核零渲染依赖） | 完成 |
| M1 | 球桌场景与自由视角、台呢/木框材质、非标准 RGBE HDR 解码、光照探针、球与球杆 IBL 材质 | 完成 |
| M2 | 物理内核（主循环 / 接触检测 / 岛式求解 / CCD / 休眠 / 击球 / 预测器 / 存档） | 完成 |
| M3 | 规则引擎（击球事件日志、落袋与出界、犯规码、斯诺克判定、彩球重摆、跳球、局状态机） | 完成 |
| T1–T7 | 联机：静态托管、房间与座位、服务端权威模拟、关键帧回放、出杆改发消息、手中球摆放、出杆时间线对齐 | 完成 |
| T2（本轮） | 双方可见的对手球杆：`AIM_STATE` 同步 + 入场/出杆/退场三动画 | 完成 |
| 性能与设置 | 帧率诊断面板、帧率上限、渲染倍率 | 完成 |
| 接触精度 | TOI 阶段 0/1（贴球扇形跳变、ghost 误差 7.13 → 0.07 mm） | 完成 |
| AI | 三档难度 AI（原版参数已逆向，见 `docs/07` §6） | 未开始 |

质量门禁：`typecheck` / `lint` / **1095 个单元与集成测试** / 渲染自检 11 项，全绿。

物理验收（不依赖画面）：22 球位合法 · 静置 2 s 全部休眠且球位逐位不动 · 轻推能停 ·
满力（9.62 m/s）不穿库边 · 同初始状态 + 同击球参数两次运行逐位一致 · `save()/restore()` 逐位还原 ·
`predict()` 不改变世界状态。

---

## 架构

- **传输**：WebSocket（`ws`），JSON 信封 + 可选二进制关键帧尾。
- **权威**：一杆在服务端模拟到静止，判定后广播关键帧轨迹（约 219 KiB/杆），客户端回放。
- **物理内核**：`@pcol/sim-core`，零渲染依赖，服务端与客户端共用同一份代码。
- **单机模式**：本地进程内跑同一套服务端逻辑，与联机共用 100% 代码路径。
- **协议**：`@pcol/protocol`，当前 `PROTOCOL_VERSION = 3`（v3 引入双向 op `AIM_STATE`）。
- **相机**：绕桌行走与蹲下瞄准保留，与回合状态解耦；不显示对手角色模型。

```
┌────────────────┐    WS / JSON + keyframes    ┌──────────────────┐
│     client     │ ──────────────────────────> │      server      │
│   BabylonJS    │                             │  authoritative   │
│  render/input  │ <────────────────────────── │ judge/broadcast  │
└────────────────┘                             └──────────────────┘
         │                                               │
         └─────────── @pcol/sim-core (shared) ───────────┘
```

---

## 仓库结构

```
web-game/                      pnpm workspace 根
├── packages/
│   ├── sim-core/              物理内核 + 规则 + 数据 + AI（零渲染依赖）
│   │   ├── src/physics/       body / contact / solver / ccd / predictor / World
│   │   ├── src/rules/         犯规码 / 球号掩码 / SnookerRules
│   │   ├── src/data/          球位 / 库边鼻面线段 / AI 难度 / 球杆规格
│   │   ├── src/shot.ts        语义击球参数 → strokeVars
│   │   ├── src/rng.ts         种子化 PRNG（替代原版 15 处 Math.random）
│   │   └── src/trace.ts       关键帧格式（联机同步 + 回放）
│   ├── protocol/              消息定义与编解码（两端共用）
│   ├── server/                房间 / 权威模拟 / 广播 / 静态托管
│   └── client/                BabylonJS 渲染 / FPC 相机 / 关键帧播放
│       ├── src/engine/        Pcol* 材质、HDR 解码
│       ├── src/view/          GView（纯渲染）、FPC、对手球杆（remoteAim）
│       ├── src/net/           WebSocket 客户端、TracePlayer、姿态节流
│       └── src/input/         击球输入（客户端唯一网络入口）
├── docs/                      工程文档（入口：docs/README.md）
├── handover/                  交接文档
├── tools/                     抓取 / 校验 / 解码 / 自检脚本（Python）
├── assets/                    自 CDN 抓取的游戏资源
├── reverse/                   自 CDN 抓取的线上压缩代码
└── analysis/                  早期技术分析（部分结论已被修订）
```

> 目录布局与 `docs/10` §1.3 的差异：实际采用**扁平布局**（`packages/` 直接在仓库根），
> 包名与内部结构仍按 `docs/10` 执行。

---

## 开发

要求 Node ≥ 22、pnpm ≥ 9；Python 侧用 `uv` 管理（仅自检脚本需要）。

```bash
pnpm install
pnpm typecheck        # tsc -b（4 包引用式构建）
pnpm test             # vitest（1095 个测试）
pnpm lint             # eslint（含"内核零渲染依赖"红线）

pnpm dev              # 客户端 Vite 开发服务器（:5173）
pnpm dev:server       # 服务端（tsx watch，:7777）
pnpm dev:params       # 物理参数调参台（:5174，独立本机工具）
pnpm build            # 构建全部包
```

局域网对战：在一台机器上运行 `启动服务端.bat`（自动构建并起服务），
两端分别访问 `http://<主机IP>:7777/?connect=1&room=<房间名>`。

### 渲染自检

Babylon.js 3.2.0 只提供 UMD 产物、`.babylon` 场景使用裸名贴图，这两件事无法由单元测试证明，
故提供 Playwright 自检：

```bash
pnpm dev                        # 另开终端
uv run python tools/smoke_render.py
```

检查 11 项：启动完成、画布尺寸、画面非纯色、无 404、无未捕获异常、22 球齐全、球杆加载、
材质与灯光生效、场景美化 pass、控制台干净，并输出两张截图。

> 像素判定基于**真实截图**而非 `drawImage(webglCanvas)`：WebGL 绘图缓冲在合成后已被清空，
> 页内回读会得到全黑并误报失败。

---

## 文档

| 分类 | 文档 |
|---|---|
| 逆向层（原版是什么） | `docs/01` 逆向发现摘要 · `02` 资产清单 · `03` 资源解码 · `04` 架构与运行时 · `05` 渲染方案 · `06` 物理引擎 · `07` 规则与 AI |
| 落地层（怎么做） | `docs/08` 复刻实施方案 · `09` 风险与待验证项 |
| 决策层（做成什么） | `docs/10` C/S 架构与技术栈（**架构决议以此为准**） |
| 实施层（已做成什么） | `docs/14` 球杆微抬与预测轨迹 · `17`–`19` 联机 T1–T6 · `20` 性能诊断 · `21` 设置面板 · `22` 接触精度与 TOI · `23` 对手球杆同步 |

文档导航与证据约定见 [docs/README.md](docs/README.md)。交接记录见 [handover/handoff.md](handover/handoff.md)。

---

## 版权与使用

本项目为个人学习与技术研究性质，**不用于任何商业用途**。

- 上游作品的代码、美术资源、3D 模型、着色器等**全部归原作者 [Zhengxi Zhang](https://github.com/heyzxz) 所有**。
- 上游仓库既不含源码，也没有许可证文件。按 GitHub 约定，无许可证即**保留所有权利**，不构成任何授权。
- 本仓库来源说明：
  - `reverse/` —— 自上游线上服务抓取的**压缩后代码**；
  - `assets/` —— 自上游 CDN 抓取的**原始资源**（贴图 / HDR / 模型 / 着色器 / 碰撞网格）；
  - `docs/`、`analysis/`、`handover/` —— 本项目的逆向分析与实现文档（本仓库的产出）。
- **禁止**将 `reverse/` 与 `assets/` 中的内容用于公开发布、再分发、二次销售或任何商业用途。
- 原作者如提出异议，相关内容将立即移除。

---

## 致谢

- **[Zhengxi Zhang (@heyzxz)](https://github.com/heyzxz)** —— 上游作品，本工程的一切技术分析都建立在其之上。
- 第一版逆向分析与技术文档：*sensenova-6.8-flash-lite*（[SenseNova](https://www.sensenova.cn/)）。
- 后续逆向分析、文档、架构设计与实现：**小鱼**（DeepSeek Harness / deepseek-flash）。
