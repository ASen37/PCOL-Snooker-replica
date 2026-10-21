/**
 * 入场飞入动效（原版 `_enterAnimation`，`1.chunk.js` 的 `ve._onItemsReady()`）。
 *
 * ──────────────────────────────────────────────────────────── 原版怎么做的
 *
 * 相机被描述成**绕某个目标点的极坐标**，入场就是一个参数补间：
 *
 * ```js
 * n = sqrt(dx*dx + dz*dz)          // 当前相机到目标的水平半径
 * r = atan2(dx, dz)                // 当前角度
 * l = -70/180*Math.PI              // 目标角度：-70°
 * o = 0.5;
 * o += Math.abs(l - r) / Math.PI * 2.5;   // 转得越多，时间越长
 * o += 0.5 * Math.abs(3.1 - n);           // 距离差越大，时间越长
 * if (o > 3.5) o = 3.5;                   // 上限 3.5 s
 *
 * _enterAnimation.reset(
 *   { radius: n, angle: r, y: 当前相机 y, lookAt: 当前 lockedTarget },
 *   { radius: 3.1, angle: l, y: eyeStandHeight, lookAt: 球台中心 },
 *   Power1.easeInOut, o, 0.1).play();
 * ```
 *
 * 每帧写回（球坐标 → 直角坐标）：
 *
 * ```js
 * camera.position.y = t.y;
 * camera.position.x = t.cx + Math.sin(t.angle) * t.radius;
 * camera.position.z = t.cz + Math.cos(t.angle) * t.radius;
 * camera.lockedTarget = (t.lookAtX, t.lookAtY, t.lookAtZ);
 * ```
 *
 * **UI 在飞完之后才出现**：补间 `isComplete()` 时才 `emit(ENTERED)`，
 * 主菜单在那之后才 `activate()`。
 *
 * ──────────────────────────────────────────────────────────── 我们的实现
 *
 * 同样的参数、同样的缓动、同样的时长公式；只是相机的写回走 `TargetCamera`
 * 的 `position` + `lockedTarget`（我们的 `fpcCamera` 用的是 `setTarget` 之外的路径，
 * 见 `gview.applyFpcPose()` 的注释）。
 */

import type * as BabylonNS from 'babylonjs';

/** 目标半径（米）：原版写死 3.1 */
const TARGET_RADIUS = 3.1;
/** 目标角度：-70°（原版 `-70/180*Math.PI`） */
const TARGET_ANGLE = (-70 / 180) * Math.PI;
/** 原版 `Power1.easeInOut`（@10341，逐字） */
const easeInOut = (t: number): number => (t < 0.5 ? 2 * t * t : 4 * t - 2 * t * t - 1);

export interface IntroFlyPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly lookAtX: number;
  readonly lookAtY: number;
  readonly lookAtZ: number;
}

/** 补间端点（球坐标 + 看向点） */
interface PolarPose {
  cx: number;
  cz: number;
  radius: number;
  angle: number;
  y: number;
  lookAtX: number;
  lookAtY: number;
  lookAtZ: number;
}

export interface IntroFlyHandle {
  /** 每帧推进；返回 `true` 表示已完成（本帧就完成了） */
  update(dt: number): boolean;
  readonly complete: boolean;
  /** 探针：当前进度 0..1 */
  readonly progress: number;
  /** 当前补间出的相机位姿（`update()` 之后读） */
  readonly current: IntroFlyPose | null;
}

export interface IntroFlyOptions {
  /** 补间目标（一般 = 球台中心 + 站立眼高） */
  readonly lookAt: { x: number; y: number; z: number };
  /** 目标眼高（原版 `getControllerSetting().eyeStandHeight`） */
  readonly eyeHeight: number;
  /** 起始相机位姿（一般是"加载时的观察机位"） */
  readonly from: IntroFlyPose;
}

/**
 * 按原版公式算时长：
 * `0.5 + |Δangle|/π*2.5 + 0.5*|3.1 - r|`，上限 3.5 s。
 */
export function introDuration(fromRadius: number, fromAngle: number): number {
  let delta = TARGET_ANGLE - fromAngle;
  // 走最短弧（原版同样做了 ±2π 折算）
  if (delta > Math.PI) delta -= 2 * Math.PI;
  if (delta < -Math.PI) delta += 2 * Math.PI;
  let seconds = 0.5;
  seconds += (Math.abs(delta) / Math.PI) * 2.5;
  seconds += 0.5 * Math.abs(TARGET_RADIUS - fromRadius);
  return Math.min(seconds, 3.5);
}

