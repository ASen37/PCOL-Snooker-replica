/**
 * 调参页面逻辑。
 *
 * 独立页面，**不进游戏 URI、不进游戏构建产物**（docs/10 §10.1 O6）。
 * 只在本机启动，用于调试物理手感。
 *
 * 它读写的是 `@pcol/sim-core` 的**活参数**（`getParams` / `setParam`），
 * 所以改一个数，下面的预览立刻按新参数推进——
 * 而导出的 JSON 就是可以交给服务端加载的那份参数。
 */
import {
  DEFAULT_PARAMS,
  GROUP_LABELS,
  GROUP_ORDER,
  PARAM_META,
  applyFlatParams,
  exportParams,
  flattenParams,
  getParam,
  isDirty,
  resetParams,
  setParam,
  type ParamGroup,
} from '@pcol/sim-core';
import { DemoWorld } from './params-demo';

const STORAGE_KEY = 'pcol.sim-params.override';

// ---------------------------------------------------------------- 预览渲染

const canvas = document.querySelector<HTMLCanvasElement>('#preview');
const statsEl = document.querySelector<HTMLElement>('#stats');
if (!canvas) throw new Error('找不到 #preview');

const ctx = canvas.getContext('2d');
if (!ctx) throw new Error('无法获取 2D context');

const demo = new DemoWorld();

/** 世界坐标 → 画布坐标 */
function project(world: DemoWorld, cssW: number, cssH: number): {
  sx: number;
  sy: number;
  r: number;
} {
  const margin = 0.06; // 世界坐标里留一点边距
  const scale = Math.min(cssW / (world.worldWidth + margin * 2), cssH / (world.worldHeight + margin * 2));
  const r = getParam('ball.radius') ?? 0.02625;
  return { sx: scale, sy: scale, r: r * scale };
}

function resizeCanvas(): void {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function draw(): void {
  const rect = canvas.getBoundingClientRect();
  const W = rect.width;
  const H = rect.height;
  const { sx, sy, r } = project(demo, W, H);
  const margin = 0.06 * sx;

  ctx.clearRect(0, 0, W, H);

  // 台面
  ctx.fillStyle = '#12512f';
  ctx.fillRect(margin, margin, demo.worldWidth * sx, demo.worldHeight * sy);

  // 库边描边
  ctx.strokeStyle = '#0b3a22';
  ctx.lineWidth = 2;
  ctx.strokeRect(margin, margin, demo.worldWidth * sx, demo.worldHeight * sy);

  // 球
  const bx = margin + demo.ball.x * sx;
  const by = margin + (demo.worldHeight - demo.ball.y) * sy; // 世界 y 向上，屏幕 y 向下
  const grad = ctx.createRadialGradient(bx - r * 0.35, by - r * 0.35, r * 0.1, bx, by, r);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.7, '#e8e8e8');
  grad.addColorStop(1, '#9a9a9a');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(bx, by, Math.max(1.5, r), 0, Math.PI * 2);
  ctx.fill();

  // 旋转标记（直观看出角速度）
  ctx.strokeStyle = '#b03030';
  ctx.lineWidth = Math.max(1, r * 0.18);
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + Math.cos(demo.ball.spin) * r * 0.8, by + Math.sin(demo.ball.spin) * r * 0.8);
  ctx.stroke();

  // 数据面板
  if (statsEl) {
    statsEl.textContent =
      `撞墙 ${demo.stats.bounces} 次 · ` +
      `模拟时长 ${demo.stats.settleTime.toFixed(2)} s · ` +
      `物理步数 ${demo.stats.steps} · ` +
      (demo.stats.settled ? '已停止' : '运动中');
  }
}

let lastTime = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  demo.advance(dt);
  draw();
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- 参数表单

const formRoot = document.querySelector<HTMLElement>('#params');
if (!formRoot) throw new Error('找不到 #params');

/** 把数值格式化成适合显示的精度 */
function fmt(v: number, step: number): string {
  const decimals = Math.max(0, Math.min(6, Math.ceil(-Math.log10(step)) + 1));
  return v.toFixed(decimals);
}

/** (path → 更新控件显示的回调)，供「恢复默认/导入」时刷新 UI */
const refreshers = new Map<string, () => void>();

function buildForm(): void {
  formRoot.innerHTML = '';

  const byGroup = new Map<ParamGroup, string[]>();
  for (const [path, meta] of Object.entries(PARAM_META)) {
    const g = meta.group;
    const list = byGroup.get(g) ?? [];
    list.push(path);
    byGroup.set(g, list);
  }

  for (const group of GROUP_ORDER) {
    const paths = byGroup.get(group);
    if (!paths || paths.length === 0) continue;

    const section = document.createElement('section');
    section.className = 'group';

    const h = document.createElement('h2');
    h.textContent = GROUP_LABELS[group];
    section.appendChild(h);

    for (const path of paths) {
      section.appendChild(buildRow(path));
    }

    formRoot.appendChild(section);
  }
}

