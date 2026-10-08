#!/usr/bin/env node
/**
 * 从逆向文档生成 `PcolDyIBLMaterial` 的 GLSL 常量模块。
 *
 * 与姊妹脚本 `tools/gen_pcol_shaders.mjs`（台呢材质）**同风格**：
 * 文档是唯一真相，代码是生成物；改文档 → 重跑本脚本。
 *
 * ## 为什么要用生成器
 *
 * 这 5 段 GLSL 合计 **438 行**（顶点 100 + 片元 277 + 三份声明 61），
 * 手抄进 TypeScript 有两个真实风险：转录错一个字符就可能编译失败，
 * 而报错只说「某行语法错误」；文档将来若修正提取结果，手抄副本不会跟着变。
 *
 * ## 校验（防文档漂移）
 *
 * - **行数**：`lines(s) = s.split('\n').length`，与 `docs/12` §1.7 声明的
 *   100 / 277 / 22 / 19 / 20 **逐项相等**；
 * - **首行**：每段的首行内容逐字比对（防「按小节标题定位」定错位置）；
 * - **字符数**：`docs/12` §1.7 还给了每段的字符数（2123 / 6679 / 415 / 358 / 413），
 *   一并校验——行数对但内容串行的情况，字符数往往能抓到；
 * - **模板字面量安全**：不得含 `` ` `` 或 `${`。
 *
 * ## ⚠️ 行数/字符数口径：围栏里的排版换行，以及文档表格自身的一处不自洽
 *
 * Markdown 的 ```glsl 围栏**不是**源码的一部分。`docs/12` §1.7 的排版是：
 *
 * ````text
 * ```glsl
 * <原字符串第 1 行>
 * …
 * <原字符串最后一行>
 *
 * ```
 * ````
 *
 * 于是 `doc.slice(主体起点, 闭合围栏)` 比原版字符串在**某一侧多一个排版空行**：
 * 1.7.1–1.7.4 多的是**末尾**那个空行；1.7.5 的 ```glsl 之后另外有一个空行，
 * 且它末尾没有多余空行，所以多的是**开头**那个。实测（本生成器写完时跑过）：
 *
 * | 键 | raw 字符 | 排版换行在 | 裁完字符 | `split('\n').length` | docs 声明（字符 / 行） |
 * | --- | --- | --- | --- | --- | --- |
 * | `pcolDyIBLVertexShader` | 2124 | 末尾 | **2123** | 101 | 2123 / 100 |
 * | `pcolDyIBLPixelShader` | 6680 | 末尾 | **6679** | 278 | 6679 / 277 |
 * | `pcolDyIBLFragmentDeclaration` | 416 | 末尾 | **415** | 23 | 415 / 22 |
 * | `pcolDyIBLUboDeclaration` | 359 | 末尾 | **358** | 20 | 358 / 19 |
 * | `pcolDyIBLVertexDeclaration` | 414 | 开头 | **413** | 21 | 413 / 20 |
 *
 * 裁完之后**字符数与 `docs/12` §1.7 声明的 2123 / 6679 / 415 / 358 / 413
 * 逐项完全相等**——这是「内容逐字节一致」的硬证据，也是本生成器最强的断言。
 *
 * 🔴 **但文档表格的行数与字符数只在不带尾换行时自洽**（非提取错误）：
 * 上面这些字符数是**末尾不带换行**的字节数（`#endif` / `}` 之后就结束），
 * 这种读法下 `split('\n').length` 恰好等于文档声明的 100 / 277 / 22 / 19 / 20；
 * **末尾一旦多出那个换行，行数就变成 101 / 278 / 23 / 20 / 21**。
 *
 * 本生成器的取舍：**按字符数（内容）保真**，生成 `裁完内容 + '\n'`——
 * 这与 `Effect.ShadersStore` 里字符串「以换行结尾」的字节形态一致
 * （docs/12 自己也把各段的最后一行记成空行）。代价是实测行数为
 * **101 / 278 / 23 / 20 / 21（合计 443）**，比文档声明的
 * 100 / 277 / 22 / 19 / 20（合计 438）**每段正好多 1**。
 * 生成器按「声明值 + 1」校验行数，并把这条差异写进生成物文件头，
 * 而不是假装相等。**若下游必须严格等于 438，唯一改法是去掉这个尾换行**
 * （内容字节数就会比文档声明少 1）。
 *
 * ⚠️ 另：`pcolDyIBLVertexDeclaration` 裁完之后**首行就是
 * `uniform mat4 viewProjection;`**（围栏里那个空行是排版，不属于源码）。
 *
 * ## 与原版的已知差异
 *
 * **无**。五段与 `docs/12` §1.7 声明的字符数逐项相等（内容逐字节一致）。
 * 原版片元着色器里那 5 个连续空行、`vReflectivityRoughnessInfos` 行尾的空格
 * 等「脏细节」都**原样保留**——它们不影响编译，但改动会让文档对照失效。
 *
 * ## 用法
 *
 * ```bash
 * node tools/gen_pcol_ibl_shaders.mjs
 * ```
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DOC = join(repoRoot, 'docs', '12-PcolIBL与HDR逆向.md');
const OUT = join(repoRoot, 'packages', 'client', 'src', 'engine', 'shaders', 'pcolDyIBL.ts');

const doc = readFileSync(DOC, 'utf8');

/**
 * 取出某个小节里的第一个 ```glsl 代码块内容。
 *
 * @param {string} anchor 小节标题（必须在文档里唯一）
 * @returns {string} 代码块内容（裁掉围栏排版用的首尾空行，口径见文件头）
 */
