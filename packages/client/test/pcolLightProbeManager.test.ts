import { describe, expect, it, vi } from 'vitest';
import { TCS_GRID } from '../src/engine/lightProbes.js';
import {
  PcolLightProbeManager,
  createPcolHdrCubeTextureFactory,
  type ProbeCubeTexture,
} from '../src/engine/PcolLightProbeManager.js';

/**
 * `PcolLightProbeManager` 的测试——**仍然不碰 WebGL**。
 *
 * 贴图创建走注入的假工厂，`scene` 只需要能被闭包持有（本类在构造函数之外
 * 不再使用它），所以这里给一个空对象再断言即可。
 *
 * 覆盖的是原版管理器的**对外契约**，逐条对应 `docs/13`：
 *
 * | 被测行为 | 出处 |
 * | --- | --- |
 * | 30 个探针、每层 dataIndex 0..14（两层各一个文件） | §2.3 |
 * | `radianceMap` 只在 URL 非空时创建 | §2.2 |
 * | `isReady()` 轮询 + 粘住 | §3 |
 * | `watchMesh` 只登记一次（`onlyExisting` 守卫） | §3 |
 * | `_onMeshTransformDirty` 置脏 → 重算（第二条 dirty 路径） | §5 末尾 / §8.3 第 3 条 |
 * | `deleteIBLData` / `dispose` | §3 |
 */

/**
 * 贴图工厂参数类型——**本地镜像** `ProbeCubeTextureFactory` 的签名。
 *
 * ⚠️ 为什么要镜像一遍而不用 import 进来的别名：
 * typescript-eslint 的类型服务在这条 import 链下会把 `ProbeCubeTextureFactory`
 * 解析成 error 类型（`tsc -b` 没有任何意见，且 ESLint 报的正是
 * 「Unsafe argument of type **error typed**」），于是**每一次传参**都会报
 * `no-unsafe-argument`（实测 14 处）。镜像签名后规则立刻通过；
 * 而结构类型保证两者兼容——真实签名一旦改了，传参那一行会因为不兼容而编译失败。
 */
type TextureFactoryArg = (
  name: string,
  irradianceUrls: readonly string[],
  layer: number,
  dataIndex: number,
) => ProbeCubeTexture;

/** 假贴图 */
class FakeTexture implements ProbeCubeTexture {
  ready = true;
  disposed = false;
  isReadyOrNotBlocking(): boolean {
    return this.ready;
  }
  dispose(): void {
    this.disposed = true;
  }
}

/** 记录每次创建请求的工厂 */
function recordingFactory(): {
  factory: TextureFactoryArg;
  calls: Array<{ name: string; urls: readonly string[]; layer: number; dataIndex: number }>;
  textures: FakeTexture[];
} {
  const calls: Array<{
    name: string;
    urls: readonly string[];
    layer: number;
    dataIndex: number;
  }> = [];
  const textures: FakeTexture[] = [];
  const factory: TextureFactoryArg = (name, urls, layer, dataIndex) => {
    calls.push({ name, urls, layer, dataIndex });
    const tex = new FakeTexture();
    textures.push(tex);
    return tex;
  };
  return { factory, calls, textures };
}

const URLS = ['/hdr/irrd0.hdr', '/hdr/irrd1.hdr'] as const;

/**
 * 假 scene。
 *
 * ⚠️ 本类的构造函数只在**默认工厂**里用到 scene，而所有测试都注入了假工厂，
 * 所以这个值永远不会被真的当 Scene 用——它只是让签名过关的占位。
 * 用 `never` 而不是 `BabylonNS.Scene`：后者在这条 import 链下会推成 `error` 类型，
 * 触发 `no-unsafe-argument`。
 */
const FAKE_SCENE = {} as never;

function newManager(
  factory: TextureFactoryArg,
  radianceUrl: string | null = null,
): PcolLightProbeManager {
  return new PcolLightProbeManager(FAKE_SCENE, radianceUrl, URLS, TCS_GRID, factory);
}

// ----------------------------------------------------------------- 构造