function buildRow(path: string): HTMLElement {
  const meta = PARAM_META[path];
  if (!meta) throw new Error(`缺少参数元信息: ${path}`);
  const row = document.createElement('div');
  row.className = 'row';
  if (meta.intentional) row.classList.add('intentional');

  const head = document.createElement('div');
  head.className = 'row-head';

  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = meta.label;
  label.title = path;

  const badge = document.createElement('span');
  badge.className = 'badge';
  if (meta.intentional) {
    badge.textContent = '刻意偏离真实值';
    badge.classList.add('warn');
  }
  if (isDirty(path)) badge.classList.add('dirty');

  head.append(label, badge);

  const controls = document.createElement('div');
  controls.className = 'controls';

  const range = document.createElement('input');
  range.type = 'range';
  range.min = String(meta.min);
  range.max = String(meta.max);
  range.step = String(meta.step);

  const num = document.createElement('input');
  num.type = 'number';
  num.min = String(meta.min);
  num.max = String(meta.max);
  num.step = String(meta.step);
  num.className = 'num';

  const pathLabel = document.createElement('code');
  pathLabel.className = 'path';
  pathLabel.textContent = path;

  controls.append(range, num, pathLabel);

  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = `${meta.hint} （${meta.doc}）`;

  /** 把控件刷新到当前参数值 */
  const refresh = (): void => {
    const v = getParam(path) ?? 0;
    range.value = String(v);
    num.value = fmt(v, meta.step);
    badge.classList.toggle('dirty', isDirty(path));
  };
  refreshers.set(path, refresh);

  const commit = (raw: number): void => {
    if (Number.isNaN(raw)) return;
    const value = Math.min(meta.max, Math.max(meta.min, raw));
    setParam(path, value);
    refresh();
    persist();
    // 参数改动后重置预览姿态，避免球在旧参数下已经停了看不出变化
    demo.resetPose();
  };

  range.addEventListener('input', () => commit(Number(range.value)));
  num.addEventListener('change', () => commit(Number(num.value)));

  row.append(head, controls, hint);
  refresh();
  return row;
}

function refreshAll(): void {
  for (const fn of refreshers.values()) fn();
}

// ---------------------------------------------------------------- 持久化 / 导入导出

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(flattenParams()));
  } catch {
    /* localStorage 不可用时静默忽略 */
  }
}

function restore(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    applyFlatParams(JSON.parse(raw) as Record<string, unknown>);
  } catch {
    /* 损坏的数据直接忽略 */
  }
}

function downloadJson(): void {
  const flat = flattenParams(exportParams());
  const blob = new Blob([JSON.stringify(flat, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'params.default.json';
  a.click();
  URL.revokeObjectURL(url);
}

function importJson(text: string): void {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null) throw new Error('不是对象');

  // 兼容两种格式：拍平的 {"restitution.ball": 0.985} 与嵌套的 {"restitution":{"ball":0.985}}
  const flat: Record<string, unknown> = {};
  const walk = (node: unknown, prefix: string): void => {
    if (typeof node === 'number') {
      flat[prefix] = node;
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) walk(v, prefix ? `${prefix}.${k}` : k);
    }
  };
  walk(parsed, '');

  const { applied, ignored } = applyFlatParams(flat);
  persist();
  refreshAll();
  toast(`导入成功：应用 ${applied} 项` + (ignored.length ? `，忽略未知 ${ignored.length} 项` : ''));
}

// ---------------------------------------------------------------- 顶部按钮

function toast(msg: string): void {
  const el = document.querySelector<HTMLElement>('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  window.setTimeout(() => el.classList.remove('show'), 2200);
}

function wireToolbar(): void {
  document.querySelector('#btn-default')?.addEventListener('click', () => {
    resetParams();
    persist();
    refreshAll();
    toast('已恢复原版默认参数');
  });

  document.querySelector('#btn-launch')?.addEventListener('click', () => {
    demo.launch();
  });

  document.querySelector('#btn-export')?.addEventListener('click', downloadJson);

  document.querySelector('#btn-copy')?.addEventListener('click', () => {
    const text = JSON.stringify(flattenParams(exportParams()), null, 2);
    void navigator.clipboard?.writeText(text).then(
      () => toast('已复制参数 JSON 到剪贴板'),
      () => toast('复制失败，请用「导出 JSON」'),
    );
  });

  document.querySelector('#btn-import')?.addEventListener('click', () => {
    document.querySelector<HTMLInputElement>('#file')?.click();
  });

  document.querySelector<HTMLInputElement>('#file')?.addEventListener('change', (ev) => {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    void file.text().then(
      (t) => {
        try {
          importJson(t);
        } catch (err) {
          toast('导入失败：' + String(err));
        }
      },
      () => toast('读取文件失败'),
    );
    input.value = '';
  });

  document.querySelector('#btn-clear-storage')?.addEventListener('click', () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    resetParams();
    refreshAll();
    toast('已清除本机保存的覆盖参数');
  });
}

/** 显示当前有多少项偏离默认值 */
function updateDirtyCount(): void {
  const el = document.querySelector<HTMLElement>('#dirty-count');
  if (!el) return;
  const cur = flattenParams();
  const def = flattenParams(DEFAULT_PARAMS);
  const n = Object.keys(def).filter((k) => cur[k] !== def[k]).length;
  el.textContent = n === 0 ? '全部为原版默认值' : `${n} 项已改动`;
  el.classList.toggle('dirty', n > 0);
}

// ---------------------------------------------------------------- 启动

restore();
buildForm();
wireToolbar();

// 定期刷新「已改动项数」计数
window.setInterval(updateDirtyCount, 400);
updateDirtyCount();

resizeCanvas();
window.addEventListener('resize', () => {
  resizeCanvas();
  draw();
});
demo.resetPose();
requestAnimationFrame(frame);

// 让「发射」按钮有反馈
document.querySelector('#btn-launch')?.addEventListener('click', () => {
  toast('已发射：观察撞墙回弹与停下时间');
});