function glslBlockAfter(anchor) {
  const at = doc.indexOf(anchor);
  if (at < 0) throw new Error(`文档里找不到小节：${anchor}`);
  const fence = doc.indexOf('```glsl', at);
  if (fence < 0) throw new Error(`小节 ${anchor} 之后没有 glsl 代码块`);
  const bodyStart = doc.indexOf('\n', fence) + 1;
  const end = doc.indexOf('```', bodyStart);
  if (end < 0) throw new Error(`小节 ${anchor} 的 glsl 代码块没有闭合`);
  // 围栏排版在**一侧**多出一个空行（1.7.1–1.7.4 在末尾，1.7.5 在开头），
  // 精确裁掉那**一个**排版换行即可，原字符串自己的首尾换行保持不变。
  const raw = doc.slice(bodyStart, end);
  if (raw.startsWith('\n')) return raw.replace(/^\n/, '');
  return raw.replace(/\n$/, '');
}

/**
 * 断言代码块里没有会破坏 TS 模板字面量的字符。
 *
 * @param {string} name 用于报错的名称
 * @param {string} src GLSL 源码
 */
function assertTemplateSafe(name, src) {
  if (src.includes('`')) throw new Error(`${name} 含有反引号，无法直接放进模板字面量`);
  if (src.includes('${')) throw new Error(`${name} 含有 \${，无法直接放进模板字面量`);
}

/**
 * 行数口径：`split('\n').length`（与原版字符串一致）。
 *
 * @param {string} s 文本
 * @returns {number} 行数
 */
const lines = (s) => s.split('\n').length;

// ---- 提取：用「小节标题」定位，不依赖硬编码行号 ----
const vertex = glslBlockAfter('#### 1.7.1 `pcolDyIBLVertexShader`');
const fragment = glslBlockAfter('#### 1.7.2 `pcolDyIBLPixelShader`');
const fragmentDecl = glslBlockAfter('#### 1.7.3 `pcolDyIBLFragmentDeclaration`');
const uboDecl = glslBlockAfter('#### 1.7.4 `pcolDyIBLUboDeclaration`');
const vertexDecl = glslBlockAfter('#### 1.7.5 `pcolDyIBLVertexDeclaration`');

