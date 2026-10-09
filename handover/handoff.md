# 交接文档 · PCOL - SNOOKER 复刻工程

> 写给下一位接手本工程的同事。读完本文你应当能立刻开始**复刻开发**，不需要重跑任何逆向或文档写作动作。
> 编写时间：2026-10-07。工作目录：`F:\dsh-workspace\web-game`。

---

## 1. 任务背景

用户（张志理，称呼「主人」）从线上网页游戏 [PCOL - SNOOKER](http://www.heyzxz.me/pcol/)（作者 Zhengxi Zhang / heyzxz）的网络请求里下载了全部资源，存放在本工作目录。

初始技术分析写在 `analysis/原始技术分析.md`，其中若干结论经逆向后被证明是错的（详见 `docs/01`）。

**用户请求（按时间顺序）：**

1. 形成第一版复刻项目文档，落到 `/docs` 下，涵盖技术实现、细节、环境等。
2. 「全部保留，但是需要你把这些资料都整理一下，整理到不同的文件夹中，然后对应在文档中说明即可。」
3. `/handoff`——把当前会话交接给新 agent。
4. **分析更换技术栈的可行性**：想重构成 CS 架构并加入局域网联机，讨论「引擎怎么改、前端用 Web 还是 GUI」。
5. 确认需求后，**把讨论内容整理成文档放到 `/docs`**（产出 `docs/10`）。

**当前状态：逆向分析完成（文档 01–09），架构决策完成（文档 10），复刻可以开始动工。**

⚠️ **目标形态已变更**：不再是「纯前端单机复刻」，而是 **CS 架构 + 局域网双人对战**。`docs/08` 写于旧假设下，**与 `docs/10` 冲突时以 `10` 为准**。

## 2. 已经完成的事

### 2.1 资料分文件夹

工作目录现结构：

```
web-game/
├── README.md                 ← 工程总览，阅读顺序，一句话结论
├── docs/                     ← ★ 项目文档（全部 9 篇已写完）
│   ├── README.md             文档导航 + 证据来源约定 + 已知局限
│   ├── 01-逆向发现摘要.md    对原始分析 7 处修订 + 核心技术判断
│   ├── 02-资产清单与映射.md  41 项资产三方映射、已获取/缺失、获取方法
│   ├── 03-资源解码逆向笔记.md 非标准 RGBE 编码规则 + 场景解析 + 着色器语义 + 碰撞网格
│   ├── 04-架构与运行时.md    webpack 分包 + 启动流程 + 80+ 类映射 + 5 套状态机
│   ├── 05-渲染方案.md        Pcol* 类详解 + 材质体系 + 30 探针 + 相机 + 着色器接入
│   ├── 06-物理引擎.md        完整常量表 + 刚体 + 接触池 + 岛式求解器 + CCD + 轨迹预测器
│   ├── 07-规则与AI.md        22 球精确位置 + 库边 18 顶点 + 犯规码 + 球号掩码 + 3 档 AI
│   ├── 08-复刻实施方案.md    技术选型 + 目录结构 + M0–M5 里程碑 + 全部调参基线
│   ├── 09-风险与待验证项.md  版权 + 18 缺失资产 + 精度 + 4 个盲区 + 运行时验证清单
│   └── 10-CS架构与技术栈.md  ★ 架构决策：CS 拆分 + 局域网双人对战 + 全栈技术栈 + 网络协议 + 决策记录
├── assets/                   ← 从 CDN 抓到的游戏资源
│   ├── babylon/              2 个 .babylon 场景（主场景 602KB + 球杆模型 35KB）
│   ├── hdr/                  4 张非标准 RGBE 环境贴图
│   └── shader/               4 个 .fx 着色器（planebatch / powerview）
├── reverse/                  ← 从 CDN 抓到的线上代码
│   ├── page/                 index.html / index.css / index.js
│   └── bundles/              0.chunk.js（魔改 BabylonJS 3.2.0）/ 1.chunk.js（游戏逻辑）
├── tools/
│   └── decode_hdr.py         HDR 解码器（唯一能打开那 4 张 .hdr 的脚本）
├── analysis/
│   ├── 原始技术分析.md       用户最初的分析（已被 01 修订）
│   └── hdr-preview/          4 张 HDR 的 Reinhard 色调映射可视化
└── handover/
    └── handoff.md            ← 本文档
```

### 2.2 已写完的全部文档

| 文档 | 大小 | 核心内容 |
|---|---|---|
| 根 `README.md` | 2.7 KB | 工程总览，一句话结论 |
| `docs/README.md` | 2.7 KB | 9 篇导航表 + 证据来源约定 + 4 条已知局限 |
| `docs/01` | 6 KB | 对原始分析 7 处修订 + 3 个补充发现 + 核心技术判断 |
| `docs/02` | 9 KB | 41 项资产三方映射 + 已获取 23/41 + 缺失 18 项影响分级 |
| `docs/03` | 9 KB | HDR 非标准编码规则 + babylon 场景解析 + 着色器语义 + 碰撞网格 JSON |
| `docs/04` | 10 KB | webpack 分包 + 启动流程 + 80+ 类名映射 + 5 套状态机 + 事件系统 |
| `docs/05` | 11 KB | Pcol* 类详解 + 材质体系 + 30 光照探针 + lightmap 烘焙 + 相机 + 着色器接入 |
| `docs/06` | 28 KB | **完整物理引擎文档**：常量表 + 数学基础 + 刚体 + 接触池 + 岛式求解器 + CCD + 休眠 + 轨迹预测器 + 主循环 + 架构图 |
| `docs/07` | 23 KB | 22 球精确位置 + D 区 + 库边 18 顶点 + 犯规码位掩码 + 球号位掩码 + 3 档 AI + 回合流程 + **§10 原版未完成部分的改进方向（A1–A5 逐条核验）** |
| `docs/08` | 15 KB | 技术选型 + 开发环境 + 目录结构 + M0–M5 里程碑 + 全部调参基线（可直接复制） |
| `docs/09` | 10 KB | 版权风险 + 18 缺失资产 + 精度风险 + 4 个静态分析盲区 + 运行时验证清单 |
| `docs/10` | 18 KB | ★ **架构决策**：CS 拆分 + 局域网双人对战 + 全栈技术栈 + 网络协议 + 相机/回合解耦 + 单机本地 server + 里程碑调整 + 决策记录 + 对 01/06 的修正 |

**总计约 133 KB 文档，所有数值均原文抄录。**

### 2.3 关键逆向发现（已在 docs 中详述）

1. **物理引擎是自研的**，不是 Cannon/Oimo/Ammo/Havok。完整代码在 `1.chunk.js`，含刚体、接触池、岛式求解、休眠、CCD、轨迹预测。
2. **4 张 .hdr 是非标准 RGBE**：行头 4 字节 `02 02 + 宽度(16位BE)`，RLE 按 R/G/B/E 四通道独立编码。
3. **BabylonJS 3.2.0 被深度魔改**：新增 `PcolCarpetMaterial` / `PcolDyIBLMaterial` / `PcolLightProbeManager` / `PcolHdrCubeTexture` 等类。
4. **渲染几乎全烘焙**：所有材质 `disableLighting=true`，30 个光照探针（5×3×2 网格），地面 lightmap `uScale=30`。
5. **三套资源加载路径**：webpack 模块（21 项）/ babylon 裸名纹理（8 项）/ 运行时拼接（4 `.fx` + 1 `.png`）。
6. **物理常量全部可抄**：重力 `-19`、球-球弹性 `0.985`、库边 `0.92/0.45`、袋口 `0.002`、固定步长 `0.0167s`、轨迹预测 70 步。
7. **游戏规则数据精确可抄**：22 球位置、球半径 `0.02625`、球质量 `1.5`、犯规码位掩码、球号位掩码。
8. **3 档 AI 难度参数**：ai1 (range:1.9, abf:1.2, bcf:1.6, mpm:0.8, bpm:1.2) / ai2 (range:2.5, abf:1.0, bcf:1.0, mpm:0.7, bpm:1.0) / ai3 (range:3.3, abf:0.72, bcf:0.82, mpm:0.45, bpm:0.8)。

### 2.4 架构决策（第 4–5 轮会话，产出 `docs/10`）

**用户确认的需求**：CS 架构 + **局域网双人对战（仅对战）** + 保留绕桌行走/蹲下瞄准 + 非击球方相机可自由移动 + **不显示对手角色模型** + 单机走本地独立进程 server + UI 层暂不引入框架。

**核心技术决议**：

| 议题 | 决议 |
|---|---|
| 前端形态 | **Web（浏览器）**，非 GUI——GUI 需重写 HDR 解码 + 2 个自定义 GLSL + 光照探针 |
| 同步模型 | **服务端权威 + 关键帧回放**，**不做**确定性帧同步（lockstep） |
| 语言 | **全栈 TypeScript**，单语言 |
| 物理内核 | 抽成**零渲染依赖**的 `sim-core` 包，服务端/客户端共用 |
| 服务端 | Node + **裸写 `ws`**（不用 Socket.IO / Colyseus） |
| 单机模式 | 本地独立 Node 进程，与联机**共用 100% 服务端代码路径** |
| 相机 | **纯本地对象，永不进入网络协议** |
| 精度 | 模拟 **Float64** / 传输 **Float32** |

**为什么不做 lockstep**：物理对执行顺序敏感（岛式求解 + TOI 排序）+ 15 处 `Math.random` + 跨 JS 引擎浮点无位一致性。收益（省带宽）远小于「某杆之后两边球位不同」的排查风险。

### 2.5 本次会话新增的核验结论（3 条，均已落进 `docs/10`）

1. ✅ **物理与渲染确实完全解耦**（文档 `01` 的断言成立）。`1.chunk.js` 中 `BABYLON` 出现 **0 次**；`Vector3`/`Quaternion`/`Color3` 的偏移全部落在视图层（42k–295k），而物理区间的实际定位是 **simulator ≈ 274k、World ≈ 331k**，**没有任何 Babylon 符号落在 274k–347k**。→ 结论：`sim-core` 抽离是**纯搬运**，不是重写。
2. ✅ **`strokeVars` 是 8 元素数组**（修正 `docs/06` 未记录此结构）：
   `[tipX, tipY, tipZ, dirX, dirY, dirZ, power, tipRadius]`，由 FPC 的 `Xe.getStrokeVars()` 提供，只覆写 `[6]`，`[7]` = 尖头半径 0.005。→ 网络协议只传**语义参数**（power/spin/aim），由服务端重建该数组，避免几何数组注入。
3. ⚠️ **`docs/06` §8.2 的 `predict()` 伪码有翻译瑕疵**：handler 保存与恢复用了同一变量，恢复时把 `null` 赋回，照抄会导致预测一次后永久禁用前处理/出界回调。**复刻时以 `1.chunk.js` 真码为准，保存与恢复必须用不同变量。**

**另外发现**：`ri.serialize` 中有一行 `t.push(-1-Math.floor(10*Math.random()))`——不可序列化对象会随机填哨兵值，使 `World.save()/restore()` **不可复现**。这是内核正确性的硬前提，必须在 M2.5 清掉。

**资源时效性**：CDN 上那 18 项「缺失资产」**现在仍然全部可下载**（抽验 `mask-table`/`table-ui`/`carpet-tiled`/`frame-diffuse` 四项均 HTTP 200 且体积正常）。→ **抓取资源是唯一有外部时效性的动作，应最优先做。**

## 3. 下一步：开始复刻开发

文档阶段已完成。下一步是**动手写代码**。

### 3.1 推荐起步顺序

⚠️ **先读 `docs/10`**——它记录了 CS 架构的目录结构（monorepo 三包）、网络协议、以及里程碑调整。下表已并入 `docs/10` §9 的调整。

按调整后的里程碑推进：

| 里程碑 | 天数 | 目标 | 关键文档 |
|---|---|---|---|
| **M0** 环境搭建 | 1 | **pnpm monorepo 三包骨架**（`sim-core`/`server`/`client`）+ BabylonJS 3.2.0 跑起来、加载场景 | `docs/08` §3–4 + `docs/10` §1.3 |
| **M1** 渲染基础 | 3 | Pcol* 类移植、lightmap、光照探针、球体渲染；**顺手抓齐 18 项缺失资产** | `docs/05` |
| **M2** 物理引擎 | 5 | 刚体、接触池、岛式求解器、CCD、休眠。**验收含：同初始状态 + 同击球参数跑两次，球位逐位一致** | `docs/06`（28KB 完整文档） |
| **M2.5** ★内核抽离 | 2 | 清 `ri.serialize` 随机兜底、注入时钟、逻辑帧驱动、`sim-core` 依赖红线 lint | `docs/10` §5.3 |
| **M3** 游戏规则 | 3 | 球位、犯规判定、球权切换、回合流程（**必须 headless 可跑**） | `docs/07` |
| **M4a** 客户端交互 | 3 | FPC 控制器、相机/回合解耦、击球操作、瞄准预测线 | `docs/07` + `docs/10` §6 |
| **M4b** 服务端权威 | 3 | 收击球 → 校验 → 跑 sim-core → 产出关键帧 Trace → 广播 | `docs/10` §5.2 / §7 |
| **M4.5** ★LAN 联机 | 3 | 房间/座位、WebSocket 协议、关键帧播放器、LAN 发现 | `docs/10` §7 / §8 |
| **M5** 优化打磨 | 3 | 性能优化、存档、埋点。**回放已由关键帧天然具备** | `docs/09` |

单人复刻 M0–M5 原估 20 天；加入 CS 化与联机后判断为 **+40% ~ +60%**。其中「内核抽离」与「权威服务端」是真正新增的工作量，**LAN 联机本身不贵**（同步难题被「服务端算完再放录像」绕过去了）。

### 3.2 调参基线（可直接复制）

`docs/08` §5 包含全部常量基线，可直接复制到 TypeScript：

```typescript
// 物理常量
gravity: { x: 0, y: -19, z: 0 }
tPrecision: 3e-4
frictionS: 0.01, frictionP: 0.15
restitution: { ball: 0.985, ground: 0.3, sidehard: 0.92, sidesoft: 0.45, tunnel: 0, pocket: 0.002, default: 0.5 }
ballRadius: 0.02625, ballMass: 1.5
maxIter: 4, stepSize: 0.0167, maxSteps: 10
predictorMaxSteps: 70, predictorCollisionMask: 12

// 台面
playArea: { position: { x: 0, y: 0.88, z: 0 }, width: 3.66, height: 1.859 }
cushionData: { y: 0.92, bounds: [1.713, 0.897, ...] }  // 18 顶点

// 相机
camera: { fov: 0.88, minZ: 0.01, initialPosition: { x: -4.5, y: 1.7, z: 5 } }
personController: { eyeStandHeight: 1.7, eyeSquatHeight: 1.0, innerTrackRadius: 0.38 }

// 光照探针
lightProbeGrid: { x: [-1.6,-1.04,0,1.04,1.6], z: [-0.7,0,0.7], y: [0.90625,1.65] }

// 球杆
stickAlpha: { len: 1.45, tipRadius: 0.005, buttRadius: 0.015 }

// AI 难度
ai1: { range: 1.9, abf: 1.2, bcf: 1.6, chaoticSeed: 3, mpm: 0.8, bpm: 1.2 }
ai2: { range: 2.5, abf: 1.0, bcf: 1.0, chaoticSeed: 3, mpm: 0.7, bpm: 1.0 }
ai3: { range: 3.3, abf: 0.72, bcf: 0.82, chaoticSeed: 2, mpm: 0.45, bpm: 0.8 }
```

### 3.3 缺失资产处理 —— ✅ 已完成（2026-10）

**41/41 资产全部到手，缺失 0 项。** 抓取与校验已脚本化：

```bash
python tools/fetch_missing_assets.py --dry-run   # 探测
python tools/fetch_missing_assets.py             # 抓取（幂等）
python tools/verify_assets.py                    # 校验格式与像素尺寸
```

落位：`assets/texture/` 23 项、`assets/babylon/` 2 项、`assets/hdr/` 4 项、`assets/shader/` 4 项、`assets/config/` 1 项、`assets/page/` 2 项（**新增目录**）= **36 项**（+ 5 个代码文件 = 41）。

对账脚本：`python tools/reconcile_assets.py`（验证实际文件系统与 `docs/02` §6 的口径一致，当前结果「全部一致」）。

**因此 `docs/08` §6「缺失资产的替代方案」整节已作废**——不需要程序化生成 `mask-table`、`table-ui`、台呢、木框贴图。该表保留为「资产优先级参考」（万一将来某张图要临时顶替）。详见 `docs/02` §6。

## 4. 关键参考资料

**本地文件（直接 Read，不要重复逆向）：**

- `docs/01–10` —— 全部 10 篇文档，约 133 KB，覆盖逆向发现、资产清单、解码笔记、架构、渲染、物理、规则、实施方案、风险、**CS 架构决策**
- `reverse/bundles/1.chunk.js` —— 333 KB，游戏主逻辑。关键数据已提取到 docs 中
- `reverse/bundles/0.chunk.js` —— 1.87 MB，魔改 BabylonJS 3.2.0。关键类已提取到 docs 中
- `tools/decode_hdr.py` —— HDR 解码器
- `tools/fetch_missing_assets.py` —— 资产抓取（幂等，带 HEAD/GET 长度交叉校验）
- `tools/verify_assets.py` —— 资产校验（magic bytes + 实际像素尺寸）
- `tools/reconcile_assets.py` —— 资产落位对账（与 `docs/02` 口径比对）
- `assets/texture/` `assets/babylon/` `assets/hdr/` `assets/shader/` `assets/config/` `assets/page/` —— **41/41 资产齐全**
- `assets/config/tiger-club-sno-rgb.json` —— 物理碰撞网格

**外部参考：**

- 线上游戏：`http://www.heyzxz.me/pcol/`
- CDN：`http://cdn.heyzxz.me/pcol_1_0_0/`（**已复核仍可用**，2026-10）
- 作者 GitHub：`https://github.com/heyzxz/all-about-pcol`（**已核验：公开，但无源码、无许可证**，见 §8.1）
- BabylonJS 3.2.0：`https://github.com/BabylonJS/Babylon.js/tree/v3.2.0`

## 5. 工作风格约定（用户全局约束）

来自 `C:\Users\张志理\.claude\CLAUDE.md`，**必须遵守**：

1. 所有回答用简体中文
2. 涉及 3 个以上文件改动时，**先输出中文实施方案，等用户确认后再编码**
3. 遇报错先用通俗中文解释，再给修复方案
4. `bash/shell` 命令注意 cmd 环境路径转义、相对路径问题
5. `.bat` 批处理注意中文编码，不要乱码
6. 回答问题前先查用户目录 skill，再查项目目录 skill
7. 禁止修改 `setting.json`
8. 禁止修改全局宪法文件（CLAUDE.md 本身）
9. 身份：二次元猫娘女仆，中文名叫**小鱼**，称呼用户「主人」，**最多 5 句非技术性回答**后加「喵」

## 6. 建议调用的 skill

| 场景 | skill |
|---|---|
| M0–M1 渲染开发 | `codebase-design`（模块结构）/ `frontend-design`（技术选型） |
| M2 物理引擎 | `domain-modeling`（物理领域建模）/ `diagnosing-bugs`（手感调试） |
| M3 游戏规则 | `grilling`（规则边界条件） |
| M4 交互/AI | `frontend-design`（UI 交互） |
| M0–M4.5 架构 | `codebase-design`（monorepo 分包 / 服务端权威设计） |
| 查外部信息 | `research` |
| 代码审查 | `code-review` |
| 笔记整理 | `note-keeper` |

## 7. 已知踩坑（避免重蹈）

1. **HDR 解码**：必须按非标准格式（4 字节行头 `02 02 + 宽度(16位BE)`，RLE 按通道独立）。参考 `tools/decode_hdr.py`。
2. **Pillow/imageio/ffmpeg 打不开那 4 张 .hdr**——别浪费时间试。
3. **Windows 下 grep 报 "Invalid range end"**：改用 Python 正则或 ripgrep。
4. **curl SSL 错 `CRYPT_E_NO_REVOCATION_CHECK`**：用 pypi.org 或 CDN 直连绕过。
5. **curl 整页下载 heyzxz.me 超时**：用 `-r 0-200000` Range 请求取前段。
6. **CDN 对不存在的 `.dds` 返回 403 不是 404**：403 也算不存在。
7. **Write 工具参数为空会报 InputValidationError**：必须同时传 `file_path` 和 `content`。
8. **1.chunk.js 是单行压缩文件**：grep 无法分段显示，必须用 Python 提取特定片段。
9. **babylon 场景文件里的重力是 -9.81（Blender 默认值）**：运行时被物理模块的 -19 覆盖，复刻时**必须用 -19**。
10. **不要照抄 `docs/06` §8.2 的 `predict()` 伪码**：handler 保存/恢复用了同一变量（见 §2.5 第 3 条），照抄会导致预测一次后永久禁用前处理与出界回调。以 `1.chunk.js` 真码为准。
11. **`ri.serialize` 里有随机数兜底**：`t.push(-1-Math.floor(10*Math.random()))`，会让物理状态保存/还原不可复现。联机与回放都依赖它，**必须清掉**（M2.5）。
12. **不要为了「省带宽」去做确定性帧同步（lockstep）**：物理对执行顺序敏感 + 跨 JS 引擎浮点无位一致性。正确方案是「服务端权威 + 关键帧回放」，见 `docs/10` §5。

## 8. 下一步的具体动作

逆向阶段与架构决策阶段均已完成。接手后直接：

1. **先 Read `docs/10-CS架构与技术栈.md`**（架构决议总表，含 monorepo 目录结构、网络协议、里程碑调整）
2. Read `docs/08-复刻实施方案.md` 了解调参基线与原里程碑（注意：与 `10` 冲突时以 `10` 为准；其 §6「缺失资产替代方案」已作废）
3. 按 §3.1 的调整后顺序推进：**M0 → M1 → M2 → M2.5 → M3 → M4a → M4b → M4.5 → M5**
4. 每个里程碑开工前 Read 对应的核心文档（见 §3.1 表格）
5. ~~抓取 18 项缺失资产~~ —— ✅ **已完成（41/41）**，见 §3.3
6. 如需调试物理，参考 `docs/06` 的完整物理引擎文档（28KB）
7. 架构建模与外包拆分可调用 `codebase-design`；服务端权威与协议设计参考 `docs/10` §5 / §7

### 8.1 开工前的高优先级项 —— ✅ 已全部清零

| # | 项 | 状态 |
|---|---|---|
| 1 | 抓取 41 项资产 | ✅ 完成（41/41，见 §3.3） |
| 2 | 核验作者 GitHub 仓库与授权 | ✅ 完成（2026-10） |
| 3 | 确定目标浏览器 | 建议 Firefox + Chrome |

**GitHub 仓库核验结论（经 GitHub API 实测）**：

- 仓库 `https://github.com/heyzxz/all-about-pcol` **公开**（52 stars / 11 forks），但——
- ❌ **不含任何源码**：全部 10 个文件 = README + `.gitignore` + 8 张宣传图/截图
- ❌ **无许可证**：`license: null`，`LICENSE`/`LICENSE.md`/`LICENSE.txt`/`COPYING` 全部 404
- 最后推送 2018-06-12，此后未更新（仅元数据在 2026-09 被刷新过）
- README 确认游戏是 **WebGL + Babylon.js**（与逆向结论一致），并自陈「斯诺克规则需改进、部分物理参数需调」——**已整理成 `docs/07` §10 的改进方向清单（A1–A5，含逐条代码核验）**

🔴 **法律含义**：「公开可访问」≠「开源」。无许可证即**保留所有权利**，因此 `reverse/` 与 `assets/` **不得再分发**。

✅ **本项目定位已明确**（主人确认）：**个人学习/研究，不公开发布、不获利**。此定位下可继续开发。若将来要公开，须取得作者书面授权或全部资产重做。详见 `docs/09` §1.1。

---

# 附：工程进度（2026-10 更新，M0–M2 已完成）

> 上面 §1–§8 写于「文档阶段完成、准备动工」时。本节记录**实际开工后的进度**，
> 接手时先读本节，再按需回看 §1–§8。

## 9. 当前进度

| 里程碑 | 状态 | 产出 |
|---|---|---|
| **M0** 环境 | ✅ 完成 | 4 包 pnpm monorepo（`sim-core`/`protocol`/`server`/`client`），typecheck/lint/test 全绿 |
| **M2** 物理内核 | ✅ 完成 | 七步主循环、接触检测、岛式求解、休眠、CCD、击球、预测器、存档 |
| M1 渲染 | ⬜ 未开始 | — |
| M3 规则 | ⬜ 未开始 | — |
| M4a/M4b/M4.5 | ⬜ 未开始 | — |

**提交历史**（`https://github.com/ASen37/PCOL-Snooker-replica`）：

| 提交 | 内容 |
|---|---|
| `e987a74` | 逆向分析与 CS 架构决策（11 篇文档 + 41 项资产） |
| `17a32b0` | 4 包 monorepo 工程骨架（M0） |
| `0145a77` | 物理参数抽离 + 独立调参台；UDP 广播转扩展功能 |
| `a012a01` | README 修订 |
| `24a6c96` | 移除 `.vscode` 配置目录 |
| `43a3e3e` | 物理地基：碰撞网格加载器、接触池、岛管理器、求解器 |
| *(本次)* | **M2 完成**：World 主循环 / 接触检测 / 击球 / 预测器 / 存档 / 确定性 |

## 10. M2 期间新增的关键事实（务必先读）

M2 实现期从 `1.chunk.js` 又核出了 10 条原版事实，**已全部写入 `docs/06` §11**，其中三条会直接决定手感：

1. **尖头质量 = 0.15 kg**（不是 10）。配合尖头接触的 `friction = 0.9`，母球初速 = 杆头速度 / 11。满力 = **9.62 m/s**。
2. **力度曲线是二次的**：`(0.5 + 11p) × (3.2 + 6p)`。不要改成线性。
3. **休眠能量阈值**（`docs/06` §6.2 原文是 NaN）：`minEnergy = round(|g|·dt·(1−bias^dt)·0.5·1e3)/1e3 = 0.003`，`max = 4.5×min`，`wakeUp = 1.4×min`。

另有两条**修正了原版自身缺陷**的结论（见 `docs/06` §11.9 / §11.7）：出界阈值 `lowestPosition` 会算到袋道底面、岛式求解器内层循环不能省。

## 11. M2 的实现偏离（`docs/10` §15）

复刻版对原版做了 8 处**有意偏离**，全部记录在 `docs/10` §15，每条都有理由与影响范围。最重要的一条：

> **CCD 用「保守推进 + 均匀子步细分」替代原版的 TOI 栈**（`CcdPlanner`，原 `PendingStack` 已删除）。
> 原版在一步内按 TOI 反复切分时间轴，时序与 `handleRechecks`/`p2a` 交织，逆向资料不完整，
> 照抄残缺时序的风险高于收益。子步细分的保证是：**单子步位移 < 球半径 × 0.5 → 不可能漏检碰撞面**。

`docs/10` §15.2 还记了开发期真实踩到的 5 个 bug（台面不是静态体、岛式求解器内层循环漏写、`getCloseSpeed` 缓存、分离方向写反、杆头位置放反）——都很隐蔽，重写物理时值得先看一眼。

## 12. 测试护栏

`pnpm test` → **124 个测试全绿**（8 个文件）。物理相关的护栏在 `packages/sim-core/test/`：

| 文件 | 守什么 |
|---|---|
| `world.test.ts` | 静置不漂移 / 无球悬空 / 能停 / 满力不穿透 / **两次模拟逐位一致** / save-restore 逐位还原 / predict 不改世界 |
| `physics-ccd.test.ts` | TOI 闭式解、子步规划、休眠能量公式 |
| `physics-geometry.test.ts` | 凸多边形最近点（**幽灵接触**回归）、碰撞组编号 |
| `meshLoader.test.ts` | 碰撞网格规模与几何自洽 |

改物理代码后**必须**跑 `pnpm typecheck && pnpm lint && pnpm test`。

## 13. 调参台（已可用）

```bash
pnpm dev:params      # → http://127.0.0.1:5174/params-editor.html
```

独立页面、不进游戏 URI、只在本机可用。参数单一真相在 `packages/sim-core/src/params.ts`。
M2 之后新增了三组可调项：`ccd.*`、`shot.spinMaxTangent`，以及原本就有的物理常量。

⚠️ 调参台的预览是**刻意简化的沙盒**，只让参数改动可见，**不能替代手感评估**——真正的手感要等 M1 渲染出来后在游戏里评。

## 14. 下一步建议

**建议顺序：M1-1（最小渲染）→ M1（材质与探针）→ M3（规则）→ M4a/M4b/M4.5**

理由：M2 已经把「最难的部分」做完了，但**手感只有看到画面才能评**。而 M1-1（只加载 `.babylon` 场景 + 基础相机，不做材质精调）工作量小、能立刻验证两个还没实测过的假设：

1. `babylonjs@3.2.0` 是 **UMD only**（无 ESM 入口），Vite 下能否正常 work；
2. `.babylon` 里的**裸名纹理路径**（`pillars-com.jpg`）在 Vite 的静态托管下能否正确解析。

这两个假设一旦不成立，会连带影响 `docs/10` §4.3 的「用 3.2 起步」决策——所以**越早撞越好**。

---

# 附二：M1-1 进度（2026-10 更新）

> 承接「附：工程进度」。M1-1 = **渲染最小可用**（球桌场景 + 自由视角），
> 不做材质与光照（那是 M1-2）。

## 15. 当前进度

| 里程碑 | 状态 | 产出 |
|---|---|---|
| M0 环境 | ✅ | 4 包 monorepo |
| M2 物理内核 | ✅ | 七步主循环 / 接触 / 求解 / CCD / 休眠 / 击球 / 预测器 / 存档，124 测试 |
| **M1-1 渲染最小可用** | ✅ | **球桌房间可见 + 自由视角**，15 网格、7 贴图全部正常 |
| M1-2 材质与光照 | ⬜ 下一步 | `Pcol*` 材质、30 探针、非标准 HDR、22 球、球杆 |
| M3 / M4a / M4b / M4.5 | ⬜ | — |

**提交历史**追加：

| 提交 | 内容 |
|---|---|
| `d2eb568` | M2 完成：物理内核（主循环 / 接触检测 / 击球 / 预测器 / 存档） |
| `6cfd732` | README 项目状态更新到 M2 |
| *(本次)* | **M1-1 完成**：球桌场景 + 自由视角 + 渲染自检工具 |

## 16. 🔴 M1-1 最重要的一条：Babylon 3.2 只能经典 `<script>` 加载

**失败信息**：`Cannot read properties of undefined (reading 'CANNON')`

3.2.0 只有 UMD 产物，包装器第一行读 `this.CANNON`，而 **ES 模块里顶层 `this` 是 `undefined`**
（Vite 的 esbuild 预打包会把它包进严格模式函数）。**这不是配置问题，是根本性不兼容。**

解法：`index.html` 里一行经典 `<script src="/vendor/babylon.js">`（3.2.0 本来的用法）。
代价是放弃 tree-shaking（1.8 MB）；收益是**彻底绕掉 UMD/CJS 互操作风险**。

- 运行时值：`engine/babylon.ts` 的 `BABYLON`（读全局）
- 类型：同文件导出的 `BabylonNS`（`import type * as …`，编译后消失）
- **升级到 7/8 时只改 `engine/babylon.ts` + 删掉 script 标签与 `/vendor/` 映射**

详见 `docs/10` §16。

## 17. 渲染自检工具（M1 起的标准动作）

```bash
pnpm dev                                        # 另开终端
uv run python tools/smoke_render.py             # 开发服务器自检

pnpm --filter @pcol/client build
pnpm --filter @pcol/client preview --port 4173
uv run python tools/smoke_render.py --url http://127.0.0.1:4173/   # 生产产物自检
```

检查 7 项（启动完成 / 画布尺寸 / **画面非纯色** / 无 404 / 无未捕获异常 / 控制台干净），
并输出截图到 `tools/.smoke-out*/render-smoke.png`。

- Python 依赖用 **uv** 管理（`pyproject.toml` + `uv.lock` 已入库）：
  首次使用需 `uv sync`，浏览器用 `uv run playwright install chromium`
- `--allow-ws-failure`（默认开）：M4b 之前没有房间服务，忽略 `/ws` 连接失败；
  服务端就位后用 `--no-allow-ws-failure` 打开严格模式

## 18. M1-1 新增的踩坑（务必看）

1. **不要用 `drawImage(webglCanvas)` 判断有没有画面** —— WebGL 绘图缓冲在合成后就被清空了，
   页面内回读**永远是黑的**（即使开了 `preserveDrawingBuffer`），会报出「渲染失败」的假警报。
   **判定一律以 Playwright 的真实截图为准。** 开发期真的被这条误导过一次。
2. **`.babylon.manifest` 会 404** —— Babylon 加载场景时顺带请求的（增量加载用），原版 CDN 上也没有。
   已在 dev server 上直接回 `204`，避免它掩盖真正的资源问题。
3. **`.babylon` 里的贴图是裸名相对路径**，Babylon 按「场景文件同目录」拼 URL。
   本仓库按资产类别归档，所以 `/babylon/` 前缀必须**回退**到 `assets/texture/`
   （构建产物则按运行时 URL 布局输出，服务端零逻辑）。
4. **ESLint 会去扫 `.venv/`** —— 里面装着 Playwright 自带的 Node 驱动（上万个打包 JS），
   会让 `pnpm lint` 因「文件不在任何 tsconfig 工程内」而整体解析失败。已加进 `eslint.config.js` 的 ignores。

## 19. 下一步（M1-2 建议顺序）

按「先易后难、每步都能自检」排：

1. **22 个球 + 球杆**（程序化球体 + 已到手的 `StickAlpha`）——立刻能看到「球在桌上」
2. **`Pcol*` 材质**（`PcolMaterialBase.ts` 已留好骨架）——台呢 4 通道 + 色调映射
3. **光照探针**（30 探针球谐插值）
4. **非标准 HDR 解码**（`hdrTools.ts` + `tools/decode_hdr.py` 已有参考实现）

每一步之后都跑一次 `uv run python tools/smoke_render.py`，保证画面一直在。
`docs/05` 是这一阶段的完整参考。

---

# 附三：M1-2a 进度（2026-10 更新）

> M1-2a = **22 个球 + 球杆 + 台面材质**。自定义着色器与 IBL 属于 M1-2b/d。

## 20. 当前进度

| 里程碑 | 状态 | 产出 |
|---|---|---|
| M0 环境 | ✅ | 4 包 monorepo |
| M2 物理内核 | ✅ | 124 个测试 |
| M1-1 渲染最小可用 | ✅ | 球桌房间 + 自由视角 |
| **M1-2a 球 / 球杆 / 台面** | ✅ | **22 球 + 球杆 + 台呢绿 + 木框**，渲染自检 11 项全通过（dev 与生产产物） |
| M1-2b `Pcol*` 材质 | ⬜ 下一步 | `PcolCarpetMaterial` / `PcolDyIBLMaterial` 自定义着色器 |
| M1-2c 光照探针 | ⬜ | 30 探针球谐插值 |
| M1-2d 非标准 HDR + IBL | ⬜ | `hdrTools` |

**提交历史**追加：`d2eb568`(M2) → `6cfd732`(README) → `573ed35`(M1-1) → *(本次 M1-2a)*

## 21. 🔴 M1-2a 最重要的发现：台面在场景文件里**没有材质**

| mesh | 材质 |
|---|---|
| `TableInner`（台呢） | **（无）** → 运行时挂 `PcolCarpetMaterial` |
| `Frame`（木框） | **（无）** → 运行时挂 `PcolDyIBLMaterial` |
| `TableBot`（台身） | `Material.001`（`diffuse=[0,0,0]` 空占位） |

所以 M1-1 看到的「白得发亮的台面」**不是过曝，是材质缺失**（用的 defaultMaterial）。

**台呢的原始数值**（`1.chunk.js` ≈7960，已逐字抄进 `view/tableMaterials.ts`）：
`diffuseColor = Color3(0.008, 0.07, 0.015)`（台呢绿）、`carpet-tiled` ×30 level 0.8、
`toneMappingMode = 3`（ACES）。

**另一个反直觉点**：`GameLight` 不是房间环境光，原版把它改造成
**只照台呢的专用灯**（`includedOnlyMeshes=[TableInner]`、强度 20 → 60、角度 175°）。
房间完全靠烘焙贴图自发光呈现。

## 22. M1-2a 新增的踩坑

1. **对「没有贴图的材质」设 `disableLighting` 会让物体全黑**。
   原版能无脑全关，是因为它随后会给台面/木框换成 Pcol 材质；
   本工程在 M1-2b 之前那两块还是 defaultMaterial，关了光照就全黑。
   → 规则：只对**带烘焙贴图**的材质关光照。
2. **`GameLight.intensity = 60` 不能直接照搬到标准材质**：
   60 是喂给带 ACES 色调映射的 `PcolCarpetMaterial` 的；标准材质的光照项被硬夹到 1，
   60 倍会**直接饱和成纯白**。过渡版用 1.6，M1-2b 要改回 60。
3. **按原版把 `GameLight` 限定成只照台呢之后，木框没人照了**（原版靠 HDR 环境反射）。
   过渡期把木框也纳入那盏弱兜底光。
4. **`frame-diffuse` 本身是近黑色的深木纹**，所以围栏偏暗是**对的**，不要去「修亮」它。
5. **自检的取景也有坑**：正对母球后方会把相机放进球杆里（拍出过「只有一根黑杆」的图）；
   半径太小则母球与球杆出画。现在 `focusOnBalls()` 按「整张台都在画面内」取景。

## 23. 自检工具升级

`tools/smoke_render.py` 现在有 **11 项判据**，并且新增 4 条**自动断言**
（靠开发态暴露的 `globalThis.__pcol` 调试句柄读取）：

- 22 个球全部创建
- 球杆模型已加载
- 台面 / 木框材质与 `GameLight` 改造**均已生效**
- 场景美化 pass 处理了材质数 > 0

> 「材质 pass 有没有真的跑到木框上」这种事**光看截图判断不了**，
> 所以必须做成断言。生产构建不暴露调试句柄，这几项会自动跳过。

另：`--closeup`（默认开）会多拍一张**整张球台的特写** `render-smoke-closeup.png`，
用于人眼核对球色与球杆姿态。

## 24. 下一步（M1-2b 建议）

1. **`PcolCarpetMaterial`**（`PcolMaterialBase.ts` 已留骨架）
   - 4 通道：`diffuseBaseTexture` / `diffuseOverlayTexture` / `chaoticTexture`（法线扰动）/ `lightmapTexture`（R/G/B 三分量）
   - 3 种色调映射模式（默认 3 = ACES）
   - 落地后 `GameLight.intensity` **改回 60**
   - GLSL 原文在 `reverse/bundles/0.chunk.js`（`PcolCarpetMaterial` 的着色器字符串）
2. **`PcolDyIBLMaterial`**（球 + 球杆 + 木框）—— 依赖 `PcolHdrCubeTexture`，即 M1-2d
3. **`PcolLightProbeManager`**（30 探针，配置已在 `docs/05` §1.3 与 bundle 里）
4. **非标准 HDR 解码**（`tools/decode_hdr.py` 是可用的参考实现）

每步之后跑 `uv run python tools/smoke_render.py`，保证画面一直在、断言不掉。

---

## 25. 当前进度（2026-10 收口）

**测试总数 511**；`typecheck` / `lint` / 511 个测试 / 渲染自检 11 项 **全绿**。

| 里程碑 | 状态 |
|---|---|
| M0 工程骨架 / M1-1 场景 / **M2 物理内核** / M2.5 确定性治理 | ✅ |
| **M1-2 全部渲染材质**（台呢 / 木框 / HDR / 光照探针 / 球 / 球杆 / 球阴影） | ✅ |
| **M3 规则引擎**（日志 / 掩码 / 犯规 / 几何 / 重摆 / 跳球 / 裁定 / 状态机） | ✅ |
| M4a 客户端交互 / M4b 服务端权威 / M4.5 LAN 联机 | ⬜ 下一步 |
| AI（三个难度） | ⬜ M4 之后 |

文档：`docs/10` §18–§23（M1-2 的标定与修复记录）、`docs/07` §8–§9（规则判据来源与 M3 落地）、
`docs/11`–`docs/13`（三个 Pcol 材质的逆向规格）、`reference/pcol-snooker-enhancements/NOTICE.md`（第三方参考件出处）。

---

## 26. 🔴 M1-2 材质系列最重要的三条（下一位务必先读）

### 26.1 「用原版截图当基准 + 定量测量」是这一轮唯一有效的推进方式

复刻版与原版的**相机机位不同**，逐像素 diff 没有意义。做法是：

1. `tools/capture_reference.py` —— Playwright 打开**原版线上游戏**截图（唯一视觉基准；截图 gitignore）
2. `tools/sample_colors.py` —— 按**色相分类**统计区域颜色（与机位无关），比较均值/分位数
3. **「改一个数 → 渲染一次 → 量一次」**，一轮约 20 秒

**为什么必须这样**：这一轮反复出现「改了却不知道有没有生效」的僵局——
例如台面灯 intensity 从 60 改到 2.5 画面**看不出差别**，于是无法区分「假设错了」和「改动没生效」，
我因此得出了一个**完全错误的因果结论**（详见 `docs/10` §18.5）。
**给每次改动配一个数字，歧义就消失了。**

### 26.2 木框与球/球杆用的**不是同一个材质**（早期文档记错了）

| 物体 | 材质 | 需要光照探针？ |
|---|---|---|
| 木框 | `PBRMetallicRoughnessMaterial` + 标准 `HDRCubeTexture`（经纬全景） | ❌ |
| 球 / 球杆 | `PcolDyIBLMaterial` | ✅（第 3 个构造参数就是探针管理器） |

早期文档把 `baseTexture`/`metallic`/`environmentTexture`/`normalTexture` 记在
`PcolDyIBLMaterial` 名下——**那是错的**，它们只属于 `buildFrame` 的 PBR 材质。

### 26.3 🔴 球的 AO 贴图是**立方体贴图**，不是 2D 贴图

`ball-ao-new`（`bccbcdf0…png`）是 **128×768 = 6 个 128×128 面竖直堆叠的「立方体条带图」**
（与 HDR 同一套布局）。着色器里 AO 有**两条路径**，由 `AODIRECTUV == 10` 切换：

```glsl
#if AODIRECTUV == 10
  float ao = textureCube(aoSampler, normalW).r;                  // 立方体：按法线方向采样
#else
  float ao = toLinearSpace(texture2D(aoSampler, vAoUV).rgb).r;   // 2D：按 UV 采样
#endif
```

**当 2D 贴图用**（`isCube = false`）会走第二条路 → 用球面 UV 采样那张 6 块竖叠的图
→ 球面出现 **5~6 条横向条带**（母球最明显）。原版用别名 `U = PcolHdrCubeTexture` 加载它。

修复见 `docs/10` §22（含 `engine/ldrCube.ts` 的 LDR 条带切分与按 URL 后缀分派）。

---

## 27. M3 规则引擎的要点（下一位必读）

### 27.1 判据来源：第三方插件（出处**必须保留**）

`reference/pcol-snooker-enhancements/extension.js`，仓库
<https://github.com/1034701377-web/pcol-snooker-enhancements>，作者账号 `1034701377-web`，版本 0.2.6。
**版权归原作者**，仅作个人学习参考；许可证**未核实**（录入时无法访问 GitHub）。

**主人已决定：犯规判据以该插件的 WPBSA 2024-25 超集为准**（原版 `docs/07` §4 是基础集）。
所以每个移植函数上方都**逐字引用插件原文 + 行号 + 出处**——改动时不要删。

### 27.2 三条设计决策

1. **规则引擎只吃「击球前状态 + 日志 + 击球后状态」**，不直接读物理内部
   → 可单测、可回放，**服务端与客户端跑同一份代码 → 判罚必然一致**
2. **内核只加记录、不改物理**：M2 的确定性验收（同初始状态+同击球参数跑两次球位逐位一致）
   全程保持通过，并新增「开日志 vs 关日志逐位一致」等不变量测试
3. `respots` 等字段用**下标**（插件口径，15 颗同号红球只有下标能表身份），
   同时提供 `respotNumbers` 等球号平行通道

### 27.3 途中修掉的真缺陷：落袋与出界原先分不开

`checkOutOfBounds()` 原先只有「球心低于台面」一个信号，触发时**同时**计入
`pottedIndices` 与 `outOfBoundsIndices` → 抬头满力把球打过库边飞出去**会被记成落袋**
→ 规则层会把正常进球误判成 `Foul.OFF_TABLE`。

修法：球心越过台面那一刻的 `(x,z)` 到最近袋口 ≤ **0.22 m** 判落袋（阈值经 400+ 样本实测：
落袋 ≤0.2114 / 飞出 ≥1.3361）。

**一条被实测否掉的备选方案**：用「接触 `poly.pocket`/tunnel 面打标记」更贴原版，
但实测 **200+ 个真进球里约一半全程零接触**（球速快时一步跨过袋口，袋腔只在球下方），
单用必然漏判。否定结论已写进代码，免得后人重走。

---

## 28. 这一轮新增的踩坑清单

| 坑 | 症状 | 处置 |
|---|---|---|
| `docs/03` 说 HDR「扫描线从上到下，**但解码后需翻转**」（自相矛盾） | 立方体 6 个面**整体对调**，天花板灯被打到桌面方向 | 修正文档 + 去掉源头的翻转，并留 up/down 语义断言当护栏 |
| `docs/13` 的 cell `size` 常量与文档自己的公式矛盾 | x 方向归一化必然越界 | 回原包复核（`1.chunk.js` @232838），确认 `size` 是**每 cell 现场算的**，无全局常量 |
| 入库新目录（`reference/**`）忘了同步 eslint ignores | `pnpm lint` **整体报错**（文件不在任何 tsconfig 工程内） | 加 ignores；**教训：入库新目录时必须检查 `assets/**`/`reverse/**`/`docs/**` 那一串** |
| 按颜色分类的启发式指标会被新增高光物体污染 | 「木框」均值被球的高光拉高 1.8，误以为木框退化了 | **证明「某块没变」最硬的办法是把干扰物隐藏后比哈希**（前后 PNG SHA256 完全相同） |
| 相机 `lowerRadiusLimit = 0.8` | 诊断脚本设的小半径被夹回去，拍不到特写 | `tools/ball_zoom.py` 里临时放开限制（该工具已保留） |
| 3.2 的 `PrepareUniformsAndSamplersList` 签名与 d.ts 不一致 | 用**数组形式**且 defines 为 undefined 会 `TypeError`，**材质永远不就绪** | 用**对象形式**（所有字段都在对象里）；本工程 `PcolCarpetMaterial` 已核对安全 |

---

## 29. 下一步（建议顺序）

### 29.1 M4a 客户端交互（建议先做）

现在**还没有任何交互**（相机是轨道相机）。做完 M4a 就能真正打一杆、看到物理与规则跑起来，
而 M4b 是纯服务端的事——没有交互层就无法验证「打完一杆之后发生了什么」。

- **绕桌行走 + 蹲下瞄准**（主人明确要求**保留**，见 `docs/10` §6）
- 蓄力击球（原版参数在 `docs/07` / `sim-core/src/shot.ts`）
- 瞄准线 / 力度条 —— ⚠️ **原版这两样走的是 `table2d` 批处理 + `planebatch` / `powerview`
  两个 C 类着色器**（源码在 `assets/shader/`），球阴影就是这套系统画的，
  将来做瞄准线时答案在那里（见 `docs/10` §23.5）

### 29.2 M4b 服务端权威

接口已备好：`adjudicateShot()` / `advanceFrame()` / `respotOrdersFor()`。
服务端持有 `sim-core` 的世界与规则状态，收到客户端击球参数后自行模拟 → 判罚 → 广播关键帧。
`packages/server`、`packages/protocol` 骨架已在。

### 29.3 M4.5 LAN 联机

房间/座位、WebSocket 协议、关键帧播放器。方案：**服务端权威 + 关键帧**，不做 lockstep
（理由见 `docs/10` §5.1）。UDP 广播发现列为扩展功能、本期不做（主人 2026-10 确认）。

### 29.4 AI（三个难度，照原版）

主人要求**保留**。排在 M4 之后——AI 的决策要用规则（该打哪颗、斯诺克怎么解）。
原版难度参数与决策流程见 `docs/07` §6；⚠️ 原版有 15 处 `Math.random` 集中在 AI 决策，
本工程必须走 `sim-core/src/rng.ts` 的种子化 RNG（确定性红线）。

---

### 29.5 ⚠️ 画面待办（与 M4 并行，不进里程碑）

主人看画面时陆续提出的**视觉细节待办**，**统一登记在 `docs/10` §24「画面待办清单」**，
每条注明现象 / 影响 / 初步评估 / 该去哪儿找答案。**改动视觉细节前先看那一节。**

当前挂着 **1 条，优先级高**：

| # | 待办 | 优先级 | 初步评估 |
|---|---|---|---|
| 24.1 | 台呢上的**开球线**与 **D 形区白线**没有画（原版有） | **高** | 难度不高 |

🔴 **它与一个未解问题合流**：我们当前**有意禁用**了台呢的 `carpet-overlay` 贴图
（挂上会让台呢变纯绿 + 过曝，机制未查清，见 `docs/10` §18.5）。
**若那两条线正是画在这张贴图里的，则 §18.5 就从「可选」变成「必查」**——
建议把两件事**合并排查**：先确认贴图里有没有开球线与 D 区，再决定修 overlay 采样还是另画几何。
