#!/usr/bin/env node
/**
 * 从逆向文档生成 `PcolCarpetMaterial` 的 GLSL 常量模块。
 *
 * ## 为什么用生成器而不是手抄
 *
 * 台呢材质的两段着色器加起来 7 KB 左右（顶点 104 行 + 片元 213 行）。
 * 手抄进 TypeScript 有两个真实风险：
 * 1. **转录错误**——一个字符错就可能让着色器编译失败，而报错信息只会说
 *    「某行有语法错误」，排查成本远高于写这个脚本；
 * 2. **文档漂移**——`docs/11` 是逆向结论的载体，将来若修正了提取结果，
 *    手抄的副本不会跟着变。
 *
 * 所以：**文档是唯一真相，代码是生成物**。改文档 → 重跑本脚本。
 *
 * ## 校验
 *
 * 脚本会断言行数与首行内容（与 `docs/11` 声明的 104 / 213 行一致），
 * 文档结构一变就立刻失败，而不是悄悄生成一份错的着色器。
 *
 * ## 用法
 *
 * ```bash
 * node tools/gen_pcol_shaders.mjs
 * ```
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DOC = join(repoRoot, 'docs', '11-PcolCarpetMaterial逆向.md');
const OUT = join(repoRoot, 'packages', 'client', 'src', 'engine', 'shaders', 'pcolCarpet.ts');

const doc = readFileSync(DOC, 'utf8');

/**
 * 取出某个小节里的第一个 ```glsl 代码块内容。
 * @param {string} anchor 小节标题（必须在文档里唯一）
 * @returns {string} 代码块内容（保留原有换行，不含围栏）
 */
function glslBlockAfter(anchor) {
  const at = doc.indexOf(anchor);
  if (at < 0) throw new Error(`文档里找不到小节：${anchor}`);
  const fence = doc.indexOf('```glsl', at);
  if (fence < 0) throw new Error(`小节 ${anchor} 之后没有 glsl 代码块`);
  const bodyStart = doc.indexOf('\n', fence) + 1;
  const end = doc.indexOf('```', bodyStart);
  if (end < 0) throw new Error(`小节 ${anchor} 的 glsl 代码块没有闭合`);
  return doc.slice(bodyStart, end);
}

/**
 * 断言代码块里没有会破坏 TS 模板字面量的字符。
 * @param {string} name 用于报错的名称
 * @param {string} src GLSL 源码
 */
function assertTemplateSafe(name, src) {
  if (src.includes('`')) throw new Error(`${name} 含有反引号，无法直接放进模板字面量`);
  if (src.includes('${')) throw new Error(`${name} 含有 \${，无法直接放进模板字面量`);
}

const vertex = glslBlockAfter('### 5.1');
const fragment = glslBlockAfter('### 5.2');
const fragmentDecl = glslBlockAfter('### 5.3');
const vertexDecl = glslBlockAfter('### 5.4');
const uboDecl = glslBlockAfter('### 4.3');

// ---- 校验：与 docs/11 声明的行数、首行内容一致 ----
//
// ⚠️ 行数口径：用 `split('\n').length`（原版字符串以 `\n` 结尾，
//    所以这会比「可见行数」多 1）。docs/11 声明的 104 / 213 就是这个口径。
/**
 * 行数口径。
 * @param {string} s 文本
 * @returns {number} `split('\n')` 的长度（末尾换行会多算 1 行，与 docs/11 口径一致）
 */
const lines = (s) => s.split('\n').length;
/** @type {Array<[string, number, number]>} */
const checks = [
  ['顶点着色器行数', lines(vertex), 104],
  ['片元着色器行数', lines(fragment), 213],
];
for (const [label, actual, expected] of checks) {
  if (actual !== expected) {
    throw new Error(`${label} 不符：实际 ${actual}，docs/11 声明 ${expected}（文档可能被改过，请核对）`);
  }
}
if (!vertex.startsWith('#include<__decl__pcolCarpetVertex>')) {
  throw new Error('顶点着色器首行不是 #include<__decl__pcolCarpetVertex>，提取可能错位');
}
if (!fragment.includes('toneMappingACES')) {
  throw new Error('片元着色器里找不到 toneMappingACES，提取可能错位');
}
if (!uboDecl.includes('layout(std140,column_major) uniform;')) {
  throw new Error('UBO 声明首行不符，提取可能错位');
}

