/**
 * 第一人称控制器（FPC，M4a 实装）。
 *
 * 来源：docs/04 §3.5（`Xe` FPC、`Ke` 水平 look、`Ze` 竖直 look、`ni` 身体状态）、
 *       docs/05 §4.3–4.4（相机模式与人物控制器）、docs/10 §6（相机与回合解耦）
 *
 * ## ⚠️ CS 架构的核心决议（docs/10 §6）
 *
 * **相机是纯本地对象，永不进入网络协议。**
 *
 * 原版 FPC 是 `STATE_STAND ↔ STATE_AIM` 两态，其中 AIM 隐含「我能出杆」。
 * 联机版必须拆成**两个正交维度**：
 *
 * ```
 * 维度 A（本地，永远可动）：  STAND  ↔  AIM        ← 随时可切
 * 维度 B（权威，服务端下发）： MY_TURN / OPPONENT_TURN
 * ```
 *
 * **出杆可提交的充要条件**：`维度A == AIM && 维度B == MY_TURN`
 *
 * 其余所有时间，玩家可以绕桌走、蹲下、贴台面看球。
 *
 * ## 2026-10 从 `1.chunk.js` 逆向出的原版行为（本文件逐项对齐）
 *
 * ### 1. 人物控制器常量（`1.chunk.js` @361，逐字抄录）
 *
 * ```js
 * const _ = { camera: { fov: .88, minZ: .01 },
 *             personController: { eyeStandHeight: 1.7, eyeSquatHeight: 1,
 *                                 innerTrackRadius: .38 } };
 * ```
 * 另有场景配置 `trackInfo: { radius: 2.05, scaleX: 1.55 }`（@6721）。
 *
 * ### 2. 🔴 原版**没有自由 WASD 行走**
 *
 * 这是最容易想当然的一点。主控制组的键表（`1.chunk.js` @126066 附近）是：
 *
 * ```js
 * "68|39": { down: () => { this._fpc.orbit(void 0, 1) }, up: () => { this._fpc.orbit(void 0, 0) } },  // D | →
 * "65|37": { down: () => { this._fpc.orbit(1, void 0) }, up: () => { this._fpc.orbit(0, void 0) } },  // A | ←
 * "87|38": { down: () => { const t = this._fpc; t.active && t.gotoState1() } },                      // W | ↑ = 进 AIM
 * "40|83": { down: () => { this._fpc.gotoState0() } },                                               // ↓ | S = 回 STAND
 * ```
 *
 * 也就是说：**「绕桌行走」是沿着一条固定椭圆轨道的一维移动（A/D 或 ←/→）**，
 * `W/↑` 与 `S/↓` 是「蹲下瞄准 / 站起来」，不是前后走。
 * 行走轨道由 `orbit()` 驱动角速度，参数在 `ni.orbit()`：
 *
 * ```js
 * orbit(t, e) { let i = this._orbitDirs;
 *   void 0 !== t && (i[0] = t ? 1 : 0), void 0 !== e && (i[1] = e ? 1 : 0),
 *   this._orbitSpd.to(.0018 * (i[1] - i[0])); return this }
 * ```
 * 惯性 `_inertia = .82`，位置为
 * `x = center.x + cos(angle)*radius*scaleX`、`z = center.y + sin(angle)*radius`
 * ——即**椭圆轨道**。STAND 用 track0（绕**球桌中心**，radius 2.05 / scaleX 1.55），
 * AIM 用 track1（绕**母球**，radius = innerTrackRadius = 0.38 / scaleX 1）。
 *
 * ### 3. 眼高与姿态
 *
 * `ri`（verticalCtl）：
 * ```js
 * reset(t, e) { this._eyeStandHeight = t; this._squatDeltaH = e - t; ... }   // (1.7, 1)
 * update(t, e, i) { ...; e = (1 - e) * n.renderedRatio; i.y = this._eyeStandHeight + e * this._squatDeltaH }
 * ```
 * 即 `eyeY = 1.7 + (1 - stateRatio) * squatRatio * (1.0 - 1.7)`：
 * **站立态 + 按住蹲下键 → 1.0 m；瞄准态恒为 1.7 m 的「身体高度」**——
 * 但瞄准态的**眼睛**由 `Ui`（headCtl，@112070）单独算出：
 *
 * ```js
 * this._locOrigX = 0, this._locOrigY = .12, this._locOrigZ = 0;
 * reset(t) { this._locOrigX = -t; ... }        // t = innerTrackRadius = 0.38
 * _updateLocs(t) { let e = t / wi; ... }        // wi = -.9 → angleV ≥ 0 时 e 恒为 0
 * ```
 * 而相机最终位置（@157348）是
 * ```js
 * s.Vector3.LerpToRef(n /* bodyPosition *\/, a.position /* headCtl *\/, i /* stateRatio *\/, this._camera.position)
 * this._camera.lockedTarget.copyFromFloats(r.x + a.lookAtOffset.x*i, r.y + a.lookAtOffset.y*i, r.z + a.lookAtOffset.z*i)
 * ```
 * 所以**瞄准态的眼睛 = 母球球心 + R(angleH, angleV) · (−0.38, +0.12, 0)**，
 * 亦即「站在母球后方 0.38 m、比球心高 0.12 m，看着母球」——
 * 眼高约 `0.88 + 0.02625 + 0.12 = 1.026 m`，正是原版「贴台面瞄准」的视角。
 *
 * ### 4. 瞄准方向由「站位」决定，不由鼠标决定（同样容易想当然）
 *
 * `Ci._updateKissProps()` 里 `_angleH = atan2(-a, r) + π`，其中
 * `r = ctlPoint.x - targetPoint.x`、`a = ctlPoint.z - targetPoint.z`，
 * `ctlPoint` = `setCtlPoint(bodyPosition.x, bodyPosition.z)`（**人的站位**），
 * `targetPoint` = 母球。也就是**球杆永远沿着「人 → 母球」这条线**：
 * 玩家靠**绕母球转（A/D）**来选瞄准方向，鼠标只负责「转头」（`moveSideLookAt`），
 * **不改杆的方向**。本文件如实保留这一设计。
 *
 * ### 5. 力度 / 杆法 / 仰角（原版数值，逐字）
 *
 * | 项 | 原版行为 | 出处 |
 * |---|---|---|
 * | 初始力度 | `activate()` 里 `this.strokePower = .5` | @117448 |
 * | 力度范围 | setter 里 `t>1?1:t<0?0:t`，即 **0..1** | @1160x |
 * | 滚轮调力度 | `i.strokePower += 5e-4 * t`（`t` = 归一化后的 deltaY） | @1268x |
 * | 滚轮归一化 | `deltaY * (1 + 39 * deltaMode)` | @776xx |
 * | Alt+滚轮调仰角 | `i.moveStickAngleV(2e-4 * -t)` | @1268x |
 * | 仰角范围 | `_angleVRange = { min: 0, max: .25 * Math.PI }` | @101968 |
 * | Alt+拖动加塞 | `i.moveStickTip(-t, -e)` | @1268x |
 * | 加塞灵敏度 | `moveLocTip(8e-5 * t, 8e-5 * e)` | @110152 |
 * | 加塞死区 | `|t/e| > 1.5 → e = 0；< 1/1.5 → t = 0`（十字形，一次只能一个方向） | @110152 |
 * | 塞杆极限 | `maxTipOffset = min(.6 * ballRadius, .99 * (ballRadius - midRadius))` → **0.6 R** | @103746 |
 * | `C` 清塞 | `clearStickTip(state === STATE_AIM)` | @1268x |
 *
 * ### 6. 本文件**有意偏离**原版的地方（都在注释里标了）
 *
 * | 项 | 原版 | 本实现 | 理由 |
 * |---|---|---|---|
 * | `W/↑` 进瞄准的开关门控 | `ss: READY`（只有轮到你时才能蹲下） | **永远可切** | docs/10 §6.2 主人已拍板「维度 A 永远可动」；「能不能出杆」改由 `canSubmitShot()` 单独把关 |
 * | 帧率 | `Ke`/惯性/角速度都是**每帧**语义 | 按 `dt * 60` 归一 | 原版 60fps 硬假设；归一后高刷屏手感一致 |
 * | 仰角 → `aimPitch` | 原版把 `angleV` 灌进球杆变换，由 `TipContact` 求解出球方向 | **1:1 映射为 `ShotParams.aimPitch`** | 原版那条完整链路（球杆变换 → 尖头弹簧 → 冲量）在本工程由 `sim-core/shot.ts` 的「偏角击打」模型承担（见该文件的方法 A/B 对照）。**这是标定点，不是逐字复刻点** |
 * | ~~两条轨道共用一个角度~~ | 原版每条轨道各有 `angle`，切轨时投影（`ei`/`ti`） | **2026-11 已按原版改成两条轨道各一个角度**（见下方「问题 1 修复」） | 「共用一个角度」这个简化正是「反复蹲下/起身相机自己漂走」的根因 |
 *
 * ---
 *
 * ## 2026-11 线上原版实测（本轮把相机机制彻底核实了一遍）
 *
 * 打开 <http://www.heyzxz.me/pcol/>（PRACTICE 模式），注入探针读
 * `BABYLON.Engine.Instances[0].scenes[0].activeCamera`（名字就叫 `defCam`，
 * `TargetCamera`，`fov .88` / `minZ .01`，与 `camera` 配置逐字一致）。
 *
 * ### 1. STAND：相机在椭圆轨道上，**注视点固定在台面上**
 *
 * | 项 | 实测 |
 * |---|---|
 * | 相机位置 | `(−3.1775, 1.7, 0)` = `(cx + cos(π)·2.05·1.55, eyeStandHeight, cz + sin(π)·2.05)` |
 * | `lockedTarget` | `(0, 0.93625, 0)`，其中 `0.93625 = 0.88 + 0.02625 + 0.03` |
 * | 按 A/D 绕桌 1.5 s | 相机沿椭圆走（`x/(2.05·1.55)`、`z/2.05` 的模长恒为 **2.05**），`lockedTarget` **不动**（Δ ≤ 0.003 m，且那点残差是弹簧还没收敛完） |
 *
 * 也就是说：**绕桌行走只动相机位置，注视点一直是台面上那个点。**
 *
 * ### 2. AIM：相机贴到母球后方，注视点 = 母球上方 0.03
 *
 * | 项 | 实测（母球 `(−1.04, 0.90625, −0.145)`） |
 * |---|---|
 * | 相机位置 | `(−1.42723, 1.03989, −0.1466)` ⇒ `eye − cue = (−0.38723, +0.13364, −0.0016)` |
 * | `lockedTarget` | `(−1.04, 0.93625, −0.145)` ⇒ 母球的 `(x, z)` + `0.93625` 高度 |
 *
 * 这两条本文件都用原版同款公式复算过，**逐位吻合**（见 `aimEye` / `aimBasis` 注释）。
 *
 * ### 3. 球杆与相机**共用同一组角度**（问题 3 的根因）
 *
 * 原版 `Ei.update()` 里有一句 `a.setAngles(this._stickCtl.angleH1, this._stickCtl.rotationZ1)`：
 * 球杆的 `angleH` / `rotationZ` 被**原样灌进相机头**。而球杆自己的世界矩阵
 * （`Ei.render`，@111436）与相机头的矩阵（`Ui.update`，@114200）是**同一个公式**。
 * 所以「球杆局部 +X == 相机视线方向」是构造性成立的。
 * 实测两处横向夹角：`0.000°`（球杆 +X 与相机 forward 在水平面上的投影完全重合）。
 *
 * ⚠️ 本工程**原来**用 `root.rotation.y = atan2(dir.z, dir.x)` 摆杆，
 * 而 Babylon 的 `Matrix.RotationY(θ)` 把 `+X` 映到 `(cosθ, 0, −sinθ)`
 * （`rotation.y = θ` 的复合矩阵首行 = `(cosθcosφ, sinφ, −cosφsinθ)`），
 * 于是杆在 ±Z 方向被镜像了——这就是主人看到的「有时候球杆不和视角绑定」。
 *
 * ### 4. 出杆后：相机**不跟母球**，球杆抬起并在 ~2.0 s 后消失
 *
 * 原版 `_launchShot`（@130443）确实有 `t.follow(cueBall)`，但：
 * - **相机位置**来自 `Lerp(bodyPosition, headCtl.position, stateRatio)`，
 *   `_strokToStandUpDelay = .5` 一到就 `gotoState0()`，1.2 s 补间走完
 *   `stateRatio` 归零 ⇒ 相机回到**站立轨道**，此后一动不动；
 * - `follow()` 只影响**注视点**，而且那条弹簧极慢。
 *
 * 逐帧实测（PRACTICE 开球，50 ms 采样，母球最终滚到 `(−1.31996, −0.63189)`）：
 *
 * | t | 相机位置 | 注视点 | 球杆可见 |
 * |---|---|---|---|
 * | 0 | `(−1.42634, 1.03989, −0.11879)`（瞄准位） | `(−1.038, 0.93625, −0.145)` | true |
 * | 897 ms | `(−1.43339, 1.08306, −0.11831)` | `(−0.972, 0.93625, −0.150)` | true |
 * | 1750 ms | `(−3.12417, 1.68989, −0.00362)`（正在起身） | `(−0.783, 0.93625, −0.162)` | true |
 * | 2145 ms | **`(−3.1775, 1.7, 0)` 站立轨道** | `(−0.671, 0.93625, −0.172)` | **false** |
 * | 2145 → 22190 ms | **完全不动** | 缓慢漂移到 `(−1.31996, 0.93625, −0.63189)` 后停住 | false |
 *
 * 结论：**相机位置在 ~2.1 s 后彻底静止**，母球再滚 7 s 也不跟；
 * 球杆在 1.75 s 时还看得见（已经立起来了），到 2.145 s 已经 `isVisible = false`。
 * 逐字对应 `Ei.render` 的 `if (0 === this._stateRatio) t.isVisible = !1`。
 *
 * ## 本轮相对原版的**有意偏离**（唯一一处）
 *
 * 原版 `_launchShot` 里的 `t.follow(cueBall)` 会让注视点在 ~19 s 内**极慢地**
 * 漂到母球最终停下的位置（见上表最后一列）。本工程**不实现这个 follow**：
 * 主人明确要求「出杆后相机不许跟随母球」，而这条漂移在观感上
 * 就是「镜头自己在慢慢转」。其余（位置回轨道、球杆抬起后隐藏）逐字照做。
 *
 * ---
 *
 * ## 2026-11 第二轮：两个相机 bug 的修复（本轮）
 *
 * ### 问题 1：反复「蹲下瞄准 → 起身」时相机自己一小段一小段地漂走
 *
 * **实测**（`tools/_drift_probe.py --case stand-drift-repeat --cycles 8`）：
 * 每按一次 W+S，相机沿站立椭圆挪 0.266 → 0.105 → 0.042 → …（每轮约乘 0.39），
 * 8 轮共 0.44 m，几何收敛后停住。
 *
 * **根因**：上面那张表里被我标成「有意偏离」的那一行——**两条轨道共用 `trackAngle`**。
 * 起身时 `alignStanceWithAim()` 拿 `currentEye()`（此刻 `stateRatio` 还是 1，
 * 所以那是**瞄准眼**：母球后方 0.38 m 的点）投影到站立椭圆求角，把一个
 * 「近似但不等」的角度写回 `trackAngle`，于是每轮往返都构成一次
 * `θ_{n+1} = angle(cue − 0.38·u(cue − E(θ_n)))` 的**不动点迭代**。
 *
 * **原版怎么做的（本次回包核实，`1.chunk.js`）**：
 *
 * ```js
 * class ni {                                    // 人物控制器（@92100 附近）
 *   constructor(t, e) { … this._angularSpd = 0, this._inertia = .82,
 *     this._tracks = [new $e, new $e],          // ← 两条轨道，各有自己的 angle
 *     this._activeTrackIndex = -1, this._ctlPoint = new kt, … }
 *   update(t, e, i) {                           // t = 轨道号, i = 输出位置
 *     let n = this._tracks[t], r = this._orbitSpd;
 *     …
 *     if (0 !== this._angularSpd) { this._ctlPointsDirty = !0;
 *       … n.angle += (1 + n.scaleX*t − t) * this._angularSpd * i }
 *   }
 * }
 * const ti = (t, e, i, s, n) => { n.angle = Math.atan2(s - e, i - t) };
 * const ii = (t, e, i, s) => {                 // 站立轨道上的「人位」（ctlPoint）
 *   let n = t.center, r = n.x + Math.cos(t.angle)*t.radius*t.scaleX,
 *       a = n.y + Math.sin(t.angle)*t.radius, o = e.center,
 *       l = Math.atan2(a - o.y, r - o.x),      // 从母球看向人位的角度
 *       h = o.x + Math.cos(l)*e.radius*e.scaleX, c = o.y + Math.sin(l)*e.radius;
 *   i.set(r, a), s.set(h - r, c - a) };
 * ```
 *
 * 也就是说：
 * - **进瞄准**：`aimTrack.angle = atan2(人位.z − 母球.z, 人位.x − 母球.x)`，
 *   其中「人位」是**站立轨道上的控制点**（`ii` 的输出，与站姿同源）
 *   —— 本工程的 `alignAimWithStance()` 逐字照做；
 * - **站立轨道的 `angle` 在「进瞄准」这一步里只被读、不被写**；
 * - 只有在**瞄准态按了 A/D**（`_angularSpd ≠ 0`）之后，原版才会重算控制点并在
 *   切回站立轨时用 `ei()` 把新朝向投回椭圆。
 *
 * ⚠️ **出瞄准必须取近交点**：控制点恒为 `cue + 0.38·u(θa)`，而站立站位 S 就在同一条
 * 射线上，所以「射线与站立椭圆的**出射点**（近交点）」就是 S 本身，
 * `angleToCenter(S)` 还原原角度 ⇒ `ti ∘ ei = id` ⇒ **往返幂等**。
 * 实测：取远交点时不绕圈会得到比原值偏 **2.93 rad（≈168°）**的角度（身体被甩到桌心对面），
 * 那正是主人报的「漂移」。本文件照此取近交点（`originalEiStandAngle(cue, 'near')`）。
 * 唯一在逐字 `ei` 之外加的是一层**逐位幂等护栏**：本次瞄准没绕过母球时直接不改写
 * `trackAngle`（避免 `cos/sin → 解二次 → atan2` 的浮点往返把 `π` 变成 `−π + 2e-16`）。
 *
 * ### 问题 2：母球移出视野后蹲下瞄准，视角**瞬移**（一帧跳 20.19°）
 *
 * **根因**：`lookToAimPoint()` 用了 `snapLook()`（同时写 `lookTarget` 与 `lookCurrent`），
 * 而原版 `gotoState1(t)` 在**按 W 的那条非 immediate 路径**上是：
 *
 * ```js
 * gotoState1(t) { if (this._state !== Ni.STATE_AIM) { this._state = Ni.STATE_AIM;
 *   let e = this._horizonCtl.getAimPoint(), i = this._stateTransitionTween;
 *   … t ? (i.end(),   this._lookAtCtl.lookTo(e.x, e.y, !0), this._headCtl.resetSideLookAt(!0))
 *       : (i.play(),  this._lookAtCtl.lookTo(e.x, e.y, !1), this._headCtl.resetSideLookAt(!1)) } }
 * lookTo(t, e, i) { this._lookAtCtl.lookTo(t, e, i) }        // i = immediate
 * ```
 *
 * `!1` ⇒ `Xe.to(t)` = **只写目标值**，由每帧弹簧把 `crt` 追上去（`Ze` 每帧吃 25% 误差）。
 * 所以原版是「注视点目标一次指到母球，镜头分多帧转过去」——**有过渡**。
 * 本文件现在照做：`lookToAimPoint()` 只写 `lookTarget`。
 *
 * ### 顺带更正的一处「假复刻」
 *
 * 原 `setLocalState(STAND)` 里调了 `alignLookWithAim()`，注释声称对应
 * 「`gotoState1` 里那句 `lookTo(母球)` 已经把站立注视点写成母球位置」。
 * 回包核实：**原版 `gotoState0(t)` 根本不碰 `_lookAtCtl`**——
 *
 * ```js
 * gotoState0(t) { if (this._state !== Ni.STATE_STAND) { this._state = Ni.STATE_STAND;
 *   let e = this._stateTransitionTween; e.needsUpdate || this.emit(Vi.STATE_CHANGE_START),
 *   t ? e.pause(0) : e.reverse() } … }
 * ```
 *
 * 起身时 `stateRatio = 1`，Pose 用的完全是瞄准那一路（`aimLook*`），`lookCurrent` 无从影响画面，
 * 所以这句瞬移是**无作用的死代码**；本轮删掉它，让「起身」与「进瞄准」语义各自干净。
 *
 * ---
 *
 * ## 2026-11 第四轮：主人问题 4「转动视角时，不易停下来，一种阻尼比较小的感觉」
 *
 * ### 1. 先把原版量准（线上逐帧实测，Playwright + `scene.onBeforeRenderObservable`）
 *
 * | 原版 200 px（0.5 m）注视点阶跃 | 实测值 |
 * |---|---|
 * | 首 5 帧步长 | `0.03250000, 0.04663750, 0.05067481, 0.04939961, 0.04555103` |
 * | 峰值步长 | 第 **3** 帧（**缓入**形状） |
 * | 到 50 / 90 / 99 / 99.9% | **6 / 16 / 29 / 42** 帧 |
 * | 精确归零 | 第 **49** 帧（`eps = 3e-4` 吸附） |
 * | 过冲 | **0**（两个实特征值 0.839181 / 0.595819） |
 *
 * 与解析公式逐位吻合（`v₁ = damping·(1−bias)·gain·e₀ = 0.5·0.5·0.26·0.5 = 0.0325`）。
 *
 * ### 2. 🚨 勘误：上一轮「`Ze` 临界稳定、|λ|≈0.99998、会过冲」是**错的**
 *
 * 漏了 `crt += _v *= damping` 里的 `damping`（详见 `ZE_L1/ZE_L2` 的复算注释）。
 * 正确 |λ|max = **0.8392**（gain=.26）/ **0.8476**（gain=.25），**单调零过冲**。
 * ⇒ 上一轮「为了避免过冲而自创一阶指数」的理由不成立，本轮改回**忠实移植 `Ze`**。
 *
 * ### 3. 🚨 本轮找到的**真 bug**：`Ke(15, .001)` 的 eps 吸附被整个漏掉
 *
 * 「转动视角」在本工程有**两条路**，而偏差大的是**第二条**：
 *
 * | 路径 | 原版 | 本工程改前 | 结论 |
 * |---|---|---|---|
 * | ①鼠标拖动 → 注视点弹簧 | 50/90/99% = 6/16/29 帧 | 2/8/16 帧 | **我们比原版快**（偏差是「形状」，不是「停不下来」） |
 * | ②A/D 绕桌 → `trackAngle` | 松手后额外转 **5.36°**（线上实测）/ 28 帧停住 | 额外转 **7.75°** / 69 帧停住 | **我们比原版多飘 69%~76%、停住慢 2.4 倍** |
 *
 * 主人说的「转动视角不易停下来」几乎可以确定是**②**：原版
 * `_orbitSpd = new Ke(15, .001)` 的 `Xe.eps = 0.001` 会在误差落进 1e-3 时
 * **直接吸附到目标**（`crt = tgt`、`needsUpdate = false`），
 * 而本工程原来只写了 `orbitSpeed += diff / 15`，于是它按 `(14/15)ⁿ` 无限渐近、
 * **永不归零**，每帧继续给 `angularSpeed` 灌值 ⇒ 惯性尾巴被拉长一倍以上。
 * 本轮按原版补上这句吸附（见 `orbitSpeedEps`），并加了 `orbit-release` 探针看住它。
 *
 * ### 4. 本轮的实现与开关
 *
 * - **注视点阻尼**：默认**逐字移植 `Ze`**（`bias=.5`、`gain=.26`、`damping=.5`、`eps=3e-4`），
 *   形状是「缓入 → 第 3 帧峰值 → 缓出 → 精确吸附停机」；
 *   一阶指数的老实现保留在 **`?look=exp`**（或构造参数 `{ lookDamper: 'exp' }`）后面，
 *   供主人 A/B 对比手感。
 * - **帧率无关**：原版 `Ze.update()` **不吃 `dt`**（每帧一次迭代，60 fps 硬假设）。
 *   本工程用状态矩阵的**分数次幂** `M^(dt·60)` 推广（`zeAdvance()`，Cayley–Hamilton），
 *   而 `dt` 恰好 `= 1/60` 时走**原版逐字**的那一步 ⇒ **60 fps 下与原版逐位相同**
 *   （`test/fpcCamera.test.ts` 用 `Object.is` 逐帧钉死）。
 * - **绕桌轨道**：补上 `Ke` 的 `eps = 0.001` 吸附，60 fps 下同样与原版逐位相同。
 *
 * ### 5. ⚠️ 判据变更（父代理 2026-11 第四轮重新 bless）
 *
 * 上一轮那条「`aim-enter` 前 5 帧必须**单调递减**、第 0 帧 3.540°」的判据
 * **描述的是一阶指数的形状，不是原版的形状**，已作废。原版进瞄准第 0 帧的
 * 视角变化线上实测只有 **0.0822°**（我们的旧实现是 3.540°，比原版猛 43 倍！），
 * 步长峰值同样在第 3 帧。现在真正的不变量是：
 *
 * - **不许一帧跳完**（原始 bug 是单帧跳 20.186°）：单帧跳变 < 总行程的 11%、
 *   过渡跨 ≥ 10 帧；
 * - 逐帧阶跃响应与原版 `Ze` 的解析公式**逐位对齐**（Node 单测，不依赖浏览器）。
 *
 * ### 6. 补做：`ai._followSpd` 的**增益补间**（父代理 §7.6 批准）
 *
 * 原版 `1.chunk.js` @95689：
 * ```js
 * this._followSpd = new j(t => { e.x.gain = t.gain, e.y.gain = t.gain, e.z.gain = t.gain })
 *   .reset({ gain: .05 }, { gain: .26 }, q.defaultEase, .35).end()
 * ```
 * - `q.defaultEase = t => t`（**恒等/线性**，@10307）⇒ `gain(u) = 0.05 + 0.21·clamp(t/0.35,0,1)`；
 * - 触发点**只有两个程序化 look**：`gotoState1`（按 `W` 进瞄准）与
 *   `resetLookAt`（按 `R`，= `lookTo(origin.x, origin.z, !1)`）；
 * - `moveLookAt`（鼠标拖动）**不碰**它 ⇒ 拖动时 `gain` 恒为此刻的补间值（稳态 0.26）。
 *
 * **这才是进瞄准「缓入」的真正来源**：补间期间 `gain` 从 0.05 起步，
 * 头几帧 `Ze` 几乎不动。逐字复刻后，进瞄准第 0 帧的注视点位移从
 * `0.065·e₀`（常驻 gain）降到 `0.015·e₀`（60 fps 下 `gain(1 帧) = 0.06`）——
 * 恰好是**原版在 60 fps 下**的值。
 */

