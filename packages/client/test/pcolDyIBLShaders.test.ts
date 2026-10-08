import { describe, expect, it } from 'vitest';
import {
  PCOL_DY_IBL_FRAGMENT,
  PCOL_DY_IBL_FRAGMENT_DECL,
  PCOL_DY_IBL_UBO_DECL,
  PCOL_DY_IBL_VERTEX,
  PCOL_DY_IBL_VERTEX_DECL,
  registerPcolDyIBLShaders,
} from '../src/engine/shaders/pcolDyIBL.js';

/**
 * 生成物 `shaders/pcolDyIBL.ts` 的测试。
 *
 * 生成器 `tools/gen_pcol_ibl_shaders.mjs` 自己已经断言过行数与字符数
 * （跑一次就会抛错），这里再钉一层是因为**测试是 CI 的入口**：
 * 有人绕过生成器手改这个文件时，`pnpm test` 必须能拦住。
 *
 * ## 行数口径（与生成器文件头一致）
 *
 * `docs/12` §1.7 的表格里「字符数」是**末尾不带换行**的字节数，
 * 那个口径下 `split('\n').length` 恰好等于它声明的行数；
 * 而生成物末尾**带**一个换行（= `Effect.ShadersStore` 里字符串的形态），
 * 所以实测每段比声明值多 1，合计 443 而不是 438。
 * **内容本身与文档逐字节一致**（字符数逐项相等，见下面的断言）。
 */

/** 生成物里的 5 个 GLSL 常量，按 `docs/12` §1.7 的行数/字符数排列 */
const BLOCKS = [
  {
    key: 'pcolDyIBLVertexShader',
    src: PCOL_DY_IBL_VERTEX,
    docLines: 100,
    docChars: 2123,
    firstLine: '#include<__decl__pcolDyIBLVertex>',
  },
  {
    key: 'pcolDyIBLPixelShader',
    src: PCOL_DY_IBL_FRAGMENT,
    docLines: 277,
    docChars: 6679,
    firstLine: '#ifdef NORMAL',
  },
  {
    key: 'pcolDyIBLFragmentDeclaration',
    src: PCOL_DY_IBL_FRAGMENT_DECL,
    docLines: 22,
    docChars: 415,
    firstLine: 'uniform vec4 vDiffuseColor;',
  },
  {
    key: 'pcolDyIBLUboDeclaration',
    src: PCOL_DY_IBL_UBO_DECL,
    docLines: 19,
    docChars: 358,
    firstLine: 'layout(std140,column_major) uniform;',
  },
  {
    key: 'pcolDyIBLVertexDeclaration',
    src: PCOL_DY_IBL_VERTEX_DECL,
    docLines: 20,
    docChars: 413,
    // ⚠️ 文档里这一段 ```glsl 之后多一个排版空行，生成器已裁掉；
    //    源码的首行就是 `uniform mat4 viewProjection;`
    firstLine: 'uniform mat4 viewProjection;',
  },
] as const;

describe('pcolDyIBL 生成物 · 与 docs/12 §1.7 一致', () => {
  it('每段的字符数与文档声明的完全相等（= 内容逐字节一致）', () => {
    for (const b of BLOCKS) {
      expect(b.src.length, `${b.key} 字符数`).toBe(b.docChars);
    }
  });

  it('每段的实测行数 = 文档声明 + 1（末尾那个换行），合计 443', () => {
    let total = 0;
    for (const b of BLOCKS) {
      const lines = b.src.split('\n').length;
      expect(lines, `${b.key} 行数`).toBe(b.docLines + 1);
      total += lines;
    }
    expect(total).toBe(443);
    // 文档声明的合计是 438（同一批内容的「无尾换行」口径）
    expect(BLOCKS.reduce((s, b) => s + b.docLines, 0)).toBe(438);
  });

  it('每段首行与文档一致（防提取错位）', () => {
    for (const b of BLOCKS) {
      expect(b.src.split('\n')[0], `${b.key} 首行`).toBe(b.firstLine);
    }
  });

  it('都是「以换行结尾」的字符串（Effect.ShadersStore 的形态）', () => {
    for (const b of BLOCKS) {
      expect(b.src.endsWith('\n'), `${b.key} 应以换行结尾`).toBe(true);
    }
  });
});

