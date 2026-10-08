/**
 * 游戏视图主类。
 *
 * 来源：docs/04 §3.3（`Tt` / GView）、docs/05 §6（渲染管线总览）
 *
 * ## ⚠️ CS 架构下最重要的改造（docs/10 §5.4）
 *
 * 原版 `GView` 是**「物理世界 + 渲染视图」的混合体**——
 * 它同时持有 `scene`、`camera`，也持有 `ballMeshes` 与物理同步逻辑。
 *
 * 联机版必须把它改成**纯渲染**：
 *
 * | 原版 | 联机版 |
 * |---|---|
 * | `GView` 持有物理世界 | ❌ 移出——物理只在服务端 |
 * | `syncBalls(bodies)` 从物理同步 | ✅ 改为 `applyFrame(trace, frame)` 从关键帧插值 |
 * | 本地判定回合/犯规 | ❌ 改为订阅服务端事件 |
 * | `gunsight.syncPrediction(...)` | ✅ **保留**——本地预测仅画瞄准线（docs/10 §7.4） |
 *
 * 渲染管线（docs/05 §6）：
 * ```
 * 1. 应用关键帧（插值）→ 更新球体网格
 * 2. 更新光照探针（球谐插值）
 * 3. 更新桌面贴花（planebatch）
 * 4. 更新力度条（powerview）
 * 5. 更新轨迹预测线
 * 6. BabylonJS 渲染
 * ```
 */
import { CAMERA, PLAY_AREA } from '@pcol/sim-core';
import { hdrUrl, MAIN_SCENE_URL } from '../assets/manifest.js';
import { BABYLON, createEngine, vec3, type BabylonNS } from '../engine/babylon.js';
import { PcolLightProbeManager } from '../engine/index.js';
import { loadScene, splitSceneUrl } from '../engine/sceneLoader.js';
import { createBalls, type BallMeshSet } from './balls.js';
import { createBallShadows, type BallShadowSet } from './ballShadows.js';
import { beautifyScene, type BeautifyReport } from './sceneBeautify.js';
import { applyTableMaterials, type TableMaterialReport } from './tableMaterials.js';
import { loadStick, type StickHandle } from './stick.js';

/** 视图加载状态（docs/04 §4.2 的 `Ct` 状态机） */
export const ViewState = {
  ERROR: -1,
  NO_SCENE: 0,
  LOADING: 1,
  READY_TO_BUILD: 2,
  SYNCHRONIZED: 3,
  READY: 4,
} as const;

export type ViewStateValue = (typeof ViewState)[keyof typeof ViewState];

/** 关键帧播放状态（**新增**，docs/10 §6.4 的客户端播放态） */
export const PlaybackState = {
  /** 空闲：等待服务端结果或本地操作 */
  IDLE: 0,
  /** 播放中：正在插值播放关键帧 */
  PLAYING: 1,
} as const;

export type PlaybackStateValue = (typeof PlaybackState)[keyof typeof PlaybackState];

export interface GViewOptions {
  canvas: HTMLCanvasElement;
}

export interface LaunchOptions {
  /** 进度回调（0..1），用于页面上的加载提示 */
  onProgress?: (ratio: number) => void;
}

/**
 * 游戏视图。
 *
 * ## 分步推进（每步都能用 `tools/smoke_render.py` 自检）
 *
 * | 步骤 | 内容 | 状态 |
 * |---|---|---|
 * | M1-1 | 球桌场景 + 自由视角 | ✅ |
 * | **M1-2a** | **22 个球 + 球杆** | ✅ |
 * | M1-2b | `Pcol*` 材质（台呢/木框/球） | ✅ 台呢 `PcolCarpetMaterial`、木框 PBR+HDR 环境反射已落地 |
 * | **M1-2c** | **光照探针（30 探针球谐插值）** | ✅ 管理器 + 球/杆接线 |
 * | **M1-2d** | **非标准 HDR 解码 + IBL** | ✅ 球与球杆用原版 `PcolDyIBLMaterial` |
 * | **M1-2e** | **球在台呢上的假阴影（blob shadow）** | ✅ 22 块 `ball-shadow-*`，见 `view/ballShadows.ts` |
 */