import { PLAY_AREA, type ShotParams } from '@pcol/sim-core';

/** 维度 A：本地交互状态（对应原版 `Ni` 状态机的两态） */
export const FpcState = {
  /** 站立：可绕桌行走、旋转视角 */
  STAND: 0,
  /** 瞄准：贴台面瞄准，可调力度、杆法、仰角并出杆 */
  AIM: 1,
} as const;

export type FpcStateValue = (typeof FpcState)[keyof typeof FpcState];

/**
 * 维度 C（**新增**）：决策等待态。
 *
 * ⚠️ 来源：docs/10 §7.1 的架构影响分析。
 * A1（犯规后对手选择权）与 A4（声明目标色）会引入额外的决策停顿。
 * 本期不实现这两个改进项，但状态机先留位。
 */
export const DecisionState = {
  /** 无需决策 */
  NONE: 0,
  /** 本地需要做决策（如选择目标色） */
  LOCAL_PENDING: 1,
  /** 等待对手做决策 */
  REMOTE_PENDING: 2,
} as const;

export type DecisionStateValue = (typeof DecisionState)[keyof typeof DecisionState];

/**
 * 人物控制器常量。
 *
 * 🔴 逐字来自 `1.chunk.js` @361 的 `personController` 与 @6721 的 `trackInfo`。
 * `eyeSquatHeight` 在原版里写作 `1`（不是 `1.0`，数值相同）。
 */
export const PERSON_CONTROLLER = {
  /** 站立时眼睛高度（米） */
  eyeStandHeight: 1.7,
  /** 蹲下时眼睛高度（米） */
  eyeSquatHeight: 1,
  /** 绕母球行走的内轨半径（瞄准态） */
  innerTrackRadius: 0.38,
  /** 绕桌行走的椭圆轨道半径（站立态，`trackInfo.radius`） */
  trackRadius: 2.05,
  /** 椭圆轨道的 X 方向拉伸（`trackInfo.scaleX`） */
  trackScaleX: 1.55,
} as const;

/**
 * 瞄准态「相机头」的常量。
 *
 * 🔴 逐字来自 `1.chunk.js` @111800 的模块级常量：
 * ```js
 * const wi = -.9, Ri = -.3, ki = .08, Pi = -.2, Di = .3, Li = .35, Oi = 1e-5;
 * ```
 * 以及 `Ui._updateLocs` 里的用法（见 `aimEye` 的注释）。
 */
export const AIM_HEAD = {
  /** `wi = −.9`：仰角 → 前后位移比例的除数（`e = angleV / wi`） */
  elevationToLocRatio: 0.9,
  /** `Ri = −.3`：眼睛沿杆轴方向的额外后退量系数（`_locX = _locOrigX + Ri * e`） */
  locXPerElevation: -0.3,
  /** `Li = .35`：仰角超过这个比例后才开始抬高眼睛 / 给注视点加竖直偏移 */
  lookAtYKnee: 0.35,
  /** `Di = .3`：注视点竖直偏移系数（`lookAtOffset.y = Di * e`） */
  lookAtYPerElevation: 0.3,
} as const;

/** 相机与姿态的其余可调量（全部有 bundle 出处，见文件头表格） */
export const FPC_TUNING = {
  /** 轨道角速度目标值（弧度/帧 @60fps）：`_orbitSpd.to(.0018 * (b - a))` */
  orbitSpeed: 0.0018,
  /** 轨道速度的跟随步长（原版 `Ke(15, .001)` 的 `step = 15` 帧） */
  orbitSpeedStep: 15,
  /** 角速度惯性（每帧乘 0.82，原版 `_inertia = .82`） */
  orbitInertia: 0.82,
  /** 角速度归零阈值（原版 `Math.abs(this._angularSpd) < 1e-4`） */
  orbitStopEps: 1e-4,
  /**
   * 轨道角速度**目标**的吸附阈值（原版 `Ke(15, .001)` 的第 2 个参数 → `Xe.eps`）。
   *
   * 🔴 逐字来自 `1.chunk.js` @92299：
   * ```js
   * this._orbitSpd = new Ke(15, .001)
   * class Ke extends Xe {                                   // @89486
   *   constructor(t, e) { super(e); this.step = t || 9, this.maxSpeed = 0 }
   *   update() { let i = this.tgt - this.crt; this.needsUpdate = !1;
   *     Math.abs(i) < this.eps ? this.crt = this.tgt               // ← 吸附！
   *       : (t = i / this.step, …, this.crt += t, this.needsUpdate = !0);
   *     return this.needsUpdate } }
   * ```
   * ## 🚨 这是 2026-11 第四轮找到的**真 bug**（主人问题 4「转动视角不易停下来」）
   *
   * 本工程原来把这个 `eps` **整个漏掉**了，于是 `orbitSpeed` 只会按 `(14/15)ⁿ`
   * 无限渐近、**永远不归零**，而它每帧还在往 `angularSpeed` 里灌：
   *
   * | 按下 D 90 帧后松手 | 原版 | 本工程（改前） |
   * |---|---|---|
   * | `_orbitSpd` 归零 | 第 **9** 帧 | **永不**（浮点长尾） |
   * | `_angularSpd` 归零 → 彻底停住 | 第 **29** 帧（0.48 s） | 第 **69** 帧（1.15 s） |
   * | 松手后**额外转过**多少角度 | **4.41°** | **7.75°**（多 76%） |
   *
   * 而 `A/D 绕桌` 就是本工程里**真正意义上的「转动视角」**（轨道角一变，
   * 视线方向就跟着摆）。所以主人那句「转动视角时不易停下来、阻尼比较小」
   * 大概率说的是**这一条**，而不是鼠标拖注视点那条（那条我们反而比原版收敛快）。
   */
  orbitSpeedEps: 0.001,
  /** STAND ↔ AIM 过渡时长（秒）：`resetBase(Power1.easeInOut, 1.2)` */
  stateTweenSeconds: 1.2,
  /** 蹲下/站起过渡时长（秒）：`resetBase(Power1.easeInOut, .6)` */
  squatTweenSeconds: 0.6,
  /** 仰角上限（弧度）：`_angleVRange.max = .25 * Math.PI` */
  elevationMax: 0.25 * Math.PI,
  /** 瞄准态眼睛相对母球球心的局部偏移（原版 headCtl `(-innerTrackRadius, .12, 0)`） */
  aimEyeBack: -0.38,
  aimEyeUp: 0.12,
  /** 转头灵敏度：调用方 `moveLookAt(.0025 * dx, .0025 * dy)` */
  lookSensitivity: 0.0025,
  /** 瞄准态侧向转头限幅：`_locLookAtOffset[0].clamp(.7 * -Math.PI, .7 * Math.PI)` */
  sideLookClamp: 0.7 * Math.PI,
  /** 瞄准态「眼睛到注视点」的距离范围：`clamp(.3 * innerTrackRadius, 1)` / 默认 0.38 */
  lookDistMin: 0.3 * 0.38,
  lookDistMax: 1,
  /** 侧向转头对 lookAt 偏移的增益（`moveSideLookAt` 里乘 0.5） */
  sideLookGain: 0.5,
  /**
   * 瞄准态侧向转头弹簧的参数：`new Ze(.4, .25, .5, .001)`（headCtl 构造，`1.pretty.js` @3724，
   * 逐字 `this._locLookAtOffset = [new Ze(.4, .25, .5, .001), new Ze(.4, .25, .5, .001)]`）。
   *
   * 与站立注视点弹簧（`lookZe*`，`Ze(.5,.26,.5,3e-4)`）是**两套不同参数**：
   * bias .4（站立 .5）、gain .25（站立 .26）、eps 1e-3（站立 3e-4）。
   */
  sideZeBias: 0.4,
  /** 侧向弹簧 gain 终值（`_lookAtSpd.reset({gain:.01},{gain:.25}, Power1.easeIn, .5).end()`） */
  sideZeGain: 0.25,
  /** 侧向弹簧 damping（同样作用在每帧**增量**上，见 `lookZeDamping`） */
  sideZeDamping: 0.5,
  /** 侧向弹簧 eps（`Ze` 的吸附停机阈值；1e-3 rad ≈ 0.057°） */
  sideSnapEps: 0.001,
  /** 侧向 gain 补间 `_lookAtSpd` 的起点（`.01`）与时长（`.5` s）；缓动 `Power1.easeIn`（u²） */
  sideGainFrom: 0.01,
  /** `_lookAtSpd` 时长（秒） */
  sideGainSeconds: 0.5,
  /** 加塞灵敏度：`moveLocTip(8e-5 * t, 8e-5 * e)` */
  spinSensitivity: 8e-5,
  /** 加塞死区比例：`|t / e| > 1.5` */
  spinAxisRatio: 1.5,
  /** 塞杆极限 = `min(.6R, .99(R - midRadius))`，球杆规格下取前者 */
  spinMaxOffsetFactor: 0.6,
  /** 滚轮调力度的步长：`strokePower += 5e-4 * deltaY` */
  powerWheelStep: 5e-4,
  /** Alt+滚轮调仰角的步长：`moveStickAngleV(2e-4 * -deltaY)` */
  elevationWheelStep: 2e-4,

  /** 相机仰角的视觉平滑时间常数（秒）：0.04 ≈ 60fps 下 2~3 帧收敛 */
  visualElevationTau: 0.04,
  /** 初始力度：`activate()` 里的 `strokePower = .5` */
  defaultPower: 0.5,
  /**
   * 拖动转视角的「纵向额外增益」。
   *
   * 🔴 逐字来自 `1.chunk.js` @96423 的 `lookAtCtl.moveLookAt`：
   * ```js
   * moveLookAt(t, e, i) { const s = i.forward, n = i.side, r = this._eyeTarget;
   *   let a = (e *= 1.5) * s.x + t * n.x, o = e * s.z + t * n.z;
   *   r.x.move(a), r.z.move(o) }
   * ```
   * 也就是**纵向拖动的位移是横向的 1.5 倍**。
   */
  lookVerticalGain: 1.5,
  /**
   * 注视点相对台面的抬升（米）。
   *
   * 🔴 逐字来自 `lookAtCtl.reset(t, e, i, s, n, r)` 里的 `l.y = e + r + .03`，
   * 其中 `e` = 台面高度、`r` = 球半径。实测原版：`0.88 + 0.02625 + 0.03 = 0.93625` ✔
   */
  lookAtHeight: 0.03,
  /**
   * 注视点阻尼的**时间常数**（秒）——**只给 `?look=exp` 那条回退路径用**。
   *
   * ## 为什么注视点必须过一层阻尼（M4b 问题 B 的修复）
   *
   * 原版 `lookAtCtl._eyeTarget.x/y/z` 是三个 `Ze(.5,.25,.5,3e-4)`（@95451）——
   * 一类**每帧积分**的二阶阻尼量：`crt` 是渲染值、`tgt` 是目标，
   * `moveLookAt()` 只改 `tgt`（`_directMove`），`update()` 每帧把 `crt` 朝 `tgt` 推。
   * 于是**画面更新率与鼠标事件率解耦**：事件多密多疏，注视点都是每帧走一小步。
   *
   * 本工程原来是「在 `moveLook()` 里直接写注视点，`updatePose()` 直接读」，
   * 于是屏幕上的视角**只有鼠标事件来的时候才动**——一边按 D 走（位置逐帧积分、平滑）
   * 一边拖鼠标（注视点逐事件阶跃）时两路输入的时间粒度不一致，就是主人看到的顿挫。
   *
   * ## 2026-11 第四轮：这条一阶指数已经是**回退路径**，默认走忠实 `Ze`
   *
   * 上一轮用一阶指数 `crt += (tgt-crt)·(1-exp(-dt/tau))` 替代原版 `Ze`，理由是
   * 「`Ze` 临界稳定、|λ|≈0.99998、会过冲振荡」。**那个复算是错的**（漏了
   * `crt += _v *= damping` 里的 `damping`；见 `lookZeDamping` 的注释），
   * 而且实测原版的形状（缓入 + 第 3 帧峰值）与一阶指数（首帧就吃 25%）明显不同。
   *
   * 现在默认 `lookDamper = 'ze'`（逐字移植），这条 `tau` 只在
   * **`?look=exp`**（或构造参数 `{ lookDamper: 'exp' }`）时生效，供主人 A/B 对比手感。
   * `tau = 0.058 s` 即 60 fps 下每帧收敛 `1 - exp(-1/(60*0.058)) = 25.0%`。
   */
  lookSpringTau: 0.058,
  /**
   * 忠实 `Ze` 的三个构造参数（`1.chunk.js` @95451）。
   *
   * ```js
   * class Ze extends Xe {                                   // @89778
   *   constructor(t, e, i, s) { super(s);                    // s → Xe.eps
   *     this.bias = t || .5, this.gain = e || .2, this.damping = i || .45, this._v = 0 }
   *   update() {
   *     this.needsUpdate = !1
   *     let t = this.tgt - this.crt
   *     return Math.abs(t) < this.eps
   *       ? (this._v = 0, this.crt = this.tgt)                       // ← 吸附 + 停机
   *       : (this._v = this.bias * this._v + (1 - this.bias) * (this._v + t * this.gain),
   *          this.crt += this._v *= this.damping,                    // ← 注意 damping 作用在**增量**上
   *          this.needsUpdate = !0),
   *       this.needsUpdate
   *   }
   * }
   * ```
   *
   * ⚠️ `gain` 取 **0.26 而不是 .25**：`ai` 的构造里有一句
   * `this._followSpd = new j(t => { … .gain = t.gain }).reset({gain:.05},{gain:.26}, defaultEase, .35).end()`
   * ——那条补间 `.end()` 之后 `_eyeTarget[*].gain` 被**每帧**改写成 **0.26**。
   * 线上实测反查（`Ze` 的第一次迭代 `v₁ = damping·(1−bias)·gain·e₀`）：
   * 0.5 m 阶跃的实测首帧步长 `0.03250000 = 0.5 × 0.5 × 0.5 × 0.26 × 0.5` ⇒ **gain = 0.26** 逐位吻合。
   */
  lookZeBias: 0.5,
  /** `Ze` 的 `gain` **终值**（= `_followSpd.end()` 之后的常驻值 0.26，见上） */
  lookZeGain: 0.26,
  /** `Ze` 的 `damping`（作用在**每帧增量**上，不是作用在 `crt` 上） */
  lookZeDamping: 0.5,
  /**
   * `ai._followSpd` 那条**增益补间**的起点与时长（`1.chunk.js` @95689）。
   *
   * ```js
   * this._followSpd = new j(t => { let e = this._eyeTarget;
   *       e.x.gain = t.gain, e.y.gain = t.gain, e.z.gain = t.gain })
   *   .reset({ gain: .05 }, { gain: .26 }, q.defaultEase, .35).end()
   * ```
   * 三个关键事实（都已回包逐字确认，不是猜的）：
   *
   * 1. **缓动是恒等（= 线性）**：`q.defaultEase = function (t) { return t }`（@10307）。
   *    ⇒ `gain(u) = 0.05 + 0.21·u`，`u = clamp(t / 0.35, 0, 1)`。
   *    （`W.update()` 里 `uneaseRenderedRatio = e / duration`、`render(ease(ratio))`。）
   * 2. **只被「程序化 look」触发**：`lookTo(t, e, i)` 的 `!1` 分支
   *    `s.x.tgt !== t && s.z.tgt !== e && this._followSpd.play(0)`（@96441）。
   *    `moveLookAt`（鼠标拖动）**不碰** `_followSpd`（除非正在 `follow`），
   *    所以拖动期间 `gain` 就是此刻的补间值（稳态 0.26）。
   * 3. **两个入口都走它**：`gotoState1`（按 W 进瞄准，@117876）与
   *    `resetLookAt`（按 `R`，@118800 = `lookTo(origin.x, origin.z, !1)`）。
   *
   * ⚠️ 这条补间**才是**进瞄准手感的关键：补间期间 `gain` 从 0.05 线性爬升，
   *    所以进瞄准的头几帧注视点几乎不动（缓入），0.35 s 后才回到 0.26 的常驻手感。
   *    本工程第四轮之前完全没有它，这正是我们 `aim-enter` 第 0 帧偏大的原因。
   */
  followSpeedFrom: 0.05,
  /** `_followSpd` 的时长（秒） */
  followSpeedSeconds: 0.35,
  /** 原版补间完成判据用的机器精度（`1.chunk.js` @11193 的 `const G = 1e-6`） */
  tweenEpsilon: 1e-6,
  /**
   * `Ze` 的 `eps`（= 构造第 4 参 `3e-4`，一路传到 `Xe.eps`，@87832 `this.eps = t || .1`）。
   *
   * 这就是原版**「能停下来」的机制**：`|tgt − crt| < 3e-4 m` 时直接 `crt = tgt`
   * 并置 `needsUpdate = false`；此后 `ai.update()` 里那句
   * `i[s].needsUpdate && i[s].update()` 连 `update()` 都不再调用 —— **状态彻底冻结**。
   *
   * ⚠️ 诚实记录：这个阈值在 1280×720 / 视距 ≈3.4 m 下只相当于 **0.14 px**
   * （1 px ≈ 4.2e-3 m），也就是说它**只在画面早已看不出在动之后**才触发。
   * 它是「停机」机制，不是「手感」机制（见报告里的三列对照）。
   */
  lookSnapEps: 3e-4,
  /**
   * 进场时的站立轨道角（弧度）。
   *
   * 🔴 逐字来自 `1.chunk.js` @165150 附近的玩家控制器进场：
   * ```js
   * s[i].gPlayerIndex === a ? s[i].syncEnter(e, Math.PI) : s[i].syncEnter(e, t.position)
   * ```
   * **本地玩家恒为 `Math.PI`**（别的玩家才用「相机当前位置」投影）。这个值一路传到
   * `ni.reset(..., r = 0, a = angle)` 的 `_tracks[0].angle = Math.PI`。
   * 也就是原版走进 PRACTICE 时相机在椭圆的 **−X 端点** `(−3.1775, 1.7, 0)`，
   * 而不是 +X 端点——这正是「进场的那次 reset」里我们原来缺的一项。
   */
  enterTrackAngle: Math.PI,
} as const;

