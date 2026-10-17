# 原版 PCOL 反混淆产物（reference/deobf）

由 **webcrack 2.16.0**（工具装在**工作区根**的 `..\..\..\reference\_deobf\`，不在本仓库内）对仓库里抓到的原版 bundle 做「webpack 解包 + unminify」生成。

## 工具与命令

    ..\..\..\reference\_deobf\node_modules\.bin\webcrack.cmd <输入.js> -o <输出目录>

webcrack 自报的变换（原版**没有**高级混淆）：`String Array: no`、
`self-defending / debug-protection: 0 changes`、`unminify: 数千~数万 changes`。
⇒ 也就是说原版只是 webpack 打包 + minify，**成员名一直是可读的**（`_tipMaxEscape`、`_kissDir`…），
反混淆的收益主要在**恢复模块边界**（单文件 9515 行 → 87 个模块）。

## 目录结构

    reference/deobf/
      README.md                     ← 本文件
      manifest.json                 ← 源文件哈希 / 产物统计 / 生成时间
      pcol-reverse/                 ← 源：web-game/reverse/（本仓库自己抓的）
        0.chunk/                    ← 运行时依赖块（3 个 js，含 Babylon）
        1.chunk/                    ← ⭐ 游戏主逻辑（87 个 js）★ 主要参考
        page/                       ← 页面脚本（8 个 js）
      pcol-site/                    ← 源：agent-rea-space/work/site/（另一份更全的抓取）
        0.chunk/                    ← 另一个版本的依赖块（3 个 js，体积不同）
        page/                       ← 页面脚本（8 个 js）
        1.pretty/                   ← 由「已美化」的 1.pretty.js 再解包（87 个 js，与 pcol-reverse/1.chunk 同源）
        index.pretty/               ← 由 index.pretty.js 解包（8 个 js）

## 去重说明

`agent-rea-space/work/site/1.chunk.js` 与 `web-game/reverse/bundles/1.chunk.js`
**SHA-256 完全相同**（`B37E6A4D5D2E9AD9…`）⇒ 只处理一份，落在 `pcol-reverse/1.chunk/`。
`pcol-site/1.pretty/` 是同一份内容的另一种输入（先被美化过一次），保留作交叉对照。

## 怎么用

- **找功能**：先看 `docs/15-原版模块地图.md` 的分类表，直接跳到对应模块。
- **读算法**：模块内局部变量仍是 `t/e/i/s`，但**成员名与调用结构完整**；
  配合 `reference/agent-rea-space/work/site/1.pretty.js`（带行号，我们的文档都按它引用）对照阅读。
- ⚠️ **不要把这里的产物当"真源码"**：它仍是编译产物，只是边界被恢复了。
