/**
 * 出杆动画（`view/stickStroke.ts`，原版 `$i` 类）的纯逻辑单测。
 *
 * 这组测试钉死三件事：
 * 1. **三阶段的时长公式**与原版逐字一致（它们决定「什么时候触球」）；
 * 2. `leadingSpace` 的轨迹：`−0.015` → 回拉到底 → **正好在接触时刻回到 0** → 随挥为正；
 * 3. 静止时的杆头离球距离 = 线上原版实测的 **0.04625 m**。
 */
import { describe, expect, it } from 'vitest';
import {
  createConstrainedPitchFilter,
  power1EaseInOut,
  power1EaseOut,
  power2EaseOut,
  power3EaseInOut,
  raySphere,
  slowDownDistance,
  stickTipDistance,
  strokeLeadInSeconds,
  STROKE_ANIM,
  TipMotion,
  type StrokeSpec,
} from '../src/view/stickStroke.js';

const BALL_R = 0.02625;
const TIP_R = 0.005;

/** 造一个水平出杆的 spec（与原版开球那一杆同参数） */
function spec(power = 0.5): StrokeSpec {
  return {
    power,
    touchSpeed: 0.5 + 11 * power,
    slowDownDistance: slowDownDistance(power, BALL_R, TIP_R, 0),
    tipRadius: TIP_R,
    ballRadius: BALL_R,
    kissDir: { x: 1, y: 0, z: 0 },
  };
}

const CUE = { x: -1.04, y: 0.90625, z: -0.145 };

describe('缓动函数（1.chunk.js @10416 的原文）', () => {
  it('Power1.easeOut(t) = 2t − t²', () => {
    expect(power1EaseOut(0)).toBe(0);
    expect(power1EaseOut(1)).toBe(1);
    expect(power1EaseOut(0.5)).toBeCloseTo(0.75, 12);
  });
  it('Power1.easeInOut', () => {
    expect(power1EaseInOut(0.25)).toBeCloseTo(0.125, 12);
    expect(power1EaseInOut(0.75)).toBeCloseTo(0.875, 12);
  });
  it('Power2.easeOut(t) = 1 − (1−t)³', () => {
    expect(power2EaseOut(0.5)).toBeCloseTo(0.875, 12);
  });
  it('Power3.easeInOut', () => {
    expect(power3EaseInOut(0.5)).toBeCloseTo(0.5, 12);
    expect(power3EaseInOut(1)).toBeCloseTo(1, 12);
  });
});

describe('常量（逐字出处见 stickStroke.ts 的 STROKE_ANIM 注释）', () => {
  it('静止回拉量与站立位姿', () => {
    expect(STROKE_ANIM.restLead).toBe(-0.015);
    expect(STROKE_ANIM.maxPullbackLen).toBe(0.25);
    expect(STROKE_ANIM.standHeight).toBe(1.86);
    expect(STROKE_ANIM.standSideOffset).toBe(0.2);
    expect(STROKE_ANIM.standRotZ).toBeCloseTo(0.5 * Math.PI, 12);
  });

  it('静止时杆头到球心 = R + tipR + 0.015 = 0.04625（线上原版实测值）', () => {
    expect(stickTipDistance(BALL_R, TIP_R)).toBeCloseTo(0.04625, 12);
  });
});

describe('TipMotion：三阶段时长（原版 launch 的公式）', () => {
  it('power = .5：S1 = .525 s、S2 = .0675 s，物理延迟 = .5925 s', () => {
    const tm = new TipMotion();
    const delay = tm.launch(spec(0.5), CUE);
    // easeOut(.5) = .75 → distance_s1 = .1875，dura_s1 = .3 + .3*.75 = .525
    // n = .1875 − (−.015) = .2025，touchSpd = 6 → dura_s2 = 2*.2025/6 = .0675
    expect(delay).toBeCloseTo(0.525 + 0.0675, 9);
    expect(tm.needsUpdate).toBe(true);
    expect(tm.isReady()).toBe(false);
  });

  it('power = 0：几乎不拉杆，延迟 ≈ .3 s', () => {
    const tm = new TipMotion();
    const delay = tm.launch(spec(0), CUE);
    // easeOut(0) = 0 → distance_s1 = 0，dura_s1 = .3；n = .015；touchSpd = .5 → dura_s2 = .06
    expect(delay).toBeCloseTo(0.36, 9);
  });

  it('S3（随挥）时长 = distance_s3 / (0.46 * touchSpeed)', () => {
    const tm = new TipMotion();
    const s = spec(0.5);
    const delay = tm.launch(s, CUE);
    // duration = dura_s1+dura_s2+dura_s3
    const r = 0.92 * s.touchSpeed;
    const a = (0.5 * r * r) / s.slowDownDistance;
    const duraS3 = r / a;
    expect(tm.duration).toBeCloseTo(delay + duraS3, 9);
  });
});