export class GView {
  private state: ViewStateValue = ViewState.NO_SCENE;
  private playback: PlaybackStateValue = PlaybackState.IDLE;

  readonly canvas: HTMLCanvasElement;

  private engine: BabylonNS.Engine | null = null;
  private scene: BabylonNS.Scene | null = null;
  private camera: BabylonNS.ArcRotateCamera | null = null;

  /** 22 个球的网格（下标与物理世界的 `World.balls` 一一对应） */
  private balls: BallMeshSet | null = null;
  /**
   * 22 块球阴影（假接触阴影，`view/ballShadows.ts`）。
   *
   * ⚠️ 生命周期与球绑定：`dispose()` 里**紧跟球之前**释放
   * （原版 `_disposeBallMesh` 就是「先 dispose 阴影，再 dispose 球」）。
   */
  private ballShadows: BallShadowSet | null = null;
  private stick: StickHandle | null = null;
  private tableFill: BabylonNS.HemisphericLight | null = null;

  /**
   * 光照探针管理器（球与球杆的 IBL 光源，**必须先于这些材质创建**）。
   *
   * 原版 `createLightProbeManager(scene)`（`1.chunk.js` ≈9241）：
   * `new PcolLightProbeManager(scene, manifest["ball-ref-g8.rad"],
   * [manifest["com-irrd0"], manifest["com-irrd1"]])`——
   * 配置对象用管理器的默认值 `TCS_GRID`，不传。
   */
  private lightProbes: PcolLightProbeManager | null = null;

  /** 场景美化 pass 的结果（自检/调试用） */
  private beautify: BeautifyReport | null = null;
  /** 台面/木框过渡材质的结果 */
  private tableMaterials: TableMaterialReport | null = null;

  /** 绑定一次，便于 `dispose()` 摘掉 */
  private readonly onResize = (): void => {
    this.engine?.resize();
  };

  constructor(options: GViewOptions) {
    this.canvas = options.canvas;
  }

  get viewState(): ViewStateValue {
    return this.state;
  }

  get playbackState(): PlaybackStateValue {
    return this.playback;
  }

  /** 场景里的网格名（调试/自检用） */
  get meshNames(): string[] {
    return this.scene?.meshes.map((m) => m.name) ?? [];
  }

  /** 22 个球的网格（下标与物理世界一致；供 M4a 的关键帧播放更新位置） */
  get ballMeshes(): BabylonNS.Mesh[] {
    return this.balls?.meshes ?? [];
  }

  /**
   * 22 块球阴影的网格（下标与 `ballMeshes` 一一对应）。
   *
   * **调试/自检用**：`tools/.smoke-out/_shadow_probe.py` 靠它读每块阴影的
   * 世界坐标与 `visibility`，验证「阴影真的贴在球正下方、球进袋后 alpha=0」——
   * 光看截图分不清「阴影没错位」还是「阴影碰巧在球下面」。
   */
  get ballShadowMeshes(): BabylonNS.Mesh[] {
    return this.ballShadows?.meshes ?? [];
  }

  /** 球杆句柄 */
  get stickHandle(): StickHandle | null {
    return this.stick;
  }

  /** 台面/木框过渡材质的结果 */
  get tableMaterialReport(): TableMaterialReport | null {
    return this.tableMaterials;
  }

  /** 场景美化 pass 的结果 */
  get beautifyReport(): BeautifyReport | null {
    return this.beautify;
  }

  /**
   * 光照探针管理器（**调试/自检用**）。
   *
   * `isReady()` 为 false 时球与球杆的材质都不就绪 → 它们**整个不渲染**。
   * 所以「球消失了」的第一件事就是看这里（其次看控制台的
   * `[pcol] PcolHdrCubeTexture 加载失败：…`）。
   */
  get lightProbeManager(): PcolLightProbeManager | null {
    return this.lightProbes;
  }

