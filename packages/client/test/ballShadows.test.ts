/**
 * 球阴影（`view/ballShadows.ts`）的**纯逻辑**单元测试。
 *
 * ⚠️ 这里刻意**只测不碰 GPU 的部分**（UV 数学、尺寸/透明度常量、隐藏阈值）：
 *    真的创建纹理/材质/网格需要 WebGL，本工程一律不写那种单元测试
 *    （见 `test/setup/babylonStub.ts` 的说明），改由 `tools/smoke_render.py` +
 *    `tools/.smoke-out/_shadow_probe.py` 在浏览器里验证。
 */
import { describe, expect, it } from 'vitest';
import { PLAY_AREA } from '@pcol/sim-core';
import {
  isShadowVisible,
  SHADOW_ALPHA,
  SHADOW_ATLAS_SIZE,
  SHADOW_FRAME,
  SHADOW_SIZE_FACTOR,
  SHADOW_Y_OFFSET,
  shadowFrameUvs,
  shadowGroundUvs,
} from '../src/view/ballShadows.js';

/** 半径取物理内核的值（原版 `ballRadius`） */
const RADIUS = 0.02625;

describe('阴影平面几何', () => {
  it('边长 = 2.6 × 球半径（原版 createPlane 的第 3/4 个实参，不是直径）', () => {
    expect(SHADOW_SIZE_FACTOR).toBe(2.6);
    expect(SHADOW_SIZE_FACTOR * RADIUS).toBeCloseTo(0.06825, 10);
  });

  it('平面透明度 = 0.8（原版 customizeShadow 的 displayAlpha）', () => {
    expect(SHADOW_ALPHA).toBe(0.8);
  });

  it('抬高量取正且很小（贴在台呢上，不是浮在球心高度）', () => {
    expect(SHADOW_Y_OFFSET).toBeGreaterThan(0);
    expect(SHADOW_Y_OFFSET).toBeLessThanOrEqual(0.003);
    // 阴影世界 y 必须远低于球心（台面 + 半径 ≈ 0.906）
    expect(PLAY_AREA.position.y + SHADOW_Y_OFFSET).toBeLessThan(PLAY_AREA.position.y + RADIUS);
  });
});

describe('图集 UV（原版 getUVs 公式）', () => {
  it('shadow 帧原样抄录自原版 Q.frames.shadow', () => {
    expect(SHADOW_FRAME).toEqual({ x: 43, y: 307, w: 162, h: 162 });
    expect(SHADOW_ATLAS_SIZE).toBe(512);
  });

  it('四角 UV 与手算一致（注意 v 是翻转的）', () => {
    // uLeft = 43/512, uRight = 205/512
    // vBottom = (512 - (307 + 162))/512 = 43/512, vTop = (512 - 307)/512 = 205/512
    const uLeft = 43 / 512;
    const uRight = 205 / 512;
    const vBottom = 43 / 512;
    const vTop = 205 / 512;

    // 原版顺序：(minX,minZ) (maxX,minZ) (maxX,maxZ) (minX,maxZ)
    expect(shadowFrameUvs()).toEqual([uLeft, vBottom, uRight, vBottom, uRight, vTop, uLeft, vTop]);

    expect(uLeft).toBeCloseTo(0.083984375, 12);
    expect(uRight).toBeCloseTo(0.400390625, 12);
  });

  it('供 MeshBuilder.CreateGround 用的 4 角顺序 = 原版顺序按 [6,7,4,5,0,1,2,3] 重排', () => {
    const src = shadowFrameUvs();
    const reordered = [6, 7, 4, 5, 0, 1, 2, 3].map((i) => src[i]);
    const ground = shadowGroundUvs();

    expect(ground).toEqual(reordered);
    // CreateGround 的顶点顺序是 (-x,+z) (+x,+z) (-x,-z) (+x,-z) → 先 vTop 后 vBottom
    expect(ground[1]).toBeCloseTo(205 / 512, 12);
    expect(ground[3]).toBeCloseTo(205 / 512, 12);
    expect(ground[5]).toBeCloseTo(43 / 512, 12);
    expect(ground[7]).toBeCloseTo(43 / 512, 12);
  });

  it('UV 全落在 [0,1] 内，且不跨到相邻帧（x=43..205, y=307..469）', () => {
    for (const v of shadowGroundUvs()) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(1);
    }
    // 帧的右边/下边都远离图集边界，配合 CLAMP 采样不会采到别的东西
    expect(SHADOW_FRAME.x + SHADOW_FRAME.w).toBeLessThan(SHADOW_ATLAS_SIZE);
    expect(SHADOW_FRAME.y + SHADOW_FRAME.h).toBeLessThan(SHADOW_ATLAS_SIZE);
  });
});

describe('阴影可见性阈值（原版 `r.position.y < i`，i = playArea.position.y）', () => {
  const TABLE_Y = PLAY_AREA.position.y;

  it('阈值就是台面高度本身，不含半径', () => {
    expect(TABLE_Y).toBe(0.88);
    // 静止在台呢上的球心 = 台面 + 半径 → 显示
    expect(isShadowVisible(TABLE_Y + RADIUS, TABLE_Y)).toBe(true);
    // 球心正好在台面上 → 仍算显示（原版是严格小于才隐藏）
    expect(isShadowVisible(TABLE_Y, TABLE_Y)).toBe(true);
    // 掉进袋里（低于台面）→ 隐藏
    expect(isShadowVisible(TABLE_Y - 0.001, TABLE_Y)).toBe(false);
    expect(isShadowVisible(0.6033, TABLE_Y)).toBe(false);
  });
});