describe('pcolDyIBL 生成物 · 关键内容', () => {
  it('顶点着色器：USELODFALLOFF 的距离衰减与声明都在', () => {
    expect(PCOL_DY_IBL_VERTEX).toContain('#include<__decl__pcolDyIBLVertex>');
    expect(PCOL_DY_IBL_VERTEX).toContain('vLodFallOffFactor=clamp( (dis-vLodFallOff.x)/vLodFallOff.y,0.0,1.0);');
    expect(PCOL_DY_IBL_VERTEX).toContain('#include<instancesDeclaration>');
    expect(PCOL_DY_IBL_VERTEX).toContain('#include<clipPlaneVertexDeclaration>');
    expect(PCOL_DY_IBL_VERTEX).toContain('#include<pointCloudVertex>');
  });

  it('片元着色器：9 分量 loose uniform 由它自己声明（不在 UBO 里）', () => {
    expect(PCOL_DY_IBL_FRAGMENT).toContain('uniform float vDynamicRatios[9];');
    // 门控在 DYAO 或 IRRADIANCE 任一打开时都要声明
    expect(PCOL_DY_IBL_FRAGMENT).toContain('#if defined(IRRADIANCE) || defined(DYAO)');
  });

  it('片元着色器：8 个 iradSampler + radSampler + environmentBrdfSampler', () => {
    for (let i = 0; i < 8; i++) {
      expect(PCOL_DY_IBL_FRAGMENT).toContain(`uniform samplerCube iradSampler${i};`);
    }
    expect(PCOL_DY_IBL_FRAGMENT).toContain('uniform samplerCube radSampler;');
    expect(PCOL_DY_IBL_FRAGMENT).toContain('uniform sampler2D environmentBrdfSampler;');
    expect(PCOL_DY_IBL_FRAGMENT).toContain('uniform samplerCube aoSampler;');
  });

  it('片元着色器：上层 4 个采样器由 `vDynamicRatios[2] >= 0.` 门控', () => {
    expect(PCOL_DY_IBL_FRAGMENT).toContain('if( vDynamicRatios[2]>=0.) {');
    expect(PCOL_DY_IBL_FRAGMENT).toContain('iradSampler2,normalW,lmLOD).rgb*vDynamicRatios[2]');
  });

  it('片元着色器：三种色调映射与本地 fresnelSchlickRoughness', () => {
    expect(PCOL_DY_IBL_FRAGMENT).toContain('vec3 toneMappingACES( vec3 color) {');
    expect(PCOL_DY_IBL_FRAGMENT).toContain('vec3 fresnelSchlickRoughness(float cosTheta,vec3 F0,float roughness)');
    expect(PCOL_DY_IBL_FRAGMENT).toContain('#if TONEMAPPINGMODE == 3');
    expect(PCOL_DY_IBL_FRAGMENT).toContain('const float tonemappingCalibration=1.590579;');
    expect(PCOL_DY_IBL_FRAGMENT).toContain('#elif TONEMAPPINGMODE == 1');
  });

  it('片元着色器：DYAO 走 `vAoInfos.y * vDynamicRatios[8]`', () => {
    expect(PCOL_DY_IBL_FRAGMENT).toContain(
      'ao=mix(1.0,ao,vAoInfos.y*vDynamicRatios[8] );',
    );
    expect(PCOL_DY_IBL_FRAGMENT).toContain('environmentRadianceOcclusion(ao,NdotVUnclamped)');
  });

  it('片元声明：`vAABB` 是 **mat3**（非 UBO 路径）', () => {
    expect(PCOL_DY_IBL_FRAGMENT_DECL).toContain('uniform mat3 vAABB;');
    expect(PCOL_DY_IBL_FRAGMENT_DECL).toContain('uniform vec4 vLightProbeInfos;');
    expect(PCOL_DY_IBL_FRAGMENT_DECL).toContain('uniform vec4 vLodFallOff;');
    // 非 UBO 路径下 vDynamicRatios 由片元着色器自己声明，这里**不该**重复声明
    expect(PCOL_DY_IBL_FRAGMENT_DECL).not.toContain('vDynamicRatios');
  });

  it('UBO 声明：`vAABB` 是 **mat4**，且成员顺序与 buildUniformLayout 一致', () => {
    expect(PCOL_DY_IBL_UBO_DECL).toContain('mat4 vAABB;');
    expect(PCOL_DY_IBL_UBO_DECL).toContain('uniform Material {');
    expect(PCOL_DY_IBL_UBO_DECL).toContain('uniform Scene {');

    // 顺序断言：材质里 `addUniform` 的顺序必须与这段声明完全一致
    const order = [
      'vec4 vDiffuseColor;',
      'vec2 vDiffuseInfos;',
      'mat4 diffuseMatrix;',
      'vec2 vAoInfos;',
      'mat4 aoMatrix;',
      'vec2 vReflectivityRoughnessInfos;',
      'mat4 reflectivityRoughnessMatrix;',
      'vec4 vLodFallOff;',
      'vec4 vLightProbeInfos;',
      'vec4 vReflectivity;',
      'mat4 vAABB;',
      'float pointSize;',
    ];
    let cursor = -1;
    for (const member of order) {
      const at = PCOL_DY_IBL_UBO_DECL.indexOf(member);
      expect(at, `${member} 应出现在 UBO 声明里`).toBeGreaterThan(cursor);
      cursor = at;
    }
    // vDynamicRatios **不在** UBO 里
    expect(PCOL_DY_IBL_UBO_DECL).not.toContain('vDynamicRatios');
  });

  it('顶点声明：非 UBO 路径需要的三个矩阵与 infos 都在', () => {
    expect(PCOL_DY_IBL_VERTEX_DECL).toContain('uniform mat4 viewProjection;');
    expect(PCOL_DY_IBL_VERTEX_DECL).toContain('uniform mat4 diffuseMatrix;');
    expect(PCOL_DY_IBL_VERTEX_DECL).toContain('uniform mat4 aoMatrix;');
    expect(PCOL_DY_IBL_VERTEX_DECL).toContain('uniform mat4 reflectivityRoughnessMatrix;');
    expect(PCOL_DY_IBL_VERTEX_DECL).toContain('uniform vec4 vLodFallOff;');
    expect(PCOL_DY_IBL_VERTEX_DECL).toContain('uniform float pointSize;');
  });

  it('没有任何未替换的 TS 模板占位符', () => {
    for (const b of BLOCKS) {
      expect(b.src).not.toContain('${');
      expect(b.src).not.toContain('`');
    }
  });
});

