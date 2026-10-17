/**
 * 手中球指示图标（`view/respotIcons.ts`，原版 `GView.respotIcon0`）的纯逻辑单测。
 *
 * 这里只钉**换算**，不建 mesh（Babylon 得挂在真场景上，Node 里只有桩）：
 * 图集帧 → Babylon 纹理 UV 的映射是唯一容易写错、且错了就「图标整个跑到别处」的地方。
 */
import { describe, expect, it } from 'vitest';
import {
  RESPOT0_FRAME,
  RESPOT_MARKER_ALPHA,
  RESPOT_MARKER_SIZE,
  RESPOT_SPIN_PER_FRAME,
  respot0Uv,
} from '../src/view/respotIcons.js';

describe('respot0 图集帧 → Babylon UV', () => {
  it('帧坐标就是原版 frames.respot0（table-ui 512×512）', () => {
    expect(RESPOT0_FRAME).toEqual({ x: 221, y: 244, w: 166, h: 166 });
  });

  it('UV 落在 [0,1] 内，且缩放比例等于帧占图集的比例', () => {
    const uv = respot0Uv();
    expect(uv.uOffset).toBeCloseTo(221 / 512, 12);
    // Babylon 的 V 轴朝上、图集坐标朝下 ⇒ 1 - (y + h) / size
    expect(uv.vOffset).toBeCloseTo(1 - (244 + 166) / 512, 12);
    expect(uv.uScale).toBeCloseTo(166 / 512, 12);
    expect(uv.vScale).toBeCloseTo(166 / 512, 12);
    // 帧的右下角仍在图集内（不然图标会被 CLAMP 拉成一条边）
    expect(uv.uOffset + uv.uScale).toBeLessThanOrEqual(1);
    expect(uv.vOffset + uv.vScale).toBeLessThanOrEqual(1);
  });

  it('尺寸/透明度/自转步长与原版一致（.11 m / .75 / 每帧 .06 rad）', () => {
    expect(RESPOT_MARKER_SIZE).toBe(0.11);
    expect(RESPOT_MARKER_ALPHA).toBe(0.75);
    expect(RESPOT_SPIN_PER_FRAME).toBe(0.06);
  });
});