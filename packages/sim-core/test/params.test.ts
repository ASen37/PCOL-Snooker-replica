import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PARAMS,
  GROUP_ORDER,
  PARAM_META,
  applyFlatParams,
  exportParams,
  flattenParams,
  getParam,
  getParams,
  isDirty,
  loadParams,
  resetParams,
  setParam,
} from '../src/params.js';

/** 每个用例后恢复默认，避免用例间互相污染 */
afterEach(() => {
  resetParams();
});

describe('参数默认值（必须与原版逐项一致）', () => {
  it('重力是刻意的 -19，不是真实的 -9.81', () => {
    expect(DEFAULT_PARAMS.gravity).toEqual({ x: 0, y: -19, z: 0 });
  });

  it('球-球弹性 0.985，库边 0.92 / 0.45，袋口 0.002', () => {
    expect(DEFAULT_PARAMS.restitution.ball).toBe(0.985);
    expect(DEFAULT_PARAMS.restitution.sidehard).toBe(0.92);
    expect(DEFAULT_PARAMS.restitution.sidesoft).toBe(0.45);
    expect(DEFAULT_PARAMS.restitution.pocket).toBe(0.002);
  });

  it('步长 0.0167、最大子步 10、求解迭代 4', () => {
    expect(DEFAULT_PARAMS.solver.stepSize).toBe(0.0167);
    expect(DEFAULT_PARAMS.solver.maxSteps).toBe(10);
    expect(DEFAULT_PARAMS.solver.maxIter).toBe(4);
  });

  it('默认值对象是冻结的（防止误改基线）', () => {
    expect(Object.isFrozen(DEFAULT_PARAMS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_PARAMS.restitution)).toBe(true);
  });
});

describe('PARAM_META 与默认值必须一一对应', () => {
  it('每个可调路径都能在默认值里读到数字', () => {
    for (const path of Object.keys(PARAM_META)) {
      const v = getParam(path);
      expect(v, `路径 ${path} 在默认值中不存在`).toBeTypeOf('number');
    }
  });

  it('每个默认值都能在 PARAM_META 里找到（否则页面上调不到）', () => {
    const flat = flattenParams(DEFAULT_PARAMS);
    for (const path of Object.keys(flat)) {
      expect(PARAM_META[path], `参数 ${path} 缺少 meta`).toBeDefined();
    }
  });

  it('meta 的范围必须包含默认值（否则页面一打开就把值夹走）', () => {
    for (const [path, meta] of Object.entries(PARAM_META)) {
      const v = getParam(path)!;
      expect(v, `${path} 的默认值 ${v} 不在 [${meta.min}, ${meta.max}] 内`).toBeGreaterThanOrEqual(
        meta.min,
      );
      expect(v, `${path} 的默认值 ${v} 不在 [${meta.min}, ${meta.max}] 内`).toBeLessThanOrEqual(
        meta.max,
      );
    }
  });

  it('分组顺序里的每个分组都真的有参数', () => {
    for (const g of GROUP_ORDER) {
      const has = Object.values(PARAM_META).some((m) => m.group === g);
      expect(has, `分组 ${g} 是空的`).toBe(true);
    }
  });
});

describe('读写与覆盖', () => {
  it('setParam 改动后 getParams 能看到，且 isDirty 变为 true', () => {
    expect(isDirty('restitution.ball')).toBe(false);
    expect(setParam('restitution.ball', 0.9)).toBe(true);
    expect(getParam('restitution.ball')).toBe(0.9);
    expect(isDirty('restitution.ball')).toBe(true);
    expect(isDirty()).toBe(true);
  });

  it('写入相同值返回 false（供页面决定要不要重绘）', () => {
    expect(setParam('restitution.ball', 0.985)).toBe(false);
  });

  it('非法路径抛错，而不是静默忽略', () => {
    expect(() => setParam('restitution.notExist', 1)).toThrow();
    expect(() => setParam('nope.deep.path', 1)).toThrow();
  });

  it('loadParams 做部分覆盖，未提及的字段保持默认', () => {
    loadParams({ restitution: { ...DEFAULT_PARAMS.restitution, ball: 0.9 } });
    expect(getParam('restitution.ball')).toBe(0.9);
    expect(getParam('restitution.sidehard')).toBe(0.92);
    expect(getParam('solver.stepSize')).toBe(0.0167);
  });

  it('loadParams(null) 等价于恢复默认', () => {
    setParam('restitution.ball', 0.5);
    loadParams(null);
    expect(getParam('restitution.ball')).toBe(0.985);
  });

  it('loadParams 忽略未知字段（JSON 里可以留注释字段）', () => {
    loadParams({ 注释: '这行不该出错' } as Partial<typeof DEFAULT_PARAMS>);
    expect(getParam('restitution.ball')).toBe(0.985);
  });
});

describe('拍平 / 还原（导入导出）', () => {
  it('flattenParams 拍成点路径', () => {
    const flat = flattenParams();
    expect(flat['restitution.ball']).toBe(0.985);
    expect(flat['solver.stepSize']).toBe(0.0167);
    expect(flat['gravity.y']).toBe(-19);
  });

  it('applyFlatParams 能还原，并报告被忽略的未知项', () => {
    const r = applyFlatParams({ 'restitution.ball': 0.9, '不存在的项': 1 });
    expect(r.applied).toBe(1);
    expect(r.ignored).toEqual(['不存在的项']);
    expect(getParam('restitution.ball')).toBe(0.9);
  });

  it('exportParams 产出可 JSON 序列化且可回灌的对象', () => {
    setParam('frictionS', 0.05);
    const json = JSON.stringify(exportParams());
    const back = JSON.parse(json) as Partial<typeof DEFAULT_PARAMS>;
    resetParams();
    expect(getParam('frictionS')).toBe(0.01);
    loadParams(back);
    expect(getParam('frictionS')).toBe(0.05);
  });

  it('exportParams 返回副本，改它不影响活参数', () => {
    const copy = exportParams();
    copy.restitution.ball = 0.1;
    expect(getParams().restitution.ball).toBe(0.985);
  });
});
