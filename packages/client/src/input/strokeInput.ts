/**
 * 击球输入。
 *
 * ⚠️ 这是客户端**唯一的网络入口**（docs/10 §1.2 的 input/ 模块）：
 *    输入层只产出一件事——「一次击球」的语义参数。
 *    它不直接改物理、不直接改球位，因此天然符合服务端权威模型。
 *
 * 操作按键（docs/07 §9）：
 * | 按键 | 功能 |
 * |---|---|
 * | W / ↑ | 前进 |
 * | S / ↓ | 后退 |
 * | A / ← | 左移 |
 * | D / → | 右移 |
 * | Q / E | 旋转视角 |
 * | C | 蹲下/站起、进入/退出瞄准 |
 * | R | 重置视角 |
 * | P | 切换相机控制器 |
 * | Space | 出杆 |
 * | 鼠标拖拽 / 滚轮 | 调整力度 |
 * | Esc | 返回菜单 |
 * | H | 显示/隐藏帮助 |
 * | F | 全屏 |
 * | 3 | 下一回合（练习模式） |
 */

export interface ShotInput {
  power: number;
  aimYaw: number;
  aimPitch: number;
  spinSide: number;
  spinTop: number;
}

/**
 * 力度蓄力器。
 *
 * 原版用鼠标拖拽与滚轮调整力度，力度条由 `powerview` 着色器渲染
 * （docs/05 §5.2，`highlightLen` uniform 取 0..1）。
 */
export class PowerCharger {
  /** 当前力度 0..1 */
  value = 0;

  /** 蓄力速率（每秒） */
  rate = 1.2;

  /** 是否正在蓄力 */
  private charging = false;

  start(): void {
    this.charging = true;
  }

  stop(): void {
    this.charging = false;
  }

  /** 每帧推进；返回当前力度 */
  update(deltaSeconds: number): number {
    if (this.charging) {
      this.value = Math.min(1, this.value + this.rate * deltaSeconds);
    }
    return this.value;
  }

  /** 滚轮微调 */
  nudge(delta: number): void {
    this.value = Math.max(0, Math.min(1, this.value + delta));
  }

  reset(): void {
    this.value = 0;
    this.charging = false;
  }
}

/**
 * 击球参数收集器。
 *
 * ⚠️ TODO(M4a)：接上 FPC 的瞄准方向与键盘/鼠标事件。
 *
 * 注意事项：
 * - 只在 `fpc.canSubmitShot(isMyTurn)` 为 true 时才允许出杆
 *   （维度 A == AIM **且** 维度 B == MY_TURN，见 view/fpc.ts）
 * - 服务端会再次校验，客户端校验只是为了让 UI 及时反馈
 */
export class StrokeInputController {
  readonly power = new PowerCharger();

  constructor(private readonly submit: (shot: ShotInput) => void) {}

  /**
   * 尝试出杆。
   *
   * @param aimYaw 当前水平瞄准角
   * @param isMyTurn 服务端权威状态：是否轮到本人
   * @param allowSubmit 本地维度 A 是否允许（瞄准态且无待决策）
   */
  tryShoot(aimYaw: number, isMyTurn: boolean, allowSubmit: boolean): boolean {
    if (!isMyTurn || !allowSubmit) return false;
    if (this.power.value <= 0) return false;

    this.submit({
      power: this.power.value,
      aimYaw,
      aimPitch: 0,
      spinSide: 0,
      spinTop: 0,
    });
    this.power.reset();
    return true;
  }
}
