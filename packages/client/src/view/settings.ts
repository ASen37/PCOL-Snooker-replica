/**
 * 游戏设置的**纯逻辑**（schema + 存取 + 校验 + 订阅）—— 没有 DOM、不碰 Babylon。
 *
 * ## 为什么单独一个文件
 *
 * 面板（`view/settingsPanel.ts`）只负责「把 schema 画出来 + 把点击变成 `set()`」，
 * 而**应用**（改帧率上限 / 改渲染倍率）由 `main.ts` 订阅后统一做。
 * 这样以后加一项设置 = **schema 加一条** + `main.ts` 里加一个 apply 分支，面板一行都不用动。
 *
 * ## 持久化
 *
 * `localStorage` 的 `pcol.settings.v1`。三条硬要求：
 * 1. **坏 JSON / 未知键 / 越界值 / 非数字 一律回落默认**（用户手改 storage、或版本升级后残留旧键）；
 * 2. `localStorage` 不可用（隐私模式、被禁用）时**退化成内存**，绝不抛；
 * 3. 写失败（配额满）也不抛 —— 设置能改，只是这一次不持久。
 */

/** 设置项的 id（新增设置时在这里加一个字面量） */
export type SettingId = 'fpsCap' | 'renderScale';

/** 一帧上限的四个档位（`0` = 不限） */
export const FPS_CAP_OPTIONS = [
  { value: 0, label: '不限' },
  { value: 60, label: '60' },
  { value: 120, label: '120' },
  { value: 240, label: '240' },
] as const;

/**
 * 渲染倍率的档位。`0` = 「跟随屏幕」（= `1/min(dpr, 2)`，即 Babylon 的
 * `adaptToDeviceRatio` 行为，也是**默认**）。
 *
 * ⚠️ 这一项是「救低端机」用的：0.75 只是少 44% 像素，肉眼几乎看不出糊；
 *    0.5 是 1/4 像素，集成显卡/高分屏能立刻见效（代价是画面变软）。
 */
export const RENDER_SCALE_OPTIONS = [
  { value: 0, label: '跟随屏幕' },
  { value: 1, label: '1.0×' },
  { value: 0.75, label: '0.75×' },
  { value: 0.5, label: '0.5×' },
] as const;

/** 一项设置的定义（面板完全由它驱动） */
export interface SettingSpec {
  readonly id: SettingId;
  readonly label: string;
  /** 面板上的一行说明（为什么要改它） */
  readonly hint: string;
  readonly options: readonly { readonly value: number; readonly label: string }[];
  readonly defaultValue: number;
  /** 行标题后面的小备注（例如「画面质量」），不带括号 */
  readonly tag?: string;
  /** 改动是否**需要重建渲染资源**（目前没有这样的项；留给将来的 MSAA/画质档） */
  readonly needsRestart?: boolean;
}

/** 全部设置项（面板按顺序渲染） */
export const SETTINGS: readonly SettingSpec[] = [
  {
    id: 'fpsCap',
    label: '帧率上限',
    hint:
      '原版的动力学是「每帧一次」的 60fps 硬假设；本工程按 dt 归一到 60fps，' +
      '所以高刷屏上更高帧率也不会出错，只是手感与原版略有差别。' +
      '⚠️ 在 165Hz 屏上设 60/120，单帧间隔会在 2 与 3 个 vsync 间交替（165 不是 60 的整数倍），可能觉得轻微不均匀。',
    options: FPS_CAP_OPTIONS,
    // 2026-11（主人要求）：默认 **120**，不再默认「不限」。
    // 原因：不限时高刷屏会跑满（功耗/发热上去了），而 120 已经比 60 明显顺；
    // 想要「不限」仍可在面板里选（选项没删）。
    defaultValue: 120,
  },
  {
    id: 'renderScale',
    label: '渲染倍率',
    tag: '（画面质量）',
    hint:
      '每帧要着色的像素数直接决定填充率开销。低端机/高分屏先降这里，比关特效有效得多。' +
      '改动立刻生效（不需要重启）。',
    options: RENDER_SCALE_OPTIONS,
    defaultValue: 0,
  },
];

/** 设置快照（纯数据） */
export interface SettingsState {
  readonly fpsCap: number;
  readonly renderScale: number;
}