  /**
   * 启动流程（docs/04 §2 第 4 步）。
   *
   * ⚠️ 与原版的差异：联机版**不**在本地建物理世界，只加载场景、球与球杆。
   *
   * 步骤：
   * 1. 创建 Engine（canvas）
   * 2. 加载主场景（`MAIN_SCENE_URL`）
   * 3. **自建相机**——实测场景文件里 0 个相机，原版也是运行时代码建的（docs/05 §4）
   * 4. 场景美化（`beautifyScene`）
   * 5. 台面 / 木框材质
   * 6. **光照探针管理器**（`PcolLightProbeManager`）——必须早于球/杆材质
   * 7. 程序化生成 22 个球（`view/balls.ts`）
   * 8. 加载球杆模型（`view/stick.ts`）
   * 9. 状态 → READY
   */
  async launch(options: LaunchOptions = {}): Promise<void> {
    this.state = ViewState.LOADING;

    try {
      // ---- 1. 引擎 ----
      this.engine = createEngine(this.canvas);
      options.onProgress?.(0.1);

      // ---- 2. 场景 ----
      this.scene = await loadScene(this.engine, splitSceneUrl(MAIN_SCENE_URL), {
        onProgress: (r) => options.onProgress?.(0.1 + r * 0.6),
      });

      // 场景自带的灯光是 Blender 导出的普通光源（`GameLight` 是一盏宽角聚光灯）。
      // ⚠️ 它稍后会被 `applyTableMaterials` **改成只照台面的专用灯**——
      //    这是原版的做法，房间本身靠烘焙贴图自发光呈现。
      if (this.scene.lights.length === 0) {
        const hemi = new BABYLON.HemisphericLight('pcol-fallback', vec3(0, 1, 0), this.scene);
        hemi.intensity = 0.8;
      }

      // ---- 3. 相机（场景里没有，必须自建）----
      this.camera = this.createOrbitCamera(this.scene);
      options.onProgress?.(0.7);

      // ---- 4. 场景美化（关闭烘焙材质的运行时光照、地面 lightmap、袋口）----
      this.beautify = beautifyScene(this.scene);

      // ---- 5. 台面与木框的材质 + GameLight 改造成专用台面灯 ----
      //     原版是运行时挂 PcolCarpetMaterial / PcolDyIBLMaterial，
      //     过渡实现用的是**同一批原版数值**，见 tableMaterials.ts
      // 默认走原版着色器；?carpet=interim 切到过渡材质做对比
      const usePcolCarpet = new URLSearchParams(location.search).get('carpet') !== 'interim';
      const skipTextures = (new URLSearchParams(location.search).get('skip') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      this.tableMaterials = applyTableMaterials(this.scene, {
        usePcolCarpetMaterial: usePcolCarpet,
        skipTextures,
      });

      // ---- 6. 光照探针管理器（球与球杆的 IBL 光源）----
      //
      // 🔴 **必须在建球 / 建球杆材质之前**：两种材质在构造函数里就持有管理器引用，
      //    之后靠它在 `isReadyForSubMesh` 里轮询贴图加载进度。
      //
      // 参数逐字对应原版 `createLightProbeManager`（`1.chunk.js` ≈9241）：
      // radiance = `ball-ref-g8.rad`，irradiance = `[com-irrd0, com-irrd1]`（两层各一个文件）；
      // 配置对象不传——管理器默认就是 `lightProbes.TCS_GRID`。
      //
      // ⚠️ 30 张探针立方体贴图 + 1 张 radiance 是**异步 + 惰性重试**加载的
      //    （`PcolHdrCubeTexture.isReady()` 每次调用都会重试），
      //    就绪之前球/杆材质的 `isReady()` 一直是 false → **不渲染**（不是变黑）。
      //    若控制台出现 `[pcol] PcolHdrCubeTexture 加载失败：…`，球杆会是「消失」而不是「变暗」。
      this.lightProbes = new PcolLightProbeManager(this.scene, hdrUrl('ball-ref-g8.rad'), [
        hdrUrl('com-irrd0'),
        hdrUrl('com-irrd1'),
      ]);

      // ---- 7. 22 个球（位置数据与物理内核共用同一份 BALL_SET）----
      this.balls = createBalls(this.scene, { lightProbeManager: this.lightProbes });

      // ---- 7b. 22 块球阴影（原版 `_smartCreateBallMesh` 里与球一起建）----
      //
      // 逐字依据（`1.chunk.js` ≈41737）：
      //   `let e = it.createPlane("shadow", !1, 2.6 * o.radius, 2.6 * o.radius, 0, 0, 0);
      //    t.customizeShadow(e); this._tableView.addChildb(e, !1); o.shadow = e`
      // 本工程用 standard 材质等价复刻同一混合结果，理由与误差见 `ballShadows.ts` 文件头。
      //
      // ⚠️ 必须在球之后（要拿球的初始 x/z 摆第一帧位置）。
      this.ballShadows = createBallShadows(this.scene, { ballMeshes: this.balls.meshes });

      // ---- 8. 球杆 ----
      this.stick = await loadStick(this.scene, { lightProbeManager: this.lightProbes });
      this.aimStickAtOpeningPose();

      // 注：M1-2d 之前这里挂过一盏 `addDynamicFillLight` 半球补光（球/杆当时用
      // StandardMaterial，只吃场景灯光）。现在两者都换成 `PcolDyIBLMaterial`——
      // 那个材质**不吃任何场景光源**（defines 里没有 LIGHT 系列、着色器也不引用
      // `vLightData*`），所以补光已经是空转，已移除；球/杆的光照全部来自 IBL 探针。
      options.onProgress?.(0.9);

      // ---- 9. 渲染循环 ----
      this.engine.runRenderLoop(() => {
        // 阴影每帧跟随球（球的位置由关键帧播放/物理更新，任何时刻都可能变），
        // 对应原版渲染循环里的 `syncBalls` 那一段（`1.chunk.js` ≈37628）：
        //   `r.position.y < i ? n.shadow.alpha = 0
        //                     : (n.shadow.alpha = n.shadow.displayAlpha,
        //                        n.shadow.copyPositionXYZ(n.position.x, 0, n.position.z))`
        this.ballShadows?.update();
        this.scene?.render();
      });
      window.addEventListener('resize', this.onResize);

      this.state = ViewState.READY;
      options.onProgress?.(1);
    } catch (err) {
      this.state = ViewState.ERROR;
      this.dispose();
      throw err;
    }
  }

  /**
   * 把球杆摆到开球前的姿态。
   *
   * 开球时母球朝 +X（红球堆方向）。真实出杆前球杆是**贴着母球后方**的，
   * 这里就摆成那个「准备好但还没出杆」的样子——M4a 接管瞄准后，
   * `aimAt()` 会跟着鼠标实时更新。
   */
  private aimStickAtOpeningPose(): void {
    const cue = this.balls?.meshes[0];
    if (!cue || !this.stick) return;

    const aimDir = vec3(1, 0, 0);
    this.stick.aimAt(cue.position, aimDir);
  }

  /**
   * 移动观察相机（**调试/自检专用**）。
   *
   * 存在的理由：`tools/smoke_render.py` 需要在**同一个页面**里从不同距离取景
   * （远景看整体、特写看球的颜色与球杆姿态）。没有这个入口，
   * 自检就只能靠「整个画面有没有变黑」这一个粗判据，看不清细节对不对。
   *
   * @param target 注视点
   * @param radius 相机到注视点的距离
   * @param alpha 水平角（弧度）
   * @param beta 垂直角（弧度）
   */
  setCameraPose(target: BabylonNS.Vector3, radius: number, alpha?: number, beta?: number): void {
    const cam = this.camera;
    if (!cam) return;
    cam.setTarget(target);
    cam.radius = radius;
    if (alpha !== undefined) cam.alpha = alpha;
    if (beta !== undefined) cam.beta = beta;
  }

  /**
   * 把相机对准整张球台（自检特写用）。
   *
   * ⚠️ 两个都踩过的坑：
   * 1. **不要正对母球后方**——那里正是球杆占的位置，相机会钻进杆身里
   *    （拍出过一张「只有一根黑杆」的特写）；
   * 2. **不要用太小的半径**——半径小了只看得到半张台，母球与球杆会出画。
   *    这里按「整张台 + 母球 + 红球堆都在画面内」取景。
   */
  focusOnBalls(radius = 2.7): void {
    const target = vec3(PLAY_AREA.position.x, PLAY_AREA.position.y + 0.05, PLAY_AREA.position.z);
    // 从球台一角斜俯视，一帧里同时看到母球、彩球、红球堆与整根球杆
    this.setCameraPose(target, radius, Math.PI * 1.25, Math.PI / 3.2);
  }

  /**
   * 建一个绕桌观察相机。
   *
   * ## 为什么 M1-1 用 `ArcRotateCamera` 而不是原版的 FPC
   *
   * 原版是**第一人称绕桌行走 + 蹲下瞄准**（docs/05 §4.4），复刻版必须保留
   * （它已经以「相机与回合解耦」的形式写进 `view/fpc.ts` 的骨架）。
   *
   * 但 M1-1 的目的是「确认场景能加载、贴图能解析」——此时用轨道相机
   * 能一键绕到任意角度检查几何与贴图，比第一人称快得多。
   * **FPC 在 M4a 接上，接口已经预留好（`view/fpc.ts`）。**
   *
   * 初始视角取 `CAMERA.initialPosition`（原版相机初始位置），
   * 注视台面中心——这样第一眼看到的就是原版的开场构图。
   */
  private createOrbitCamera(scene: BabylonNS.Scene): BabylonNS.ArcRotateCamera {
    const target = vec3(PLAY_AREA.position.x, PLAY_AREA.position.y, PLAY_AREA.position.z);
    const cam = new BABYLON.ArcRotateCamera(
      'orbit-camera',
      -Math.PI / 2,
      Math.PI / 2.6,
      4.5,
      target,
      scene,
    );

    cam.setPosition(
      vec3(CAMERA.initialPosition.x, CAMERA.initialPosition.y, CAMERA.initialPosition.z),
    );
    cam.setTarget(target);

    // 与原版一致的投影参数（docs/05 §4.1）
    cam.fov = CAMERA.fov;
    cam.minZ = CAMERA.minZ;

    // 操作与限制：别让玩家把相机拖进桌子里或跑到无限远
    cam.attachControl(this.canvas, true);
    cam.lowerRadiusLimit = 0.8;
    cam.upperRadiusLimit = 12;
    cam.wheelDeltaPercentage = 0.01;
    cam.panningSensibility = 0; // M1-1 先禁掉平移，避免转着转着迷失方向

    return cam;
  }

  /**
   * 应用一帧关键帧数据。
   *
   * ⚠️ 这是取代原版 `syncBalls(bodies, evolution)` 的新接口。
   *    数据来自服务端下发的 `Trace`（docs/10 §7.2），
   *    本方法只做**插值显示**，不参与任何判定。
   */
  applyFrame(_trace: unknown, _frame: number, _alpha: number): void {
    throw new Error('GView.applyFrame 尚未实现（M4a）');
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.engine?.stopRenderLoop();

    // 先释放自己造的东西，再释放场景（场景 dispose 会连带清掉挂在它上面的网格）
    this.tableFill?.dispose();
    this.tableFill = null;
    this.stick?.dispose();
    // 阴影先于球释放（原版 `_disposeBallMesh`：`t.shadow && (t.shadow.dispose(), t.shadow = null), t.dispose()`）
    this.ballShadows?.dispose();
    this.ballShadows = null;
    this.balls?.dispose();
    this.stick = null;
    this.balls = null;
    // 🔴 探针管理器持有 31 张 raw cube texture，必须显式释放；
    //    放在球/杆之后：材质内部在下一次绑定时不再去碰它（`dispose()` 已把引用置 null）。
    this.lightProbes?.dispose();
    this.lightProbes = null;

    this.scene?.dispose();
    this.engine?.dispose();
    this.scene = null;
    this.engine = null;
    this.camera = null;
    this.state = ViewState.NO_SCENE;
  }
}
