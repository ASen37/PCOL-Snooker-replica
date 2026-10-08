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

/**
 * 游戏视图。
 *
 * ⚠️ TODO(M1)：实现渲染。当前只建立状态骨架。
 */
export class GView {
  private state: ViewStateValue = ViewState.NO_SCENE;
  private playback: PlaybackStateValue = PlaybackState.IDLE;

  readonly canvas: HTMLCanvasElement;

  constructor(options: GViewOptions) {
    this.canvas = options.canvas;
  }

  get viewState(): ViewStateValue {
    return this.state;
  }

  get playbackState(): PlaybackStateValue {
    return this.playback;
  }

  /**
   * 启动流程（docs/04 §2 第 4 步）。
   *
   * ⚠️ 与原版的差异：联机版**不**在本地建物理世界，只加载场景与材质。
   *
   * ⚠️ TODO(M1)：实现。加载是异步的，实现时本方法应改为 `async`。
   * 1. 创建 Engine（canvas）
   * 2. 加载主场景（MAIN_SCENE_URL）
   * 3. 构建材质、光照探针
   * 4. 程序化生成 22 个球体（球是 Sphere，不是模型——docs/01 §4）
   * 5. 加载球杆模型（STICK_SCENE_URL）
   * 6. 状态 → READY
   */
  launch(): void {
    this.state = ViewState.LOADING;
    throw new Error('GView.launch 尚未实现（M1）');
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
    this.state = ViewState.NO_SCENE;
  }
}