describe('TipMotion：leadingSpace 轨迹', () => {
  /** 按 60fps 把动画跑完，记录 (t, length) */
  function run(power: number, cue = CUE): { t: number; len: number }[] {
    const tm = new TipMotion();
    tm.launch(spec(power), cue);
    const out: { t: number; len: number }[] = [{ t: 0, len: tm.length }];
    let t = 0;
    for (let i = 0; i < 600 && tm.needsUpdate; i++) {
      t += 1 / 60;
      tm.advance(1 / 60, cue, BALL_R);
      out.push({ t, len: tm.length });
    }
    return out;
  }

  it('起点 = −0.015（静止回拉量）', () => {
    const rows = run(0.5);
    expect(rows[0].len).toBeCloseTo(-0.015, 12);
  });

  it('先回拉（length 变负）、再单调送杆，最终回到 0 附近触球', () => {
    const rows = run(0.5);
    const min = Math.min(...rows.map((r) => r.len));
    // distance_s1 = .1875 ⇒ 回拉最深 ≈ −.015 − .1875 = −.2025
    expect(min).toBeCloseTo(-0.2025, 2);
    expect(rows[rows.length - 1].len).toBeGreaterThan(min);
  });

  it('S2 结束（= 物理出杆时刻）时 length 恰好回到 0', () => {
    const s = spec(0.5);
    const tm = new TipMotion();
    const delay = tm.launch(s, CUE);
    // 推进到刚过 S1+S2（物理延迟那一刻）
    let t = 0;
    while (t < delay + 1e-9) {
      tm.advance(1 / 60, CUE, BALL_R);
      t += 1 / 60;
    }
    expect(Math.abs(tm.length)).toBeLessThan(0.02);
  });

  it('随挥阶段 length 变正（杆头越过触球点向前送）', () => {
    const tm = new TipMotion();
    const delay = tm.launch(spec(0.6), CUE);
    // 跑过 S2 之后再走几帧；⚠️ 必须把母球也往前挪——
    // 原版随挥的「不许穿过球」上限等于**母球已经离开触球点的距离**，
    // 球不动时上限就是 0（真实出杆时物理已经把它推走了）。
    let t = 0;
    const moved = { x: CUE.x + 0.08, y: CUE.y, z: CUE.z };
    while (t < delay) {
      tm.advance(1 / 120, CUE, BALL_R);
      t += 1 / 120;
    }
    tm.advance(0.02, moved, BALL_R);
    expect(tm.length).toBeGreaterThan(0);
    expect(tm.pullbackProgress).toBe(1);
  });

  it('跑完后 needsUpdate = false（`Ei.render` 的可见性判据不受它影响，但循环要能退出）', () => {
    const tm = new TipMotion();
    tm.launch(spec(0.5), CUE);
    for (let i = 0; i < 600 && tm.needsUpdate; i++) tm.advance(1 / 60, CUE, BALL_R);
    expect(tm.needsUpdate).toBe(false);
    tm.reset();
    expect(tm.isReady()).toBe(true);
    expect(tm.length).toBeCloseTo(-0.015, 12);
  });

  it('大 dt（切标签页回来）会被夹到 0.25 s，几帧后照样跑完、不会卡住', () => {
    const tm = new TipMotion();
    tm.launch(spec(0.5), CUE);
    expect(tm.advance(5, CUE, BALL_R)).toBe(true);
    for (let i = 0; i < 8 && tm.needsUpdate; i++) tm.advance(5, CUE, BALL_R);
    expect(tm.needsUpdate).toBe(false);
  });

  it('60 fps + 母球按真实速度离开 → 随挥真的送出去（length ≈ distance_s3）', () => {
    const tm = new TipMotion();
    const delay = tm.launch(spec(0.5), CUE);
    let t = 0;
    let cueX = CUE.x;
    while (tm.needsUpdate && t < 3) {
      const dt = 1 / 60;
      t += dt;
      // 物理在 delay 之后发杆；约 3 m/s 沿 +X 离开（原版实测开球母球 ≈ 2.7 m/s）
      if (t > delay) cueX += 3 * dt;
      tm.advance(dt, { x: cueX, y: CUE.y, z: CUE.z }, BALL_R);
    }
    // distance_s3 = 0.015 + 0.5 * 0.25 * 0.9 = 0.1275
    expect(tm.length).toBeGreaterThan(0.1);
  });
});

describe('随挥减速距离（原版 Ei.getSlowDownDistance）', () => {
  it('水平出杆时 = .015 + power * .25 * .9（不被 kissToTable 限住）', () => {
    expect(slowDownDistance(0.5, BALL_R, TIP_R, 0)).toBeCloseTo(0.015 + 0.5 * 0.25 * 0.9, 12);
    expect(slowDownDistance(1, BALL_R, TIP_R, 0)).toBeCloseTo(0.015 + 0.225, 12);
  });

  it('抬杆时被「杆头到台呢的距离」限住（kissToTable）', () => {
    const want = slowDownDistance(1, BALL_R, TIP_R, 0);
    const limited = slowDownDistance(1, BALL_R, TIP_R, 0.3);
    expect(limited).toBeLessThan(want);
    expect(limited).toBeCloseTo((BALL_R - TIP_R) / Math.sin(0.3), 9);
  });
});

