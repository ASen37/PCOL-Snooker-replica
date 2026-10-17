/**
 * 手中球摆位的**薄 re-export**（T7 起真正的逻辑住在 `@pcol/sim-core`）。
 *
 * ## 为什么改成 re-export（而不是留在客户端）
 *
 * 摆位校验后来被**服务端**也要用了（`PLACE_BALL` 要走服务端权威）：
 * 服务端需要判「落点是否在台面内 / 是否在 D 区内 / 是否与其它球重叠」。
 * 如果服务端另抄一份，就会出现 `docs/16 §6.6` 警告的那种漂移：
 * **客户端显示绿球、服务端回一句「非法」**——那种 bug 极难复现，也极难解释。
 *
 * 所以 T7 把整个模块搬进 `sim-core/src/rules/placeBall.ts`，这里只做转出：
 *
 * ```
 * client/src/view/placeBall.ts  ──re-export──▶  @pcol/sim-core 的 rules/placeBall
 *                                                      ▲
 * server/src/.../Room.ts ──────────────────────────────┘（同一个函数）
 * ```
 *
 * ## ⚠️ 导出面**一个字都没改**
 *
 * `view/placeBallView.ts` 与 `test/placeBall.test.ts` 都按原名字 import
 * （`PlaceReject` / `validatePlacement` / `CUSHION_RECT` / `TABLE_PLANE_Y` …），
 * 所以那一行都不用动；签名也完全一致（搬运时只把 import 换成了包内相对路径）。
 *
 * 新增代码请**直接**从 `@pcol/sim-core` 取，不要再往本文件加东西——
 * 本文件存在的唯一理由是「别让几十处既有 import 全部改地址」。
 */
export {
  ballCentreY,
  CUSHION_RECT,
  D_AREA_CENTRE,
  D_ARC_DIRECTION_X,
  D_RADIUS,
  deriveCushionRect,
  isBallCentreOnTable,
  isInDArea,
  overlapsAnyBall,
  pickNearestBall,
  PlaceReject,
  raySphereHit,
  rayTablePoint,
  resolvePlacement,
  TABLE_PLANE_Y,
  TOUCH_MARGIN_FACTOR,
  validatePlacement,
} from '@pcol/sim-core';

export type {
  BallLike,
  PlacementRequest,
  PlacementVerdict,
  PlaceRejectValue,
  Point3,
} from '@pcol/sim-core';