describe('registerPcolDyIBLShaders', () => {
  /** 收集注册结果的假 babylon 命名空间 */
  function fakeBabylon(): {
    Effect: {
      ShadersStore: Record<string, string>;
      IncludesShadersStore: Record<string, string>;
    };
  } {
    return {
      Effect: { ShadersStore: {}, IncludesShadersStore: {} },
    };
  }

  it('5 个键全部注册，且键名与原版一字不差（两份 declaration 缺一不可）', () => {
    const babylon = fakeBabylon();
    registerPcolDyIBLShaders(babylon);

    expect(Object.keys(babylon.Effect.ShadersStore).sort()).toEqual([
      'pcolDyIBLPixelShader',
      'pcolDyIBLVertexShader',
    ]);
    expect(Object.keys(babylon.Effect.IncludesShadersStore).sort()).toEqual([
      'pcolDyIBLFragmentDeclaration',
      'pcolDyIBLUboDeclaration',
      'pcolDyIBLVertexDeclaration',
    ]);

    expect(babylon.Effect.ShadersStore.pcolDyIBLVertexShader).toBe(PCOL_DY_IBL_VERTEX);
    expect(babylon.Effect.ShadersStore.pcolDyIBLPixelShader).toBe(PCOL_DY_IBL_FRAGMENT);
    expect(babylon.Effect.IncludesShadersStore.pcolDyIBLVertexDeclaration).toBe(
      PCOL_DY_IBL_VERTEX_DECL,
    );
    expect(babylon.Effect.IncludesShadersStore.pcolDyIBLFragmentDeclaration).toBe(
      PCOL_DY_IBL_FRAGMENT_DECL,
    );
    expect(babylon.Effect.IncludesShadersStore.pcolDyIBLUboDeclaration).toBe(
      PCOL_DY_IBL_UBO_DECL,
    );
  });

  it('重复注册是幂等的（模块被重复 import 也安全）', () => {
    const babylon = fakeBabylon();
    registerPcolDyIBLShaders(babylon);
    registerPcolDyIBLShaders(babylon);
    expect(Object.keys(babylon.Effect.ShadersStore)).toHaveLength(2);
    expect(Object.keys(babylon.Effect.IncludesShadersStore)).toHaveLength(3);
  });
});