/**
 * 注视点阻尼的实现方式（**运行时 A/B 开关**，2026-11 第四轮）。
 *
 * | 值 | 实现 | 怎么开 |
 * |---|---|---|
 * | `'ze'`（**默认**） | 逐字移植原版 `Ze(.5,.26,.5,3e-4)` | 什么都不用做 |
 * | `'exp'` | 上一轮自创的一阶指数阻尼（`tau = 0.058 s`） | URL 加 **`?look=exp`**，或构造时传 `{ lookDamper: 'exp' }` |
 *
 * 为什么要开关：忠实 `Ze` 与原一阶指数的**起步形状完全不同**
 * （`Ze` 首帧只吃 6.5% 的误差、第 3 帧才到峰值；一阶指数首帧就吃 25%），
 * 手感差异肉眼可辨。主人要对 A/B，所以两条路都留着。
 *
 * > 🔶 **这是「有意保留的双实现」，不是残留代码。**
 * > 主人（2026-11 第四轮）拍板：两条路都做出来、由他亲手 A/B 之后**再删掉不要的一边**。
 * > 在此之前**不要**以「死代码」为由删任何一条；要删的时候一起删掉
 * > `lookSpringTau` / `lookDamper` / `readLookDamperModeFromLocation()` 与对应单测。
 * > 开关只改注视点的阻尼核，**不影响任何其它行为**；默认（`ze`）路径只多一次
 * > `=== 'exp'` 的字符串比较。
 */
export type LookDamperMode = 'ze' | 'exp';

/** 从 URL 查询串读 A/B 开关：`?look=exp` → 回退到一阶指数；其余一律忠实 `Ze` */
function readLookDamperModeFromLocation(): LookDamperMode {
  try {
    const loc = (globalThis as { location?: { search?: string } }).location;
    return loc && /[?&]look=exp(?:&|$)/.test(loc.search ?? '') ? 'exp' : 'ze';
  } catch {
    return 'ze';
  }
}

/**
 * `Ze` 的离散状态矩阵与它的特征值（模块级常量，`FPC_TUNING` 一变就跟着变）。
 *
 * ## 复算步骤（上一轮那句「|λ|≈0.99998 ⇒ 临界稳定」的**勘误**）
 *
 * `Ze.update()` 里 `crt += _v *= damping` 是「先乘 `damping` 再加」，
 * 也就是**增量被 `damping` 缩放**。记 `e = tgt − crt`、`v = _v`：
 * ```
 * v' = damping · [ v + (1 − bias)·gain·e ] = c·e + d·v        （c = d·(1−bias)·gain，d = damping）
 * e' = e − v' = (1 − c)·e − d·v
 * M = [[1−c, −d], [c, d]]
 * det M = (1−c)·d + d·c = d = 0.5                      ← **不是** 1
 * tr  M = 1 − c + d = 1.435                            （bias=.5, gain=.26, damping=.5 ⇒ c=.065）
 * disc  = tr² − 4·det = 2.059225 − 2 = 0.059225 > 0    ⇒ 两个**实**特征值
 * λ12   = (1.435 ∓ √0.059225)/2 = **0.839181 / 0.595819**
 * ```
 * ⇒ |λ|max = **0.8392**，单调收敛、**零过冲**。
 *
 * 上一轮之所以算出「模长 ≈ 0.99998」，是把 `damping` 漏掉了：
 * 漏掉后 `M = [[1−c, −1], [c, 1]]`、`det = 1`、`disc = tr²−4 < 0`、
 * `|λ| = √det = 1` —— 正好凑出「临界稳定 + 会过冲」的结论。
 * （`gain = .25` 时同理：`c = .0625`、`tr = 1.4375`、`λ = 0.847597 / 0.589903`，同样单调零过冲。）
 *
 * ⚠️ 下面这四个常量是 **`gain` = 稳态值 0.26** 时的特征值（也就是拖动时的取值）。
 * `_followSpd` 补间期间 `gain` 会变（0.05 → 0.26），那时由 `zeAdvance()` 现算。
 */
const ZE_GAIN = FPC_TUNING.lookZeGain;
const ZE_C = FPC_TUNING.lookZeDamping * (1 - FPC_TUNING.lookZeBias) * ZE_GAIN;
const ZE_D = FPC_TUNING.lookZeDamping;
const ZE_TR = 1 - ZE_C + ZE_D;
const ZE_DISC = ZE_TR * ZE_TR - 4 * ZE_D;
const ZE_L1 = (ZE_TR + Math.sqrt(ZE_DISC)) / 2;
const ZE_L2 = (ZE_TR - Math.sqrt(ZE_DISC)) / 2;

/** 三维点（**故意不用 Babylon 的 `Vector3`**：本模块要保持零渲染依赖，见文件头 §6） */
export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** 相机位姿：眼睛位置 + 注视点 */
export interface FpcPose {
  readonly eye: Point3;
  readonly lookAt: Point3;
}

