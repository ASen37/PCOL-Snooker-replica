# 参考件：PCOL Snooker Rules Patch（油猴插件）

## 这是什么

一份**第三方**的 Tampermonkey 用户脚本，为**原版游戏**补充/加强斯诺克规则，
按 **WPBSA 2024-25 规则书**实现。

> 它不是本工程的产物，也不是原版游戏的一部分。
> **本工程只把它当作「规则判据的参考实现」**，见文末「我们用它做什么」。

## 来源与出处（**必须保留**）

| 项 | 值 |
|---|---|
| 仓库地址 | <https://github.com/1034701377-web/pcol-snooker-enhancements> |
| GitHub 账号 | **`1034701377-web`** |
| 脚本名 | `PCOL Snooker Rules Patch` |
| 版本 | **0.2.6** |
| `@namespace` | `local.pcol.rules` |
| 上游脚本直链 | `https://raw.githubusercontent.com/1034701377-web/pcol-snooker-enhancements/main/outputs/pcol-rules-patch.user.js` |
| 本仓库内文件 | `reference/pcol-snooker-enhancements/extension.js`（1666 行，104,534 字节） |
| SHA256 | `9D2069D583C3715453D46BFFB1256E33B012ACCCA8B8DCB6273FD7D826DCF585` |
| 许可证 | ⚠️ **未核实**——录入时本环境无法访问 GitHub（域名解析到非公网 IP），未能确认仓库是否声明 LICENSE。**版权归原作者**，本工程仅作个人学习/研究参考，不再分发 |

脚本头部自述（逐字）：

```
// @name         PCOL Snooker Rules Patch
// @namespace    local.pcol.rules
// @version      0.2.6
// @description  Snooker rules, century celebrations, custom practice layouts and stroke retry.
// @match        http://www.heyzxz.me/pcol/*
// @match        https://www.heyzxz.me/pcol/*
// @run-at       document-start
```

其内部注释注明判据依据：

```
/* PCOL rule helpers. x/z are cloth coordinates; y is height. No game mutation.
 * WPBSA 2024-25: definitions 17/20, play 3/7/8/11/12.
 * https://wpbsa.com/wp-content/uploads/2198_WPBSA-Rulebook-2024-25.pdf
 */
```

## 为什么值得参考

它与本工程**共享同一套坐标系约定**（`x/z` 是台呢平面坐标、`y` 是高度、球半径 `0.02625`），
而且它的规则核心是**纯函数、无游戏副作用**（`No game mutation`）——所以逻辑可以逐行对照移植。

它提供的判据是**原版的超集**（原版 `docs/07` §4 只有基础的几类）：

| 犯规码 | 位 | 含义 | 原版有吗 |
|---|---|---|---|
| `MISS` | 1 | 未先碰到目标球 | 部分 |
| `FIRST_HIT` | 2 | 先碰错球 | ✅ |
| `POTTING` | 4 | 非法进球（打进非目标球） | ✅ |
| `CUE_POTTED` | 8 | 白球落袋 | ✅ |
| `OFF_TABLE` | 16 | 球离开球台 | ❌ |
| `JUMP` | 32 | 非法跳球 | ❌ |
| `FREE_BALL_SNOOKER` | 64 | 利用自由球后留下斯诺克 | ❌ |
| `PUSH` | 128 | 推杆（贴球时把球推走） | ❌ |

另有原版没有的判定：`isSnookered` / `hasDirectHit`（**射线检测**判斯诺克）、
`evaluateJump`（轨迹采样判跳球）、`pinkRespotX`（粉球重摆落点）、
`remainingPoints` / `concessionStatus`（认输判定）。

## 我们用它做什么（以及**不**做什么）

✅ **参考它的判据与算法**，在本工程里写**独立的 TypeScript 实现**
（`packages/sim-core/src/rules/`），并在每个移植过来的函数注释里注明**出处与函数名**。
最终：犯规判据以**它的 WPBSA 超集**为准（主人 2026-10 决定）。

❌ **不使用**它的 UI 部分（世纪庆祝动画、自定义摆球编辑器、`hotseat` 热座模式）——
那些是插件自身的功能，不属于本复刻工程的范围。
（其中 `startHotseat` 的双人思路记一笔，M4.5 局域网双人时或可参考。）

## 维护提示

- 上游可能继续更新（当前 0.2.6）。若将来需要跟进，**先核对 SHA256**，
  确认差异后再决定是否更新本参考件与 `docs/` 的记录。
- 本文件、以及 `docs/14-规则判据与参考实现.md`，是这份参考件的**出处记录**，
  改动实现时**不要删掉出处**。