for (const [name, src] of Object.entries({ vertex, fragment, fragmentDecl, vertexDecl, uboDecl })) {
  assertTemplateSafe(name, src);
}

const header = `/**
 * \`PcolCarpetMaterial\` 的 GLSL 常量。
 *
 * 🔴 **本文件是生成物，不要手改。**
 *
 * 来源：\`docs/11-PcolCarpetMaterial逆向.md\`（逐字节从 \`1.chunk.js\` 反转义得到，
 * 与原版字符串 **EXACT MATCH**）。生成器：\`tools/gen_pcol_shaders.mjs\`
 *
 * 重新生成：
 * \`\`\`bash
 * node tools/gen_pcol_shaders.mjs
 * \`\`\`
 *
 * ## 与原版的两处差异（都已在文档 §5.5 记录）
 *
 * 1. 片元着色器「网格无法线」分支里原版**缺一个右括号**。该分支在正常台呢网格上
 *    不会被编译到（网格带 \`NORMAL\`），这里**修正**为语法正确，避免将来真走到时炸掉。
 * 2. \`SPECULARTERM\` 在本材质中从未被赋值（原版死代码），这里保留原样以维持
 *    与原版完全一致的行为——即所有高光项都不生效。
 */

/** 顶点着色器（原版 104 行） */
export const PCOL_CARPET_VERTEX = \`${vertex}\`;

/** 片元着色器（原版 213 行） */
export const PCOL_CARPET_FRAGMENT = \`${fragment}\`;

/** 顶点声明（\`#include<__decl__pcolCarpetVertex>\`） */
export const PCOL_CARPET_VERTEX_DECL = \`${vertexDecl}\`;

/** 片元声明（\`#include<__decl__pcolCarpetFragment>\`） */
export const PCOL_CARPET_FRAGMENT_DECL = \`${fragmentDecl}\`;

/** UBO 版本声明（支持 uniform buffer 时使用） */
export const PCOL_CARPET_UBO_DECL = \`${uboDecl}\`;

/**
 * 把着色器与声明注册进 Babylon 的全局着色器库。
 *
 * ⚠️ 键名必须与原版一致——\`createEffect("pcolCarpet", …)\` 会据此去找
 * \`pcolCarpetVertexShader\` / \`pcolCarpetPixelShader\`，
 * 并把 \`#include<__decl__pcolCarpetVertex>\` 解析成
 * \`pcolCarpetVertexDeclaration\`（或 UBO 可用时的 \`pcolCarpetUboDeclaration\`）。
 * 所以**普通声明与 UBO 声明都要注册**。
 */
export function registerPcolCarpetShaders(babylon: {
  Effect: {
    ShadersStore: Record<string, string>;
    IncludesShadersStore: Record<string, string>;
  };
}): void {
  babylon.Effect.ShadersStore['pcolCarpetVertexShader'] = PCOL_CARPET_VERTEX;
  babylon.Effect.ShadersStore['pcolCarpetPixelShader'] = PCOL_CARPET_FRAGMENT;

  babylon.Effect.IncludesShadersStore['pcolCarpetVertexDeclaration'] = PCOL_CARPET_VERTEX_DECL;
  babylon.Effect.IncludesShadersStore['pcolCarpetFragmentDeclaration'] = PCOL_CARPET_FRAGMENT_DECL;
  babylon.Effect.IncludesShadersStore['pcolCarpetUboDeclaration'] = PCOL_CARPET_UBO_DECL;
}
`;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, header, 'utf8');

console.log('✅ 生成完成:', OUT);
console.log(`   顶点 ${lines(vertex)} 行 / 片元 ${lines(fragment)} 行 / UBO 声明 ${lines(uboDecl)} 行`);
