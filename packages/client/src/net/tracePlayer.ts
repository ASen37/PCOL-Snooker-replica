import type { Trace, TraceEvent } from '@pcol/sim-core';

/**
 * 关键帧播放器。
 *
 * 来源：docs/10 §7.2——取代原版的 `ws`（MovieClip）/ `Track` / `Timeline` 回放。
 * docs/09 §4.2 曾把「原版回放数据结构未知」列为静态分析盲区，
 * 在 CS 架构下这个未知项由我们自己定义：**关键帧序列本身就是回放格式**。
 *
 * ⚠️ 职责边界（docs/10 §7.5）：
 *    本模块只做**插值显示**，不参与任何判定。
 *    因此可以放心使用 Float32 精度，也不需要与权威状态逐位一致。
 */
export class TracePlayer {
  private traceData: Trace | null = null;
  private elapsedFrames = 0;
  private playing = false;

  /** 播放倍速（1.0 = 实时，对应 60 FPS 的逻辑帧） */
  speed = 1;

  /** 逻辑帧率（与原版固定步长一致：1 / 0.0167 ≈ 59.88） */
  static readonly LOGICAL_FPS = 1 / 0.0167;

  get isPlaying(): boolean {
    return this.playing;
  }

  /** 正在播放的关键帧（未播放时为 `null`） */
  get trace(): Trace | null {
    return this.traceData;
  }

  get currentFrame(): number {
    return Math.floor(this.elapsedFrames);
  }

  get totalFrames(): number {
    return this.traceData?.frames ?? 0;
  }

  /**
   * 播放进度 0..1。
   *
   * 分母是 `frames - 1`：播到**最后一帧**（`currentFrame === frames - 1`）就是 1.0。
   * 用 `frames` 作分母的话，一杆播完只显示 99%，看着像「卡在最后一帧」。
   */
  get progress(): number {
    const last = this.totalFrames - 1;
    if (last <= 0) return this.totalFrames > 0 ? 1 : 0;
    return Math.min(1, this.elapsedFrames / last);
  }

  /** 装载一段关键帧并开始播放 */
  load(trace: Trace): void {
    this.traceData = trace;
    this.elapsedFrames = 0;
    this.playing = trace.frames > 1;
  }

  /** 推进时间；返回是否仍在播放 */
  advance(deltaSeconds: number): boolean {
    const trace = this.traceData;
    if (!this.playing || !trace) return false;
    this.elapsedFrames += deltaSeconds * TracePlayer.LOGICAL_FPS * this.speed;
    if (this.elapsedFrames >= trace.frames) {
      this.elapsedFrames = trace.frames - 1;
      this.playing = false;
      return false;
    }
    return true;
  }

  /** 当前帧与下一帧之间的插值系数 alpha ∈ [0,1) */
  get interpolationAlpha(): number {
    return this.elapsedFrames - Math.floor(this.elapsedFrames);
  }

  /**
   * 派发本帧应触发的事件。
   *
   * ⚠️ 事件由**服务端**生成并随 Trace 下发（docs/10 §7.2），
   *    客户端只负责在正确的帧触发对应表现（动画、音效、提示）。
   *    这样避免了「客户端与服务端判定不一致」这一整类 bug。
   *
   * ⚠️ 返回**完整事件**（含 `ballNumbers`），不是只返回类型名——
   *    「哪颗球入袋」是入袋音效/动画/犯规提示的唯一来源。
   *    （`docs/16 §6.4` 记过这条：早先的实现把这个信息在播放器这一层丢掉了。）
   */
  drainEvents(fromFrame: number, toFrame: number): TraceEvent[] {
    const trace = this.traceData;
    if (!trace) return [];
    return trace.events.filter((e) => e.frame > fromFrame && e.frame <= toFrame);
  }

  stop(): void {
    this.playing = false;
  }

  reset(): void {
    this.traceData = null;
    this.elapsedFrames = 0;
    this.playing = false;
  }
}