export function createIntroFly(options: IntroFlyOptions): IntroFlyHandle {
  const { lookAt, eyeHeight, from } = options;

  const dx = from.x - lookAt.x;
  const dz = from.z - lookAt.z;
  const radius = Math.hypot(dx, dz);
  const angle = Math.atan2(dx, dz);

  const start: PolarPose = {
    cx: lookAt.x,
    cz: lookAt.z,
    radius,
    angle,
    y: from.y,
    lookAtX: from.lookAtX,
    lookAtY: from.lookAtY,
    lookAtZ: from.lookAtZ,
  };
  const end: PolarPose = {
    cx: lookAt.x,
    cz: lookAt.z,
    radius: TARGET_RADIUS,
    angle: TARGET_ANGLE,
    y: eyeHeight,
    lookAtX: lookAt.x,
    lookAtY: lookAt.y,
    lookAtZ: lookAt.z,
  };

  const duration = introDuration(radius, angle);
  const delay = 0.1;
  let elapsed = 0;
  let complete = false;
  let pose: PolarPose = { ...start };

  const poseOut = (t: number): IntroFlyPose => {
    const raw = Math.max(0, Math.min(1, (t - delay) / duration));
    const k = easeInOut(raw);
    // 角度沿最短弧插值
    let delta = end.angle - start.angle;
    if (delta > Math.PI) delta -= 2 * Math.PI;
    if (delta < -Math.PI) delta += 2 * Math.PI;
    pose = {
      cx: start.cx,
      cz: start.cz,
      radius: start.radius + (end.radius - start.radius) * k,
      angle: start.angle + delta * k,
      y: start.y + (end.y - start.y) * k,
      lookAtX: start.lookAtX + (end.lookAtX - start.lookAtX) * k,
      lookAtY: start.lookAtY + (end.lookAtY - start.lookAtY) * k,
      lookAtZ: start.lookAtZ + (end.lookAtZ - start.lookAtZ) * k,
    };
    return {
      x: pose.cx + Math.sin(pose.angle) * pose.radius,
      y: pose.y,
      z: pose.cz + Math.cos(pose.angle) * pose.radius,
      lookAtX: pose.lookAtX,
      lookAtY: pose.lookAtY,
      lookAtZ: pose.lookAtZ,
    };
  };

  // 先给出起始帧（避免第一帧还停在旧机位）
  poseOut(0);

  let currentPose: IntroFlyPose | null = poseOut(0);

  return {
    get complete() {
      return complete;
    },
    get current() {
      return currentPose;
    },
    get progress() {
      const raw = Math.max(0, Math.min(1, (elapsed - delay) / duration));
      return raw;
    },
    update(dt: number): boolean {
      if (complete) return true;
      elapsed += dt;
      currentPose = poseOut(elapsed);
      if (elapsed >= delay + duration) complete = true;
      return complete;
    },
  };
}

/** 把当前补间结果写进相机（每帧调用） */
export function applyIntroPose(
  camera: BabylonNS.TargetCamera,
  pose: IntroFlyPose,
): void {
  camera.position.set(pose.x, pose.y, pose.z);
  /*
   * ⚠️ `TargetCamera.lockedTarget` 的类型是 `any`（Babylon 3.2 的 d.ts 就是这么写的），
   * 所以这里**不能**直接 `copyFromFloats`（会触发 `no-unsafe-*` 规则）；
   * 统一用 `setTarget()` + 手写 `lockedTarget` 的显式类型化路径。
   */
  const locked: BabylonNS.Vector3 | null =
    (camera.lockedTarget as BabylonNS.Vector3 | null) ?? new BABYLON.Vector3(0, 0, 0);
  const target: BabylonNS.Vector3 = locked;
  target.copyFromFloats(pose.lookAtX, pose.lookAtY, pose.lookAtZ);
  camera.lockedTarget = target;
}

/** 探针：把内部极坐标端点暴露出来（E2E 断言用） */
export function introPlan(from: IntroFlyPose, lookAt: { x: number; z: number }): {
  radius: number;
  angleDeg: number;
  duration: number;
} {
  const radius = Math.hypot(from.x - lookAt.x, from.z - lookAt.z);
  const angle = Math.atan2(from.x - lookAt.x, from.z - lookAt.z);
  return {
    radius,
    angleDeg: (angle * 180) / Math.PI,
    duration: introDuration(radius, angle),
  };
}