/** 全部设置的默认值 */
export function defaultSettings(): SettingsState {
  const out = {} as Record<SettingId, number>;
  for (const spec of SETTINGS) out[spec.id] = spec.defaultValue;
  return out;
}

/** 取某一项的定义 */
export function settingSpec(id: SettingId): SettingSpec {
  const found = SETTINGS.find((s) => s.id === id);
  if (!found) throw new Error(`未知设置项：${id}`);
  return found;
}

/**
 * 把任意（不可信的）输入**清理成**一份合法设置。
 *
 * 规则：缺键/类型不对/不在档位里 ⇒ 用该项默认值。**不抛异常**（storage 里的东西不可信）。
 */
export function sanitizeSettings(raw: unknown): SettingsState {
  const src = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const out = {} as Record<SettingId, number>;
  for (const spec of SETTINGS) {
    const v = src[spec.id];
    const ok =
      typeof v === 'number' &&
      Number.isFinite(v) &&
      spec.options.some((o) => Math.abs(o.value - v) < 1e-9);
    out[spec.id] = ok ? v : spec.defaultValue;
  }
  return out;
}

/** 把渲染倍率选项换算成「每边像素倍数」的说明（`0` = 跟随屏幕） */
export function describeRenderScale(value: number, devicePixelRatio: number): string {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const actual = value > 0 ? value : Math.min(dpr, 2);
  return `每边 ×${actual.toFixed(2)}`;
}

/** `localStorage` 用到的子集（便于测试替换成假实现） */
export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** storage 里用的键（带版本；将来结构变了就换 v2 并做迁移） */
export const SETTINGS_STORAGE_KEY = 'pcol.settings.v1';

export interface SettingsStore {
  /** 当前设置（只读快照；每次 `set` 都会换新对象，便于 `===` 比较） */
  get(): SettingsState;
  /** 改一项（值不在档位里就忽略，返回是否真的变了） */
  set(id: SettingId, value: number): boolean;
  /** 全部恢复默认 */
  reset(): void;
  /** 订阅变化，返回取消订阅函数 */
  subscribe(listener: (state: SettingsState) => void): () => void;
}

/** 取一个可用的 storage（不可用就是 `null`，调用方退化成内存） */
function pickStorage(explicit?: SettingsStorage | null): SettingsStorage | null {
  if (explicit !== undefined) return explicit;
  try {
    const ls = globalThis.localStorage;
    if (!ls) return null;
    // Safari 隐私模式下 `setItem` 会抛：探一次，不能等真写的时候才发现
    const probe = '__pcol_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return null;
  }
}

/**
 * 建一个设置仓库。
 *
 * @param storage 传 `null` 强制走内存（测试用）；省略则自动探测 `localStorage`
 */
export function createSettingsStore(storage?: SettingsStorage | null): SettingsStore {
  const box = pickStorage(storage);
  let state = defaultSettings();

  if (box) {
    try {
      const raw = box.getItem(SETTINGS_STORAGE_KEY);
      if (raw) state = sanitizeSettings(JSON.parse(raw));
    } catch {
      // 坏 JSON / 读失败 ⇒ 用默认值，并且**把坏数据清掉**，免得每次都走这条路
      state = defaultSettings();
      try {
        box.removeItem(SETTINGS_STORAGE_KEY);
      } catch {
        /* 清不掉就算了 */
      }
    }
  }

  const listeners = new Set<(state: SettingsState) => void>();

  const persist = (): void => {
    if (!box) return;
    try {
      box.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // 配额满 / 被禁用：设置照样生效，只是不持久
    }
  };

  const commit = (next: SettingsState): void => {
    state = next;
    persist();
    for (const fn of listeners) fn(state);
  };

  return {
    get(): SettingsState {
      return state;
    },

    set(id: SettingId, value: number): boolean {
      const spec = settingSpec(id);
      const ok = spec.options.some((o) => Math.abs(o.value - value) < 1e-9);
      if (!ok) return false;
      if (Math.abs((state as unknown as Record<SettingId, number>)[id] - value) < 1e-9)
        return false;
      commit({ ...state, [id]: value });
      return true;
    },

    reset(): void {
      commit(defaultSettings());
    },

    subscribe(listener: (state: SettingsState) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