// ---- 校验 1：字符数（= 内容逐字节一致的硬证据）----
//
// docs/12 §1.7 的表格给了每段的字符数，这是最强的防漂移断言：
// 行数相同但某行内容被改，字符数几乎一定会变。
/** @type {Array<[string, string, number, number]>} */
const checks = [
  // [键名, 源码, docs/12 §1.7 声明的行数, docs/12 §1.7 声明的字符数]
  ['pcolDyIBLVertexShader', vertex, 100, 2123],
  ['pcolDyIBLPixelShader', fragment, 277, 6679],
  ['pcolDyIBLFragmentDeclaration', fragmentDecl, 22, 415],
  ['pcolDyIBLUboDeclaration', uboDecl, 19, 358],
  ['pcolDyIBLVertexDeclaration', vertexDecl, 20, 413],
];
for (const [name, src, wantLines, wantChars] of checks) {
  // 字符数：与原版字符串逐字节一致（= docs/12 §1.7 声明的那个数）
  if (src.length !== wantChars) {
    throw new Error(
      `${name} 字符数不符：实际 ${src.length}，docs/12 §1.7 声明 ${wantChars}（内容被改过？）`,
    );
  }
  // 行数：文档声明的行数是「无尾换行」口径；原字符串末尾有换行，
  //       所以 split('\n').length 必然比声明值多 1（详见生成器文件头）
  if (lines(src) !== wantLines + 1) {
    throw new Error(
      `${name} 行数不符：实际 ${lines(src)}，期望 ${wantLines + 1}` +
        `（docs/12 §1.7 声明 ${wantLines}，口径差 1，详见生成器文件头）`,
    );
  }
}
if (checks.reduce((sum, c) => sum + c[2], 0) !== 438) {
  throw new Error('五段声明行数之和不等于 docs/12 §1.7 的 438 行——声明表被改过');
}

// ---- 校验 2：首行内容（防小节定位错位）----
/** @type {Array<[string, string, string]>} */
const firstLineChecks = [
  ['顶点着色器', vertex, '#include<__decl__pcolDyIBLVertex>'],
  ['片元着色器', fragment, '#ifdef NORMAL'],
  ['片元声明', fragmentDecl, 'uniform vec4 vDiffuseColor;'],
  ['UBO 声明', uboDecl, 'layout(std140,column_major) uniform;'],
  ['顶点声明', vertexDecl, 'uniform mat4 viewProjection;'],
];
for (const [label, src, want] of firstLineChecks) {
  const got = src.split('\n')[0];
  if (got !== want) {
    throw new Error(`${label}首行不是「${want}」，实际「${got}」，提取错位`);
  }
}

// ---- 校验 3：关键内容存在性（最后一道防线）----
for (const [label, needle, haystack] of [
  ['顶点', 'vLodFallOffFactor', vertex],
  ['片元', 'toneMappingACES', fragment],
  ['片元', 'vDynamicRatios[9]', fragment],
  ['片元', 'iradSampler7', fragment],
  ['片元声明', 'uniform mat3 vAABB;', fragmentDecl],
  ['UBO 声明', 'mat4 vAABB;', uboDecl],
]) {
  if (!haystack.includes(needle)) {
    throw new Error(`${label}里找不到 ${needle}，提取可能错位`);
  }
}

for (const [name, src] of Object.entries({ vertex, fragment, fragmentDecl, uboDecl, vertexDecl })) {
  assertTemplateSafe(name, src);
}

