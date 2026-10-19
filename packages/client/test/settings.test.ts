/**
 * 设置（`view/settings.ts`）与帧率上限（`view/frameLimiter.ts`）的纯逻辑单测。
 *
 * 这两块都是**没有 DOM、没有引擎**的纯逻辑，所以可以逐条钉死：
 * 1. **坏数据不许穿透**：storage 里被手改坏 / 版本残留 / 越界值 ⇒ 一律回落默认；
 * 2. **`localStorage` 不可用时不许抛**（隐私模式、被禁用）⇒ 退化成内存；
 * 3. **限帧器**：截止时刻单调累加（不漂移）、切后台回来后不连补一堆帧。
 */
import { describe, expect, it } from 'vitest';
import {
  SETTINGS,
  SETTINGS_STORAGE_KEY,
  createSettingsStore,
  defaultSettings,
  describeRenderScale,
  sanitizeSettings,
  settingSpec,
  type SettingsStorage,
} from '../src/view/settings.js';
import { MAX_DT_SECONDS, createFrameLimiter, wallClockDt } from '../src/view/frameLimiter.js';
import { buildSettingRows, isSettingsToggleKey } from '../src/view/settingsPanel.js';

/** 内存 storage（可注入初始内容、可模拟写失败） */
function fakeStorage(init: Record<string, string> = {}, opts: { failWrite?: boolean } = {}) {
  const map = new Map(Object.entries(init));
  const storage: SettingsStorage & { readonly map: Map<string, string> } = {
    map,
    getItem: (k) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k, v) => {
      if (opts.failWrite) throw new Error('quota');
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
  return storage;
}

describe('设置的默认值与校验', () => {
  it('默认：帧率上限 120、渲染倍率跟随屏幕（2026-11 主人要求不再默认「不限」）', () => {
    const d = defaultSettings();
    expect(d.fpsCap).toBe(120);
    expect(d.renderScale).toBe(0);
    // 每一项都有默认值，且默认值自己就是合法档位
    for (const spec of SETTINGS) {
      expect(spec.options.some((o) => o.value === spec.defaultValue)).toBe(true);
    }
  });

  it('坏数据一律回落默认：缺键 / 类型不对 / 越界 / NaN / null', () => {
    expect(sanitizeSettings(null)).toEqual(defaultSettings());
    expect(sanitizeSettings('garbage')).toEqual(defaultSettings());
    expect(sanitizeSettings({ fpsCap: 59 }).fpsCap).toBe(120); // 59 不在档位里 ⇒ 回落默认 120
    expect(sanitizeSettings({ fpsCap: '60' }).fpsCap).toBe(120); // 字符串不算数字 ⇒ 回落默认
    expect(sanitizeSettings({ fpsCap: Number.NaN }).fpsCap).toBe(120);
    expect(sanitizeSettings({ fpsCap: 120 }).fpsCap).toBe(120); // 合法值要保住
    expect(sanitizeSettings({ renderScale: 0.75 }).renderScale).toBe(0.75);
    // 未知键被丢掉
    expect(Object.keys(sanitizeSettings({ nope: 1 }))).toEqual(Object.keys(defaultSettings()));
  });

  it('渲染倍率说明把「跟随屏幕」换算成实际的每边倍数', () => {
    expect(describeRenderScale(0, 1.5)).toBe('每边 ×1.50');
    expect(describeRenderScale(0, 1)).toBe('每边 ×1.00');
    expect(describeRenderScale(0, 3)).toBe('每边 ×2.00'); // 与 limitDeviceRatio: 2 一致
    expect(describeRenderScale(0.75, 1.5)).toBe('每边 ×0.75');
  });
});

describe('设置仓库（createSettingsStore）', () => {
  it('改值时校验档位、并持久化到 storage', () => {
    const box = fakeStorage();
    const store = createSettingsStore(box);
    expect(store.set('fpsCap', 60)).toBe(true);
    expect(store.get().fpsCap).toBe(60);
    expect(JSON.parse(box.map.get(SETTINGS_STORAGE_KEY) as string).fpsCap).toBe(60);
    // 不在档位里的值被忽略（返回 false，状态不变）
    expect(store.set('fpsCap', 61)).toBe(false);
    expect(store.get().fpsCap).toBe(60);
    // 设成同一个值也不算变化
    expect(store.set('fpsCap', 60)).toBe(false);
  });

  it('启动时读回 storage 里的合法值；坏 JSON 清掉并回落默认', () => {
    const ok = fakeStorage({
      [SETTINGS_STORAGE_KEY]: JSON.stringify({ fpsCap: 240, renderScale: 0.5 }),
    });
    expect(createSettingsStore(ok).get()).toMatchObject({ fpsCap: 240, renderScale: 0.5 });

    const bad = fakeStorage({ [SETTINGS_STORAGE_KEY]: '{ 这不是 JSON' });
    const store = createSettingsStore(bad);
    expect(store.get()).toEqual(defaultSettings());
    expect(bad.map.has(SETTINGS_STORAGE_KEY)).toBe(false); // 坏数据被清掉
  });

  it('storage 不可用 / 写失败都不抛（退化成内存）', () => {
    const store = createSettingsStore(null);
    // ⚠️ 120 现在是**默认值**，`set(120)` 会返回 false（无变化）⇒ 这里用 240 验证"能写进去"
    expect(store.set('fpsCap', 240)).toBe(true);
    expect(store.get().fpsCap).toBe(240);

    const broken = fakeStorage({}, { failWrite: true });
    const store2 = createSettingsStore(broken);
    expect(() => store2.set('fpsCap', 60)).not.toThrow();
    expect(store2.get().fpsCap).toBe(60); // 内存里生效，只是没持久化
  });

  it('订阅：改动会通知、取消订阅后不再通知；reset 回默认', () => {
    const store = createSettingsStore(fakeStorage());
    const seen: number[] = [];
    const off = store.subscribe((s) => seen.push(s.fpsCap));
    store.set('fpsCap', 60);
    store.set('fpsCap', 120);
    off();
    store.set('fpsCap', 240);
    expect(seen).toEqual([60, 120]);

    store.reset();
    expect(store.get()).toEqual(defaultSettings());
  });

  it('未知设置项直接报错（开发期就炸，别拖到运行期）', () => {
    expect(() => settingSpec('nope' as never)).toThrow();
  });
});

describe('帧率上限（createFrameLimiter）', () => {
  it('cap = 0（不限）⇒ 每一帧都渲染，且零成本返回 true', () => {
    const limiter = createFrameLimiter(0);
    for (let t = 0; t < 100; t += 1) expect(limiter.shouldRender(t)).toBe(true);
    expect(limiter.skipped).toBe(0);
  });

  it('cap = 60 ⇒ 大约每 16.67 ms 放行一帧（用理想时间轴验节奏）', () => {
    const limiter = createFrameLimiter(60);
    let rendered = 0;
    // 模拟 165Hz 的显示器：每 6.06 ms 调一次
    const step = 1000 / 165;
    for (let now = 0; now <= 1000; now += step) {
      if (limiter.shouldRender(now)) rendered += 1;
    }
    // 1 秒内应当放行 ~60 帧（首帧立刻放行，所以允许 59~61）
    expect(rendered).toBeGreaterThanOrEqual(59);
    expect(rendered).toBeLessThanOrEqual(61);
    expect(limiter.skipped).toBeGreaterThan(0);
  });

  it('截止时刻单调累加（不随抖动漂移）：2 秒内放行数仍≈2×cap', () => {
    const limiter = createFrameLimiter(120);
    let rendered = 0;
    /*
     * ⚠️ 回调节奏必须**快于**上限，否则量到的是回调频率而不是上限
     *    （限帧器只能跳帧，不能凭空造帧）。这里用 ~4 ms（≈250 Hz）模拟 240Hz 屏。
     */
    let now = 0;
    let i = 0;
    while (now <= 2000) {
      if (limiter.shouldRender(now)) rendered += 1;
      i += 1;
      now += 4 + (i % 3); // 4~6 ms 抖动
    }
    // 2 秒 × 120fps = 240（首帧立刻放行，允许 ±5）
    expect(rendered).toBeGreaterThan(235);
    expect(rendered).toBeLessThanOrEqual(245);
  });

  it('上限高于回调频率时等于不限（限帧器不会"造帧"）', () => {
    const limiter = createFrameLimiter(120);
    let rendered = 0;
    let now = 0;
    // 10 ms 回调（100 Hz）< 上限 120 ⇒ 每一次回调都该放行
    for (let i = 0; i < 200; i += 1) {
      if (limiter.shouldRender(now)) rendered += 1;
      now += 10;
    }
    expect(rendered).toBe(200);
  });

  it('切后台回来不连补帧：落后超过 250 ms 时直接对齐到现在', () => {
    const limiter = createFrameLimiter(60);
    expect(limiter.shouldRender(0)).toBe(true);
    // 假设标签页被挂起 3 秒
    expect(limiter.shouldRender(3000)).toBe(true);
    // 回来后紧接着的几毫秒内不该连续放行（否则会看到"快进"）
    expect(limiter.shouldRender(3001)).toBe(false);
    expect(limiter.shouldRender(3002)).toBe(false);
  });

  it('改上限立即生效；非法值当「不限」处理', () => {
    const limiter = createFrameLimiter(60);
    expect(limiter.shouldRender(0)).toBe(true);
    limiter.setCap(0);
    expect(limiter.cap).toBe(0);
    for (let t = 1; t < 20; t += 1) expect(limiter.shouldRender(t)).toBe(true);

    limiter.setCap(-5);
    expect(limiter.cap).toBe(0); // 负数 ⇒ 不限
    limiter.setCap(Number.NaN);
    expect(limiter.cap).toBe(0);
  });
});

describe('设置面板的模型（buildSettingRows / 开关按键）', () => {
  it('每一行都来自 schema，选中态跟着值走', () => {
    const rows = buildSettingRows({ fpsCap: 120, renderScale: 0.75 });
    expect(rows.map((r) => r.spec.id)).toEqual(SETTINGS.map((s) => s.id));
    const fps = rows.find((r) => r.spec.id === 'fpsCap')!;
    expect(fps.options.filter((o) => o.on).map((o) => o.value)).toEqual([120]);
    const scale = rows.find((r) => r.spec.id === 'renderScale')!;
    expect(scale.options.filter((o) => o.on).map((o) => o.value)).toEqual([0.75]);
  });

  it('值缺失/非法时按默认值画（面板不会画成"一个都没选"）', () => {
    const rows = buildSettingRows({});
    for (const row of rows) {
      expect(row.options.filter((o) => o.on).map((o) => o.value)).toEqual([row.spec.defaultValue]);
    }
  });

  it('`O` 是开关；`Ctrl+O`/`⌘+O` 不算（那是浏览器的"打开文件"）', () => {
    expect(isSettingsToggleKey({ code: 'KeyO', key: 'o' })).toBe(true);
    expect(isSettingsToggleKey({ code: 'KeyO', key: 'O' })).toBe(true);
    expect(isSettingsToggleKey({ code: 'KeyO', key: 'o', ctrlKey: true })).toBe(false);
    expect(isSettingsToggleKey({ code: 'KeyO', key: 'o', metaKey: true })).toBe(false);
    expect(isSettingsToggleKey({ code: 'KeyP', key: 'p' })).toBe(false);
  });
});

/**
 * 「墙钟 dt」的护栏（2026-11 踩到的真事故）。
 *
 * 限帧上线后发现：cap=15 时俯身 72 帧本该 1198 ms，实际 **4684 ms** —— 游戏慢放 4 倍。
 * 根因是用了 `engine.getDeltaTime()`：Babylon 每个 rAF 都 `beginFrame()/endFrame()`，
 * 跳过渲染的那些 rAF 也会把它刷新成 16.7 ms，于是"跨 4 个 rAF 才渲染一帧"只拿到 1 个 dt。
 * ⇒ 必须自己按墙钟算，且**跨过的时长要累积**。
 */
describe('墙钟 dt（wallClockDt）', () => {
  it('首帧给 1/60（没有上一帧可比）', () => {
    expect(wallClockDt(0, 1000)).toBeCloseTo(1 / 60, 12);
    expect(wallClockDt(Number.NaN, 1000)).toBeCloseTo(1 / 60, 12);
  });

  it('正常帧：就是两次渲染的间隔（60fps ⇒ 16.7 ms）', () => {
    expect(wallClockDt(1000, 1000 + 1000 / 60)).toBeCloseTo(1 / 60, 6);
    expect(wallClockDt(1000, 1080)).toBeCloseTo(0.08, 12);
  });

  it('跳帧后累积：cap=15 时两次渲染之间是 66.7 ms（不是 16.7 ms）', () => {
    // 这一条就是「慢放 bug」的机器判据
    expect(wallClockDt(1000, 1066.6667)).toBeCloseTo(4 / 60, 5);
  });

  it('防大跳变：超过 0.1 s 一律夹到 0.1 s（切标签页 / 断点）', () => {
    expect(wallClockDt(1000, 9000)).toBe(MAX_DT_SECONDS);
    expect(MAX_DT_SECONDS).toBe(0.1);
  });

  it('时间倒退 / 非法值不产生负 dt', () => {
    expect(wallClockDt(2000, 1000)).toBeCloseTo(1 / 60, 12);
    expect(wallClockDt(1000, Number.NaN)).toBeCloseTo(1 / 60, 12);
  });
});