describe('PcolLightProbeManager · 构造', () => {
  it('为 30 个探针各建一张贴图，名字是 `tcs-i<dataIndex>`', () => {
    const { factory, calls, textures } = recordingFactory();
    const manager = newManager(factory);

    expect(calls).toHaveLength(30);
    expect(textures).toHaveLength(30);
    expect(manager.grid.probes).toHaveLength(30);
    expect(manager.probeCount).toBe(30);

    // 名字在每层内重复（原版 `this._id + "-i" + g`，g 每层重置）
    expect(calls[0].name).toBe('tcs-i0');
    expect(calls[14].name).toBe('tcs-i14');
    expect(calls[15].name).toBe('tcs-i0');
    expect(calls[29].name).toBe('tcs-i14');
  });

  it('🔴 每层用自己的 irradiance URL，且 dataIndex 在层内从 0 重新计数', () => {
    const { factory, calls } = recordingFactory();
    newManager(factory);

    for (let i = 0; i < 30; i++) {
      expect(calls[i].layer).toBe(i < 15 ? 0 : 1);
      expect(calls[i].urls).toBe(URLS); // 列表原样转交，由工厂选
      expect(calls[i].dataIndex).toBe(i % 15);
    }
  });

  it('radianceUrl 为空时不创建 radianceMap（材质据此关掉 RADIANCE 宏）', () => {
    const { factory } = recordingFactory();
    expect(newManager(factory, null).radianceMap).toBeNull();
    expect(newManager(factory, '').radianceMap).toBeNull();
  });

  it('默认工厂在缺少对应层的 URL 时抛出可定位的错误', () => {
    const factory = createPcolHdrCubeTextureFactory(FAKE_SCENE);
    expect(() => factory('tcs-i0', [], 0, 0)).toThrow(/缺少第 0 层的 irradiance URL/);
    expect(() => factory('tcs-i0', ['/only-one.hdr'], 1, 0)).toThrow(/缺少第 1 层/);
  });

  it('id / hasGroup / aabb / getGroup 与 docs/12 §5.3 的配置一致', () => {
    const { factory } = recordingFactory();
    const manager = newManager(factory);

    expect(manager.id).toBe('tcs');
    expect(manager.hasGroup()).toBe(true);
    expect(manager.getGroup(0).probes).toHaveLength(8);
    expect(manager.aabb).not.toBeNull();
    expect(manager.aabb!.useDyao).toBe(true);
    expect(manager.radianceLevel).toBe(1);
    expect(manager.irradianceLevel).toBe(1);
  });
});

// ----------------------------------------------------------------- 就绪

describe('PcolLightProbeManager · isReady', () => {
  it('全部 30 张贴图就绪才 true', () => {
    const { factory, textures } = recordingFactory();
    const manager = newManager(factory);

    textures[17].ready = false;
    expect(manager.isReady()).toBe(false);

    textures[17].ready = true;
    expect(manager.isReady()).toBe(true);
  });

  it('就绪后粘住（原版 `_isReady` 一旦 true 不再回落）', () => {
    const { factory, textures } = recordingFactory();
    const manager = newManager(factory);
    expect(manager.isReady()).toBe(true);

    textures[0].ready = false;
    expect(manager.isReady()).toBe(true); // 仍然 true —— 与原版一致
  });

  it('有 radianceMap 时它也参与就绪判定（这里 radianceMap 用真类，跳过）', () => {
    // 注：radianceMap 由 `new PcolHdrCubeTexture` 直接创建，Node 里没有 WebGL，
    // 所以这条路径只能靠运行时探针验证（`?iblprobe=1`）。
    // 这里只断言「radianceUrl 为空 → radianceMap 为 null → 不影响 isReady」。
    const { factory } = recordingFactory();
    const manager = newManager(factory, null);
    expect(manager.radianceMap).toBeNull();
    expect(manager.isReady()).toBe(true);
  });
});

// ----------------------------------------------------------------- mesh 挂钩

/** 极简 mesh 替身：只要 `uniqueId` / `position` / `registerAfterWorldMatrixUpdate` / `onDispose` */
function fakeMesh(uniqueId: number) {
  const callbacks: Array<(m: unknown) => void> = [];
  const mesh = {
    uniqueId,
    position: { x: 0, y: 0.90625, z: 0 },
    onDispose: null as null | (() => void),
    registerAfterWorldMatrixUpdate(fn: (m: unknown) => void): void {
      callbacks.push(fn);
    },
    /** 测试辅助：模拟 Babylon 在世界矩阵更新后回调 */
    fireWorldMatrixUpdate(): void {
      for (const fn of callbacks) fn(mesh);
    },
    callbackCount: () => callbacks.length,
  };
  return mesh;
}