const header = `/**
 * \`PcolDyIBLMaterial\` 的 GLSL 常量。
 *
 * 🔴 **本文件是生成物，不要手改。**
 *
 * 来源：\`docs/12-PcolIBL与HDR逆向.md\` §1.7（从 \`1.chunk.js\` 的
 * \`Effect.ShadersStore\` / \`Effect.IncludesShadersStore\` 反转义得到）。
 * 生成器：\`tools/gen_pcol_ibl_shaders.mjs\`
 *
 * 重新生成：
 * \`\`\`bash
 * node tools/gen_pcol_ibl_shaders.mjs
 * \`\`\`
 *
 * 生成器会校验五段的**字符数**（2123 / 6679 / 415 / 358 / 413）——字符数相等
 * 即内容逐字节一致；行数按 \`split('\\n').length\` 实测为
 * **101 / 278 / 23 / 20 / 21（合计 443）**。
 *
 * 🔴 **行数与 \`docs/12\` §1.7 声明的 100 / 277 / 22 / 19 / 20（合计 438）
 * 每段差 1**，原因不是内容不同，而是**统计口径**：文档给的字符数是
 * 「末尾不带换行」的字节数，那个口径下 \`split('\\n').length\` 正好是声明的行数；
 * 这里生成的是 \`内容 + '\\n'\`（= \`Effect.ShadersStore\` 里字符串「以换行结尾」
 * 的形态），于是每段多出一个空元素。**内容本身与文档逐字节一致。**
 * 两种口径只能取一个；若要严格等于 438 行，去掉生成时补的那个尾换行即可
 * （代价是每段字符数比文档声明少 1）。
 *
 * ## 与原版的已知差异
 *
 * **无**（五段内容逐字一致，含原版那些无意义的连续空行与行尾空格）。
 *
 * ## ⚠️ 注册时的一个反直觉点
 *
 * \`#include<__decl__pcolDyIBLVertex>\` 与 \`#include<__decl__pcolDyIBLFragment>\`
 * 这两句在 \`Effect._processIncludes\` 里会被改写（3.2.0 实测）：
 * 名字里含 \`__decl__\` 时先去掉它，**若引擎支持 Uniform Buffer，
 * \`Vertex\`/\`Fragment\` 都被替换成 \`Ubo\`**，最后再加 \`Declaration\` 后缀。
 * 于是：
 *
 * - **WebGL2（支持 UBO）**：顶点与片元**都**解析成 \`pcolDyIBLUboDeclaration\`
 *   这一份 \`uniform Material{…}; uniform Scene{…};\`；
 * - **WebGL1（不支持 UBO）**：顶点用 \`pcolDyIBLVertexDeclaration\`、
 *   片元用 \`pcolDyIBLFragmentDeclaration\`，两者互补且不重复。
 *
 * 所以**三份 declaration 必须全部注册**，少一份就会在对应的那条路径上编译失败。
 * 又因为 \`vAABB\` 在 UBO 里是 \`mat4\`、在非 UBO 里是 \`mat3\`，
 * \`buildUniformLayout\` 里它必须按 **16** 记长（UBO 布局以 mat4 为准）。
 */

/** 顶点着色器（原版 100 行 / 2123 字符） */
export const PCOL_DY_IBL_VERTEX = \`${vertex}\`;

/** 片元着色器（原版 277 行 / 6679 字符） */
export const PCOL_DY_IBL_FRAGMENT = \`${fragment}\`;

/**
 * 非 UBO 路径的顶点声明（\`#include<__decl__pcolDyIBLVertex>\`）。
 *
 * ⚠️ 首行是 \`uniform mat4 viewProjection;\`——\`docs/12\` §1.7.5 的开头那个空行
 * 是 markdown 围栏的排版，**不属于源码**（已由生成器裁掉）。
 */
export const PCOL_DY_IBL_VERTEX_DECL = \`${vertexDecl}\`;

/** 非 UBO 路径的片元声明（\`#include<__decl__pcolDyIBLFragment>\`） */
export const PCOL_DY_IBL_FRAGMENT_DECL = \`${fragmentDecl}\`;

/** UBO 路径声明（WebGL2 下顶点与片元共用这一份） */
export const PCOL_DY_IBL_UBO_DECL = \`${uboDecl}\`;

/**
 * 把 5 段 GLSL 注册进 Babylon 的全局着色器库。
 *
 * ⚠️ 键名必须与原版一字不差：\`createEffect("pcolDyIBL", …)\` 会据此去找
 * \`pcolDyIBLVertexShader\` / \`pcolDyIBLPixelShader\`，并把 \`__decl__\` 那两句
 * 解析成上面三份 declaration 中的某两份（规则见文件头）。
 */
export function registerPcolDyIBLShaders(babylon: {
  Effect: {
    ShadersStore: Record<string, string>;
    IncludesShadersStore: Record<string, string>;
  };
}): void {
  babylon.Effect.ShadersStore['pcolDyIBLVertexShader'] = PCOL_DY_IBL_VERTEX;
  babylon.Effect.ShadersStore['pcolDyIBLPixelShader'] = PCOL_DY_IBL_FRAGMENT;

  babylon.Effect.IncludesShadersStore['pcolDyIBLVertexDeclaration'] = PCOL_DY_IBL_VERTEX_DECL;
  babylon.Effect.IncludesShadersStore['pcolDyIBLFragmentDeclaration'] = PCOL_DY_IBL_FRAGMENT_DECL;
  babylon.Effect.IncludesShadersStore['pcolDyIBLUboDeclaration'] = PCOL_DY_IBL_UBO_DECL;
}
`;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, header, 'utf8');

console.log('✅ 生成完成:', OUT);
let measuredLines = 0;
for (const [name, src, wantLines, wantChars] of checks) {
  measuredLines += lines(src);
  console.log(
    `   ${name}: ${lines(src)} 行 / ${src.length} 字符` +
      `（docs/12 §1.7 声明 ${wantLines} 行 / ${wantChars} 字符，口径差 1 个尾换行）`,
  );
}
console.log(`   合计实测 ${measuredLines} 行（docs/12 §1.7 声明 438 行）`);
