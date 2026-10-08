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
import { MAIN_SCENE_URL } from '../assets/manifest.js';
import { BABYLON, createEngine, vec3, type BabylonNS } from '../engine/babylon.js';
import { loadScene, splitSceneUrl } from '../engine/sceneLoader.js';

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
 * ## M1-1 的范围（有意收窄）
 *
 * 本阶段**只做**「能看见球桌房间 + 能转视角」，用于撞掉两个未实测的假设：
 *
 * 1. `babylonjs@3.2.0`（**UMD only**）在 Vite 下能否正常加载
 * 2. `.babylon` 场景里的**裸名贴图**（`ground-com.jpg`）能否解析到
 *
 * **不做**：`Pcol*` 材质、光照探针、HDR 解码、22 个球、球杆、桌面贴花。
 * 那些是 M1-2，且都以「场景能加载」为前提。
 */
export class GView {
  private state: ViewStateValue = ViewState.NO_SCENE;
  private playback: PlaybackStateValue = PlaybackState.IDLE;

  readonly canvas: HTMLCanvasElement;

  private engine: BabylonNS.Engine | null = null;
  private scene: BabylonNS.Scene | null = null;
  private camera: BabylonNS.ArcRotateCamera | null = null;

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

  /** 场景里的网格名（调试/自检用，M1-2 会用来定位 Ground / TableInner 等） */
  get meshNames(): string[] {
    return this.scene?.meshes.map((m) => m.name) ?? [];
  }

  /**
   * 启动流程（docs/04 §2 第 4 步）。
   *
   * ⚠️ 与原版的差异：联机版**不**在本地建物理世界，只加载场景与材质。
   *
   * 步骤：
   * 1. 创建 Engine（canvas）
   * 2. 加载主场景（`MAIN_SCENE_URL`）
   * 3. **自建相机**——实测场景文件里 0 个相机，原版也是运行时代码建的（docs/05 §4）
   * 4. 状态 → READY
   *
   * ⚠️ TODO(M1-2)：构建 `Pcol*` 材质、光照探针、程序化生成 22 个球体、加载球杆模型
   */
  async launch(options: LaunchOptions = {}): Promise<void> {
    this.state = ViewState.LOADING;

    try {
      // ---- 1. 引擎 ----
      this.engine = createEngine(this.canvas);
      options.onProgress?.(0.1);

      // ---- 2. 场景 ----
      this.scene = await loadScene(this.engine, splitSceneUrl(MAIN_SCENE_URL), {
        onProgress: (r) => options.onProgress?.(0.1 + r * 0.8),
      });

      // 场景自带的灯光是 Blender 导出的普通光源；原版材质是烘焙贴图，
      // 真正要移植的是 Pcol* 材质（docs/05）。M1-1 先给一点环境光，
      // 保证「即使贴图全失败也能看出几何轮廓」——黑屏与「没贴图的球桌」
      // 是两种完全不同的可诊断状态。
      if (this.scene.lights.length === 0) {
        const hemi = new BABYLON.HemisphericLight('pcol-fallback', vec3(0, 1, 0), this.scene);
        hemi.intensity = 0.8;
      }

      // ---- 3. 相机（场景里没有，必须自建）----
      this.camera = this.createOrbitCamera(this.scene);

      // ---- 4. 渲染循环 ----
      this.engine.runRenderLoop(() => {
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
    this.scene?.dispose();
    this.engine?.dispose();
    this.scene = null;
    this.engine = null;
    this.camera = null;
    this.state = ViewState.NO_SCENE;
  }
}