describe('PcolLightProbeManager · mesh 挂钩', () => {
  it('watchMesh 只登记一次（原版 `onlyExisting` 守卫）', () => {
    const { factory } = recordingFactory();
    const manager = newManager(factory);
    const mesh = fakeMesh(11);
    const typed = mesh as unknown as Parameters<typeof manager.watchMesh>[0];

    manager.watchMesh(typed);
    expect(mesh.callbackCount()).toBe(1);
    expect(manager.getIBLData(11)).toBeDefined();

    manager.watchMesh(typed);
    expect(mesh.callbackCount()).toBe(1); // 没有重复注册
  });

  it('onDispose 是**链式**的（不覆盖 mesh 上已有的回调）', () => {
    const { factory } = recordingFactory();
    const manager = newManager(factory);
    const mesh = fakeMesh(12);
    const typed = mesh as unknown as Parameters<typeof manager.watchMesh>[0];

    const previous = vi.fn();
    mesh.onDispose = previous;
    manager.watchMesh(typed);
    expect(manager.getIBLData(12)).toBeDefined();
    expect(mesh.onDispose).not.toBe(previous); // 被包装过

    // 调用被包装后的回调：先跑既有的，再删缓存（`toHaveBeenCalledTimes` 无法收窄类型，
    // 所以先把函数取到局部变量里）
    const wrapped = mesh.onDispose;
    expect(wrapped).not.toBeNull();
    wrapped?.();
    expect(previous).toHaveBeenCalledTimes(1);
    expect(manager.getIBLData(12, true)).toBeUndefined(); // 缓存被删掉
  });

  it('registerAfterWorldMatrixUpdate 的回调会把该 mesh 置脏', () => {
    const { factory } = recordingFactory();
    const manager = newManager(factory);
    const mesh = fakeMesh(13);
    manager.watchMesh(mesh as unknown as Parameters<typeof manager.watchMesh>[0]);

    const data = manager.getIBLData(13)!;
    manager.updateDynamicRatios(mesh, data);
    expect(data.isDirty).toBe(false);

    mesh.fireWorldMatrixUpdate();
    expect(data.isDirty).toBe(true);
  });

  it('🔴 第二条 dirty 路径：手工调 _onMeshTransformDirty 也能置脏并重算', () => {
    const { factory } = recordingFactory();
    const manager = newManager(factory);
    const mesh = fakeMesh(21);

    // 原版游戏里这条路径**不会**先 watchMesh（手工写 _worldMatrix）
    mesh.position.x = -1.5;
    manager._onMeshTransformDirty(mesh);
    const data = manager.getIBLData(21)!;
    expect(data.isDirty).toBe(true); // markDirty 会顺手创建缓存条目

    const before = manager.updateDynamicRatios(mesh, data);
    const ratiosBefore = Array.from(data.dynamicRatios);
    expect(before).toBe(0);
    expect(data.isDirty).toBe(false);

    // 球杆被移到另一侧
    mesh.position.x = 1.5;
    mesh.position.z = -0.65;
    expect(data.isDirty).toBe(false); // 不调用就不会脏

    manager._onMeshTransformDirty(mesh);
    expect(data.isDirty).toBe(true);

    const after = manager.updateDynamicRatios(mesh, data);
    expect(after).toBe(3);
    expect(Array.from(data.dynamicRatios)).not.toEqual(ratiosBefore);
  });

  it('_onMeshDisposed 删除该 mesh 的缓存', () => {
    const { factory } = recordingFactory();
    const manager = newManager(factory);
    manager._onMeshTransformDirty({ uniqueId: 31 });
    expect(manager.getIBLData(31, true)).toBeDefined();
    manager._onMeshDisposed({ uniqueId: 31 });
    expect(manager.getIBLData(31, true)).toBeUndefined();
  });
});

// ----------------------------------------------------------------- 释放

describe('PcolLightProbeManager · dispose', () => {
  it('释放 30 张贴图并清空每 mesh 缓存', () => {
    const { factory, textures } = recordingFactory();
    const manager = newManager(factory);
    manager._onMeshTransformDirty({ uniqueId: 1 });

    manager.dispose();

    expect(textures.every((t) => t.disposed)).toBe(true);
    expect(manager.getIBLData(1, true)).toBeUndefined();
  });
});
