import type { Trace } from '@pcol/sim-core';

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
  private trace: Trace | null = null;
  private elapsedFrames = 0;
  private playing = false;

  /** 播放倍速（1.0 = 实时，对应 60 FPS 的逻辑帧） */
  speed = 1;

  /** 逻辑帧率（与原版固定步长一致：1 / 0.0167 ≈ 59.88） */
  static readonly LOGICAL_FPS = 1 / 0.0167;

  get isPlaying(): boolean {
    return this.playing;
  }

  get currentFrame(): number {
    return Math.floor(this.elapsedFrames);
  }

  get totalFrames(): number {
    return this.trace?.frames ?? 0;
  }

  /** 装载一段关键帧并开始播放 */
  load(trace: Trace): void {
    this.trace = trace;
    this.elapsedFrames = 0;
    this.playing = true;
  }

  /** 推进时间；返回是否仍在播放 */
  advance(deltaSeconds: number): boolean {
    if (!this.playing || !this.trace) return false;
    this.elapsedFrames += deltaSeconds * TracePlayer.LOGICAL_FPS * this.speed;
    if (this.elapsedFrames >= this.trace.frames) {
      this.elapsedFrames = this.trace.frames - 1;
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
   */
  drainEvents(fromFrame: number, toFrame: number): string[] {
    if (!this.trace) return [];
    return this.trace.events
      .filter((e) => e.frame > fromFrame && e.frame <= toFrame)
      .map((e) => e.type);
  }

  stop(): void {
    this.playing = false;
  }

  reset(): void {
    this.trace = null;
    this.elapsedFrames = 0;
    this.playing = false;
  }
}