describe('射线-球求交（原版 Ji）', () => {
  it('正对球心：命中距离 = 半径', () => {
    const h = raySphere({ x: 1, y: 0, z: 0 }, 1, { x: -1, y: 0, z: 0 }, 1, 0.25);
    expect(h).toBeCloseTo(0.5, 9);
  });
  it('背离球：打不到', () => {
    const h = raySphere({ x: 1, y: 0, z: 0 }, 1, { x: 1, y: 0, z: 0 }, 1, 0.25);
    expect(h).toBe(Number.MAX_VALUE);
  });
});

/**
 * 🔴 联机时间线对齐的护栏（2026-11 主人报「p2 的母球先飞」）。
 *
 * `strokeLeadInSeconds(power)` 是给**对手**用的纯函数（`docs/19` §10）：
 * 它必须与出杆方 `TipMotion.launch()` 的返回值**逐位相同** ——
 * 否则两端各等一个不同的时长，画面又会错开。
 */
describe('strokeLeadInSeconds 与 launch() 的返回值逐位一致', () => {
  it('power 0..1 全档：同一 power 下两者完全相同', () => {
    for (let i = 0; i <= 40; i++) {
      const power = i / 40;
      const motion = new TipMotion();
      const fromLaunch = motion.launch(spec(power), CUE);
      const fromHelper = strokeLeadInSeconds(power);
      expect(fromHelper, `power=${power}`).toBe(fromLaunch);
    }
  });

  it('量级与端点：power=0 时 0.36 s（0.3 回拉 + 0.06 前送），power=1 时最长', () => {
    expect(strokeLeadInSeconds(0)).toBeCloseTo(0.36, 6);
    expect(strokeLeadInSeconds(1)).toBeGreaterThan(strokeLeadInSeconds(0.5));
    // 0.4–0.9 s 是「按住空格到杆碰到球」的实测区间
    expect(strokeLeadInSeconds(1)).toBeLessThan(0.9);
  });
});
// ------------------------------------------------------------ 受限俯仰护栏（2026-11 贴库跳变/反向）

describe('createConstrainedPitchFilter（贴库「跳变 + 反向」的表现层护栏）', () => {
  /*
   * 实测病态输入（母球 (1.700319, 0.149738)、yaw 3.277665）：
   * 输入 0.5200 → 0.5400（+0.02 = 1.15°），求解器给的 poseElevation 0.4566 → 0.5750（+0.118 = 6.8°）。
   */
  it('6.8° 的断崖被摊成多帧：每帧不超过 maxStep，且最终收敛到真值', () => {
    const f = createConstrainedPitchFilter(0.045);
    const out: number[] = [];
    out.push(f.push(0.52, 0.4566)); // 首帧直接接受
    // 输入一次跳一个刻度、求解器却给 +0.118 的断崖
    for (let i = 0; i < 8; i++) out.push(f.push(0.54, 0.575));
    const steps = out.slice(1).map((v, i) => Math.abs(v - out[i]));
    expect(Math.max(...steps)).toBeLessThanOrEqual(0.045 + 1e-9);
    // 4 帧内必须到位（0.118 / 0.045 ≈ 2.6）
    expect(Math.abs(out[out.length - 1] - 0.575)).toBeLessThan(1e-9);
    expect(out[4]).toBeCloseTo(0.575, 6);
  });

  it('🔴 加仰角时输出绝不下降（消掉「往下滚杆反而上翘」）', () => {
    const f = createConstrainedPitchFilter();
    let prev = f.push(0.4, 0.47);
    for (let i = 1; i <= 12; i++) {
      // 求解器给的解来回横跳（这正是实测的非单调形态）
      const solved = 0.47 + (i % 2 === 0 ? 0.06 : -0.04);
      const v = f.push(0.4 + 0.02 * i, solved);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = v;
    }
  });

  it('🔴 减仰角时输出绝不上升', () => {
    const f = createConstrainedPitchFilter();
    let prev = f.push(0.64, 0.66);
    for (let i = 1; i <= 12; i++) {
      const solved = 0.66 + (i % 2 === 0 ? 0.05 : -0.05);
      const v = f.push(0.64 - 0.02 * i, solved);
      expect(v).toBeLessThanOrEqual(prev + 1e-9);
      prev = v;
    }
  });

  it('输入静止后按同一限速慢慢回到真实解（不会长期偏离）', () => {
    const f = createConstrainedPitchFilter(0.02);
    f.push(0.5, 0.5);
    // 输入不变，但求解器要求 0.56
    let v = 0.5;
    for (let i = 0; i < 10; i++) v = f.push(0.5, 0.56);
    expect(v).toBeCloseTo(0.56, 6);
  });
});
