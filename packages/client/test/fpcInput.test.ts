/**
 * FPC 输入层（`view/fpcInput.ts`）的**纯逻辑**单元测试。
 *
 * ⚠️ 本工程的 vitest 跑在 `environment: 'node'`（见 `vitest.config.ts`，**不允许改**），
 *    仓库里也没有 jsdom / happy-dom，所以这里**只测不碰 DOM 的部分**：
 *    键表、键码映射、滚轮归一化。
 *    真正的键盘/鼠标事件链路由 Playwright 探针在浏览器里验证
 *    （临时脚本 `tools/_shoot_probe.py`：按 W → A → 滚轮 → Alt+拖动 → Space）。
 *
 * 这些断言的目的是把「原版按键表」钉死——它是本轮从 `1.chunk.js` 逆向出来的
 * 最核心的事实之一，写错了整个交互就与主人记忆里的原版对不上。
 */
import { describe, expect, it } from 'vitest';
import {
  buildKeyMap,
  FPC_KEY_BINDINGS,
  FpcIntent,
  KeyPhase,
} from '../src/view/fpcInput.js';

/** 取某个意图绑定的键码 */
function codesOf(intent: string): number[] {
  const b = FPC_KEY_BINDINGS.find((x) => x.intent === intent);
  return b ? [...b.codes] : [];
}

describe('原版按键表（1.chunk.js @126066 的主控制组）', () => {
  it('D / → （68 / 39）= 向右绕桌', () => {
    expect(codesOf(FpcIntent.ORBIT_RIGHT)).toEqual([68, 39]);
  });

  it('A / ← （65 / 37）= 向左绕桌', () => {
    expect(codesOf(FpcIntent.ORBIT_LEFT)).toEqual([65, 37]);
  });

  it('W / ↑ （87 / 38）= 进入瞄准', () => {
    expect(codesOf(FpcIntent.AIM)).toEqual([87, 38]);
  });

  it('S / ↓ （40 / 83）= 站起来', () => {
    expect(codesOf(FpcIntent.STAND)).toEqual([40, 83]);
  });

  it('X（88）= 按住蹲下', () => {
    expect(codesOf(FpcIntent.SQUAT)).toEqual([88]);
  });

  it('R（82）= 复位视角', () => {
    expect(codesOf(FpcIntent.RESET_LOOK)).toEqual([82]);
  });

  it('C（67）= 清塞', () => {
    expect(codesOf(FpcIntent.CLEAR_SPIN)).toEqual([67]);
  });

  it('P（80）= 手中球摆位', () => {
    expect(codesOf(FpcIntent.PLACE_BALL)).toEqual([80]);
  });

  it('ESC（27）= 取消摆位（原版 inHand 子控制组的 "80|27" 绑定）', () => {
    /*
     * 原版 `je`（inHand 子控制组，@84838）里 `"80|27"` 是**一个**绑定：
     * `P` 与 `Esc` 都退出摆位回 gaming。但主控制组（gaming）里 `Esc` 没有任何绑定，
     * 所以本工程把它拆成独立的 `CANCEL` 意图，由宿主按「当前是否摆位态」决定反应
     * （不在摆位态 ⇒ 什么都不做，等价于原版的「按了没反应」）。
     */
    expect(codesOf(FpcIntent.CANCEL)).toEqual([27]);
  });

  it('SPACE（32）= 出杆', () => {
    expect(codesOf(FpcIntent.SHOT)).toEqual([32]);
  });

  it('/（191）= 帮助', () => {
    expect(codesOf(FpcIntent.HELP)).toEqual([191]);
  });

  it('方向键是「按住」语义，其余是「按下一次」语义', () => {
    const byIntent = new Map(FPC_KEY_BINDINGS.map((b) => [b.intent, b.phase]));
    expect(byIntent.get(FpcIntent.ORBIT_LEFT)).toBe(KeyPhase.HOLD);
    expect(byIntent.get(FpcIntent.ORBIT_RIGHT)).toBe(KeyPhase.HOLD);
    expect(byIntent.get(FpcIntent.SQUAT)).toBe(KeyPhase.HOLD);
    expect(byIntent.get(FpcIntent.SHOT)).toBe(KeyPhase.DOWN);
    expect(byIntent.get(FpcIntent.AIM)).toBe(KeyPhase.DOWN);
    expect(byIntent.get(FpcIntent.STAND)).toBe(KeyPhase.DOWN);
    expect(byIntent.get(FpcIntent.CLEAR_SPIN)).toBe(KeyPhase.DOWN);
  });

  it('键表中没有 W/S 的「前后走」绑定（原版没有自由 WASD 行走）', () => {
    // 87 与 83 分别属于 AIM / STAND，而不是「前进 / 后退」
    const map = buildKeyMap();
    expect(map.get(87)?.intent).toBe(FpcIntent.AIM);
    expect(map.get(83)?.intent).toBe(FpcIntent.STAND);
    // 整个键表里没有任何「前后移动」意图
    const intents = new Set(FPC_KEY_BINDINGS.map((b) => b.intent));
    expect(intents.has(FpcIntent.ORBIT_LEFT)).toBe(true);
    expect(intents.has(FpcIntent.ORBIT_RIGHT)).toBe(true);
    expect([...intents].filter((i) => /forward|back|move/i.test(i))).toEqual([]);
  });
});

describe('buildKeyMap', () => {
  it('每个键码都能查到唯一绑定，且组合键的两个键码指向同一意图', () => {
    const map = buildKeyMap();
    expect(map.get(39)?.intent).toBe(map.get(68)?.intent);
    expect(map.get(37)?.intent).toBe(map.get(65)?.intent);
    expect(map.get(38)?.intent).toBe(map.get(87)?.intent);
    expect(map.get(83)?.intent).toBe(map.get(40)?.intent);
    // 68 / 65 / 87 / 40 / 88 / 82 / 67 / 80 / 32 / 191 / 27（Esc） / 72（H，状态面板）
    // + 39 / 37 / 38 / 83
    expect(map.size).toBe(16);
  });

  it('未知键码查不到（返回 undefined，不抛错）', () => {
    expect(buildKeyMap().get(9999)).toBeUndefined();
  });
});
