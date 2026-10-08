# NOYES (PCOL - SNOOKER) 复刻项目

对网页游戏 [PCOL - SNOOKER](http://www.heyzxz.me/pcol/)（作者 Zhengxi Zhang / heyzxz）做的**逆向分析与复刻工程资料库**。

> 线上版本：`pcol_1_0_0`，资源 `Last-Modified: Wed, 20 Jun 2018 15:42:30 GMT`（S3 + CloudFront 托管）

---

## 原作者与原项目

> **本项目的全部技术成果都建立在原作者的劳动之上。原作品的代码、美术、模型、着色器版权均归原作者所有。**

| 项 | 信息 |
|---|---|
| **原作者** | **Zhengxi Zhang**（GitHub: [@heyzxz](https://github.com/heyzxz)） |
| **个人主页** | <http://www.heyzxz.me> |
| **原游戏** | **PCOL - SNOOKER**（又名 NOYES） |
| **在线地址** | <http://www.heyzxz.me/pcol/> |
| **官方仓库** | <https://github.com/heyzxz/all-about-pcol>（用于发布信息与收集反馈） |
| **官方 Wiki** | <https://github.com/heyzxz/all-about-pcol/wiki/Compatibility> |
| **原作技术栈** | WebGL + [Babylon.js](https://github.com/BabylonJS/Babylon.js) 3.2.0（深度定制）+ 完全自研的刚体物理引擎 |
| **原版发布** | 2018 年 6 月（资源最后修改时间 `2018-06-20`） |
| **参照版本** | `pcol_1_0_0` —— 经核验为**唯一且最终的线上版本** |

> 📌 **使用请认准原版**。访问上面的在线地址，游玩原作者作品。

---

## 项目状态

| 阶段 | 状态 |
|---|---|
| 逆向分析 | ✅ 完成（文档 `docs/01`–`07`；M2 期间又从 bundle 补核出 10 条事实，见 `docs/06` §11） |
| 资产归集 | ✅ 完成（41/41，`assets/`） |
| 架构决策 | ✅ 完成（文档 `docs/10`：CS 架构 + 局域网双人对战） |
| 工程骨架 | ✅ 完成（4 包 monorepo，M0） |
| 物理参数抽离 + 调参台 | ✅ 完成（`sim-core/src/params.ts` + 独立调参页面） |
| **物理内核实现** | ✅ **完成**（**M2**：主循环 / 接触检测 / 岛式求解 / CCD / 休眠 / 击球 / 预测器 / 存档） |
| **渲染最小可用** | ✅ **完成**（**M1-1**：球桌场景 + 自由视角） |
| **台呢材质** | ✅ **完成**（**M1-2b**：原版 `PcolCarpetMaterial` 自定义着色器已移植，并**对着原版基准截图标定**，ΔRGB ≤ 7） |
| **木框材质** | ✅ **完成**（**M1-2b-2**：原版 `PBRMetallicRoughnessMaterial` + `HDRCubeTexture` 环境反射，ΔRGB (+6.4, +1.4, −5.0)） |
| **HDR 解码 + 立方体贴图** | ✅ **完成**（**M1-2d**：非标准 RGBE 立方体条带解码 + `PcolHdrCubeTexture`，运行时实测浮点上传成功） |
| **光照探针** | ✅ **完成**（**M1-2c**：30 探针 / 8 cell 三线性插值 + DYAO，纯数学层可在 Node 单测） |
| **球 / 球杆材质** | ✅ **完成**（**M1-2d**：原版 `PcolDyIBLMaterial` 动态 IBL——球有了高光与明暗，球杆从纯黑剪影变成木纹杆身） |
| **规则引擎** | ✅ **完成**（**M3**：击球事件日志 + 落袋/出界判别 + 犯规码 + 射线判斯诺克 + 彩球重摆 + 跳球判定 + **核心裁定** + 局状态机；判据按 WPBSA 超集） |
| AI（三个难度） | ⬜ 未开始（M3 之后；docs/07 §6 已有原版难度参数与决策流程） |
| 服务端权威 / LAN 联机 | ⬜ 未开始（M4b / M4.5） |

> **测试总数 265**（物理内核 124 + HDR 解码 45 + 探针数学 39 + IBL 材质与管理器 57），
> `typecheck` / `lint` / 265 个测试 / 渲染自检 11 项 **全绿**。
>
> 渲染标定的方法：用 `tools/capture_reference.py` 抓**原版线上游戏**的截图作为唯一视觉基准，
> 再用 `tools/sample_colors.py` 按色相做**与机位无关**的区域颜色统计。
> 之所以要这样，是因为复刻版与原版的**相机机位不同**，逐像素 diff 没有意义。
> 详见 `docs/10` §18–§20。

**已通过的物理验收**（都不需要画面）：22 球位合法 · 静置 2 秒全部休眠且球位逐位不动 ·
轻推能停 · 满力（9.62 m/s）不穿库边 · **同初始状态 + 同击球参数跑两次逐位一致** ·
`save()`/`restore()` 逐位还原 · `predict()` 不改变世界状态。

**目标形态**：把原版「纯前端单机」改造为 **CS 架构 + 局域网双人对战**。详见 [docs/10-CS架构与技术栈.md](docs/10-CS架构与技术栈.md)。

---

## 版权与使用声明（务必先读）

本项目是**个人学习与技术研究性质**的逆向分析与复刻工程，**不用于任何商业用途**。

- **原作品版权**：PCOL - SNOOKER 的代码、美术资源、3D 模型、着色器等**全部归原作者 [Zhengxi Zhang (heyzxz)](https://github.com/heyzxz) 所有**。
- **无开源许可**：经核验，作者的公开仓库 [heyzxz/all-about-pcol](https://github.com/heyzxz/all-about-pcol) **既不含源码、也没有许可证文件**。按 GitHub 的约定，无许可证即**保留所有权利（All rights reserved）**，**不构成任何形式的授权**。详见 [docs/09 §1.1](docs/09-风险与待验证项.md)。
- **本仓库内容来源**（全部为技术研究所得，非原创）：
  - `reverse/` —— 从原线上服务抓取的**压缩后代码**（`0.chunk.js` = 定制版 BabylonJS 3.2.0；`1.chunk.js` = 游戏主逻辑）
  - `assets/` —— 从原作者 CDN（`cdn.heyzxz.me`）抓取的**原始游戏资源**（贴图 / HDR / 模型 / 着色器）
  - `docs/`、`analysis/`、`handover/` —— 本项目的**逆向分析文档**（这些才是本项目的产出）
- **请勿**将本仓库中的 `reverse/` 与 `assets/` 内容用于公开发布、再分发、二次销售或任何商业用途。
- 若原作者提出异议，本项目将**立即移除相关内容**。

> 换句话说：**这是一份技术研究笔记，不是可自由使用的开源素材库。** 如果你是来找可直接复用的代码或美术资源的，请不要这样做——请去支持原作者。

---

## 致谢

### 原作者

**[Zhengxi Zhang (@heyzxz)](https://github.com/heyzxz)** 使用自研物理引擎做出了手感出色的网页斯诺克，本项目的一切都建立在他的作品之上。**本项目的目标是学习其技术实现，而非替代或商用。**

### 分析与实现

本项目第一版**逆向分析**、**技术文档**由：*sensenova-6.8-flash-lite*实现，模型官网：[日日新 - 商汤科技大模型平台 | SenseNova](https://www.sensenova.cn/)

后续**逆向分析、技术文档、架构设计与代码实现** 由我的助手 **小鱼**（DeepSeek Harness / deepseek-flash）完成

---

## 目录结构

```
web-game/                      ← 仓库根 = pnpm workspace 根
├── README.md                  ← 本文件
├── package.json               pnpm workspace 根（含 typecheck / test / lint 脚本）
├── pnpm-workspace.yaml        工作区与构建脚本审批
├── tsconfig.base.json         共享编译选项（strict）
├── tsconfig.json              project references（4 个包）
├── eslint.config.js           ★ 含「内核零渲染依赖」红线规则
├── vitest.config.ts
│
├── packages/                  ★ 代码（4 个包）
│   ├── sim-core/              物理内核 + 规则 + 数据（零渲染依赖，两端共用）
│   │   ├── src/math/          Vec3 / Mat3 / EPSILON
│   │   ├── src/physics/       body / contact / solver / ccd / predictor / World / setup
│   │   │   ├── geometry.ts    凸多边形最近点（堵掉「幽灵接触」）
│   │   │   ├── sleep.ts       休眠能量阈值（原版是动态计算的 NaN）
│   │   │   ├── ccd/           TOI 数学 + 保守推进规划器（替代原版 TOI 栈）
│   │   │   └── meshLoader.ts  碰撞网格 JSON → 66 个静态多面体
│   │   ├── src/rules/         犯规码 / 球号掩码 / SnookerRules（std-sno）
│   │   ├── src/data/          球位 / 台面库边 / AI 难度 / 球杆规格
│   │   ├── src/ai/            AIController（服务端侧）
│   │   ├── src/shot.ts        ★ 新增件：语义击球参数 → strokeVars（服务端重建）
│   │   ├── src/rng.ts         ★ 新增件：种子化 PRNG（替代 15 处 Math.random）
│   │   ├── src/trace.ts       ★ 新增件：关键帧（联机同步 + 回放格式）
│   │   └── test/              124 个测试（常量 / 数学 / 随机 / 网格 / 几何 / CCD / 世界）
│   ├── protocol/              网络协议：消息定义 + 编解码（两端共用）
│   ├── server/                Node 服务端：房间 / 权威模拟 / 广播 / LAN 发现
│   └── client/                浏览器：BabylonJS 渲染 / FPC 相机 / 关键帧播放
│       ├── src/engine/        Pcol* 材质、hdrTools（非标准 RGBE 解码）
│       ├── src/view/          GView（纯渲染）、FPC（相机与回合解耦）
│       ├── src/net/           WebSocket 客户端、TracePlayer
│       ├── src/input/         击球输入（客户端唯一网络入口）
│       └── src/assets/        资源 manifest（MD5 三方映射）
│
├── docs/                      ★ 项目文档（从这里开始读）
│   ├── README.md              文档导航
│   ├── 01-逆向发现摘要.md
│   ├── 02-资产清单与映射.md
│   ├── 03-资源解码逆向笔记.md
│   ├── 04-架构与运行时.md
│   ├── 05-渲染方案.md
│   ├── 06-物理引擎.md
│   ├── 07-规则与AI.md         §10 是原版未完成部分的改进方向
│   ├── 08-复刻实施方案.md
│   ├── 09-风险与待验证项.md
│   └── 10-CS架构与技术栈.md    ★ 架构决策（CS 化 + 局域网双人对战）
│
├── assets/                    ★ 从 CDN 抓到的游戏资源（**41/41 齐全，见 docs/02 §6**）
│   ├── texture/               A 类 MD5 名 15 项 + B/C 类裸名 8 项 = 23 项
│   ├── babylon/               3D 场景（主场景 602 KB + 球杆模型 35 KB）
│   ├── hdr/                   环境贴图（4 张，非标准 RGBE，见 03 文档）
│   ├── shader/                自定义 GLSL 着色器（planebatch / powerview）
│   ├── config/                tiger-club-sno-rgb.json（物理碰撞网格）
│   └── page/                  入口页级的加载图标与开场背景
│
├── reverse/                   从 CDN 抓到的线上代码（复刻最重要的参考）
│   ├── page/                  入口页 index.html / index.css / index.js
│   └── bundles/               webpack 分包
│       ├── 0.chunk.js         魔改 BabylonJS 3.2.0（引擎 + Pcol* 扩展类）1.87 MB
│       └── 1.chunk.js         游戏主逻辑（自研物理 / 规则 / UI / 资源 manifest）333 KB
│
├── tools/
│   ├── decode_hdr.py          HDR 解码器（唯一能打开那 4 张 .hdr 的脚本）
│   ├── fetch_missing_assets.py  资源抓取（幂等，带 HEAD/GET 长度交叉校验）
│   ├── verify_assets.py       资源校验（magic bytes + 实际像素尺寸）
│   ├── reconcile_assets.py    资产落位对账（验证与 docs/02 口径一致）
│   ├── params-editor.html     物理参数调参台（独立页面，pnpm dev:params）
│   └── smoke_render.py        ★ 渲染自检（Playwright，见「渲染自检」）
│
├── pyproject.toml             Python 侧依赖（uv 管理，目前只有 Playwright）
├── uv.lock                    锁定 Python 依赖版本（保证自检可复现）
│
├── handover/
│   └── handoff.md             交接文档
│
└── analysis/
    ├── 原始技术分析.md         最初凭观察写的第一版技术分析（部分结论已被修订）
    └── hdr-preview/           4 张 HDR 的可视化预览（Reinhard 色调映射）
```

> **关于目录结构的一处偏离**：`docs/10` §1.3 原本设计的是 `pcol-cs/packages/...` 这种
> **再嵌一层**的结构。实际实现改为**扁平布局**——`packages/` 直接放在仓库根。
> 原因：`assets/`、`reverse/`、`docs/` 都已在仓库根，若再嵌一层，所有相对路径都要加深，
> 而 `docs/02` 的三方映射与 `tools/*.py` 的校验都依赖现有目录口径。
> **包名与内部结构完全按 `docs/10` 执行，只有外层目录位置不同。**

## 开发命令

```bash
pnpm install          # 安装依赖（Node ≥ 22，pnpm ≥ 9）
pnpm typecheck        # tsc -b（4 个包的引用式构建）
pnpm test             # vitest（124 个测试，含物理确定性与验收判据）
pnpm lint             # eslint（含内核依赖红线）
pnpm dev              # Vite 开发服务器（游戏客户端，:5173）
pnpm dev:server       # 服务端（tsx watch，:7777）
pnpm dev:params       # ★ 物理参数调参台（独立本机工具，:5174）
pnpm build            # 构建全部包
```

## 渲染自检（M1 起）

M1 有两个**无法靠单元测试证明**的假设：
BabylonJS 3.2.0（只有 UMD 产物）在 Vite 下能否工作、以及 `.babylon` 场景里的
裸名贴图能否解析。这两件事只有真的在浏览器里跑一遍才能确认。

```bash
# 1. 另开一个终端起开发服务器
pnpm dev

# 2. 跑自检（Playwright 无头浏览器）
uv run python tools/smoke_render.py
```

它会检查 11 项并给出两张截图（`tools/.smoke-out/render-smoke{,-closeup}.png`）：
启动是否完成、画布尺寸、**画面是否非纯色**（区分「渲染成功」与「黑屏」）、
是否有 404 资源、是否有未捕获异常、**22 个球是否都创建了**、
球杆是否加载、**台面/木框材质与灯光改造是否生效**、场景美化 pass 是否跑了、
控制台是否干净。

验证**生产产物**同样可以跑（更能说明问题——它走的是哑静态服务器）：

```bash
pnpm --filter @pcol/client build
pnpm --filter @pcol/client preview --port 4173
uv run python tools/smoke_render.py --url http://127.0.0.1:4173/
```

> ⚠️ 自检的像素判定基于**真实截图**，不是 `drawImage(webglCanvas)`——
> WebGL 的绘图缓冲在合成后就被清了，页面内回读会拿到全黑，
> 那会报出「渲染失败」的**假警报**（开发期真的踩过）。详见脚本头部注释。

### VS Code 用户提示

仓库**不含** `.vscode/` 配置（单人项目，共享编辑器设置没有收益）。若要自动格式化，
请**自行**本地创建 `.vscode/settings.json`（已被 `.gitignore` 忽略）：

```json
{
  "editor.defaultFormatter": "esbenp.prettier-vscode",
  "editor.formatOnSave": true
}
```

> ⚠️ 注意：`.prettierignore` 只排除了 `reverse/` `assets/` `analysis/` `handover/`。
> **`docs/` 下的 11 篇手写文档不在排除名单内**——如果打开 `formatOnSave`，
> 保存文档时 Prettier 会按 100 列重排，把表格与紧凑排版打散、产生大量无意义 diff。
> 只想格式化代码的话，建议改用按需触发（`Shift+Alt+F`）而不是保存即格式化。

## 物理参数调参台

物理参数（重力、弹性、摩擦、求解器、CCD、击球塞杆、预测器、休眠）全部抽离到
`packages/sim-core/src/params.ts`，并配有一个**独立的本机调试页面**：

```bash
pnpm dev:params
# → http://127.0.0.1:5174/params-editor.html
```

- **独立页面**：不进游戏 URI、不进游戏构建产物，只在本机跑
- 改参数**立刻**在页面内的简化沙盒里看到效果（撞墙回弹、停下时间、下沉弧线）
- 支持导出 / 复制 / 导入 JSON，`localStorage` 自动保存
- 标注了哪些参数是**刻意偏离真实值**的（重力 `-19`、球-球弹性 `0.985` 等）
- M2 新增两组可调项：`ccd.*`（防穿透子步细分）与 `shot.spinMaxTangent`（**旋转强度的总开关**）

> ⚠️ 页面里的沙盒是**简化模型**（1 球 + 4 面墙），只用于让参数改动可见。
> M2 已完成，但**手感评估仍要等 M1 渲染出来之后**在真实球桌上做——
> 沙盒里看不出走位与塞杆效果。设计说明见 [docs/10 §14](docs/10-CS架构与技术栈.md)。

## 阅读顺序建议

| 阶段 | 文档 |
|---|---|
| 先读 | `docs/01` 逆向发现摘要（10 分钟建立全局认知） |
| 再读 | `docs/02` 资产清单 → `docs/03` 解码笔记（把资源搞懂） |
| 动手前 | `docs/06` 物理引擎 + `docs/07` 规则与 AI（复刻的核心难点；`07` §10 是**原版未完成部分的改进方向**） |
| 定架构 | `docs/10` CS 架构与技术栈（**目标形态以此为准**） |
| 开工 | `docs/08` 复刻实施方案（环境、目录、里程碑；与 10 冲突时以 10 为准） |

## 目标形态（2026-10 决议）

原版是纯前端单机。复刻版将改造为 **CS 架构 + 局域网双人对战**：

- **前端**：Web（BabylonJS），非桌面 GUI
- **服务端**：Node + `ws`，**服务端权威 + 关键帧回放**（不做确定性帧同步）
- **物理内核**：抽成零渲染依赖的 TypeScript 包，服务端与客户端共用
- **单机模式**：走本地独立 Node 进程，与联机共用 100% 代码路径
- **保留**原版绕桌行走与蹲下瞄准；不显示对手角色模型

详见 [docs/10-CS架构与技术栈.md](docs/10-CS架构与技术栈.md)。

## 一句话结论

这不是「BabylonJS + Cannon.js」的常规组合——**引擎是深度魔改的 BabylonJS 3.2.0，物理引擎是 100% 自研的刚体模拟**（岛式接触求解 + CCD + 休眠系统），渲染靠烘焙 lightmap + 自研光照探针 + 两张自定义着色器。复刻的核心工作量在**物理手感**和**规则判定**，不在渲染。详见 `docs/01`。