/** 每帧读到的母球状态（`null` = 母球不在台面上） */
export interface CueBallState extends Point3 {
  /** 球半径（米） */
  readonly radius: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * 塞杆换算的**唯一入口**：局部打点偏移（米）→ 归一化显示量（−1..1）。
 *
 * 输出口径（`sim-core` 的 `ShotParams`、HUD 圆点、测试共用同一套）：
 * - `x > 0` = **右**塞（玩家看到的右侧）；
 * - `y > 0` = 高杆（跟进）。
 *
 * ## 为什么横向是 `−z / max`（这就是「Alt 右拖却往左偏」的根）
 *
 * 原版 `Ci._locTipPoint` 是**球杆局部**坐标，横向是局部 `+Z`
 * （`1.pretty.js` @3461 `setLocTip(t, e)` 写的就是 `s.z = t, s.y = e`）。
 * 它的世界方向由 @3490-3496 的 `_worTransform` 第 3 列给出：
 * ```js
 * t[8] = r, t[9] = 0, t[10] = n      // n = cos(angleH), r = sin(angleH)
 * angleH = Math.atan2(-a, r) + π     // @3488，a/r 是「控制点 − 目标点」的 z/x
 * ```
 * 令瞄准方向方位角为 `φ = aimYaw`，则 `angleH = −φ`，于是
 * **局部 `+Z` 的世界像 = `(−sin φ, 0, cos φ)`**。
 *
 * 再看屏幕：Babylon 的 `Matrix.LookAtLH` 取 `xAxis = normalize(cross(up, zAxis))`
 * （`zAxis` = 视线方向），即 `cross((0,1,0), (cos φ,0,sin φ)) = (sin φ, 0, −cos φ)`
 * —— **正好是局部 `+Z` 的反向**。也就是说 **`locTip.z > 0` 指向玩家看到的左方**。
 *
 * 而 `sim-core/shot.ts` 的语义是 `sideSpin > 0` = 右塞（它按
 * `locTip.z = −sideSpin·maxOffset` 造杆头，@163-165），所以这里是
 * `x = −z / max`。**同一个负号**也解释了为什么 `spinTipLocal` 里
 * 再取一次反就会让画面加塞左右颠倒。
 *
 * 纵向没有这个翻转：`locTip.y > 0` 时 `sim-core/stick.ts` 的局部 `U` 轴
 * （`up` 对杆轴正交化）与物理的「向上」同向 ⇒ `y = +y / max`。
 *
 * @param z   局部横向偏移（米，`+` = 画面左 / 左塞）
 * @param y   局部纵向偏移（米，`+` = 上 / 高杆）
 * @param max 打点上限（米）= `maxTipOffset`；`<= 0` 时返回零
 */
export function spinOffsetFromLocal(z: number, y: number, max: number): { x: number; y: number } {
  if (!(max > 0)) return { x: 0, y: 0 };
  // ⚠️ `-0` 归一：`-z / max` 在 `z === 0` 时得到 `-0`，它会一路传到
  //    `ShotParams` 与 HUD（显示成 "-0.0"）。这里统一成 `0`。
  const x = clamp(-z / max, -1, 1);
  const v = clamp(y / max, -1, 1);
  return { x: x === 0 ? 0 : x, y: v === 0 ? 0 : v };
}

/** 缓入缓出（原版 `Power1.easeInOut`；`t` 已在 0..1 内） */
function easeInOut(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** 线性插值 */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * 第一人称控制器。
 *
 * ⚠️ **纯逻辑，不 import 任何 Babylon 符号**：
 * 它只算出 `pose`（眼睛 + 注视点）与 `shotParams()`，
 * 由 `gview.ts` 把结果写进真正的 `TargetCamera`。
 * 这样这个类可以在 Node 里被单元测试完整覆盖（见 `test/fpc.test.ts`）。
 */
export class FirstPersonController {
  /** 维度 A：本地交互状态 */
  private state: FpcStateValue = FpcState.STAND;
  /** 维度 C：决策等待态 */
  private decision: DecisionStateValue = DecisionState.NONE;

  /** 站立态轨道角（弧度）；进场时对齐原版 `syncEnter(..., Math.PI)` */
  private trackAngle: number = FPC_TUNING.enterTrackAngle;
  /**
   * 瞄准态轨道角（弧度，原版 `_tracks[1].angle`）。
   *
   * 🔴 **本轮修复问题 1 的关键**：原版两条轨道**各有各的 angle**
   * （`ni._tracks = [new $e, new $e]`），本工程原来共用一个 `trackAngle`，
   * 于是每次往返都拿「瞄准眼投影回站立椭圆」的结果去改写站立角，
   * 形成不动点迭代 ⇒ 相机一小段一小段地漂。
   *
   * 这个角度只用来决定「瞄准轨道上的控制点」（`aimCtlPoint()`），
   * 也就是切轨时做方向投影用的那个点，与 `aimYaw`（球杆/视线方向）同步旋转。
   */
  private aimTrackAngle = 0;
  /**
   * 本次瞄准期间**是否真的绕母球转过**（按过 A/D 且产生了角位移）。
   *
   * 对应原版 `ni.update` 里 `0 !== this._angularSpd` 那一段——
   * 只有它才会让 `_ctlPointsDirty` 置位、重算控制点，从而让出瞄准时的投影有意义。
   * 本工程用它决定「起身时要不要把站立轨角带到新朝向」：
   * 没转过就不许动站立轨角（否则就是主人报的「相机自己一小段一小段漂」）。
   */
  private aimOrbited = false;
  /** 轨道角速度（弧度/帧 @60fps，对应原版 `_angularSpd`） */
  private angularSpeed = 0;
  /** 平滑后的轨道角速度目标（对应原版 `_orbitSpd`），仍是「每帧」单位 */
  private orbitSpeed = 0;
  /** A / ← 方向键是否按下（原版 `_orbitDirs[0]`） */
  private orbitLeft = false;
  /** D / → 方向键是否按下（原版 `_orbitDirs[1]`） */
  private orbitRight = false;

  /** STAND → AIM 的过渡比例（0 = 完全站立，1 = 完全瞄准），对应原版 `stateRatio` */
  private stateRatio = 0;
  /** 蹲下比例（0 = 站着，1 = 完全蹲下），对应原版 `standUpDownTween.renderedRatio` */
  private squatRatio = 0;
  /** 蹲下键是否按住 */
  private squatHeld = false;

  /**
   * 水平瞄准角（弧度）。
   *
   * 语义与 `sim-core` 的 `ShotParams.aimYaw` 一致：`0 = +X`，`π/2 = +Z`。
   * 瞄准态下它**就是**「人 → 母球」的方向（见文件头 §4）。
   */
  private aimYaw = 0;
  /** 杆身仰角（弧度），范围 `0 .. 0.25π`（原版 `_angleVRange`） */
  private elevation = 0;

  /**
   * **相机用的平滑仰角**（只影响「眼睛在哪、往哪看」，不影响物理出杆方向）。
   *
   * 一个滚轮刻度 = 0.02 rad = 1.15°（原版口径，不能改），但相机若直接吃这个值，
   * 每刻度就是一次瞬跳 ⇒ 连续拧会一顿一顿。这里让相机朝目标值滑过去（见 `visualElevationTau`）。
   */
  private elevationVisual = 0;
  /**
   * **受限后的**摆姿俯仰（球杆约束解出来的 `poseElevation`；`null` = 不受限）。
   *
   * 🔴 2026-11 解冻项：原版 `Ei.update()`（`1.pretty.js` @3976）把球杆的**受限俯仰**
   * 灌给相机头：
   * ```js
   * a.setAngles(this._stickCtl.angleH1, this._stickCtl.rotationZ1)
   * //            ↑ 玩家水平角(=_angleH)   ↑ = animatedRotation.z = asin(受限 kissDir.y)
   * ```
   * ⇒ **相机俯仰跟着杆走，水平角保持玩家输入**。原版贴库朝外打时杆会架得很高，
   * 玩家的视角也跟着抬起来 —— 这是设计如此，不是 bug。
   *
   * 本工程照此实现：`gview.tick()` 每帧把 `stick.constraint.poseElevation` 写进来，
   * `aimBasis()` 与 `aimElevationRatio()` 都改用它（即「眼睛在哪、往哪看」都跟着杆）。
   *
   * ⚠️ `shotParams().aimPitch` 仍传玩家的 `elevation`（语义 = 原版 `_angleV`）。
   *    但**物理出杆与预测吃的 kissPoint/kissDir 已是受限后的**：
   *    `buildStrokeVars` 内部跑同一个 `solveStickGeom`（见 `sim-core/shot.ts`），
   *    与原版「受限方向喂 `getStrokeVars()`」的口径一致 —— 预测线与出杆结果
   *    因此**构造性一致**（原版就是这么保证的）。
   */
  private constrainedPitch: number | null = null;
  /** 力度 0..1 */
  private power: number = FPC_TUNING.defaultPower;
  /**
   * 塞杆的**局部打点偏移**（米；逐字对应原版 `Ci._locTipPoint`）。
   *
   * 🔴 这两个分量的符号是**球杆局部坐标**的符号，**不是**「塞的语义」：
   * - `.z > 0` ⇒ 杆头沿局部 `+Z` ⇒ 玩家看到的**左**方（左塞）。
   *   推导：原版 @3490-3496 的世界矩阵第三列（局部 `+Z` 的世界像）是
   *   `(sin angleH, 0, cos angleH)`，`angleH = atan2(−Δz, Δx) + π = −aimYaw`
   *   ⇒ 局部 `+Z` 的世界方向是 `(−sin φ, 0, cos φ)`；而 Babylon `LookAtLH`
   *   的屏幕右方向 `xAxis = normalize(cross(up, zAxis)) = (sin φ, 0, −cos φ)`
   *   正好是它的**反向**。见 `spinOffsetFromLocal()` 的完整推导。
   * - `.y > 0` ⇒ 杆头在球心**上方**（高杆）。
   *
   * ⚠️ 这个字段**曾经叫 `side`**，于是「`side > 0` = 右塞」被当成理所当然，
   *    `spinTipLocal` 里又按 `stick.ts` 的约定**多取反了一次** ⇒
   *    画面上「Alt 右拖 ⇒ 杆头往左偏」。改名为 `.z` / `.y` 就是为了
   *    与原版 `_locTipPoint` 逐字对齐，不再给「同名不同号」留机会。
   */
  private readonly locTip = { z: 0, y: 0 };

  /**
   * 站立态：**注视点的目标**（台面上的一个点；原版 `lookAtCtl._eyeTarget` 的 `tgt`）。
   *
   * 鼠标拖动（`moveLook`）、`R` 复位、进出瞄准的对齐都只改这个**目标**；
   * 真正喂给相机的是 `lookCurrent`（每帧朝目标阻尼收敛）。
   */
  private readonly lookTarget: { x: number; z: number } = { x: 0, z: 0 };
  /**
   * 站立态：**注视点的当前值**（原版 `lookAtCtl._eyeTarget.crt`）。
   *
   * 每帧由 `updateLookSpring()` 朝 `lookTarget` 积分一步——**这一层就是「丝滑」的来源**：
   * 屏幕上的视角更新率等于帧率，而不是鼠标事件率。
   */
  private readonly lookCurrent: { x: number; z: number } = { x: 0, z: 0 };
  /**
   * 注视点阻尼的**速度状态** `_v`（原版 `Ze._v`，x / z 各一个）。
   *
   * ⚠️ 这是 `Ze` 与一阶指数的**本质区别**：一阶指数只有位置状态，
   * 而 `Ze` 多一个速度状态，于是对阶跃的响应是「先缓后急再缓」的 S 形，
   * 而不是一阶那条首帧就吃 25% 的陡降曲线。
   */
  private readonly lookVel = { x: 0, z: 0 };
  /**
   * 注视点是否已**停机**（原版 `Xe.needsUpdate = false`）。
   *
   * `Ze` 的误差一旦小于 `lookSnapEps`，`crt` 就被吸附到 `tgt` 并把状态冻结；
   * 这里用同一个标志短路 `updateLookSpring()`，语义完全等价，
   * 而且让「松手之后」的相机**一个 bit 都不再动**（一阶指数那条路的尾巴永远不为 0）。
   */
  private lookIdle = false;

  /** 是否正在「跟随母球注视点」（原版 `lookAtCtl._isFollowing`） */
  private followingCue = false;
  /** 注视点阻尼用哪条实现（默认忠实 `Ze`；`?look=exp` 回退到一阶指数） */
  private readonly lookDamper: LookDamperMode;
  /**
   * `ai._followSpd` 补间的当前时间（秒）。构造时相当于已经 `.end()`（= 0.35）。
   *
   * 语义逐字对应原版 `W`（@11193）：`play(0)` 把 `time` 归零并置 `state = 1`，
   * 之后每帧 `update(dt)` 累加 `time`，到 `totalLifeTime − 1e-6` 时 `state = 0` 收尾。
   */
  private lookGainT: number = FPC_TUNING.followSpeedSeconds;
  /** 补间是否在跑（原版 `state === 1`） */
  private lookGainRunning = false;
  /** 注视点复位原点（台面中心；原版 `lookAtCtl._origin`） */
  private readonly lookOrigin: { x: number; z: number } = { x: 0, z: 0 };
  /** 瞄准态：侧向转头角（弧度，原版 `_locLookAtOffset[0].crt`）——弹簧**当前值** */
  private sideLook = 0;
  /** 瞄准态：眼睛到注视点的距离（原版 `_locLookAtOffset[1].crt`）——弹簧**当前值** */
  private lookDist: number = 0.38;
  /**
   * 瞄准态侧向转头的**目标值**（原版 `_locLookAtOffset[*].tgt`）。
   *
   * 🔴 2026-11 修（主人报「瞄准态拖动转视角一顿一顿、没有站立时的阻尼感」）：
   * 原版这两个量是 `Ze` 弹簧（`Ze(.4,.25,.5,.001)`，见 `sideZe*`）：拖动
   * （`moveSideLookAt`）只写 `.tgt`，每帧由 `Ui.update()` 走一步 `.update()`
   * 让 `.crt` 追过去——**屏幕上的视角更新率 = 帧率**，而不是鼠标事件率；
   * 事件断了，弹簧也把剩下的行程走完（连续收尾）。本工程原来在 `moveLook` 里
   * **直接写当前值**，一事件一阶跃 ⇒ 一顿一顿 + 没有任何阻尼。
   */
  private sideLookTgt = 0;
  /** 瞄准态注视距离的目标值（弹簧 `crt` 由 `updateSideLookSpring()` 追过去） */
  private lookDistTgt: number = 0.38;
  /** 侧向弹簧的速度状态 `_v`（`Ze` 与一阶指数的本质区别，见 `lookVel`） */
  private readonly sideLookVel = { angle: 0, dist: 0 };
  /** 侧向弹簧是否已吸附停机（`|tgt−crt| < eps` 后冻结，原版 `needsUpdate = false`） */
  private sideLookIdle = true;
  /**
   * 侧向 gain 补间 `_lookAtSpd` 的当前时间（秒；`= sideGainSeconds` 表示已 `.end()`）。
   *
   * 原版构造即 `.end()`（gain 恒 .25）；`resetSideLookAt(!1)` 时
   * `play((1 − |crt|/clampMax)² · duration)`——**离中心越远 gain 越低**（回中更柔），
   * 且缓动是 `Power1.easeIn`（u²），与站立注视点那条的恒等缓动不同。
   */
  private sideGainT: number = FPC_TUNING.sideGainSeconds;
  /** 侧向 gain 补间是否在跑 */
  private sideGainRunning = false;
  /**
   * 出杆瞬间**冻结**的母球位置。
   *
   * 🔴 这是本工程对「出杆后相机追着母球跑」的正面修复。
   *
   * 原版在 `_launchShot` 里确实调了 `t.follow(cueBall)`（见 `1.chunk.js` @130443），
   * 但**相机位置**仍然来自 `Lerp(bodyPosition, headCtl.position, stateRatio)`——
   * 起身补间一结束（0.5 s 延迟 + 1.2 s 补间）相机就回到站立轨道，**不再跟随**。
   * 本工程原来把「眼睛 = 母球球心 + 偏移」每帧重算，于是母球一滚，相机就贴在它后面。
   *
   * 现在：出杆瞬间把母球位置记在这里，起身过程中相机从「记下的那个点」退出去，
   * **不再读活着的母球**；直到下次进瞄准才解锁。
   */
  private aimHold: Point3 | null = null;

  /** 上一帧算出的位姿（外部只读） */
  private readonly poseOut: { eye: Point3; lookAt: Point3 } = {
    eye: { x: 0, y: 0, z: 0 },
    lookAt: { x: 0, y: 0, z: 0 },
  };

  /** 台面中心（绕桌轨道与默认注视点都基于它） */
  private readonly tableCenter: Point3 = { x: 0, y: 0.88, z: 0 };

  constructor(
    tableCenter: Point3 = { ...PLAY_AREA.position },
    options?: { readonly lookDamper?: LookDamperMode },
  ) {
    this.tableCenter = { ...tableCenter };
    // 注视点复位原点 = 台面中心（原版 `lookAtCtl.reset(playArea.x, playArea.y, playArea.z, …)`）
    this.lookOrigin.x = tableCenter.x;
    this.lookOrigin.z = tableCenter.z;
    // 进场那一刻：当前值 = 目标值 = 台面中心。
    // 逐字对应原版 `reset()` 里的 `_eyeTarget.x.reset(l.x)`——`Xe._directReset`
    // 是「同时写 `crt` 与 `tgt`」的瞬移，而不是设个目标让弹簧慢慢爬，
    // 所以进游戏第一帧就端端正正看着台面中心。
    this.lookTarget.x = tableCenter.x;
    this.lookTarget.z = tableCenter.z;
    this.lookCurrent.x = tableCenter.x;
    this.lookCurrent.z = tableCenter.z;
    // `reset()` 之后误差为 0 ⇒ `Ze` 直接处于「已吸附、停机」态（原版 `_directReset` 不会置 needsUpdate）
    this.lookIdle = true;
    // 默认忠实 `Ze`；`?look=exp` 或显式传参时回退到上一轮的一阶指数（A/B 对比用）
    this.lookDamper = options?.lookDamper ?? readLookDamperModeFromLocation();
  }

  // ------------------------------------------------------------ 维度查询

  get localState(): FpcStateValue {
    return this.state;
  }

  get decisionState(): DecisionStateValue {
    return this.decision;
  }

  /** 是否处于瞄准态 */
  get isAiming(): boolean {
    return this.state === FpcState.AIM;
  }

  /** STAND → AIM 的过渡比例（0..1），供 HUD 显示「正在蹲下…」 */
  get aimTransition(): number {
    return this.stateRatio;
  }

  /** 是否正按住蹲下键 */
  get isSquatting(): boolean {
    return this.squatHeld;
  }

  /** 当前眼高（米） */
  get eyeHeight(): number {
    return this.poseOut.eye.y;
  }

  get currentPower(): number {
    return this.power;
  }

  get currentElevation(): number {
    return this.elevation;
  }

  /**
   * 写入「受限后的摆姿俯仰」（球杆约束解出来的 `poseElevation`；传 `null` 解除）。
   *
   * 每帧由 `gview.tick()` 在球杆摆姿之后调用一次。对应原版
   * `a.setAngles(this._stickCtl.angleH1, this._stickCtl.rotationZ1)` 的第 2 个参数。
   *
   * ⚠️ 只影响**相机**（`aimBasis` / `aimElevationRatio`）；玩家的 `elevation` 输入
   * 与物理出杆方向都不动（见 `constrainedPitch` 的说明）。
   */
  setConstrainedPitch(pitch: number | null): void {
    this.constrainedPitch = pitch;
  }

  /**
   * 相机实际使用的仰角：受限值优先，否则用玩家输入。
   *
   * 未触发球杆让位时两者**逐位相同**（`poseElevation` 走的是相对增量），
   * 所以常态下相机行为与改动前一致。
   */
  private get effectiveElevation(): number {
    return this.constrainedPitch ?? this.elevation;
  }

  /** 左右塞 −1..1（正 = 右塞，与 `ShotParams.sideSpin` 同向） */
  get sideSpin(): number {
    return this.normalizedSpin().side;
  }

  /** 高杆/低杆 −1..1（正 = 高杆/跟进，与 `ShotParams.verticalSpin` 同向） */
  get verticalSpin(): number {
    return this.normalizedSpin().vertical;
  }

  /**
   * 塞杆的**局部原始偏移**（米；对应原版 `Ci._locTipPoint`）——原样交给球杆几何。
   *
   * 与 `sideSpin` / `verticalSpin` 的区别：那两个**归一化到 −1..1** 给 `ShotParams`
   * 与 HUD 用，而**球杆的几何约束**（`view/stick.ts` → `solveStickConstraint`）
   * 要的是**米** —— 原版 `_tipMaxEscape = sqrt(max² − z²) − y` 直接吃这两个量。
   *
   * 符号是**原版局部坐标**的符号（与 `stick.ts` 那张表、与 `sim-core/stick.ts`
   * 的 `S = cross(A, U)` 基一致）：
   * `.z > 0` = 杆头偏**画面左** = 左塞；`.y > 0` = 杆头偏上 = 高杆。
   *
   * 🔴 **这里就是「Alt 右拖 ⇒ 杆头往左偏」的根因**：
   *    之前写的是 `{ z: -this.locTip.z, ... }`。由于 `locTip.z` 的符号已经是
   *    「左为正」，再取一次反就变成了「右为正」⇒ 传给 `stick.ts` 的方向与
   *    玩家拖动方向**相反**，而 HUD 圆点走的是 `sideSpin`（右为正，正确的口径）
   *    ⇒ 画面与塞位图**互相打架**。
   *
   *    正确做法是**一个符号都不动**地透传（原版 @3504 就是
   *    `pi(this._locTipPoint, this._worTransform, r)` —— 局部点直接过矩阵）。
   */
  get spinTipLocal(): { z: number; y: number } {
    return { z: this.locTip.z, y: this.locTip.y };
  }

  get currentAimYaw(): number {
    return this.aimYaw;
  }

  /**
   * 是否可以提交出杆。
   *
   * 充要条件：维度 A 为 AIM **且** 轮到本人（docs/10 §6.2）。
   *
   * @param isMyTurn 维度 B，由服务端权威状态决定（M4a 的单机形态里由本地 FrameState 提供）
   */
  canSubmitShot(isMyTurn: boolean): boolean {
    return this.state === FpcState.AIM && isMyTurn && this.decision === DecisionState.NONE;
  }

  /**
   * 设置决策等待态（由服务端消息驱动，如 `AWAIT_CHOICE` / `AWAIT_NOMINATION`）。
   *
   * ⚠️ 决策等待期间**维度 A 依然可操作**——玩家仍能绕桌走动。
   */
  setDecisionState(s: DecisionStateValue): void {
    this.decision = s;
  }

  /**
   * 直接设定本地状态（`gotoState0` / `gotoState1` 的等价物）。
   *
   * @param s        目标状态
   * @param immediate 是否跳过过渡（原版 `gotoState0(true)` / `gotoState1(true)`）
   * @param cueBall  母球状态；给了就在切态时做**两条轨道的角度对齐**
   *                 （进瞄准 = 原版 `ti` 的逐字对应；出瞄准见 `alignStanceWithAim`）
   */
  setLocalState(s: FpcStateValue, immediate = false, cueBall: CueBallState | null = null): void {
    const changed = this.state !== s;
    if (changed && s === FpcState.AIM) {
      // 进瞄准：解锁「出杆冻结的母球锚点」，让镜头重新以真实母球为中心
      this.releaseAimHold();
      // 进瞄准也会脱离「跟随母球」（原版 `gotoState1` 走 `lookTo(…, !1)`，而
      // `lookTo()` 开头就是 `this._isFollowing && this.unfollow()`）
      this.unfollowLookAt();
      if (cueBall) {
        // 先对齐两条轨道的角度（原版 `ni.update()` 的切轨投影 `ii`/`ti`），
        // 再把注视点**目标**指到母球（原版 `gotoState1` 的 `lookTo(..., !1)`）
        this.alignAimWithStance(cueBall);
        this.lookToAimPoint(cueBall, immediate);
      }
      // 新的一次瞄准：绕母球转动的记账清零（原版切轨时 `_activeTrackIndex` 更新）
      this.aimOrbited = false;
    }
    if (changed && s === FpcState.STAND) {
      // ⚠️ 原版 `gotoState0()` **不碰 `_lookAtCtl`**（回包核实，见文件头），
      //    所以这里也不再改写注视点——原来那句 `snapLook(母球)` 是无作用的死代码。
      //    只做「站立轨角对齐」（原版 `ei` 那一步的等价实现）。
      if (cueBall) this.alignStanceWithAim(cueBall);
    }
    this.state = s;
    if (immediate) this.stateRatio = s === FpcState.AIM ? 1 : 0;
  }

  /**
   * 切换瞄准/站立（本地操作，与服务端无关）。
   *
   * 🔴 2026-11（主人报「休息的一方俯身瞄准时，对手出杆会看到『球在动、人还蹲着』」）：
   * 只有**轮到自己**才能进 AIM。不在轮次时按 `W` 什么都不会发生 ——
   * 而且如果本来就是蹲着的（回合刚好换走），这里会**强制站起来**。
   *
   * ⚠️ 为什么门放在这里而不是 `gview` 的按键分支里：
   * 输入路径有好几个（键盘、探针 API、自动测试），门放在唯一的"状态切换"入口上，
   * 就不存在"某个入口忘了拦"。
   */
  toggleAim(cueBall: CueBallState | null = null, isMyTurn = true): void {
    if (this.state === FpcState.AIM) {
      // 已经在瞄准 ⇒ 允许站起来（任何时候都允许）
      this.setLocalState(FpcState.STAND, false, cueBall);
      return;
    }
    if (!isMyTurn) return; // 不在轮次 ⇒ 进不去 AIM
    this.setLocalState(FpcState.AIM, false, cueBall);
  }

  /**
   * 强制站起来（回合被换走 / 出杆后）。
   *
   * 与 {@link toggleAim} 的区别：这个**无条件**执行，不看轮次。
   */
  forceStand(cueBall: CueBallState | null = null): void {
    if (this.state !== FpcState.AIM) return;
    this.setLocalState(FpcState.STAND, false, cueBall);
  }

  // ------------------------------------------------------------ 输入：绕桌行走

  /**
   * 绕桌行走（原版 `orbit(t, e)` 的逐字对应）。
   *
   * @param left  A / ← 是否按下（原版第一个实参）
   * @param right D / → 是否按下（原版第二个实参）
   */
  orbit(left: boolean, right: boolean): void {
    this.orbitLeft = left;
    this.orbitRight = right;
  }

  // ------------------------------------------------------------ 输入：蹲下

  /** 蹲下（按住；原版 `X` 的 keydown） */
  squatDown(): void {
    this.squatHeld = true;
  }

  /** 站起（松开；原版 `X` 的 keyup） */
  standUp(): void {
    this.squatHeld = false;
  }

  // ------------------------------------------------------------ 输入：转头 / 加塞

  /**
   * 鼠标拖动转头。
   *
   * ## 🔴 原版机制：拖动的**不是相机朝向，是「注视点」**
   *
   * 逐字来自 `1.chunk.js` @96423 的 `lookAtCtl.moveLookAt`（`ai` 类）：
   *
   * ```js
   * moveLookAt(t, e, i) {
   *   this._isFollowing && this.unfollow();
   *   const s = i.forward, n = i.side, r = this._eyeTarget;
   *   let a = (e *= 1.5) * s.x + t * n.x,
   *       o = e * s.z + t * n.z;
   *   r.x.move(a), r.z.move(o)
   * }
   * ```
   *
   * 其中 `i` 是方位角对象（`oi` 类，@97060）：
   * ```js
   * setSlope(t, e) { … this._dx = t, this._dz = e }
   * update() { this._angle = Math.atan2(this._dz, this._dx);
   *   const t = Math.cos(this._angle), e = Math.sin(this._angle);
   *   this._forward.copyFromFloats(t, 0, e);
   *   this._side.copyFromFloats(-e, 0, t) }
   * ```
   * 而 `setSlope` 的入参是 `(lookAt.x − body.x, lookAt.z − body.z)`
   * （`Fi.update` @120400：`a && r.setSlope(n.x - s.x, n.z - s.z)`）——
   * 也就是 **`forward` = 人 → 注视点方向，`side` = 它的左侧**。
   *
   * 于是：**横向拖动沿「侧向」平移注视点，纵向拖动（×1.5）沿「前向」平移注视点。**
   * 相机位置不动，只是围绕远处那个点转视线——不会 gimbal、不会越转越怪。
   * 灵敏度 `moveLookAt(.0025*t, .0025*e)`，即 **1 px = 0.0025 m**（纵向另乘 1.5）。
   *
   * - STAND：改台面上的注视点（本节）；
   * - AIM：改**侧向转头**（`headCtl.moveSideLookAt`），**不改杆的方向**。
   *
   * @param dx 鼠标横向位移（像素，向右为正）
   * @param dy 鼠标纵向位移（像素，向下为正）
   */
  moveLook(dx: number, dy: number): void {
    // 原版 `ai.moveLookAt()` 第一句就是 `this._isFollowing && this.unfollow()`
    // ——玩家一动鼠标就脱离「跟随母球」，免得两套写目标互相打架。
    this.unfollowLookAt();
    const t = FPC_TUNING.lookSensitivity * dx;
    const e = FPC_TUNING.lookSensitivity * dy;

    if (this.state === FpcState.AIM) {
      // 原版 `Ui.moveSideLookAt(t, e)`：`_locLookAtOffset[i].to(tgt + .5 * x)`
      // ——只写**目标**并解除停机态；当前值由 `updateSideLookSpring()` 每帧追过去
      // （原版 `Ze` 弹簧走一步）。直接写当前值会让视角跟着鼠标事件率跳，一顿一顿。
      this.sideLookTgt = clamp(
        this.sideLookTgt + FPC_TUNING.sideLookGain * t,
        -FPC_TUNING.sideLookClamp,
        FPC_TUNING.sideLookClamp,
      );
      this.lookDistTgt = clamp(
        this.lookDistTgt + FPC_TUNING.sideLookGain * e,
        FPC_TUNING.lookDistMin,
        FPC_TUNING.lookDistMax,
      );
      this.sideLookIdle = false;
      return;
    }

    const { forward, side } = this.stanceAxes();
    const d = e * FPC_TUNING.lookVerticalGain;
    // ⚠️ 这里写的是**目标**（原版 `_directMove` 的 `tgt += delta`）：
    //    当前值由 `updateLookSpring()` 每帧追上去。
    //    `setLookTarget` 同时负责**解除 `Ze` 的停机态**（原版 `_directMove → requireUpdate()`）。
    this.setLookTarget(
      clamp(
        this.lookTarget.x + d * forward.x + t * side.x,
        this.lookOrigin.x - 0.5 * PLAY_AREA.width,
        this.lookOrigin.x + 0.5 * PLAY_AREA.width,
      ),
      clamp(
        this.lookTarget.z + d * forward.z + t * side.z,
        this.lookOrigin.z - 0.5 * PLAY_AREA.height,
        this.lookOrigin.z + 0.5 * PLAY_AREA.height,
      ),
    );
  }

  /**
   * 站立态的「前向 / 侧向」单位向量（原版 `oi` 方位角对象）。
   *
   * `forward` = 人（**站立轨道上的站位**）→ 注视点的水平方向；
   * `side` = 它的左侧（`(-sin, 0, cos)`，Babylon 左手系下观察者的左手方向）。
   *
   * ⚠️ 原版 `Fi.update` 里 `r.setSlope(n.x - s.x, n.z - s.z)` 的 `s` 是
   *    `_bodyPosition`——`ni.update()` 的输出，也就是**绕桌轨道上的位置**，
   *    不是瞄准态那颗「贴着母球的眼」。这里同样用站立轨道点。
   *
   * ⚠️ 第二个入参 `n`（注视点）原版取的是 `lookAtCtl.update()` 的输出 `crt`，
   *    也就是**弹簧的当前值**、不是目标值。这里同样用 `lookCurrent`：
   *    若用目标值，一次大拖动会让 `forward/side` 立刻旋转，
   *    而画面上的注视点还在慢慢追——两者不同步会产生「拖到一半方向变了」的怪手感。
   */
  stanceAxes(): { forward: Point3; side: Point3 } {
    const body = this.standEye();
    const dx = this.lookCurrent.x - body.x;
    const dz = this.lookCurrent.z - body.z;
    const a = Math.atan2(dz, dx);
    const c = Math.cos(a);
    const s = Math.sin(a);
    return { forward: { x: c, y: 0, z: s }, side: { x: -s, y: 0, z: c } };
  }

  /** 站立轨道上的站位（原版 `_bodyPosition`；球杆站立位要用） */
  standBodyPoint(): Point3 {
    return this.standEye();
  }

  /**
   * 加塞（原版 drag 的 **Alt** 分支：`moveStickTip(-t, -e)`）。
   *
   * 逐字复刻原版 `Ci.moveLocTip` 的**十字死区**：
   * ```js
   * moveLocTip(t, e) { let i = Math.abs(t / e);
   *   i > 1.5 ? e = 0 : i < 1 / 1.5 && (t = 0);
   *   this._state1.moveLocTip(8e-5 * t, 8e-5 * e) }
   * ```
   * 调用方传的是**鼠标像素位移** `(dx, dy)`（右/下为正），所以
   * **鼠标往上拖 = 高杆**、**往右拖 = 右塞**。
   *
   * @param dx 鼠标横向位移（像素，向右为正）
   * @param dy 鼠标纵向位移（像素，向下为正）
   */
  moveSpin(dx: number, dy: number): void {
    // 原版 `moveStickTip(-t, -e)`：先对**鼠标位移**取反，得到 `_locTipPoint` 的增量。
    // 因为局部 `+Z` 在画面上指向**左**，所以「右拖 ⇒ z 变负 ⇒ 杆头往右」，
    // 与原版 @3504 的 `pi(_locTipPoint, _worTransform, _worTipPoint)` 一致。
    // ⚠️ 这里的 `dz` / `dy` 是**局部增量**，不是 `sideSpin`（两者横向反号）。
    let dz = -dx;
    let dyLocal = -dy;

    // 十字死区：一次只认一个方向（原版 moveLocTip 的第一段）
    const ratio = Math.abs(dyLocal) < 1e-9 ? Number.POSITIVE_INFINITY : Math.abs(dz / dyLocal);
    if (ratio > FPC_TUNING.spinAxisRatio) dyLocal = 0;
    else if (ratio < 1 / FPC_TUNING.spinAxisRatio) dz = 0;

    const k = FPC_TUNING.spinSensitivity;
    this.locTip.z += k * dz;
    this.locTip.y += k * dyLocal;
    // 原版在 `_updateKissProps` 里对超出 `maxTipOffset` 的偏移做等比缩回圆内
    this.clampSpin();
  }

  /** 清塞（原版 `C`：`clearStickTip(state === STATE_AIM)`） */
  clearSpin(): void {
    this.locTip.z = 0;
    this.locTip.y = 0;
  }

  /**
   * **物理真正打到的塞位**（归一化 −1..1）——HUD 的塞位图应当显示这个，而不是玩家的原始拖动值。
   *
   * ## 为什么两者会不一样（2026-11 主人报「贴库时塞位图显示低杆，但实际打不出低杆」）
   *
   * 玩家的拖动量存在 `locTip`（球杆**局部**坐标系）；贴库/贴球时 `solveStickGeom` 会把杆
   * 抬起十几度（实测贴右库 15°、贴角袋位形 40°），于是「局部 −Y（低杆）」在**球面上
   * 真正打到的点**并不在下方，甚至跑到上方。物理的冲量由 `kissPoint` + `kissDir` 决定
   * （见 `sim-core/shot.ts`），所以**击打结果跟着 `kissPoint` 走**，而塞位图原来只看 `locTip`
   * ⇒ 显示与实际脱节。
   *
   * 实测（`maxTipOffset = 15.75 mm`）：
   *
   * | 位形 | 拖动 | 实际打到 |
   * | --- | --- | --- |
   * | 台心 · 低杆 | vert −1 | vert **−0.896**（≈90%，杆微抬吃掉一点） |
   * | 贴右库 · 低杆 | vert −1 | vert **+1.403**（翻到上方） |
   * | 贴右库 · 左塞 | side −1 | side **+0.968**（翻到右侧） |
   *
   * ## 换算口径
   *
   * `kissPoint − 球心` 是球面上的偏移；把它分解到「世界竖直」与「瞄准方向的右手侧」两个轴上，
   * 再按 `maxTipOffset` 归一化。**符号与 `normalizedSpin()` 完全一致**
   * （`side > 0` = 右塞、`vertical > 0` = 高杆），所以 HUD 的 `spinDotOffset()` 不用改。
   *
   * @param kiss 物理击球点（`sim-core` 的 `stickKiss()` 结果；`dir` 用不到）
   * @param cue  母球球心
   */
  effectiveSpinFromKiss(
    kiss: { readonly point: { readonly x: number; readonly y: number; readonly z: number } },
    cue: { readonly x: number; readonly y: number; readonly z: number },
  ): { side: number; vertical: number } {
    const max = this.maxTipOffset();
    if (!(max > 0)) return { side: 0, vertical: 0 };
    const dx = kiss.point.x - cue.x;
    const dy = kiss.point.y - cue.y;
    const dz = kiss.point.z - cue.z;
    /*
     * 瞄准方向的**画面右手侧**。
     *
     * 🔴 2026-11（主人报「左右塞显示反了」）：这一对轴第一次写成了 `(−sin, cos)`，
     * 那是数学上的"右手系 cross(up, forward)"；而 Babylon 是**左手系**，
     * 瞄准 +X（`aimYaw = 0`）、上 = +Y 时，**画面右是 −Z**（不是 +Z）。
     * 实测（自由位形、拖右塞 `side = +1`）：用旧轴算出来是 `−0.959`（正好镜像），
     * 换成下面这对轴后是 `+0.959` —— 与拖动同号。
     */
    const rightX = Math.sin(this.aimYaw);
    const rightZ = -Math.cos(this.aimYaw);
    const lateral = dx * rightX + dz * rightZ;
    // 与 `spinOffsetFromLocal()` 同号：`side > 0` = 右塞（`lateral` 已按"画面右为正"取）
    const side = clamp(lateral / max, -1, 1);
    const vertical = clamp(dy / max, -1, 1);
    return { side: side === 0 ? 0 : side, vertical: vertical === 0 ? 0 : vertical };
  }

  /**
   * 复位视角（原版 `R`）。
   *
   * 逐字来自 `Fi.resetLookAt`（@118800）：
   * ```js
   * resetLookAt() { this._state === Ni.STATE_AIM ? this._headCtl.resetSideLookAt()
   *                                               : this._lookAtCtl.resetLookAt() }
   * ```
   * 而 `lookAtCtl.resetLookAt()` 就是：
   * ```js
   * resetLookAt() { const t = this._origin; return this.lookTo(t.x, t.z, !1) }
   * ```
   * ——**把注视点放回台面中心**（不是「把头转回某个 yaw」）。
   *
   * ⚠️ 原版 `lookTo(t, e, !1)` 的第三个参数是 `i`（immediate）：
   *    `i ? (s.x.reset(t), …) : (s.x.to(t), …)`——`false` 走的是**设目标 + 弹簧**，
   *    所以按 `R` 之后镜头是「转回去」，不是「瞬移回去」。这里如实保留。
   */
  resetLook(): void {
    if (this.state === FpcState.AIM) {
      // 原版 `Fi.resetLookAt` → `headCtl.resetSideLookAt()`（**无参** = 缓动分支）：
      // 只写目标、回放 gain 补间，由弹簧把当前值爬回零位（不是瞬移）。
      this.resetSideLook(false);
      return;
    }
    const changed =
      this.lookTarget.x !== this.lookOrigin.x && this.lookTarget.z !== this.lookOrigin.z;
    this.setLookTarget(this.lookOrigin.x, this.lookOrigin.z);
    // 原版 `lookAtCtl.resetLookAt()` = `lookTo(origin.x, origin.z, !1)`
    // ⇒ **同样**要走 `_followSpd.play(0)`（`s.x.tgt !== t && s.z.tgt !== e` 那个条件，逐字）
    if (changed) this.playFollowSpeedTween();
  }

  // ------------------------------------------------------------ 输入：力度 / 仰角

  /**
   * 滚轮调力度（原版 `i.strokePower += 5e-4 * t`）。
   *
   * @param normalizedDelta 已按 `deltaY * (1 + 39 * deltaMode)` 归一化的滚轮量
   */
  addPower(normalizedDelta: number): void {
    this.power = clamp(this.power + FPC_TUNING.powerWheelStep * normalizedDelta, 0, 1);
  }

  /** 直接设力度（0..1） */
  setPower(p: number): void {
    this.power = clamp(p, 0, 1);
  }

  /**
   * Alt+滚轮调仰角（原版 `i.moveStickAngleV(2e-4 * -t)`）。
   *
   * @param normalizedDelta 已归一化的滚轮量
   */
  addElevation(normalizedDelta: number): void {
    this.elevation = clamp(
      this.elevation - FPC_TUNING.elevationWheelStep * normalizedDelta,
      0,
      FPC_TUNING.elevationMax,
    );
  }

  /** 直接设仰角（弧度，自动限幅到 `0..0.25π`） */
  setElevation(rad: number): void {
    this.elevation = clamp(rad, 0, FPC_TUNING.elevationMax);
  }

  /**
   * 复位「一次性」的瞄准输入：**仰角归零 + 力度回 50%**。
   *
   * ## 原版依据（`1.pretty.js` @3864 `activate()`）
   *
   * ```js
   * activate() {
   *   super.activate();
   *   const t = this._simulator.getCueBallPosition();
   *   return this._horizonCtl.resetInnerCenter(t.x, t.z), this._stickCtl.resetAimPoint(t),
   *     this._stickCtl.clearTip(!1), this._stickCtl.setAngleV(0),      // ← 仰角归零
   *     this._headCtl.resetAimPoint(t), this.strokePower = .5, …       // ← 力度回 50%
   * }
   * ```
   *
   * 即**每次轮到某人、控制组被激活**时，仰角与力度都回到初值。
   *
   * ## 本工程为什么必须有这一步（2026-11 主人实测）
   *
   * 我们的 `elevation` 只有 `Alt+滚轮` 一个入口、**从来不复位** ⇒
   * 上一杆为了打库边球把杆抬到 45°（正好是 `elevationMax = 0.25π`），
   * 之后每一杆一俯身就还是 45°，得自己再拧回来。
   *
   * ⚠️ 只复位**输入**（仰角 / 力度）：出杆方向、塞、瞄准角都不动 ——
   *    原版同一处也只复位这两项。
   */
  resetAimInputs(): void {
    this.elevation = 0;
    this.power = FPC_TUNING.defaultPower;
    /*
     * 🔴 2026-11（主人报「击球之后下次击球还是上次的塞」）：
     * 原版在控制组 `activate()` 里把杆的状态一起清掉，所以**塞必须和力度/仰角一起复位**。
     * 以前这里只复位了后两项 ⇒ 上一杆的左塞/低杆会黏到下一杆（而且玩家看不出来，
     * 因为塞位图只显示"当前值"，不显示"这是上一杆留下的"）。
     */
    this.clearSpin();
  }

  /**
   * 直接设置塞杆（归一化 −1..1，与 `ShotParams` 同向：`side` 正 = 右塞、`vertical` 正 = 高杆）。
   *
   * 符号换算见 `normalizedSpin()` 的推导（`side` 与局部 `+Z` 反号）。
   * 供自动测试与自检探针使用——真人玩家走 `moveSpin()`（鼠标拖动）。
   */
  setSpinNormalized(side: number, vertical: number): void {
    const max = this.maxTipOffset();
    this.locTip.z = -clamp(side, -1, 1) * max;
    this.locTip.y = clamp(vertical, -1, 1) * max;
    this.clampSpin();
  }

  /** 直接设置水平瞄准角（弧度）。`0 = +X`、`π/2 = +Z`（与 `ShotParams.aimYaw` 同向） */
  setAimYaw(rad: number): void {
    this.aimYaw = rad;
  }

  // ------------------------------------------------------------ 每帧推进

  /**
   * 推进一帧。
   *
   * @param dt      帧间隔（秒）
   * @param cueBall 母球当前状态（`null` = 不在台面上，此时瞄准态退化为「看着桌面中心」）
   */
  update(dt: number, cueBall: CueBallState | null): void {
    this.updateVisualElevation(dt);
    const frames = clamp(dt * 60, 0, 8); // 归一化到 60fps 的「帧数」，并防大跳

    this.updateStateTween(frames);
    this.updateSquatTween(frames);
    this.updateOrbit(frames);
    /*
     * 🔴 过渡期把「人位 / 瞄准角」重新对齐 —— 原版 `ni.update` 的 `si` / `ii` 分岔
     * （俯身期站位跟着瞄准转、起身期瞄准跟着站位转，见 `syncTransitionStance`）。
     *
     * 必须排在 `updateOrbit()` **之后**：那一帧站位/瞄准角已经转过去了，
     * 这里才用新值算另一半；否则会晚一帧、在惯性尾巴上留下一个小台阶。
     */
    this.syncTransitionStance(cueBall);
    // ⚠️ 顺序与原版 `ai.update()` 一致：补间先推进，再让 `Ze` 用**本帧的新 gain** 走一步
    this.updateLookGainTween(dt);
    this.updateLookSpring(dt);
    // 瞄准侧向转头弹簧（原版 headCtl `Ui.update()`：先 `_lookAtSpd.update` 再两个 `Ze.update`）
    this.updateSideGainTween(dt);
    this.updateSideLookSpring(dt);
    this.updatePose(cueBall);
  }

  /**
   * 推进 `ai._followSpd` 那条**增益补间**（原版 `W.update()` / `tickTime()` 的逐字对应）。
   *
   * ```js
   * tickTime(t) { let e = this.state * this.timeScale, i = this.time + t * e, s = G;
   *   if (e > 0) { if (i >= this.totalLifeTime - s) return (this.time = this.totalLifeTime, this.state = 0), this.duration; … }
   *   …; return (this.time = i), (i -= this.delay) < s ? 0 : i }
   * update(t) { …; const e = this.tickTime(t);
   *   this.renderedTime !== e && (this.renderedTime = e,
   *     this.uneaseRenderedRatio = e / this.duration, this.render(this.ease(this.uneaseRenderedRatio))) }
   * render(t) { for (let n in e) s[n] = e[n] + i[n] * t }        // Y.render：from + change·ratio
   * ```
   * 因为 `q.defaultEase` 是恒等、`delay = 0`、`duration = .35`，
   * 所以 `gain = 0.05 + (0.26 − 0.05) · clamp(time / 0.35, 0, 1)`。
   */
  private updateLookGainTween(dt: number): void {
    if (!this.lookGainRunning) return;
    this.lookGainT += dt;
    const end = FPC_TUNING.followSpeedSeconds - FPC_TUNING.tweenEpsilon;
    if (this.lookGainT >= end) {
      this.lookGainT = FPC_TUNING.followSpeedSeconds;
      this.lookGainRunning = false; // 原版 `state = 0`：到点后不再需要 update
    }
  }

  /** 本帧 `Ze` 实际使用的 `gain`（原版 `_eyeTarget[*].gain`，被补间每帧改写） */
  private get lookGain(): number {
    const u = clamp(this.lookGainT / FPC_TUNING.followSpeedSeconds, 0, 1);
    return lerp(FPC_TUNING.followSpeedFrom, FPC_TUNING.lookZeGain, u);
  }

  /** 原版 `this._followSpd.play(0)`：把补间时间归零并开始跑（`gain` 回到 0.05） */
  private playFollowSpeedTween(): void {
    this.lookGainT = 0;
    this.lookGainRunning = true;
  }

  /** 原版 `this._followSpd.end()`：补间直接落到位（`gain` = 0.26） */
  private endFollowSpeedTween(): void {
    this.lookGainT = FPC_TUNING.followSpeedSeconds;
    this.lookGainRunning = false;
  }

  /**
   * 瞄准侧向转头复位（原版 `Ui.resetSideLookAt(t)`，`1.pretty.js` @3750 逐字）：
   * ```js
   * resetSideLookAt(t) {
   *   if (t) this._locLookAtOffset[0].reset(0), this._locLookAtOffset[1].reset(-this._locOrigX),
   *          this._lookAtSpd.end();
   *   else this._locLookAtOffset[0].to(0), this._locLookAtOffset[1].to(-this._locOrigX),
   *        (t = 1 - Math.abs(this._locLookAtOffset[0].crt) / this._locLookAtOffset[0].clampMax,
   *         this._lookAtSpd.play(t * t * this._lookAtSpd.duration)) }
   * ```
   *
   * @param immediate `!0`：瞬移（crt=tgt、清速度、补间 end）；`!1`：只写目标，
   *   弹簧爬回零位，同时按「离中心越远 gain 越低」回放 `_lookAtSpd`。
   */
  private resetSideLook(immediate: boolean): void {
    const R = PERSON_CONTROLLER.innerTrackRadius;
    if (immediate) {
      this.sideLook = 0;
      this.sideLookTgt = 0;
      this.lookDist = R;
      this.lookDistTgt = R;
      this.sideLookVel.angle = 0;
      this.sideLookVel.dist = 0;
      this.sideLookIdle = true;
      this.sideGainT = FPC_TUNING.sideGainSeconds;
      this.sideGainRunning = false;
      return;
    }
    this.sideLookTgt = 0;
    this.lookDistTgt = R;
    this.sideLookIdle = false;
    const u = 1 - Math.abs(this.sideLook) / FPC_TUNING.sideLookClamp;
    this.sideGainT = u * u * FPC_TUNING.sideGainSeconds;
    this.sideGainRunning = true;
  }

  /** 推进侧向 gain 补间（原版 `_lookAtSpd.update(.016)`；缓动 `Power1.easeIn` = u²） */
  private updateSideGainTween(dt: number): void {
    if (!this.sideGainRunning) return;
    this.sideGainT += dt;
    const end = FPC_TUNING.sideGainSeconds - FPC_TUNING.tweenEpsilon;
    if (this.sideGainT >= end) {
      this.sideGainT = FPC_TUNING.sideGainSeconds;
      this.sideGainRunning = false;
    }
  }

  /** 本帧侧向弹簧的 `gain`（原版 `_locLookAtOffset[*].gain`，被 `_lookAtSpd` 改写） */
  private get sideGain(): number {
    const u = clamp(this.sideGainT / FPC_TUNING.sideGainSeconds, 0, 1);
    return lerp(FPC_TUNING.sideGainFrom, FPC_TUNING.sideZeGain, u * u);
  }

  /**
   * 注视点的**每帧阻尼积分**（原版 `ai.update()` 里 `_eyeTarget[s].update()` 那一段）。
   *
   * ```js
   * // 1.chunk.js @97016，`ai.update(t, e)`（t = dt，e = 输出对象）
   * this._followSpd.needsUpdate && this._followSpd.update(t),
   * for (s in i) i[s].needsUpdate && i[s].update() && (n = !0), e[s] = i[s].crt
   * ```
   * 也就是**每帧推一步，输出的是 `crt`（当前值）而不是 `tgt`（目标值）**。
   * 这一步让「屏幕上的视角」与「鼠标事件率」彻底解耦：事件来得再密，
   * 一帧也只走一步；事件断了，弹簧也会把剩下的行程走完（连续收尾，不是急刹）。
   *
   * ## 默认：逐字移植原版 `Ze`（2026-11 第四轮，父代理授权的路线 (a)）
   *
   * `x` / `z` 两轴**各自独立**一个 `Ze`（原版就是三个独立实例），
   * 各带自己的 `_v` 与 `eps` 吸附。`dt` 归一的方式见 `zeAdvance()`。
   *
   * ## 回退：`?look=exp` → 上一轮自创的一阶指数
   *
   * `crt += (tgt − crt)·(1 − exp(−dt/tau))`，**无吸附、无停机**，
   * 与第四轮之前的行为逐位相同，供主人 A/B 对比。
   */
  private updateLookSpring(dt: number): void {
    if (this.lookIdle) return; // 吸附之后状态彻底冻结（原版 `needsUpdate = false`）
    if (!(dt > 0)) return;

    if (this.lookDamper === 'exp') {
      const k = 1 - Math.exp(-dt / FPC_TUNING.lookSpringTau);
      const c0 = this.lookCurrent;
      c0.x += (this.lookTarget.x - c0.x) * k;
      c0.z += (this.lookTarget.z - c0.z) * k;
      return;
    }

    const n = dt * 60; // 归一到「60 fps 的帧数」
    // `dt` 恰好是 1/60 时走原版**逐字**的一步（下面的分数幂在 n=1 时数学上等价，
    // 但浮点结合顺序不同；探针与单测都用 1/60 定步长，走这条分支可以做到逐位相同）。
    const exact = Math.abs(n - 1) < 1e-12;
    const gain = this.lookGain; // `_followSpd` 补间期间会小于稳态的 0.26
    let settled = true;
    // 两轴各自一个 `Ze`（原版 `_eyeTarget.x/y/z` 是三个独立实例，各带自己的 `_v`）
    for (const axis of ['x', 'z'] as const) {
      const tgt = this.lookTarget[axis];
      const e = tgt - this.lookCurrent[axis];
      if (Math.abs(e) < FPC_TUNING.lookSnapEps) {
        // 原版 `Ze.update()` 的第一条分支：吸附到目标并停机
        this.lookVel[axis] = 0;
        this.lookCurrent[axis] = tgt;
        continue;
      }
      if (exact) {
        let v =
          FPC_TUNING.lookZeBias * this.lookVel[axis] +
          (1 - FPC_TUNING.lookZeBias) * (this.lookVel[axis] + e * gain);
        v *= FPC_TUNING.lookZeDamping;
        this.lookVel[axis] = v;
        this.lookCurrent[axis] += v;
      } else {
        const stepped = this.zeAdvance(e, this.lookVel[axis], n, gain);
        if (Math.abs(stepped.e) < FPC_TUNING.lookSnapEps) {
          // 分数步长才可能「一步跨进 eps 里」；原版每帧一步时不会出现这种情况
          this.lookVel[axis] = 0;
          this.lookCurrent[axis] = tgt;
          continue;
        }
        this.lookVel[axis] = stepped.v;
        this.lookCurrent[axis] = tgt - stepped.e;
      }
      settled = false;
    }
    if (settled) this.lookIdle = true;
  }

  /**
   * 瞄准态侧向转头弹簧的**每帧积分**（原版 headCtl `Ui.update()` 的 LOOKAT 分支：
   * 先 `_lookAtSpd` 补间走一步，再两个 `Ze.update()` 各走一步）。
   *
   * 与站立注视点弹簧（`updateLookSpring`）同一套机制、**不同参数**（`sideZe*`，
   * `Ze(.4,.25,.5,.001)`）：两个轴（转角 / 距离）各自独立带速度状态，
   * `|e| < eps` 吸附停机。这就是「瞄准态拖动有阻尼感」的来源——
   * 原版站立/瞄准两条注视通道**都有**这一层，本工程瞄准侧之前缺了。
   */
  private updateSideLookSpring(dt: number): void {
    if (this.sideLookIdle) return;
    if (!(dt > 0)) return;

    if (this.lookDamper === 'exp') {
      // A/B 回退：一阶指数（与站立 `?look=exp` 同一开关），同样以 eps 停机
      const k = 1 - Math.exp(-dt / FPC_TUNING.lookSpringTau);
      this.sideLook += (this.sideLookTgt - this.sideLook) * k;
      this.lookDist += (this.lookDistTgt - this.lookDist) * k;
      if (
        Math.abs(this.sideLookTgt - this.sideLook) < FPC_TUNING.sideSnapEps &&
        Math.abs(this.lookDistTgt - this.lookDist) < FPC_TUNING.sideSnapEps
      ) {
        this.sideLook = this.sideLookTgt;
        this.lookDist = this.lookDistTgt;
        this.sideLookIdle = true;
      }
      return;
    }

    const n = dt * 60; // 归一到「60 fps 的帧数」
    const exact = Math.abs(n - 1) < 1e-12; // 60 fps 走原版逐字的一步（见 updateLookSpring）
    const gain = this.sideGain; // `_lookAtSpd` 补间期间会小于稳态的 0.25
    let settled = true;
    for (const axis of ['angle', 'dist'] as const) {
      const crt = axis === 'angle' ? this.sideLook : this.lookDist;
      const tgt = axis === 'angle' ? this.sideLookTgt : this.lookDistTgt;
      const e = tgt - crt;
      if (Math.abs(e) < FPC_TUNING.sideSnapEps) {
        this.sideLookVel[axis] = 0;
        if (axis === 'angle') this.sideLook = tgt;
        else this.lookDist = tgt;
        continue;
      }
      if (exact) {
        let v =
          FPC_TUNING.sideZeBias * this.sideLookVel[axis] +
          (1 - FPC_TUNING.sideZeBias) * (this.sideLookVel[axis] + e * gain);
        v *= FPC_TUNING.sideZeDamping;
        this.sideLookVel[axis] = v;
        const next = crt + v;
        if (axis === 'angle') this.sideLook = next;
        else this.lookDist = next;
      } else {
        const stepped = this.zeAdvance(
          e,
          this.sideLookVel[axis],
          n,
          gain,
          FPC_TUNING.sideZeBias,
          FPC_TUNING.sideZeDamping,
        );
        if (Math.abs(stepped.e) < FPC_TUNING.sideSnapEps) {
          this.sideLookVel[axis] = 0;
          if (axis === 'angle') this.sideLook = tgt;
          else this.lookDist = tgt;
          continue;
        }
        this.sideLookVel[axis] = stepped.v;
        if (axis === 'angle') this.sideLook = tgt - stepped.e;
        else this.lookDist = tgt - stepped.e;
      }
      settled = false;
    }
    if (settled) this.sideLookIdle = true;
  }

  /**
   * 把 `Ze` 的**每帧一次**迭代推广到任意 `dt`：取状态矩阵的 `n = dt·60` 次幂。
   *
   * 用 Cayley–Hamilton，`Mⁿ = a·M + b·I`，其中（`λ1 ≠ λ2`，本参数下 `disc > 0` 恒成立）
   * ```
   * a = (λ1ⁿ − λ2ⁿ)/(λ1 − λ2)          b = (λ1·λ2ⁿ − λ2·λ1ⁿ)/(λ1 − λ2)
   * ```
   * `n = 1` 时 `a = 1, b = 0` ⇒ 退化成原版逐字的那一步；
   * `n = 0` 时 `a = 0, b = 1` ⇒ 恒等。
   *
   * 这样**高刷屏与 60 Hz 手感一致**（同一段墙钟时间走同样的行程），
   * 而 60 fps 下与原版**逐位相同**（见 `test/fpcCamera.test.ts` 的对齐用例）。
   *
   * @param e 当前误差 `tgt − crt`
   * @param v 当前速度 `_v`
   * @param n 归一化帧数 `dt · 60`
   * @param gain 本帧的 `Ze.gain`（补间期间不是稳态值）
   * @param bias `Ze.bias`（站立注视点弹簧 .5；瞄准侧向弹簧 .4）
   * @param damping `Ze.damping`（两者都是 .5）
   */
  private zeAdvance(
    e: number,
    v: number,
    n: number,
    gain: number,
    bias: number = FPC_TUNING.lookZeBias,
    damping: number = FPC_TUNING.lookZeDamping,
  ): { e: number; v: number } {
    // 稳态参数（站立注视点弹簧拖动时的常驻值）用模块级预算好的特征值；
    // 补间期间 gain 变化、或瞄准侧向弹簧（bias .4 / gain .25）才现算。
    let c = ZE_C;
    let l1 = ZE_L1;
    let l2 = ZE_L2;
    const d = damping;
    if (gain !== ZE_GAIN || bias !== FPC_TUNING.lookZeBias || d !== ZE_D) {
      c = d * (1 - bias) * gain;
      const tr = 1 - c + d;
      const sq = Math.sqrt(tr * tr - 4 * d);
      l1 = (tr + sq) / 2;
      l2 = (tr - sq) / 2;
    }
    const l1n = Math.pow(l1, n);
    const l2n = Math.pow(l2, n);
    const den = l1 - l2;
    const a = (l1n - l2n) / den;
    const b = (l1 * l2n - l2 * l1n) / den;
    const me = (1 - c) * e - d * v; // M 第一行
    const mv = c * e + d * v; // M 第二行
    return { e: a * me + b * e, v: a * mv + b * v };
  }

  /**
   * 写注视点**目标**（唯一入口）。
   *
   * 所有改目标的地方（鼠标拖动 / `R` 复位 / 进瞄准 `lookTo`）都必须走这里，
   * 因为它负责**解除 `Ze` 的停机状态**（原版靠 `Xe._directTo/_directMove` 里的
   * `requireUpdate()` 把 `needsUpdate` 置回 `true`）。
   */
  private setLookTarget(x: number, z: number): void {
    this.lookTarget.x = x;
    this.lookTarget.z = z;
    this.lookIdle = false;
  }

  // ------------------------------------------------------------ 跟随母球（方案 A）

  /**
   * 出杆后让**注视点**跟着母球走（原版 `lookAtCtl.follow(ball)`，`1.pretty.js` @3214）。
   *
   * ## 为什么需要它（2026-11 主人报「起身抬杆有点生硬」）
   *
   * 出杆后我们的注视点是「从瞄准点线性插值回**站立自由注视点**」，
   * 而那个点默认是**台心 (0,0)** ⇒ 镜头一边上升、一边把视线甩向台子中间
   * （单机实测摆幅 **1.04 m**），彻底离开刚打的那一杆。
   * 原版 `_launchShot` 调了 `t.follow(cueBall)`（@4283），所以它起身结束时
   * 视线仍落在**球**附近（原版实测 2.1 s 时 `look=(-0.671,-0.172)`）。
   *
   * ## 与原版逐字对齐的两点
   *
   * 1. `follow()` 里是 `_followSpd.pause(0)` ⇒ 增益补间停在**起点**、`gain` 恒为 0.05，
   *    所以跟随阶段那条弹簧很慢（原版 1.2 s 内只挪约 0.25 m），**不会**变成
   *    「镜头自己在慢慢转」。
   * 2. `unfollow()` 里是 `_followSpd.play()` ⇒ 解绑后增益升回 0.26，把剩余误差收干净。
   *
   * ⚠️ 只动**注视点**，绝不动相机位置：位置仍然来自
   *    `Lerp(bodyPosition, headCtl.position, stateRatio)`，起身补间一结束就回到站立轨道。
   *    所以「出杆后相机不跟着母球跑」这条约束依然成立。
   */
  followLookAt(x: number, z: number): void {
    if (!this.followingCue) {
      this.followingCue = true;
      // 原版 `_followSpd.pause(0)`：补间停在起点 ⇒ `gain` = `followSpeedFrom`（0.05）
      this.lookGainT = 0;
      this.lookGainRunning = false;
    }
    this.lookTarget.x = x;
    this.lookTarget.z = z;
    this.lookIdle = false;
  }

  /** 停止跟随母球（原版 `lookAtCtl.unfollow()`：目标定住 + `_followSpd.play()`） */
  unfollowLookAt(): void {
    if (!this.followingCue) return;
    this.followingCue = false;
    this.playFollowSpeedTween();
  }

  /** 是否正在跟随母球（探针/调试用；原版 `isFollowing`） */
  get isFollowingCue(): boolean {
    return this.followingCue;
  }

  /** STAND ↔ AIM 过渡（原版 `_stateTransitionTween`，1.2 s easeInOut） */
  private updateStateTween(frames: number): void {
    const target = this.state === FpcState.AIM ? 1 : 0;
    if (this.stateRatio === target) return;
    const step = frames / (FPC_TUNING.stateTweenSeconds * 60);
    if (target > this.stateRatio) this.stateRatio = Math.min(target, this.stateRatio + step);
    else this.stateRatio = Math.max(target, this.stateRatio - step);
  }

  /** 蹲下/站起过渡（原版 `_standUpDownTween`，0.6 s easeInOut） */
  private updateSquatTween(frames: number): void {
    const target = this.squatHeld ? 1 : 0;
    if (this.squatRatio === target) return;
    const step = frames / (FPC_TUNING.squatTweenSeconds * 60);
    if (target > this.squatRatio) this.squatRatio = Math.min(target, this.squatRatio + step);
    else this.squatRatio = Math.max(target, this.squatRatio - step);
  }

  /**
   * 轨道推进（原版 `ni.update()` 的逐段对应）。
   *
   * ```js
   * this._angularSpd += r.crt;                                  // r = _orbitSpd（平滑目标）
   * if (0 !== this._angularSpd) {
   *   let t = 1 - Math.abs(Math.sin(n.angle)), i = .2 * e.renderedRatio + .8;
   *   Math.abs(this._angularSpd *= this._inertia) < 1e-4 ? this._angularSpd = 0 : 0;
   *   n.angle += (1 + n.scaleX * t - t) * this._angularSpd * i;
   * }
   * ```
   */
  private updateOrbit(frames: number): void {
    const dir = (this.orbitRight ? 1 : 0) - (this.orbitLeft ? 1 : 0);
    const targetSpeed = FPC_TUNING.orbitSpeed * dir;
    /*
     * 🔴 原版 `Ke(15, .001).update()` 的逐字对应（**第四轮补上的 eps 吸附**）：
     * ```js
     * let i = this.tgt - this.crt; this.needsUpdate = !1;
     * Math.abs(i) < this.eps ? this.crt = this.tgt          // ← 之前整段漏掉了
     *   : (this.crt += i / this.step, this.needsUpdate = !0)
     * ```
     * 少了这一句，`orbitSpeed` 就只会按 `(14/15)ⁿ` 无限渐近、**永不归零**，
     * 而它每帧仍在给 `angularSpeed` 灌值 ⇒ 松手后惯性尾巴被拉长一倍以上
     * （实测：额外转过 4.41° → 7.75°，停住帧数 29 → 69）。详见 `orbitSpeedEps` 的注释。
     */
    const diff = targetSpeed - this.orbitSpeed;
    if (Math.abs(diff) < FPC_TUNING.orbitSpeedEps) {
      this.orbitSpeed = targetSpeed;
    } else {
      // `step = 15` 帧把误差补完（`dt` 归一：一帧走 `frames/15` 的份额）。
      // ⚠️ 写成 `(diff * frames) / step` 而不是 `diff * (frames / step)`：
      //    `frames === 1` 时前者逐位等于原版的 `crt += d / this.step`，
      //    后者会因「先除后乘」的浮点结合顺序差出 1 ulp（0.00012 vs 0.00011999…）。
      this.orbitSpeed += (diff * frames) / FPC_TUNING.orbitSpeedStep;
    }

    this.angularSpeed += this.orbitSpeed * frames;
    if (this.angularSpeed !== 0) {
      this.angularSpeed *= Math.pow(FPC_TUNING.orbitInertia, frames);
      if (Math.abs(this.angularSpeed) < FPC_TUNING.orbitStopEps) this.angularSpeed = 0;
    }

    // ⚠️ 这里的两项都取**当前活动轨道**的参数（原版 `ni.update` 里
    //    `t = 1 - Math.abs(Math.sin(n.angle))`，`n = this._tracks[活动轨]`）。
    //
    // 🔶 **顺带修正的既有小偏差，不在本轮两个 bug 范围内（2026-11 记录，便于追溯）**：
    //    原来无论在哪条轨道，`t` 都固定用 `sin(trackAngle)` 算，
    //    于是 AIM 态绕母球时的角速度调制用了站立轨的角度——与原版不符。
    //    这里改成取活动轨道（AIM 用 `aimTrackAngle`）。行为变化仅限
    //    「瞄准态按 A/D 时每帧角速度的调制系数」，不影响出杆参数与相机终态。
    const aiming = this.state === FpcState.AIM;
    const scaleX = aiming ? 1 : PERSON_CONTROLLER.trackScaleX;
    const t = 1 - Math.abs(Math.sin(aiming ? this.aimTrackAngle : this.trackAngle));
    const damp = 0.2 * easeInOut(this.stateRatio) + 0.8;
    const delta = (1 + scaleX * t - t) * this.angularSpeed * damp;
    if (delta === 0) return;

    if (aiming) {
      // 瞄准态：绕**母球**转 → 同时改瞄准轨道角与瞄准角（原版 track1 的 `center` 是母球）
      this.aimTrackAngle += delta;
      this.aimYaw += delta;
      // 原版 `0 !== this._angularSpd` 会置 `_ctlPointsDirty`；这里等价地记下「转过了」
      this.aimOrbited = true;
    } else {
      // 站立态：只改站立轨道角。**绝不动 `aimTrackAngle`**——
      // 否则「蹲下绕母球转一圈再起身」之后的投影基准就错了。
      this.trackAngle += delta;
    }
  }

  /**
   * 某条轨道在角度 `angle` 处的**轨道点**（原版 `ni.update` 末尾的输出）。
   *
   * ```js
   * i.x = n.center.x + Math.cos(n.angle) * n.radius * n.scaleX,
   * i.z = n.center.y + Math.sin(n.angle) * n.radius
   * ```
   * 站立轨：`center` = 台心、`radius` = 2.05、`scaleX` = 1.55；
   * 瞄准轨：`center` = 母球、`radius` = 0.38、`scaleX` = 1。
   * 眼高那一路（`ri.update`）只对站立轨有意义，所以这里用 `withEyeHeight` 分开。
   */
  private trackPoint(angle: number, withEyeHeight: boolean): Point3 {
    const r = easeInOut(this.stateRatio);
    const squat = easeInOut(this.squatRatio);
    return {
      x:
        this.tableCenter.x +
        Math.cos(angle) * PERSON_CONTROLLER.trackRadius * PERSON_CONTROLLER.trackScaleX,
      y: withEyeHeight
        ? PERSON_CONTROLLER.eyeStandHeight +
          (1 - r) * squat * (PERSON_CONTROLLER.eyeSquatHeight - PERSON_CONTROLLER.eyeStandHeight)
        : this.tableCenter.y,
      z: this.tableCenter.z + Math.sin(angle) * PERSON_CONTROLLER.trackRadius,
    };
  }

  /**
   * 站立态眼睛位置（椭圆轨道 + 眼高）。
   *
   * 原版 `ni.update()`：`x = center.x + cos(angle) * radius * scaleX`、
   * `z = center.y + sin(angle) * radius`；`ri.update()`：
   * `y = eyeStandHeight + (1 - stateRatio) * squatRatio * (eyeSquat - eyeStand)`。
   */
  private standEye(): Point3 {
    return this.trackPoint(this.trackAngle, true);
  }

  private aimCtlDir(): { x: number; z: number } {
    // ⚠️ 本工程把 `aimTrackAngle` 定义为「母球 → 控制点」这条射线的**正向方位角**
    //    （原版 `_tracks[1].angle` 是它的反方向，见 `alignAimWithStance` 的注释），
    //    所以控制点就在 `cue + 0.38·(cos, sin)` 上。
    return { x: Math.cos(this.aimTrackAngle), z: Math.sin(this.aimTrackAngle) };
  }

  /**
   * 瞄准轨道上的**控制点**（原版 `ii` 的 `_ctlPoint`，@91647）。
   *
   * ```js
   * const ii = (t /* 站立轨 *\/, e /* 瞄准轨 *\/, i /* 站位输出 *\/, s /* 控制点输出 *\/) => {
   *   let n = t.center, r = n.x + Math.cos(t.angle)*t.radius*t.scaleX,
   *       a = n.y + Math.sin(t.angle)*t.radius, o = e.center,
   *       l = Math.atan2(a - o.y, r - o.x),                    // 母球 → 人位 的方向角
   *       h = o.x + Math.cos(l)*e.radius*e.scaleX,             // 瞄准轨上的点
   *       c = o.y + Math.sin(l)*e.radius;
   *   i.set(r, a), s.set(h - r, c - a) }
   * ```
   *
   * 也就是「从母球看出去、方向取人位、长度取内轨半径 0.38」的那个点——
   * **恒在母球后方 0.38 m、朝向站立站位**。
   *
   * ## 🔴 `aimTrackAngle` 的语义（本轮最绕的一处，必须写清楚）
   *
   * 原版里 `_tracks[1].angle`（本工程的 `aimTrackAngle`）就是「母球 → 控制点」
   * 这条射线的方向角，而 `ii()` 永远返回「母球 + 0.38 × 该方向」。
   * 两条约束合起来只有一个自由度：**方向**。
   *
   * 于是：
   * - `alignAimWithStance()`（进瞄准，原版 `ti`）把它设为
   *   `atan2(站位.z − 母球.z, 站位.x − 母球.x)`——即「站位 → 母球」的反方向；
   * - 按 A/D 时它每帧加 delta（`updateOrbit`），瞄准方向真的转了；
   * - 出瞄准时 `alignStanceWithAim()`（原版 `ei`）把它换算成新的站立轨角。
   */
  aimCtlPoint(cueBall: CueBallState | null): Point3 {
    const cue = this.aimAnchor(cueBall);
    const dir = this.aimCtlDir();
    return {
      x: cue.x + dir.x * PERSON_CONTROLLER.innerTrackRadius,
      y: cue.y,
      z: cue.z + dir.z * PERSON_CONTROLLER.innerTrackRadius,
    };
  }

  /**
   * 把一个点投影到「绕桌站立椭圆」上求角度（原版 `$e.angleToCenter`，
   * 即 `ei` 里 `n.angleToCenter(r.x, r.y)` 那一步）。
   *
   * 椭圆按 `x/(R·scaleX) = cosθ`、`z/R = sinθ` 反解。
   * 公开给单元测试用（`test/fpcCamera.test.ts` 会拿它与 `originalEiStandAngle` 对照）。
   */
  standAngleAt(p: Point3): number {
    const rx = PERSON_CONTROLLER.trackRadius * PERSON_CONTROLLER.trackScaleX;
    const rz = PERSON_CONTROLLER.trackRadius;
    const cx = (p.x - this.tableCenter.x) / rx;
    const cz = (p.z - this.tableCenter.z) / rz;
    if (cx * cx + cz * cz < 1e-9) return this.trackAngle;
    return Math.atan2(cz, cx);
  }

  /**
   * 原版 `ei(母球, 控制点, 站立轨)` 的**逐字复算**（含包内 `angleToCenter` 的原始写法）。
   *
   * ```js
   * const ei = (t, e, i, s, n) => {              // (母球x, 母球z, 目标点x, 目标点z, 轨道)
   *   let r = n.getLineCrossedPoint(t, e, i, s);
   *   n.angle = r ? n.angleToCenter(r.x, r.y) : Math.atan2(s - e, i - t) };
   * // getLineCrossedPoint：过 (t,e)-(i,s) 的直线 ∩ 椭圆，先取 points[0]，
   * //   若 (i-t)*(o-t) + (s-e)*(l-u) < 0 则改取 points[1]（o,l = 交点）；
   * //   `r` 为真时再 (i+1)%2 翻一次
   * // angleToCenter(t, e) = Math.atan2((e-cy)*a, (t-cx)*b)
   * //   其中 a = scaleX*radius = Rx、b = 1*radius = Rz（resetWithScaledCircle(scaleX,1,radius,…)）
   * ```
   *
   * ## 🔴 近交点 vs 远交点 —— 本轮用**实测数字**定案的关键
   *
   * 两个交点分别对应「母球沿射线射出时的**出射点**（近）」与「另一侧的交点（远）」。
   * 实测（`packages/client/test/fpcCamera.test.ts` 的 20 轮对照用例）：
   *
   * | 取法 | 不绕圈（φ=0）时的结果 | 是否幂等 |
   * |---|---|---|
   * | **近交点** | 精确等于原 `trackAngle`（逐位相同） | ✅ 5 轮全部 bit-equal |
   * | 远交点 | `−0.2095`（比原值偏 2.93 rad ≈ 168°，身体会被甩到桌心对面） | ❌ |
   *
   * 近交点幂等的原因是构造性的：母球与站立站位 S 都在射线上，射线与椭圆的**出射点就是 S**，
   * 所以 `angleToCenter(S)` 还原出原角度 ⇒ `ti ∘ ei = id`。
   * 本文件照此取**近交点**（`u = (−b − √disc) / a`，包内 `points[0]`）。
   *
   * ⚠️ 但 `angleToCenter` 的公式与「椭圆参数角」**不是同一个投影**：
   *    `angleToCenter = atan2(Δz·Rx, Δx·Rz)`（交叉相乘），
   *    而参数角是 `atan2(Δz/Rz, Δx/Rx)`。两者在 `Rx ≠ Rz` 时不同。
   *    本例中 S 正好在椭圆上且是参数点，两种写法都能还原 `π`；
   *    但一般情况下只有 `angleToCenter` 的写法才是原版。
   */
  originalEiStandAngle(cueBall: CueBallState | null, roots: 'near' | 'far' = 'near'): number {
    const cue = this.aimAnchor(cueBall);
    const ctl = this.aimCtlPoint(cueBall);
    const rx = PERSON_CONTROLLER.trackRadius * PERSON_CONTROLLER.trackScaleX;
    const rz = PERSON_CONTROLLER.trackRadius;
    const dx = ctl.x - cue.x;
    const dz = ctl.z - cue.z;
    const a = (dx / rx) * (dx / rx) + (dz / rz) * (dz / rz);
    if (!(a > 1e-18)) return this.trackAngle;
    const px = (cue.x - this.tableCenter.x) / rx;
    const pz = (cue.z - this.tableCenter.z) / rz;
    const b = px * (dx / rx) + pz * (dz / rz);
    const c = px * px + pz * pz - 1;
    const disc = b * b - a * c;
    if (!(disc > 0)) return this.trackAngle; // 母球必在椭圆内，理论上不会发生
    const sq = Math.sqrt(disc);
    // `points[0]` 对应较小的 u（离母球更近的那个交点）——包内同样是先取 points[0]
    const u = roots === 'near' ? (-b - sq) / a : (-b + sq) / a;
    const hit = { x: cue.x + dx * u, y: this.tableCenter.y, z: cue.z + dz * u };
    // 原版 `_ellipse.angleToCenter`：`atan2((z-cy)*a, (x-cx)*b)`，a = Rx、b = Rz
    return Math.atan2((hit.z - this.tableCenter.z) * rx, (hit.x - this.tableCenter.x) * rz);
  }

  /**
   * 相机 / 球杆**共用**的朝向基（原版那套矩阵的三列）。
   *
   * 🔴 逐字来自 `1.chunk.js` @114200 的 `Ui.update()`（相机头）与 @111436 的
   * `Ei.render()`（球杆）——**两者用的是同一个公式、同一组角度**：
   *
   * ```js
   * // Ui.update() 的 TRANSFORM 段（H = _angleH，V = _angleV）
   * t[0]=cos(H)cos(V); t[1]=sin(V); t[2]=-cos(V)sin(H)
   * t[4]=-cos(H)sin(V); t[5]=cos(V); t[6]=sin(H)sin(V)
   * t[8]=sin(H);       t[9]=0;      t[10]=cos(H)
   * // Ei.render() —— 同一套（y = rotation.y, z = rotation.z）
   * e[0]=cos(y)cos(z); e[1]=sin(z); e[2]=-cos(z)sin(y)
   * e[4]=-cos(y)sin(z); e[5]=cos(z); e[6]=sin(z)sin(y)
   * e[8]=sin(y);       e[9]=0;      e[10]=cos(y)
   * ```
   *
   * 而 `Ei.update()`（@110400）用
   * `a.setAngles(this._stickCtl.angleH1, this._stickCtl.rotationZ1)` 把球杆的这两个角
   * **原样灌给相机头**，所以「球杆的局部 +X == 相机的视线方向」是**构造性成立**的，
   * 不是巧合。这正是主人要的「球杆垂直于视角屏幕」。
   *
   * ## 换算到本工程的角度
   *
   * `Ci._updateKissProps`（@105000）里 `_angleH = atan2(-a, r) + π`，
   * 其中 `r = ctl.x − target.x`、`a = ctl.z − target.z`、`target` = 母球、`ctl` = 人的站位
   * → 记 `aimYaw = atan2(dir.z, dir.x)`，则 **`_angleH = −aimYaw`**；
   * `_rotation.z = asin(kissDir.y)` 且球杆抬杆（仰角）越大 `_angleV` 越大，
   * 于是 **`_angleV = −elevation`**（杆头指向球，杆尾抬高 ⇒ 局部 +X 朝下）。
   *
   * 代入得：
   * - `forward` = 球杆局部 +X 在世界里的像 = `(cos(aimYaw)cos(e), −sin(e), sin(aimYaw)cos(e))`
   * - `up`      = 局部 +Y = `(cos(aimYaw)sin(e), cos(e), sin(aimYaw)sin(e))`
   * - `side`    = 局部 +Z = `(−sin(aimYaw), 0, cos(aimYaw))`
   *
   * 已用原版线上实测反查：`aimYaw = 0.004133`、`elevation = 0.03503` 时
   * 实测球杆 +X = `(0.99938, −0.03502, 0.00413)`，本公式给出
   * `(0.999378, −0.035023, 0.004130)`——逐位吻合。
   */
  /**
   * 相机 / 准星用的基向量：仰角取**平滑后**的 `elevationVisual`。
   *
   * 为什么要平滑见 `visualElevationTau` —— 滚轮每刻度 1.15° 直接吃会一顿一顿。
   * ⚠️ 出杆几何必须用 `aimBasisExact()`，否则「刚拧完仰角立刻开杆」的那一杆，
   *    杆的触球点会落后 2~3 帧（差 1~2 个刻度）。
   */
  aimBasis(): { forward: Point3; up: Point3; side: Point3 } {
    return this.basisAt(this.elevationVisual);
  }

  /**
   * **精确**基向量（= 受限仰角原值，不含视觉平滑）：出杆几何用这一份。
   *
   * `gview.fireShot()` 拿它的 `forward` 当 `kissDir`（决定杆的触球点与随挥方向）。
   */
  aimBasisExact(): { forward: Point3; up: Point3; side: Point3 } {
    return this.basisAt(this.effectiveElevation);
  }

  private basisAt(elevation: number): { forward: Point3; up: Point3; side: Point3 } {
    const ax = Math.cos(this.aimYaw);
    const az = Math.sin(this.aimYaw);
    // ⚠️ 用 `effectiveElevation`（受限值优先）：原版相机俯仰跟着受限杆轴走
    const ce = Math.cos(elevation);
    const se = Math.sin(elevation);
    return {
      forward: { x: ax * ce, y: -se, z: az * ce },
      up: { x: ax * se, y: ce, z: az * se },
      side: { x: -az, y: 0, z: ax },
    };
  }

  /**
   * 把**相机用的**仰角朝 `effectiveElevation` 平滑推进（帧率无关：`1−exp(−dt/τ)`）。
   *
   * 两种情况直接吸附：`dt <= 0`（测试/瞬时求值）、变化 > 0.15 rad（程序化设置，不是人手滚轮）。
   */
  private updateVisualElevation(dt: number): void {
    const target = this.effectiveElevation;
    if (dt <= 0 || Math.abs(target - this.elevationVisual) > 0.15) {
      this.elevationVisual = target;
      return;
    }
    const tau = Math.max(1e-3, FPC_TUNING.visualElevationTau);
    const k = 1 - Math.exp(-dt / tau);
    this.elevationVisual += (target - this.elevationVisual) * k;
    if (Math.abs(target - this.elevationVisual) < 1e-5) this.elevationVisual = target;
  }

  /** 相机当前实际使用的仰角（平滑值；探针/测试用） */
  get visualElevation(): number {
    return this.elevationVisual;
  }

  /**
   * 瞄准态眼睛位置。
   *
   * 🔴 逐字来自 `Ui._updateLocs` + `Ui.update`（@114200）：
   * ```js
   * _updateLocs(t) { let e = t / wi;           // wi = -.9
   *   e > 1 ? e = 1 : e < 0 && (e = 0);
   *   this._locX = this._locOrigX + Ri * e;    // Ri = -.3, _locOrigX = -innerTrackRadius
   *   this._locY = this._locOrigY;             // .12
   *   this._locZ = this._locOrigZ;             // 0
   *   this.lookAtOffset.y = 0;
   *   e > Li && (e -= Li, this._locY += Pi * e, this._locZ += ki * e,
   *              this.lookAtOffset.y = Di * e) }        // Li=.35 Pi=-.2 ki=.08 Di=.3
   * // update() 里：
   * position = translate(母球) + t[0..2]*_locX + t[4..6]*_locY + t[8..10]*_locZ
   * ```
   * 实测反查（`elevation = 0.03503`）：本公式给出
   * `eye − cue = (−0.387230, 0.133642, −0.001600)`，
   * 原版线上读到 `(−0.38723, 0.13364, −0.0016)` ✔
   */
  private aimEye(cueBall: CueBallState | null): Point3 {
    const cue = this.aimAnchor(cueBall);
    const b = this.aimBasis();
    const locX = FPC_TUNING.aimEyeBack + AIM_HEAD.locXPerElevation * this.aimElevationRatio();
    const locY = FPC_TUNING.aimEyeUp;
    return {
      x: cue.x + b.forward.x * locX + b.up.x * locY,
      y: cue.y + b.forward.y * locX + b.up.y * locY,
      z: cue.z + b.forward.z * locX + b.up.z * locY,
    };
  }

  /** `Ui._updateLocs` 里的 `e = clamp(angleV / wi, 0, 1)`（`wi = −0.9`） */
  private aimElevationRatio(): number {
    // ⚠️ 同样跟随受限俯仰：原版 `Ui._updateLocs(this._angleV)` 用的是**受限后**的 `_angleV`
    //    （`setAngles` 刚写进去的那个），所以眼睛的前后位置也跟着杆一起让。
    return clamp(this.elevationVisual / AIM_HEAD.elevationToLocRatio, 0, 1);
  }

  /**
   * 瞄准态「注视点」相对母球球心的偏移（原版 `Ui.lookAtOffset`）。
   *
   * ```js
   * let i = e[0].crt /* sideLook *\/, s = e[1].crt /* lookDist *\/
   *   , n = Math.cos(i) * s + this._locOrigX
   *   , r = Math.sin(i) * s;
   * this.lookAtOffset.x = n * t[0] + r * t[8];
   * this.lookAtOffset.z = n * t[2] + r * t[10];
   * ```
   * `sideLook = 0` 时 `n = innerTrackRadius + (−innerTrackRadius) = 0` ⇒ 偏移为零，
   * 也就是**正好看着母球球心**（实测：`lockedTarget = 母球 (x,z) + 0.03 高度`）。
   */
  private aimLookOffset(): Point3 {
    const b = this.aimBasis();
    const n = Math.cos(this.sideLook) * this.lookDist + FPC_TUNING.aimEyeBack;
    const r = Math.sin(this.sideLook) * this.lookDist;
    const ratio = this.aimElevationRatio();
    const y =
      ratio > AIM_HEAD.lookAtYKnee
        ? AIM_HEAD.lookAtYPerElevation * (ratio - AIM_HEAD.lookAtYKnee)
        : 0;
    return { x: n * b.forward.x + r * b.side.x, y, z: n * b.forward.z + r * b.side.z };
  }

  /**
   * 瞄准期用的母球锚点。
   *
   * ⚠️ **出杆后锁定**：一旦 `holdAimAt()` 记下了球位，这里就返回那个**冻结点**，
   *    而不是活着的母球。否则起身补间的那 1.2 s 里母球已经在滚，
   *    相机会「粘在母球后面」跟着走（主人报的最大问题）。
   */
  private aimAnchor(cueBall: CueBallState | null): Point3 {
    if (this.aimHold) return this.aimHold;
    const live = cueBall ?? this.lastCueBall;
    if (!live) return this.tableCenter;
    return { x: live.x, y: live.y, z: live.z };
  }

  /** 注视点所在的世界高度（原版 `_origin.y = playArea.y + ballRadius + .03`） */
  lookAtHeight(): number {
    return this.tableCenter.y + this.lastCueRadius + FPC_TUNING.lookAtHeight;
  }

  /** 当前（可能正在过渡中的）眼睛位置 */
  private currentEye(cueBall: CueBallState | null): Point3 {
    const a = this.standEye();
    const b = this.aimEye(cueBall);
    const t = easeInOut(this.stateRatio);
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
  }

  /**
   * 由轨道角 / 瞄准角 / 注视点算出眼睛与注视点。
   *
   * | 态 | 眼睛 | 注视点 |
   * |---|---|---|
   * | STAND | 绕桌椭圆轨道 + 眼高 | **台面上的一个点**（`lookTarget`，由拖动平移、`R` 复位到台心） |
   * | AIM | 母球后方 0.38 m、上方 0.12 m（见 `aimEye`） | 母球球心（+0.03 高度）+ 侧向偏移 |
   *
   * 这对应原版 `Ci.update` 的
   * `Vector3.LerpToRef(bodyPosition, headCtl.position, stateRatio, camera.position)`
   * 与 `camera.lockedTarget.copyFromFloats(lockedTarget + lookAtOffset*stateRatio)`
   * （@157348）——**相机永远盯着一个「空间中的点」，不是盯着母球**。
   */
  private updatePose(cueBall: CueBallState | null): void {
    this.rememberCueRadius(cueBall);

    const r = easeInOut(this.stateRatio);

    const eye = this.poseOut.eye;
    const interpolated = this.currentEye(cueBall);
    eye.x = interpolated.x;
    eye.y = interpolated.y;
    eye.z = interpolated.z;

    // ---- 注视点 ----
    const y = this.lookAtHeight();

    // 站立态：台面上的固定点（`lookAtCtl._eyeTarget` 的**当前值** `crt`）
    const freeX = this.lookCurrent.x;
    const freeY = y;
    const freeZ = this.lookCurrent.z;

    // 瞄准态：锚点（= 冻结的母球或活着的母球）+ lookAtOffset
    const anchor = this.aimAnchor(cueBall);
    const off = this.aimLookOffset();
    const aimLookX = anchor.x + off.x;
    const aimLookY = y + off.y;
    const aimLookZ = anchor.z + off.z;

    const look = this.poseOut.lookAt;
    look.x = lerp(freeX, aimLookX, r);
    look.y = lerp(freeY, aimLookY, r);
    look.z = lerp(freeZ, aimLookZ, r);
  }

  // ------------------------------------------------------------ 输出

  /** 当前相机位姿（每帧 `update()` 后有效） */
  get pose(): FpcPose {
    return this.poseOut;
  }

  /**
   * 相机子系统的**内部状态快照**（只读，供 `tools/` 逐帧探针取证用）。
   *
   * ⚠️ 纯读取，不推进任何状态：探针可以每帧调它而不改变相机行为。
   * 有了它，探针才能把「相机位姿怎么来的」拆成
   * 「轨道角 / 轨道角速度 / 注视点目标 / 注视点当前值」逐个观察。
   */
  cameraDebug(): Record<string, number> {
    return {
      /** 站立轨道角（弧度） */
      trackAngle: this.trackAngle,
      /** 瞄准轨道角（弧度，原版 `_tracks[1].angle`） */
      aimTrackAngle: this.aimTrackAngle,
      /** 平滑后的轨道角速度目标 */
      orbitSpeed: this.orbitSpeed,
      /** 当前轨道角速度 */
      angularSpeed: this.angularSpeed,
      /** STAND→AIM 过渡比例 */
      stateRatio: this.stateRatio,
      /** 蹲下比例 */
      squatRatio: this.squatRatio,
      /** 站立态注视点目标 x */
      lookTargetX: this.lookTarget.x,
      /** 站立态注视点目标 z */
      lookTargetZ: this.lookTarget.z,
      /** 站立态注视点**当前值** x（每帧阻尼积分的结果） */
      lookCurrentX: this.lookCurrent.x,
      /** 站立态注视点**当前值** z */
      lookCurrentZ: this.lookCurrent.z,
      /** 注视点高度 */
      lookTargetY: this.lookAtHeight(),
      /** 瞄准态侧向转头（弹簧当前值 `.crt`） */
      sideLook: this.sideLook,
      /** 瞄准态眼睛到注视点距离（弹簧当前值 `.crt`） */
      lookDist: this.lookDist,
      /** 瞄准态侧向转头**目标**（`.tgt`；拖动只写目标，当前值每帧追） */
      sideLookTgt: this.sideLookTgt,
      /** 瞄准态注视距离目标 */
      lookDistTgt: this.lookDistTgt,
      /** 侧向弹簧是否已吸附停机（1 = `needsUpdate === false`） */
      sideLookIdle: this.sideLookIdle ? 1 : 0,
      /** 本帧侧向弹簧的 `gain`（受 `_lookAtSpd` 补间影响，稳态 0.25） */
      sideGain: this.sideGain,
      /** `_lookAtSpd` 补间的当前时间（秒，0..0.5） */
      sideGainT: this.sideGainT,
      /** 当前球半径 */
      cueRadius: this.lastCueRadius,
      /** 注视点阻尼速度状态 x（原版 `Ze._v`） */
      lookVelX: this.lookVel.x,
      /** 注视点阻尼速度状态 z */
      lookVelZ: this.lookVel.z,
      /** 注视点是否已吸附停机（1 = `Ze` 的 `needsUpdate === false`） */
      lookIdle: this.lookIdle ? 1 : 0,
      /** 阻尼实现：0 = 忠实 `Ze`，1 = 一阶指数（`?look=exp`） */
      lookDamperExp: this.lookDamper === 'exp' ? 1 : 0,
      /** 本帧 `Ze` 实际使用的 `gain`（受 `_followSpd` 补间影响，稳态 0.26） */
      lookGain: this.lookGain,
      /** `_followSpd` 补间的当前时间（秒，0..0.35） */
      lookGainT: this.lookGainT,
      /** 是否瞄准态（0/1） */
      aiming: this.state === FpcState.AIM ? 1 : 0,
      /** 是否已读到母球（0/1） */
      hasCueBall: this.lastCueBall ? 1 : 0,
    };
  }

  /**
   * 当前瞄准参数（**直接喂给 `sim-core` 的 `buildStrokeVars`**，不自己另造一套）。
   *
   * 塞杆映射的推导见文件头 §5 与 `sideSpin` / `verticalSpin` 的注释。
   */
  shotParams(): ShotParams {
    const spin = this.normalizedSpin();
    return {
      aimYaw: this.aimYaw,
      aimPitch: this.elevation,
      power: this.power,
      sideSpin: spin.side,
      verticalSpin: spin.vertical,
    };
  }

  /**
   * 站立态注视点的**目标**（台面上的一个点；原版 `lookAtCtl._eyeTarget.tgt`）。
   *
   * ⚠️ 这不是「相机此刻在看哪」——那是 `lookCurrentPoint`。拖动之后两者会差
   *    一个阻尼行程（~0.2 s 内收敛）。需要「玩家想让镜头看哪」时用这个，
   *    需要「镜头此刻在看哪」时用 `pose.lookAt`。
   */
  get lookTargetPoint(): Readonly<{ x: number; z: number }> {
    return this.lookTarget;
  }

  /** 站立态注视点的**当前值**（原版 `lookAtCtl._eyeTarget.crt`；每帧积分出来） */
  get lookCurrentPoint(): Readonly<{ x: number; z: number }> {
    return this.lookCurrent;
  }

  /** 站立态注视点当前的**世界坐标**（含高度；相机此刻真正对着的点） */
  get lookTargetWorld(): Point3 {
    return { x: this.lookCurrent.x, y: this.lookAtHeight(), z: this.lookCurrent.z };
  }

  /** 瞄准期使用的母球锚点（`holdAimAt` 之后就固定不变） */
  get aimAnchorPoint(): Point3 {
    return this.aimAnchor(this.lastCueBall);
  }

  /**
   * 出杆瞬间冻结母球位置（**修复「相机/球杆粘着母球跑」的关键**）。
   *
   * 调用点：`gview.submitShot()` 一被接受就调。
   * 效果：从那之后 `aimAnchor()` 一直返回这个冻结点，起身补间期间
   * 相机与球杆都用它——母球滚到哪儿都与它们无关。
   */
  holdAimAt(cueBall: CueBallState | null): void {
    if (!cueBall) return;
    this.aimHold = { x: cueBall.x, y: cueBall.y, z: cueBall.z };
  }

  /** 解除锚点冻结（进入瞄准态时调用，让镜头重新以真实母球为中心） */
  releaseAimHold(): void {
    this.aimHold = null;
  }

  /**
   * 进瞄准时对齐两条轨道的角度（原版 `ni.update()` 里切到 track1 的那一步，@92980）。
   *
   * ```js
   * if (this._activeTrackIndex !== t) {           // t = 目标轨道号
   *   this._activeTrackIndex = t, this._ctlPointsDirty = !0;
   *   const e = this._tracks[1].center;           // e = 内轨圆心 = 母球
   *   1 === t ? ti(e.x, e.y, i.x, i.z, n)         // 进瞄准
   *           : ei(e.x, e.y, i.x, i.z, n)         // 出瞄准
   * }
   * const ti = (t, e, i, s, n) => { n.angle = Math.atan2(s - e, i - t) };   // = atan2(i.z-e.y, i.x-e.x)
   * ```
   *
   * 其中入参 `(i.x, i.z)` 是**站立轨道上的控制点**（`ii` 的输出）——本实现里
   * 它就等于 `standEye()`（站立轨点完全由 `trackAngle` 决定）。
   * 所以：`aimTrack.angle = atan2(站位.z − 母球.z, 站位.x − 母球.x)`，
   * 而瞄准角（球杆/视线方向）取同一个值 —— 这正是「球杆永远沿人 → 母球」（文件头 §4）。
   *
   * ⚠️ 这里**不**再用 `currentEye()`：那个值在切态那一刻夹在两条轨道之间
   *    （原来 `stateRatio` 已/未更新的时序会让它变成瞄准眼），
   *    原版投影用的自始至终是站立轨道的控制点。
   */
  alignAimWithStance(cueBall: CueBallState | null): void {
    if (!cueBall) return;
    const yaw = this.stanceAzimuth({ x: cueBall.x, y: cueBall.y, z: cueBall.z });
    if (yaw === null) return;
    this.aimTrackAngle = yaw;
    this.aimYaw = yaw;
  }

  /**
   * 「当前站位 → 目标点」的方位角（`null` = 两点重合，无定义）。
   *
   * 这就是原版 `_angleH` 的**全部内容**：
   * ```js
   * // `Ci._updateKissProps`（1.pretty.js @3484）
   * let r = n.x - s.x, a = n.z - s.z;           // n = _worCtlPoint(人位)、s = _worTargetPoint(母球)
   * this._angleH = Math.atan2(-a, r) + Math.PI;  // ≡ atan2(a, r)（差 2π 的整周）
   * ```
   * 而 `_worCtlPoint` 是 `setCtlPoint(t.bodyPosition.x, t.bodyPosition.z)` ——
   * **每帧由 `Ei.syncPersonCtl` 从人物的 `bodyPosition` 灌进来**。
   *
   * ⇒ 原版的瞄准方向**不是**一个「按下 W 时算一次就冻住」的量，
   *    而是**每帧**由「人站在哪」重新算出来的。相机头（`Ui.setAngles(angleH1, …)`）
   *    与球杆（`Ei.render` 的 `composedRotation.y`）用的是**同一个** `_angleH`
   *    ⇒ 两者在数学上**不可能分叉**。这就是原版 `verify_fpc.py` 量到 0.000° 的机制。
   */
  private stanceAzimuth(target: Point3): number | null {
    const body = this.standEye();
    const dx = target.x - body.x;
    const dz = target.z - body.z;
    if (dx * dx + dz * dz < 1e-6) return null;
    return Math.atan2(dz, dx);
  }

  /**
   * 🔴 2026-11 第十三轮修（主人：「持续转动视角时俯身/起身，球杆会跑到屏幕左半侧，
   * 而且起身时视角会要求和球杆对齐 ⇒ 视角微微转动」）。
   *
   * **过渡期每帧把「人位 / 瞄准角」这一对重新对齐**，但**两个阶段的方向相反** ——
   * 这是原版 `ni.update` 末尾那个三元表达式的逐字对应（`1.pretty.js` @3165）：
   *
   * ```js
   * if (this._ctlPointsDirty) { this._ctlPointsDirty = !1;
   *   0 === t ? ii(this._tracks[0], this._tracks[1], s, n)     // t = 0 → 起身期
   *           : si(this._tracks[0], this._tracks[1], s, n) }   // t = 1 → 俯身期
   * i.x = s.x + n.x * e.renderedRatio, i.z = s.y + n.y * e.renderedRatio
   * ```
   *
   * | 阶段 | 原版 | 谁钉谁 | 我们这里 |
   * |---|---|---|---|
   * | **俯身**（state=AIM） | `si` | **站位跟着瞄准转**：`ctlPoint = 射线(母球 → 瞄准轨点) ∩ 站立椭圆` | `trackAngle = originalEiStandAngle(cue, 'near')` |
   * | **起身**（state=STAND） | `ii` | **瞄准跟着站位转**：`ctlPoint = 站立轨点`，`_angleH = atan2(ctl − 母球)` | `aimYaw = aimTrackAngle = stanceAzimuth(anchor)` |
   *
   * ## 为什么必须是这个方向（本轮踩过一次坑，写下来免得再来一次）
   *
   * 相机的**朝向**不是 `aimBasis()` 的 yaw，而是 `lookAtRotation(eye, look)`；
   * 球杆的 yaw 恒为 `aimYaw`。两者一致 ⇔ **眼 / 注视点 / 瞄准射线共线**。
   *
   * 第一版实现把**两个阶段都**写成了「瞄准跟着站位」（只做了 `ii`）。当时
   * `tools/_cue_lat_probe.py` 的 `lat / yawErr` 全部对上原版了 —— 但那是**假通过**：
   * 俯身期 `trackAngle` 在 AIM 态本来就不推进，把 `aimYaw` 钉到站位上等于把瞄准角**冻住**，
   * 于是「按住 D 俯身」这 1.2 s 里 A/D 完全失效。实测（`tools/_xa_lean_rotate.py`，
   * 量球杆世界矩阵 +X 的方位角 = 原版 `_angleH`）：
   *
   * | 场景 | 原版镜像 | 第一版（只做 ii） | 本版（si + ii） |
   * |---|---|---|---|
   * | 俯身中按住 D | **+21.8°/s**（相机 +23.2°/s，同步） | **0.0°/s ← 锁死** | 见测试护栏 |
   * | 起身中按住 D | **+40.0°/s**（相机 +39.7°/s） | +44.8°/s ✓ | ✓ |
   * | 先按住 D 再按 W | **+24.4°/s** | **0.0°/s ← 锁死** | ✓ |
   *
   * ⇒ **「对齐」这个不变量两种钉法都满足，光量 `yawErr` 分辨不出来**；必须同时钉住
   *   「俯身期间按住 D 的角速度」。护栏见 `test/fpcCamera.test.ts` 的「第十三轮」describe。
   *
   * ## 为什么 `si` 那一半用 `originalEiStandAngle()`
   *
   * 它就是原版 `$e.getLineCrossedPoint` 的逐字复算（过两点直线 ∩ 椭圆，取近交点），
   * 而且这个工程里**已经靠它做 `alignStanceWithAim()`**（出瞄准时把新朝向投回椭圆）。
   * 两条路径共用同一个投影 ⇒ 过渡期结束时的 `trackAngle` 与 `alignStanceWithAim`
   * 将要写入的值**逐位相同**，所以「边绕桌边起身」不会在换态那一刻跳一下。
   *
   * ## 为什么用 `aimAnchor()` 而不是活母球
   *
   * `aimEye()` / `originalEiStandAngle()` 用的都是 `aimAnchor()`。出杆后锚点被
   * `holdAimAt()` 冻结、母球已在滚动，若在这里读活母球，视线就会被滚走的球拽着转 ——
   * 正是上一轮主人报的「出杆后镜头跟着母球跑」。原版同理：`_worTargetPoint` 只在
   * `reset()` 里 `resetAimPoint(cueBall.position)`。
   *
   * ## 为什么只在 `stateRatio < 1` 生效
   *
   * 完全俯下（`stateRatio === 1`）时站位换成了「绕母球的 0.38 m 内轨」，
   * 站位与瞄准角是**两个独立的自由度**（`aimTrackAngle` 由 A/D 直接驱动）；
   * 站着（`stateRatio === 0`）时站位就是站立椭圆本身，也不该被瞄准角反推。
   * 只有中间这 1.2 s 里两者必须合成同一条射线。
   */
  private syncTransitionStance(cueBall: CueBallState | null): void {
    if (this.stateRatio >= 1) return;
    // ---- 俯身期：原版 `si()`（站位跟着瞄准转）----
    if (this.state === FpcState.AIM) {
      // ⚠️ 不判 `aimOrbited`：原版 `si` 是**每帧**都算的，不转的时候它的结果与
      //    `trackAngle` 逐位相同（近交点是幂等的），所以省掉这个判据不改变任何行为。
      this.trackAngle = this.originalEiStandAngle(cueBall, 'near');
      return;
    }
    // ---- 起身期：原版 `ii()`（瞄准跟着站位转）----
    const yaw = this.stanceAzimuth(this.aimAnchor(cueBall));
    if (yaw === null) return;
    this.aimYaw = yaw;
    this.aimTrackAngle = yaw;
  }

  /**
   * 进瞄准时把站立态**注视点的目标**写到母球位置。
   *
   * 逐字对应原版 `gotoState1`（@117876）：
   * ```js
   * gotoState1(t) { if (this._state !== Ni.STATE_AIM) { this._state = Ni.STATE_AIM;
   *   let e = this._horizonCtl.getAimPoint(), i = this._stateTransitionTween;
   *   … t ? (i.end(),   this._lookAtCtl.lookTo(e.x, e.y, !0), this._headCtl.resetSideLookAt(!0))
   *       : (i.play(),  this._lookAtCtl.lookTo(e.x, e.y, !1), this._headCtl.resetSideLookAt(!1)) } }
   * lookTo(t, e, i) { this._lookAtCtl.lookTo(t, e, i) }     // i = immediate
   * ```
   * `getAimPoint()` = `tracks[1].center` = **母球中心**；`Xe.to(t)` = **只写目标值**
   * （`reset(t)` 才是同时写 `crt`）。按 W 走的是 `t` 为 undefined 的分支 ⇒ `!1` = 非 immediate。
   *
   * 🔴 **这就是「问题 2：进瞄准瞬移」的修复**：以前这里调 `snapLook()`（同时写
   *    `lookCurrent`），于是注视点一帧到位；改成只写 `lookTarget` 之后，
   *    由每帧 `updateLookSpring()` 把 `lookCurrent` 送过去，镜头就有了过渡。
   */
  lookToAimPoint(cueBall: CueBallState | null, immediate = false): void {
    if (!cueBall) return;
    if (immediate) {
      // 原版 `lookTo(..., !0)`：`s.x.reset(t), s.z.reset(e), this._followSpd.end()`
      this.setLookTarget(cueBall.x, cueBall.z);
      this.lookCurrent.x = cueBall.x;
      this.lookCurrent.z = cueBall.z;
      this.lookVel.x = 0;
      this.lookVel.z = 0;
      this.lookIdle = true;
      this.endFollowSpeedTween();
    } else {
      // 原版 `lookTo(..., !1)`：
      // `s.x.tgt !== t && s.z.tgt !== e && this._followSpd.play(0)`（注意是 `&&`，逐字照抄），
      // 然后 `s.x.to(t), s.z.to(e)` = 只写目标。
      const changed = this.lookTarget.x !== cueBall.x && this.lookTarget.z !== cueBall.z;
      this.setLookTarget(cueBall.x, cueBall.z);
      if (changed) this.playFollowSpeedTween();
    }
    // `gotoState1(t)`：`t ? (lookTo(!0), resetSideLookAt(!0)) : (lookTo(!1), resetSideLookAt(!1))`
    // ——immediate 同样透传给侧向转头复位。
    this.resetSideLook(immediate);
  }

  /**
  /**
   * 离开瞄准态时对齐站立轨道的角度（原版 `ei()`，@91581）。
   *
   * ```js
   * const ei = (t, e, i, s, n) => {              // (母球x, 母球z, 目标点x, 目标点z, 轨道)
   *   let r = n.getLineCrossedPoint(t, e, i, s); // 过 (母球) 与 (控制点) 的直线 ∩ 站立椭圆
   *   n.angle = r ? n.angleToCenter(r.x, r.y) : Math.atan2(s - e, i - t) };
   * ```
   * 原版在两个地方用它：
   * - 切轨（`ni.update`）：`ei(母球, 人的控制点, 站立轨)`；
   * - `resetWithKissDir`（出杆方向对齐）：`ei(母球, 母球 + 出杆方向, 站立轨)`。
   *
   * ## 🔴 关键：必须取**近交点**（本轮用实测数字定的案，见 `originalEiStandAngle`）
   *
   * 控制点恒为 `cue + 0.38·u(θa)`，站立站位 S 就在同一条射线上，
   * 所以「射线与站立椭圆的**出射点**（近交点）」**就是 S 本身**，
   * `angleToCenter(S)` 还原出原角度 ⇒ **`ti ∘ ei = id`**（父代理的推演正确）。
   *
   * 实测（`test/fpcCamera.test.ts` 的 20 轮对照用例）：
   * - 近交点：不绕圈时逐轮**逐位等于**原 `trackAngle`（5 轮全部 bit-equal）；
   * - 远交点（第一次实现的错解）：不绕圈时会给出 `−0.2095`，
   *   比原值偏 **2.93 rad（≈168°）**，身体被甩到桌心对面 —— 那就是「漂移」。
   *
   * ## ⚠️ `aimOrbited` 短路是**逐位幂等的护栏**，不是另一套语义
   *
   * 逐字 `ei`（近交点）本身已经幂等，但它是「`cos/sin` → 解二次 → `atan2`」的
   * 浮点往返，对 `π` 这种特殊角会得到 `−π + 2e-16` 之类的相邻值（`sin(π)=1.2e-16 ≠ 0`）。
   * 原版没有这个顾虑（它的 `reset` 是拿外部传入的角度直接赋值的），
   * 而本工程每一帧都从 `trackAngle` 重算轨道点，往返机会多得多。
   * 所以「本次瞄准没绕过母球」时直接 return，让 `trackAngle` **一个 bit 都不动**。
   *
   * 绕过圈时走逐字 `originalEiStandAngle(cueBall, 'near')`，
   * 结果与「`aimTrackAngle + π`」相差 0 ~ 0.52 rad（20 轮实测），
   * 两者都满足「新站位落在瞄准方向背后」；这里保真优先，取逐字 `ei`。
   */
  alignStanceWithAim(cueBall: CueBallState | null): void {
    if (!cueBall) return;
    // 没在瞄准态绕过母球 ⇒ 站立轨角一个 bit 都不动（护栏，见上）
    if (!this.aimOrbited) return;
    // 原版 `ei`：过母球与控制点的直线 ∩ 站立椭圆，取**近交点**（= 站立站位本身）
    this.trackAngle = this.originalEiStandAngle(cueBall, 'near');
  }

  // ------------------------------------------------------------ 内部

  /**
   * 把塞杆偏移归一化成 −1..1（`side` 正 = **右**塞、`vertical` 正 = **高杆**）。
   *
   * 换算只有一处：`spinOffsetFromLocal()`（模块级导出，HUD 与测试也用它）。
   * 这里不再自己写一遍除法与符号 —— 「画面 / HUD / `ShotParams` 三处各写一份」
   * 正是这次左右颠倒 bug 的温床。
   */
  private normalizedSpin(): { side: number; vertical: number } {
    const off = spinOffsetFromLocal(this.locTip.z, this.locTip.y, this.maxTipOffset());
    return { side: off.x, vertical: off.y };
  }

  /**
   * 杆头可偏离球心的最大距离。
   *
   * 原版（`1.chunk.js` @103746）：
   * ```js
   * maxTipOffset = Math.min(.6 * ballRadius, .99 * (ballRadius - midRadius))
   * midRadius = .5 * (tipRadius + buttRadius)
   * ```
   * 用 `STICK_SPECS.stickAlpha`（tip 0.005 / butt 0.015）算出：
   * `midRadius = 0.01` → `min(0.6R, 0.99 * (R − 0.01))`。
   * 球半径 0.02625 时两项分别是 0.015750 / 0.0160888 → 取 **0.6R**。
   * 为了不把 `sim-core` 的常量抄第二遍，这里直接按原版公式现算。
   */
  private maxTipOffset(): number {
    const ballRadius = this.lastCueRadius;
    const midRadius = 0.5 * (0.005 + 0.015);
    return Math.min(0.6 * ballRadius, 0.99 * (ballRadius - midRadius));
  }

  /** 最近一次读到的球半径（`update()` 里刷新；没读到就用物理内核默认值） */
  private lastCueRadius = 0.02625;

  /** 最近一次读到的母球状态（`aimAnchor` 在没有冻结锚点时的兜底） */
  private lastCueBall: CueBallState | null = null;

  /** 把塞杆偏移缩回半径 `maxTipOffset` 的圆内（原版 `_updateKissProps` 的 LOC_TIP 段） */
  private clampSpin(): void {
    const max = this.maxTipOffset();
    if (max <= 0) return;
    const z = this.locTip.z;
    const y = this.locTip.y;
    const d2 = z * z + y * y;
    if (d2 <= max * max) return;
    const a = Math.atan2(y, z);
    this.locTip.z = max * Math.cos(a);
    this.locTip.y = max * Math.sin(a);
  }

  /** 记下球半径（`clampSpin` 与归一化都要用） */
  private rememberCueRadius(cueBall: CueBallState | null): void {
    if (cueBall && cueBall.radius > 0) this.lastCueRadius = cueBall.radius;
    this.lastCueBall = cueBall;
  }

  /** 供外部（`gview`）在每帧 `update()` 之前把球半径灌进来 */
  setCueRadius(radius: number): void {
    if (radius > 0) this.lastCueRadius = radius;
  }
}

/**
 * 归一化滚轮量。
 *
 * 🔴 逐字来自 `1.chunk.js` @77623 的 `_onWheel`：
 * ```js
 * let i = t.deltaY * (1 + 39 * t.deltaMode);
 * e.fn(i, t.altKey || t.metaKey)
 * ```
 * `deltaMode = 1`（行模式）时把 deltaY 放大 40 倍，否则一次滚轮只走 1/2000 力度。
 */
export function normalizeWheelDelta(deltaY: number, deltaMode: number): number {
  return deltaY * (1 + 39 * deltaMode);
}

/** 缓入缓出（导出给测试与 HUD 用） */
export { easeInOut };

/**
 * 由「眼睛 → 注视点」算出 Babylon 相机的**欧拉角**（`rotation`）。
 *
 * ## 🔴 为什么必须有这个函数（M4b 问题 A 的修复 + 回归接缝）
 *
 * 本工程原来把注视点交给 `TargetCamera.setTarget()` 去反解朝向。Babylon 3.2 的实现是：
 * ```js
 * Matrix.LookAtLHToRef(this.position, t, this.upVector, this._camMatrix);
 * this._camMatrix.invert();
 * this.rotation.x = Math.atan(this._camMatrix.m[6] / this._camMatrix.m[10]);
 * // …
 * isNaN(this.rotation.x) && (this.rotation.x = 0);
 * ```
 * `m[6] / m[10]` 是「相机局部 Y 轴的 z 分量」除以「局部 Z 轴（= 视线）的 z 分量」。
 * **当相机与注视点的 z 相同时两者同时为 0**，`atan(0/0) = NaN`，
 * 被最后那行 `isNaN` 兜底改写成 **0** ⇒ 相机水平朝前看，俯角被整个丢掉。
 *
 * FPC 进场的位形正是这样（相机在椭圆长轴端点、注视点在台面中心，`z` 都是 0），
 * 于是「进游戏时相机偏高 13.5°」；一旦鼠标拖动让 `z` 不同，`atan` 立刻算出真值，
 * 画面就在**一帧之内**俯下来——主人的「视角稍微移动，相机位置有一瞬间的跳变」。
 *
 * ## 公式
 *
 * Babylon 是左手系，相机看向局部 `+Z`，且
 * ```
 * RotationYawPitchRoll(yaw, pitch, roll) 把局部 +Z 映到
 *   (sin(yaw)·cos(pitch), -sin(pitch), cos(yaw)·cos(pitch))
 * ```
 * 所以（`d` 为归一化后的视线方向）：
 * ```
 * yaw   = atan2(d.x, d.z)
 * pitch = asin(-d.y)
 * roll  = 0
 * ```
 * 用逐帧实测反查：`rotation = (0.235885, -1.574730, 0)` 时本公式给出
 * `(-0.972300, -0.233704, -0.003825)`，与相机世界矩阵读出的真实视线逐位吻合。
 *
 * ⚠️ 这个函数是**纯数学**（不碰 Babylon），所以问题 A 可以在 Node 里被单测钉死，
 *    不必依赖浏览器。`gview.applyFpcPose()` 只是把它写进相机对象。
 *
 * @param eye   眼睛位置（相机 `position`）
 * @param lookAt 注视点
 * @returns Babylon 的 `rotation`（弧度）；`eye` 与 `lookAt` 重合时返回零角
 */
export function lookAtRotation(eye: Point3, lookAt: Point3): Point3 {
  const dx = lookAt.x - eye.x;
  const dy = lookAt.y - eye.y;
  const dz = lookAt.z - eye.z;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (!(len > 1e-9)) return { x: 0, y: 0, z: 0 };
  const uy = dy / len;
  return {
    x: Math.asin(clamp(-uy, -1, 1)),
    y: Math.atan2(dx, dz),
    z: 0,
  };
}
