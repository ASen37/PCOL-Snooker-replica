# 11 · PcolCarpetMaterial 逆向规格

> 本文所有结论均直接来自反向工程产物，未使用任何外部资料。
> 凡标注 **（推断）** 的条目为基于源码上下文的分析，不是源码中的字面事实。
> 凡标注 **（未找到）** 的条目表示在指定范围内搜索后确实不存在。

## 0. 来源与提取方法

| 项 | 值 |
| --- | --- |
| 源文件 | `reverse/bundles/1.chunk.js`（332,587 字符，**整个文件仅 1 行**，无法按行 grep） |
| 文件形态 | webpack 第 1 号 chunk：`(window.webpackJsonp=...).push([[1],[...,function(t,e,i){...}]])`，**单个匿名模块** |
| 模块依赖 | `var s=i(11)` → Babylon.js 命名空间（模块 11）。文档中 JS 压缩变量 `s` = Babylon 命名空间、`t` = 该模块内导出的自定义命名空间对象、`i` = 材质类、`e` = 材质 defines 类 |
| Babylon 版本 | **3.2.0**（证据：`0.chunk.js` @146321 `Object.defineProperty(n,"Version",{get:function(){return"3.2.0"}...`） |
| 关键偏移 | 类定义体系 `285130 – 296116`；顶点着色器字符串 `296171 – 298617`；片元着色器字符串 `298618 – 303930`；Fragment/Ubo/Vertex 三个 include 声明 `303931 – 305789` |
| 提取方式 | PowerShell `Get-Content -Raw` + `Substring(offset, len)` 按字符偏移切片；GLSL 由 Python 逐字节反转义 JS 字符串字面量得到（保留 `\n` → 换行） |
| GLSL 行数 | 顶点着色器 **104 行**（2,296 字符）；片元着色器 **213 行**（5,046 字符） |

### 0.1 注册到 Babylon 的四个字符串键

模块尾部用「赋值即注册」的方式把着色器与 include 注入 Babylon 的全局着色器库：

```js
s.Effect.ShadersStore.pcolCarpetVertexShader        // 顶点主着色器
s.Effect.ShadersStore.pcolCarpetPixelShader         // 片元主着色器
s.Effect.IncludesShadersStore.pcolCarpetFragmentDeclaration  // __decl__pcolCarpetFragment
s.Effect.IncludesShadersStore.pcolCarpetUboDeclaration       // UBO 版本声明
s.Effect.IncludesShadersStore.pcolCarpetVertexDeclaration    // __decl__pcolCarpetVertex
```

着色器 effect 名称为 `"pcolCarpet"`（`createEffect("pcolCarpet", ...)`）。Babylon 会据此拼接
`pcolCarpetVertexShader` / `pcolCarpetPixelShader`，并自动把 `#include<__decl__pcolCarpetVertex>` /
`#include<__decl__pcolCarpetFragment>` 解析为 Vertex/Fragment 声明（非 UBO 时用 `...VertexDeclaration` /
`...FragmentDeclaration`，UBO 时用 `...UboDeclaration`）。

### 0.2 自定义 defines 类

```js
// @285450 起
var e = function (t) {                 // e = PcolCarpetMaterialDefines
  function e() {
    var e = t.call(this) || this;      // 继承 t.MaterialDefines
    return e.MAINUV1 = !1,
      e.MAINUV2 = !1,
      e.CHAOTIC = !1, e.CHAOTICDIRECTUV = 0,
      e.DIFFUSEBASE = !1, e.DIFFUSEBASEDIRECTUV = 0,
      e.DIFFUSEOVERLAY = !1, e.DIFFUSEOVERLAYDIRECTUV = 0,
      e.LIGHTMAP = !1, e.LIGHTMAPDIRECTUV = 0,
      e.TONEMAPPINGMODE = 0,
      e.CLIPPLANE = !1, e.ALPHATEST = !1, e.DEPTHPREPASS = !1,
      e.POINTSIZE = !1, e.NORMAL = !1, e.UV1 = !1, e.UV2 = !1,
      e.VERTEXCOLOR = !1, e.VERTEXALPHA = !1, e.INSTANCES = !1,
      e.PBR = !0, e.USEPHYSICALLIGHTFALLOFF = !0,
      e.rebuild(), e;
  }
  // reset()：调用父类 reset 后强制 PBR=!0、USEPHYSICALLIGHTFALLOFF=!0
  ...
}(t.MaterialDefines)
```

---

## 1. 类结构

### 1.1 继承与命名空间

| 项 | 事实 |
| --- | --- |
| 基类 | `t.PushMaterial`（即 `BABYLON.PushMaterial`），见类尾 `s}(t.PushMaterial)` @296116 |
| `getClassName()` | 返回字面量 `"PcolCarpetMaterial"`（@286672） |
| 导出方式 | 先 `t.PcolCarpetMaterial=i`，再 `}(s||(s={}))`，其中 `t` 与 `s` 是同一对象（`t.PcolCarpetMaterial` 这个写法的字面全局名**未找到**，`t`/`s` 均为该模块的私有命名空间变量） |
| 内部符号 | 类 `s`、父类引用 `i`（形参遮蔽）、defines 类 `e`、命名空间 `t` |

### 1.2 构造函数（真实源码，仅 1 处，无其它 constructor）

```js
// @286406
function s(e, s) {                          // (name, scene)
  var n = i.call(this, e, s) || this;       // 调用 PushMaterial(name, scene)
  return n.diffuseColor = new t.Color3(1, 1, 1),
    n.reflectivityColor = new t.Color3(.04, .04, .04),
    n._disableLighting = !1,
    n._maxSimultaneousLights = 4,
    n._toneMappingMode = 2,
    n;
}
```

**构造参数 2 个：`name: string`、`scene: Scene`**，与 `PushMaterial` 完全一致，直接透传。
构造函数中**没有**创建任何 Texture、没有 `_uniformBuffer` 相关语句（`_uniformBuffer` 由 `PushMaterial` 提供，
在 `buildUniformLayout()` 中被填充）。

### 1.3 全部属性与 getter/setter

下表中「装饰器」一列来自类尾的属性装饰器（@295417 起）：

| 存储字段 | 初值 | 装饰器 | 公开访问名 | getter/setter |
| --- | --- | --- | --- | --- |
| `diffuseColor` | `new Color3(1,1,1)` | `@serializeAsColor3("diffuse")` | `diffuseColor` | 直接公开字段，无手写 getter/setter |
| `reflectivityColor` | `new Color3(.04,.04,.04)` | `@serializeAsColor3("reflectivity")` | `reflectivityColor` | 直接公开字段 |
| `_chaoticTexture` | 未初始化（`undefined`） | `@serializeAsTexture("chaoticTexture")` | `chaoticTexture` | `@expandToProperty("_markAllSubMeshesAsTexturesDirty")` 自动生成 |
| `_diffuseBaseTexture` | 未初始化 | `@serializeAsTexture("diffuseBaseTexture")` | `diffuseBaseTexture` | `@expandToProperty("_markAllSubMeshesAsTexturesDirty")` |
| `_diffuseOverlayTexture` | 未初始化 | `@serializeAsTexture("diffuseOverlayTexture")` | `diffuseOverlayTexture` | `@expandToProperty("_markAllSubMeshesAsTexturesDirty")` |
| `_lightmapTexture` | 未初始化 | `@serializeAsTexture("lightmapTexture")` | `lightmapTexture` | `@expandToProperty("_markAllSubMeshesAsTexturesDirty")` |
| `_disableLighting` | `!1` | `@serialize("disableLighting")` | `disableLighting` | `@expandToProperty("_markAllSubMeshesAsLightsDirty")` |
| `_maxSimultaneousLights` | `4` | `@serialize("maxSimultaneousLights")` | `maxSimultaneousLights` | `@expandToProperty("_markAllSubMeshesAsLightsDirty")` |
| `_toneMappingMode` | `2` | `@serialize("toneMappingMode")` | `toneMappingMode` | `@expandToProperty("_markAllSubMeshesAsTexturesDirty")` |
| `_uniformBuffer` | 由 `PushMaterial` 创建 | — | — | 基类成员，本类在 `buildUniformLayout()` / `bindForSubMesh()` 中使用 |
| `_activeEffect`、`_wasPreviouslyReady`、`_mustRebind` 等 | 由基类维护 | — | — | 基类成员，本类直接读写 |

`@expandToProperty("_markAllSubMeshesAsTexturesDirty")` 的语义（Babylon 3.2 装饰器）**（推断，可由装饰器名直接读出）**：
setter 先置脏标记再写字段，getter 直接读字段；因此**改 `toneMappingMode` / 任一纹理 会触发纹理类 defines 重算**，
改 `disableLighting` / `maxSimultaneousLights` 会触发灯光类 defines 重算。
注意 `toneMappingMode` 走的是 **textures dirty** 通道（因此 `TONEMAPPINGMODE` 实际在 `_areTexturesDirty` 分支里被写入）。

**未找到**：`_disableLighting` / `_maxSimultaneousLights` / `_toneMappingMode` 以外的其它 `_` 私有字段；
不存在 `_useRoughnessFromMetallicTextureAlpha`、`_stencil`、`_eventDispatcher`、`_onEffectCreatedObservable` 等 PBR 家族成员
（已在该模块 285130–296116 范围内逐一检索 `constructor`、`Texture(`、`stencil`、`_eventDispatcher`、
`_onEffectCreatedObservable`、`_uniformBuffer` 等关键字确认）。

### 1.4 全部方法一览（按源码出现顺序）

| 方法 | 偏移 | 作用摘要 |
| --- | --- | --- |
| `constructor(name, scene)` | 286406 | 设默认颜色与开关 |
| `getClassName()` | 286622 | `"PcolCarpetMaterial"` |
| `needAlphaBlending()` | 286672 | `return this.alpha < 1` |
| `needAlphaTesting()` | 286730 | `return !1`（永远 false） |
| `getAlphaTestTexture()` | 286770 | `return null` |
| `isReadyForSubMesh(mesh, subMesh, useInstances)` | 286830 | 见 §8.1 |
| `buildUniformLayout()` | 289672 | 见 §8.2 |
| `bindForSubMesh(world, mesh, subMesh)` | 289968 | 见 §8.3 |
| `getAnimatables()` | 292917 | 收集四个纹理中带动画的 |
| `getActiveTextures()` | 293186 | 父类结果 + 四个纹理 |
| `hasTexture(texture)` | 293411 | 父类 || 四个纹理之一 |
| `dispose(forceDisposeEffect, forceDisposeTextures)` | 293621 | 见 §8.4 |
| `clone(name)` | 293885 | 见 §8.5 |
| `serialize()` | 294068 | `SerializationHelper.Serialize(this)` |
| `Parse(source, scene, rootUrl)`（静态） | 294140 | `SerializationHelper.Parse(() => new s(e.name,i), e,i,n)` |

---

## 2. 材质定义对象（defines）

### 2.1 本类自定义的 define 名（defines 类显式声明 14 个）

| define | 初值 | 打开条件（均在 `isReadyForSubMesh` 内） | 关闭条件 |
| --- | --- | --- | --- |
| `CHAOTIC` | `!1` | `scene.texturesEnabled && this._chaoticTexture` 时由 `MaterialHelper.PrepareDefinesForMergedUV(this._chaoticTexture, a, "CHAOTIC")` 置为 `!0` | 纹理为空，或 `scene.texturesEnabled` 为假 → `a.CHAOTIC = !1` |
| `CHAOTICDIRECTUV` | `0` | 同一 `PrepareDefinesForMergedUV` 调用中设置，取值 0/1/2（见 §2.3） | — |
| `DIFFUSEBASE` | `!1` | 同 CHAOTIC 模式，纹理 `_diffuseBaseTexture` | 纹理为空 / 纹理未启用 → `!1` |
| `DIFFUSEBASEDIRECTUV` | `0` | 同上 | — |
| `DIFFUSEOVERLAY` | `!1` | 同 CHAOTIC 模式，纹理 `_diffuseOverlayTexture` | 纹理为空 / 纹理未启用 → `!1` |
| `DIFFUSEOVERLAYDIRECTUV` | `0` | 同上 | — |
| `LIGHTMAP` | `!1` | 同 CHAOTIC 模式，纹理 `_lightmapTexture` | 纹理为空 / 纹理未启用 → `!1` |
| `LIGHTMAPDIRECTUV` | `0` | 同上 | — |
| `TONEMAPPINGMODE` | `0`（初值） | **每一个 `_areTexturesDirty` 周期都无条件写入**：`a.TONEMAPPINGMODE = this._toneMappingMode`（默认实例值为 **2**） | 无法关闭，只能改值 |
| `MAINUV1` | `!1` | 进入纹理分支先被强制置 `!1`，之后由 `PrepareDefinesForMergedUV` 在需要时置 `!0` **（推断：`MAINUV1/2` 的赋值在 Babylon 3.2 的 `PrepareDefinesForMergedUV` 内部）** | 每帧重置为 `!1` |
| `MAINUV2` | `!1` | 同上 | 同上 |
| `POINTSIZE` | `!1` | `a._areMiscDirty` 且 (`this.pointsCloud \|\| scene.forcePointsCloud`) → `!0` | 同上条件为假时保持/置 `!1`（该行是赋值 `a.POINTSIZE = 布尔表达式`） |
| `NORMAL` | `!1` | `PrepareDefinesForAttributes(mesh, a, !0, !1, !1)` **（推断：第 3 参 `useVertexColor=true`；`NORMAL` 由 `mesh.isVerticesDataPresent(PositionKind/NormalKind)` 决定）** | 网格无法线数据 |
| `UV1` / `UV2` | `!1` | 同上，由网格 UV 数据决定 | 网格无对应 UV |
| `VERTEXCOLOR` | `!1` | 同上，由网格颜色数据决定 | 网格无颜色数据 |
| `INSTANCES` | `!1` | `MaterialHelper.PrepareAttributesForInstances(h, a)` 与 `PrepareDefinesForFrameBoundValues` | — |
| `PBR` | `!0` | 恒定（PBR 版 PBR 路径总开） | 从不关闭 |
| `USEPHYSICALLIGHTFALLOFF` | `!0` | 恒定 | 从不关闭 |
| `CLIPPLANE` | `!1` | `MaterialHelper.PrepareDefinesForFrameBoundValues(scene, engine, a, !!useInstances)` 依据场景裁剪面设置 | — |
| `DEPTHPREPASS` | `!1` | 仅声明，本类代码中**从不显式赋值**（片元着色器也未使用） | — |
| `ALPHATEST` | `!1` | 仅声明；`PrepareDefinesForAttributes` 的第 4 参为 `!1`（`useAlphaTest` 关闭），故不会被打开 **（推断：第 4 参即 useAlphaTest）** | 恒为 `!1` |
| `VERTEXALPHA` | `!1` | 仅声明；本类代码中无赋值语句，片元着色器中 `#ifdef VERTEXALPHA` 分支在 3.2 下**不会被编译** **（推断）** | — |

### 2.2 非本类声明、但着色器中使用的 define

| define | 出现位置 | 是否由本材质提供 |
| --- | --- | --- |
| `LIGHT0..LIGHTn`、`SHADOW0..n`、`POINTLIGHT0`、`DIRLIGHT0`、`SPOTLIGHT0`、`HEMILIGHT0`、`SHADOWPCF`、`SHADOWESM`、`SHADOWCUBE` | `#include<__decl__lightFragment>`、`#include<lightFragment>`、`#include<shadowsFragmentFunctions>` | 否，由 `MaterialHelper.PrepareDefinesForLights(scene, mesh, a, !0, this._maxSimultaneousLights, this._disableLighting)` 与 `HandleFallbacksForShadows` 生成 |
| `SPECULARTERM` | 片元着色器 5 处 `#ifdef`（@302659、303068、303297、303534） | **未找到**设置点：全 chunk 仅 4 处出现，全部在着色器源码内；材料 defines 未声明、`isReadyForSubMesh` 未赋值 → **该分支始终不编译**（反射项在本材质中不生效） |
| `VERTEXALPHA` / `ALPHATEST` | 片元 `#ifdef VERTEXCOLOR/ALPHATEST` | 见上表，恒关 |

### 2.3 `*DIRECTUV` 的取值语义（来自顶点着色器与片元着色器的 `#if`）

Babylon 3.2 的 `MaterialHelper.PrepareDefinesForMergedUV(texture, defines, defineName)` **（推断，被下方着色器用法反证）**：
当 `texture.coordinatesIndex === 0`（即使用第 1 套 UV）时置 `NAME=!0`、`NAMEDIRECTUV=1`（直接复用 `vMainUV1`，不再乘纹理矩阵）；
当 `coordinatesIndex === 1` 时置 `NAMEDIRECTUV=2`（复用 `vMainUV2`）；其它情况置 `NAMEDIRECTUV=0`，需要独立 varying 并用纹理矩阵变换。

着色器侧对应三态：

```glsl
// 顶点着色器，四个通道结构完全对称（以 chaotic 为例）
#if defined(CHAOTIC) && CHAOTICDIRECTUV == 0
varying vec2 vChaoticUV;
#endif
...
#if defined(CHAOTIC) && CHAOTICDIRECTUV == 0
if (vChaoticInfos.x == 0.){
  vChaoticUV=vec2(chaoticMatrix*vec4(uv,1.0,0.0));
}else{
  vChaoticUV=vec2(chaoticMatrix*vec4(uv2,1.0,0.0));
}
#endif
```

```glsl
// 片元着色器
#ifdef CHAOTIC
#if CHAOTICDIRECTUV == 1
#define vChaoticUV vMainUV1
#elif CHAOTICDIRECTUV == 2
#define vChaoticUV vMainUV2
#else
varying vec2 vChaoticUV;
#endif
uniform sampler2D chaoticSampler;
#endif
```

`vChaoticInfos.x` 就是 `texture.coordinatesIndex`（在 `bindForSubMesh` 里由 `updateFloat2("vChaoticInfos", coordinatesIndex, level)` 写入）：
**`x == 0` 时用第 1 套 UV `uv`，否则一律用第 2 套 UV `uv2`**（注意源码是 `== 0.` 的二分判断，坐标索引 2/3 也走 `uv2` 分支）。

---

## 3. 顶点属性（attributes）

`isReadyForSubMesh` 中按如下顺序构建 attributes 数组 `h`（顺序即 attribute location 顺序）：

```js
var h = [t.VertexBuffer.PositionKind];        // "position"，永远存在
a.NORMAL      && h.push(t.VertexBuffer.NormalKind);  // "normal"
a.UV1         && h.push(t.VertexBuffer.UVKind);      // "uv"
a.UV2         && h.push(t.VertexBuffer.UV2Kind);     // "uv2"
a.VERTEXCOLOR && h.push(t.VertexBuffer.ColorKind);   // "color"
t.MaterialHelper.PrepareAttributesForInstances(h, a); // 追加 world0..world3 等实例属性
```

| 属性 | 启用条件 |
| --- | --- |
| `position` | 无条件 |
| `normal` | define `NORMAL`（网格存在法线） |
| `uv` | define `UV1`（网格存在第 1 套 UV） |
| `uv2` | define `UV2`（网格存在第 2 套 UV） |
| `color` | define `VERTEXCOLOR`（网格存在顶点色） |
| 实例属性（`world0..world3`、`world4..world7` 等） | define `INSTANCES`，由 `PrepareAttributesForInstances` 追加 |

顶点着色器中的声明与之一一对应（`position` 永远声明；`normal`/`uv`/`uv2`/`color` 各由对应 `#ifdef` 保护），
并在 `#include<instancesDeclaration>` 中声明实例属性。

---

## 4. uniform 与 sampler 清单

### 4.1 传给 `createEffect` 的 uniformsNames / samplers / uniformBuffersNames（原文）

```js
var c = ["world","view","viewProjection","vEyePosition","vLightsType","vDiffuseColor","vReflectivityColor",
         "vFogInfos","vFogColor","pointSize","vChaoticInfos","vDiffuseBaseInfos","vDiffuseOverlayInfos",
         "vLightmapInfos","vClipPlane","chaoticMatrix","diffuseBaseMatrix","diffuseOverlayMatrix","lightmapMatrix"];
var d = ["chaoticSampler","diffuseBaseSampler","diffuseOverlaySampler","lightmapSampler"];
var u = ["Material","Scene"];                  // uniformBuffersNames
t.MaterialHelper.PrepareUniformsAndSamplersList({ uniformsNames: c, uniformBuffersNames: u, samplers: d,
                                                  defines: a, maxSimultaneousLights: this._maxSimultaneousLights });
var _ = a.toString();
s.setEffect(r.getEngine().createEffect("pcolCarpet", {
  attributes: h, uniformsNames: c, uniformBuffersNames: u, samplers: d, defines: _,
  fallbacks: l, onCompiled: this.onCompiled, onError: this.onError,
  indexParameters: { maxSimultaneousLights: this._maxSimultaneousLights }
}, o), a);   // o = engine
```

> 注意：`PrepareUniformsAndSamplersList` 会把 `LIGHT0/vLightData0/vLightDiffuse0/...`、`SHADOW*` 等光照相关
> uniform/sampler 追加进列表（依赖当前 defines），因此实际生效的 uniform 集合大于上面这 19 个字面量。

### 4.2 每个 uniform 的绑定位置与绑定表达式

| uniform / sampler | 绑定函数 | 绑定表达式（逐字） |
| --- | --- | --- |
| `world` | 基类 `bindOnlyWorldMatrix(world)`（`bindForSubMesh` 中调用） | `this.bindOnlyWorldMatrix(e)`，`e` 即子网格 world 矩阵 |
| `view` | `bindViewProjection(a)`（基类，`a` = effect） | `this.bindViewProjection(a)` |
| `viewProjection` | 同上 | 同上（同一基类方法内绑定 view / projection / viewProjection） |
| `vEyePosition` | `bindForSubMesh` | `a.setFloat4("vEyePosition", l.x, l.y, l.z, h ? -1 : 1)`，其中 `l = scene._forcedViewPosition ? scene._forcedViewPosition : (scene._mirroredCameraPosition ? scene._mirroredCameraPosition : scene.activeCamera.globalPosition)`，`h = scene.useRightHandedSystem === (scene._mirroredCameraPosition != null)` |
| `vLightsType`、`vLightData*`、`vLightDiffuse*`、`vLightSpecular*`、`vLightDirection*`、`vLightGround*`、`vLightFalloff*`、`vLightPosition*`、`vAmbientColor`、`vLightShadow*` 等 | `MaterialHelper.BindLights` | `t.MaterialHelper.BindLights(n, i, a, r, this._maxSimultaneousLights)`（`n`=scene，`i`=mesh，`a`=effect，`r`=defines） |
| `vDiffuseColor` | `bindForSubMesh` → uniformBuffer | `this._uniformBuffer.updateColor4("vDiffuseColor", this.diffuseColor, this.alpha * i.visibility)` |
| `vReflectivityColor` | `bindForSubMesh` → uniformBuffer | `this._uniformBuffer.updateColor3("vReflectivityColor", this.reflectivityColor)` |
| `pointSize` | `bindForSubMesh` → uniformBuffer | `this.pointsCloud && this._uniformBuffer.updateFloat("pointSize", this.pointSize)` |
| `vChaoticInfos`（vec2 = coordinatesIndex, level） | `bindForSubMesh` → uniformBuffer | `this._uniformBuffer.updateFloat2("vChaoticInfos", this._chaoticTexture.coordinatesIndex, this._chaoticTexture.level)` |
| `vDiffuseBaseInfos` | 同上 | `this._uniformBuffer.updateFloat2("vDiffuseBaseInfos", this._diffuseBaseTexture.coordinatesIndex, this._diffuseBaseTexture.level)` |
| `vDiffuseOverlayInfos` | 同上 | `this._uniformBuffer.updateFloat2("vDiffuseOverlayInfos", this._diffuseOverlayTexture.coordinatesIndex, this._diffuseOverlayTexture.level)` |
| `vLightmapInfos` | 同上 | `this._uniformBuffer.updateFloat2("vLightmapInfos", this._lightmapTexture.coordinatesIndex, this._lightmapTexture.level)` |
| `chaoticMatrix`（mat4） | `MaterialHelper.BindTextureMatrix(this._chaoticTexture, this._uniformBuffer, "chaotic")` | 即绑定 `chaoticMatrix`（内部同时处理纹理 `uOffset/uScale/uAngular/uRotationCenter` 与 `getTextureMatrix()`） |
| `diffuseBaseMatrix` | `t.MaterialHelper.BindTextureMatrix(this._diffuseBaseTexture, this._uniformBuffer, "diffuseBase")` | 同上 |
| `diffuseOverlayMatrix` | `t.MaterialHelper.BindTextureMatrix(this._diffuseOverlayTexture, this._uniformBuffer, "diffuseOverlay")` | 同上 |
| `lightmapMatrix` | `t.MaterialHelper.BindTextureMatrix(this._lightmapTexture, this._uniformBuffer, "lightmap")` | 同上 |
| `vFogInfos`、`vFogColor` | 基类 `bindViewProjection` / `bindFogParameters` 路径 **（推断：这两个名字在列表里但本类 `bindForSubMesh` 未显式绑定）** | 由 `PushMaterial`/`Material` 基类与 `MaterialHelper.PrepareDefinesForFrameBoundValues` 体系处理 |
| `vClipPlane` | `bindForSubMesh` | `t.MaterialHelper.BindClipPlane(a, n)`（`n`=scene，`a`=effect） |
| `chaoticSampler` | `bindForSubMesh` | `this._chaoticTexture && a.setTexture("chaoticSampler", this._chaoticTexture)` |
| `diffuseBaseSampler` | `bindForSubMesh` | `this._diffuseBaseTexture && a.setTexture("diffuseBaseSampler", this._diffuseBaseTexture)` |
| `diffuseOverlaySampler` | `bindForSubMesh` | `this._diffuseOverlayTexture && a.setTexture("diffuseOverlaySampler", this._diffuseOverlayTexture)` |
| `lightmapSampler` | `bindForSubMesh` | `this._lightmapTexture && a.setTexture("lightmapSampler", this._lightmapTexture)` |

### 4.3 uniform 缓冲区块布局（`buildUniformLayout()`，原文逐字）

```js
this._uniformBuffer.addUniform("vChaoticInfos", 2);
this._uniformBuffer.addUniform("vDiffuseBaseInfos", 2);
this._uniformBuffer.addUniform("vDiffuseOverlayInfos", 2);
this._uniformBuffer.addUniform("vLightmapInfos", 2);
this._uniformBuffer.addUniform("chaoticMatrix", 16);
this._uniformBuffer.addUniform("diffuseBaseMatrix", 16);
this._uniformBuffer.addUniform("diffuseOverlayMatrix", 16);
this._uniformBuffer.addUniform("lightmapMatrix", 16);
this._uniformBuffer.addUniform("vDiffuseColor", 4);
this._uniformBuffer.addUniform("vReflectivityColor", 3);
this._uniformBuffer.addUniform("pointSize", 1);
this._uniformBuffer.create();
```

对应的 UBO include（`pcolCarpetUboDeclaration`，原文逐字）：

```glsl
layout(std140,column_major) uniform;
uniform Material
{
vec2 vChaoticInfos;
vec2 vDiffuseBaseInfos;
vec2 vDiffuseOverlayInfos;
vec2 vLightmapInfos;
mat4 chaoticMatrix;
mat4 diffuseBaseMatrix;
mat4 diffuseOverlayMatrix;
mat4 lightmapMatrix;
vec4 vDiffuseColor;
vec3 vReflectivityColor;
float pointSize; 
};
uniform Scene {
mat4 viewProjection;
mat4 view;
};
```

---

## 5. GLSL 源码（逐字完整）

> 以下代码块由 `reverse/bundles/1.chunk.js` 中对应 JS 字符串常量**逐字节反转义**得到（`\n` → 真实换行），
> 未做任何改写、缩进美化或补全；空行、空格、缺失括号均与源码一致。
>
> - 顶点着色器：偏移 `296171` 起，**104 行**（行号按还原后文本计数）
> - 片元着色器：偏移 `298618` 起，**213 行**
> - 三个 include：偏移 `303931`、`304293`、`304725`

### 5.1 `Effect.ShadersStore["pcolCarpetVertexShader"]`（104 行）

```glsl
#include<__decl__pcolCarpetVertex>

attribute vec3 position;
#ifdef NORMAL
attribute vec3 normal;
#endif
#ifdef UV1
attribute vec2 uv;
#endif
#ifdef UV2
attribute vec2 uv2;
#endif
#ifdef VERTEXCOLOR
attribute vec4 color;
#endif

#include<instancesDeclaration>
#ifdef MAINUV1
varying vec2 vMainUV1;
#endif
#ifdef MAINUV2
varying vec2 vMainUV2;
#endif
#if defined(CHAOTIC) && CHAOTICDIRECTUV == 0
varying vec2 vChaoticUV;
#endif
#if defined(DIFFUSEBASE) && DIFFUSEBASEDIRECTUV == 0
varying vec2 vDiffuseBaseUV;
#endif
#if defined(DIFFUSEOVERLAY) && DIFFUSEOVERLAYDIRECTUV == 0
varying vec2 vDiffuseOverlayUV;
#endif
#if defined(LIGHTMAP) && LIGHTMAPDIRECTUV == 0
varying vec2 vLightmapUV;
#endif

varying vec3 vPositionW;
#ifdef NORMAL
varying vec3 vNormalW;
#endif
#ifdef VERTEXCOLOR
varying vec4 vColor;
#endif
#include<clipPlaneVertexDeclaration>
#include<__decl__lightFragment>[0..maxSimultaneousLights]
void main(void) {
#include<instancesVertex>
gl_Position=viewProjection*finalWorld*vec4(position,1.0);
vec4 worldPos=finalWorld*vec4(position,1.0);
vPositionW=vec3(worldPos);
#ifdef NORMAL
vNormalW=normalize(vec3(finalWorld*vec4(normal,0.0)));
#endif

#ifndef UV1
vec2 uv=vec2(0.,0.);
#endif
#ifndef UV2
vec2 uv2=vec2(0.,0.);
#endif
#ifdef MAINUV1
vMainUV1=uv;
#endif
#ifdef MAINUV2
vMainUV2=uv2;
#endif
#if defined(CHAOTIC) && CHAOTICDIRECTUV == 0
if (vChaoticInfos.x == 0.){
vChaoticUV=vec2(chaoticMatrix*vec4(uv,1.0,0.0));
}else{
vChaoticUV=vec2(chaoticMatrix*vec4(uv2,1.0,0.0));
}
#endif
#if defined(DIFFUSEBASE) && DIFFUSEBASEDIRECTUV == 0
if (vDiffuseBaseInfos.x == 0.){
vDiffuseBaseUV=vec2(diffuseBaseMatrix*vec4(uv,1.0,0.0));
}else{
vDiffuseBaseUV=vec2(diffuseBaseMatrix*vec4(uv2,1.0,0.0));
}
#endif
#if defined(DIFFUSEOVERLAY) && DIFFUSEOVERLAYDIRECTUV == 0
if (vDiffuseOverlayInfos.x == 0.){
vDiffuseOverlayUV=vec2(diffuseOverlayMatrix*vec4(uv,1.0,0.0));
}else{
vDiffuseOverlayUV=vec2(diffuseOverlayMatrix*vec4(uv2,1.0,0.0));
}
#endif
#if defined(LIGHTMAP) && LIGHTMAPDIRECTUV == 0
if (vLightmapInfos.x == 0.){
vLightmapUV=vec2( lightmapMatrix*vec4(uv,1.0,0.0) );
}else{
vLightmapUV=vec2( lightmapMatrix*vec4(uv2,1.0,0.0) );
}
#endif

#include<clipPlaneVertex>
#include<shadowsVertex>[0..maxSimultaneousLights]

#ifdef VERTEXCOLOR
vColor=color;
#endif
#include<pointCloudVertex>
}
```

### 5.2 `Effect.ShadersStore["pcolCarpetPixelShader"]`（213 行）

```glsl
#if defined(CHAOTIC) || !defined(NORMAL)
#extension GL_OES_standard_derivatives : enable
#endif
#include<__decl__pcolCarpetFragment>

uniform vec4 vEyePosition;

varying vec3 vPositionW;
#ifdef NORMAL
varying vec3 vNormalW;
#endif
#ifdef VERTEXCOLOR
varying vec4 vColor;
#endif
#ifdef MAINUV1
varying vec2 vMainUV1;
#endif
#ifdef MAINUV2
varying vec2 vMainUV2;
#endif

#include<helperFunctions>
#include<pbrFunctions>

#include<__decl__lightFragment>[0..maxSimultaneousLights]
#include<pbrLightFunctions>
#include<shadowsFragmentFunctions>

#ifdef CHAOTIC
#if CHAOTICDIRECTUV == 1
#define vChaoticUV vMainUV1
#elif CHAOTICDIRECTUV == 2
#define vChaoticUV vMainUV2
#else
varying vec2 vChaoticUV;
#endif
uniform sampler2D chaoticSampler;
#endif
#ifdef DIFFUSEBASE
#if DIFFUSEBASEDIRECTUV == 1
#define vDiffuseBaseUV vMainUV1
#elif DIFFUSEBASEDIRECTUV == 2
#define vDiffuseBaseUV vMainUV2
#else
varying vec2 vDiffuseBaseUV;
#endif
uniform sampler2D diffuseBaseSampler;
#endif
#ifdef DIFFUSEOVERLAY
#if DIFFUSEOVERLAYDIRECTUV == 1
#define vDiffuseOverlayUV vMainUV1
#elif DIFFUSEOVERLAYDIRECTUV == 2
#define vDiffuseOverlayUV vMainUV2
#else
varying vec2 vDiffuseOverlayUV;
#endif
uniform sampler2D diffuseOverlaySampler;
#endif
#ifdef LIGHTMAP
#if LIGHTMAPDIRECTUV == 1
#define vLightmapUV vMainUV1
#elif LIGHTMAPDIRECTUV == 2
#define vLightmapUV vMainUV2
#else
varying vec2 vLightmapUV;
#endif
uniform sampler2D lightmapSampler;
#endif
#include<clipPlaneFragmentDeclaration>
const vec3 axisY=vec3(0.0,1.0,0.0);
const vec3 white=vec3(1.0,1.0,1.0);
mat3 cotangent_frame(vec3 normal,vec3 p,vec2 uv){

uv=gl_FrontFacing ? uv : -uv;

vec3 dp1=dFdx(p);
vec3 dp2=dFdy(p);
vec2 duv1=dFdx(uv);
vec2 duv2=dFdy(uv);

vec3 dp2perp=cross(dp2,normal);
vec3 dp1perp=cross(normal,dp1);
vec3 tangent=dp2perp*duv1.x+dp1perp*duv2.x;
vec3 bitangent=dp2perp*duv1.y+dp1perp*duv2.y;

float invmax=inversesqrt(max(dot(tangent,tangent),dot(bitangent,bitangent)));
return mat3(tangent*invmax,bitangent*invmax,normal);
}


vec3 toneMappingACES( vec3 color) {
const float A=2.51;
const float B=0.03;
const float C=2.43;
const float D=0.59;
const float E=0.14;
return (color*(A*color+B))/(color*(C*color+D)+E);
}
void main(void) {
#include<clipPlaneFragment>

vec3 viewDirectionW=normalize(vEyePosition.xyz-vPositionW);


vec3 surfaceAlbedo=vDiffuseColor.rgb;
float alpha=vDiffuseColor.a;
#ifdef DIFFUSEOVERLAY
vec4 overlayTexture=texture2D(diffuseOverlaySampler,vDiffuseOverlayUV);
float overlayMixFactor=overlayTexture.a*vDiffuseOverlayInfos.y;
surfaceAlbedo=mix( surfaceAlbedo,toLinearSpace(overlayTexture.rgb),overlayMixFactor );
#endif


#ifdef VERTEXCOLOR
surfaceAlbedo*=vColor.rgb;
#endif
#ifdef VERTEXALPHA
alpha*=vColor.a;
#endif


#ifdef ALPHATEST
if (alpha<=0.4)discard;
#endif


#ifdef NORMAL
#ifdef CHAOTIC
mat3 transform=cotangent_frame(vNormalW,vPositionW,vChaoticUV );
vec3 normalOffset=texture2D(chaoticSampler,vChaoticUV).rgb*2.0-1.0;

const vec3 normalOffset0=vec3(0.0,0.0,1.0);
normalOffset=mix(normalOffset0,normalOffset,vChaoticInfos.y);
vec3 normalW=normalize( transform*normalOffset )*-vEyePosition.w;
#else
vec3 normalW=normalize(vNormalW)*-vEyePosition.w;
#endif
#else
#ifdef CHAOTIC
vec3 normalW=normalize(cross(dFdx(vPositionW),dFdy(vPositionW));
mat3 transform=cotangent_frame(normalW,vPositionW,vChaoticUV );
vec3 normalOffset=texture2D(chaoticSampler,vChaoticUV).rgb*2.0-1.0;
normalW=normalize( transform*normalOffset )*-vEyePosition.w;
#else
vec3 normalW=normalize(cross(dFdx(vPositionW),dFdy(vPositionW)))*-vEyePosition.w;
#endif
#endif



float NdotVUnclamped=dot( normalW,viewDirectionW );
float NdotV=clamp(NdotVUnclamped,0.,1.)+0.00001;
float reflectance=max(max(vReflectivityColor.r,vReflectivityColor.g),vReflectivityColor.b);
vec3 specularEnvironmentR0=vReflectivityColor;
vec3 specularEnvironmentR90=vec3(1.0);

vec3 diffuseBase=vec3(0.,0.,0.);
#ifdef SPECULARTERM
vec3 specularBase=vec3(0.,0.,0.);
#endif
lightingInfo info;
float shadow=1.;
float roughness=1.0;
float NdotL=-1.;

float geometricRoughnessFactor=0.;

#include<lightFragment>[0..maxSimultaneousLights]
#ifdef DIFFUSEBASE
vec3 diffuseBaseTexture=toLinearSpace(texture2D(diffuseBaseSampler,vDiffuseBaseUV).rgb);
diffuseBase*=mix( white,diffuseBaseTexture,vDiffuseBaseInfos.y);
#ifdef SPECULARTERM

specularBase*=diffuseBaseTexture*2.0;
#endif
#endif


#ifdef LIGHTMAP
vec3 lightmapColor=texture2D(lightmapSampler,vLightmapUV).rgb;


diffuseBase+=lightmapColor.b;
diffuseBase*=lightmapColor.g;
#ifdef SPECULARTERM

reflectance*=(1.0-lightmapColor.r);
specularBase*=lightmapColor.g*(1.0-lightmapColor.r);
#endif
#endif


vec3 finalDiffuse=max(diffuseBase*surfaceAlbedo*(1.0-reflectance),0.0);


vec3 final=finalDiffuse;
#ifdef SPECULARTERM
final+=specularBase;
#endif

#if TONEMAPPINGMODE == 3
final=toneMappingACES( final );
#elif TONEMAPPINGMODE == 2
const float tonemappingCalibration=1.590579;
final=1.0-exp2(-tonemappingCalibration*final);
#elif TONEMAPPINGMODE == 1
final=final/(final+vec3(1.0));
#endif

final=toGammaSpace( final );
gl_FragColor=vec4( final,alpha );
}
```

### 5.3 `IncludesShadersStore["pcolCarpetFragmentDeclaration"]`（= `__decl__pcolCarpetFragment`）

```glsl
uniform vec4 vDiffuseColor;
uniform vec3 vReflectivityColor;

#ifdef CHAOTIC
uniform vec2 vChaoticInfos;
#endif
#ifdef DIFFUSEBASE
uniform vec2 vDiffuseBaseInfos;
#endif
#ifdef DIFFUSEOVERLAY
uniform vec2 vDiffuseOverlayInfos;
#endif
#ifdef LIGHTMAP
uniform vec2 vLightmapInfos;
#endif
```

### 5.4 `IncludesShadersStore["pcolCarpetVertexDeclaration"]`（= `__decl__pcolCarpetVertex`）

```glsl

uniform mat4 viewProjection;
uniform mat4 view;
#ifdef CHAOTIC
uniform mat4 chaoticMatrix;
uniform vec2 vChaoticInfos;
#endif
#ifdef DIFFUSEBASE
uniform mat4 diffuseBaseMatrix;
uniform vec2 vDiffuseBaseInfos;
#endif
#ifdef DIFFUSEOVERLAY
uniform mat4 diffuseOverlayMatrix;
uniform vec2 vDiffuseOverlayInfos;
#endif
#ifdef LIGHTMAP
uniform mat4 lightmapMatrix;
uniform vec2 vLightmapInfos;
#endif
#ifdef POINTSIZE
uniform float pointSize;
#endif
```

（首行即空行，源码字符串以 `\n` 开头，已原样保留。UBO 版本见 §4.3。）

### 5.5 源码中值得注意的两处「原样缺陷」

1. **片元着色器第 244 行缺少一个右括号**（`#else` / 无 NORMAL / CHAOTIC 分支内）：
   `vec3 normalW=normalize(cross(dFdx(vPositionW),dFdy(vPositionW));`
   —— 该分支只在「网格没有法线」时才会被编译；只要网格带 `NORMAL`（正常台呢网格必然带），这一行不会进入编译。
   移植时应原样保留并在注释中说明，或原地修正为 `...dFdy(vPositionW)));`（修正属改写，需自行判断）。
2. 顶点着色器第 46 行 `void main(void) {` 之前**既有 `#include<instancesVertex>` 紧跟其后**（第 47 行），
   与 Babylon 标准 PBR 顶点着色器结构一致；`#include<__decl__lightFragment>` 用的是 `[0..maxSimultaneousLights]` 展开语法。

---

## 6. 四个纹理通道的混合逻辑（片元着色器逐条拆解）

### 6.1 基底：台呢颜色来自 uniform，不是贴图

```glsl
vec3 surfaceAlbedo=vDiffuseColor.rgb;   // ← 来自 uniform（bindForSubMesh 用 diffuseColor+alpha*visibility 写入）
float alpha=vDiffuseColor.a;
```

`diffuseColor` 默认 `Color3(1,1,1)`；因此**台呢的绿色完全由材质实例的 `diffuseColor`（或 `alpha`）决定**，
四个贴图只做调制/叠加，没有任何「基色贴图」。`diffuseBaseSampler` 是**乘性**的，`diffuseOverlaySampler` 是**插值叠加**的。

### 6.2 `diffuseOverlaySampler`（叠加层，最先作用）

```glsl
vec4 overlayTexture=texture2D(diffuseOverlaySampler,vDiffuseOverlayUV);
float overlayMixFactor=overlayTexture.a*vDiffuseOverlayInfos.y;   // Infos.y = texture.level
surfaceAlbedo=mix( surfaceAlbedo,toLinearSpace(overlayTexture.rgb),overlayMixFactor );
```

- 混合因子 = **贴图 alpha 通道 × 纹理 level**，范围被 mix 隐含夹在 [0,1]。
- 叠加色需先 `toLinearSpace` 转线性空间。
- 常用于台呢花纹/暗纹覆盖（alpha 决定覆盖强度）。

### 6.3 `diffuseBaseSampler`（基础漫反射层，作用于光照累加结果之上）

```glsl
vec3 diffuseBaseTexture=toLinearSpace(texture2D(diffuseBaseSampler,vDiffuseBaseUV).rgb);
diffuseBase*=mix( white,diffuseBaseTexture,vDiffuseBaseInfos.y);   // Infos.y = texture.level
```

- `level == 0` → `mix` 取 `white`，等于不调制；`level == 1` → 完全乘上贴图颜色。
- 作用于 `diffuseBase`（各光源漫反射贡献的累加和），且位置在 `#include<lightFragment>` **之后**、`LIGHTMAP` **之前**。

### 6.4 `lightmapSampler`（R/G/B 三分量各司其职）

```glsl
vec3 lightmapColor=texture2D(lightmapSampler,vLightmapUV).rgb;

diffuseBase+=lightmapColor.b;      // B：加法项（可 >1，作为发光/自照强度直接加到漫反射）
diffuseBase*=lightmapColor.g;      // G：乘法项（整体漫反射缩放，起阴影/遮蔽作用）
#ifdef SPECULARTERM
  reflectance*=(1.0-lightmapColor.r);   // R：压制反射率（R 越大越不反光）
  specularBase*=lightmapColor.g*(1.0-lightmapColor.r);
#endif
```

| 分量 | 作用 | 数学形式 |
| --- | --- | --- |
| **R** | 镜面/反射抑制（roughness-like 遮罩） | `reflectance *= (1.0 - R)`（仅 SPECULARTERM 分支；本材质该分支恒不编译，但 `reflectance` 仍参与 `finalDiffuse` 的 `(1.0-reflectance)` 项） |
| **G** | 漫反射整体缩放（典型 AO/阴影贴图） | `diffuseBase *= G` |
| **B** | 漫反射加法项（典型自发光/烘焙光溢出） | `diffuseBase += B` |

顺序固定为**先 `+= B`、再 `*= G`**，即 `diffuseBase = (diffuseBase_lighting + B) * G`；
且 `reflectance` 只在 SPECULARTERM 分支里被 lightmap 影响，主路径的 `reflectance` 始终等于
`max(vReflectivityColor.rgb)`（默认 `0.04`）。

### 6.5 `chaoticSampler`（法线扰动 / 混沌细节）

两种路径，取决于 `NORMAL` define：

**A. 网格带法线（`NORMAL` 定义，正常运行路径）**

```glsl
mat3 transform=cotangent_frame(vNormalW,vPositionW,vChaoticUV );   // 屏幕空间导数重建 TBN
vec3 normalOffset=texture2D(chaoticSampler,vChaoticUV).rgb*2.0-1.0; // [0,1] → [-1,1] 切线空间法线
const vec3 normalOffset0=vec3(0.0,0.0,1.0);
normalOffset=mix(normalOffset0,normalOffset,vChaoticInfos.y);       // Infos.y = texture.level，0 时退化为纯法线
vec3 normalW=normalize( transform*normalOffset )*-vEyePosition.w;   // -w 处理左右手/镜像
```

**B. 网格无法线（`#else` 分支）** 用面法线（屏幕导数叉积）作为 TBN 的 N：

```glsl
vec3 normalW=normalize(cross(dFdx(vPositionW),dFdy(vPositionW));   // ← 源码即缺一个右括号（见 §5.5）
mat3 transform=cotangent_frame(normalW,vPositionW,vChaoticUV );
vec3 normalOffset=texture2D(chaoticSampler,vChaoticUV).rgb*2.0-1.0;
normalW=normalize( transform*normalOffset )*-vEyePosition.w;
```

（若 `CHAOTIC` 也未定义，则退化为纯几何法线 `normalW = normalize(vNormalW或面法线) * -vEyePosition.w`。）

`cotangent_frame` 的细节（逐字见 §5.2 第 176–192 行）：

- `uv = gl_FrontFacing ? uv : -uv;`（背面翻转，保证双层台呢正反面一致）
- `dp1/dp2` 为世界位置在屏幕 x/y 方向的导数，`duv1/duv2` 为 UV 导数
- `tangent = dp2perp*duv1.x + dp1perp*duv2.x`，`bitangent = dp2perp*duv1.y + dp1perp*duv2.y`
- 用 `inversesqrt(max(dot(t,t),dot(b,b)))` 归一化后返回 `mat3(T,B,N)`
- `const vec3 axisY` 定义后**未被使用**（源码冗余）
- 片元着色器第 1-3 行：`#if defined(CHAOTIC) || !defined(NORMAL)` 时开启 `GL_OES_standard_derivatives`
  （即：混沌法线贴图或需要屏幕导数面法线时必须启用导数扩展）

`vChaoticInfos.y` 即纹理 `level`：**level=0 时混沌法线贴图完全不生效**（mix 到 `(0,0,1)`），
level=1 时全额生效；它是强度旋钮而不是亮度旋钮。

---

## 7. 色调映射（TONEMAPPINGMODE 1/2/3）

主着色器中色调映射在**光照合成之后、gamma 校正之前**执行：

```glsl
vec3 finalDiffuse=max(diffuseBase*surfaceAlbedo*(1.0-reflectance),0.0);
vec3 final=finalDiffuse;
#ifdef SPECULARTERM
final+=specularBase;
#endif

#if TONEMAPPINGMODE == 3
final=toneMappingACES( final );
#elif TONEMAPPINGMODE == 2
const float tonemappingCalibration=1.590579;
final=1.0-exp2(-tonemappingCalibration*final);
#elif TONEMAPPINGMODE == 1
final=final/(final+vec3(1.0));
#endif

final=toGammaSpace( final );
gl_FragColor=vec4( final,alpha );
```

| 模式 | 公式 | 说明 |
| --- | --- | --- |
| `0`（默认 defines 初值） | 不做任何映射 | `TONEMAPPINGMODE == 0` 三个分支都不匹配 → 直通 |
| `1` | `final = final / (final + 1)`（逐分量） | Reinhard 风格，把 [0,∞) 压到 [0,1) |
| `2`（**材质构造函数默认值 `_toneMappingMode = 2`**） | `final = 1 - exp2(-1.590579 * final)`（逐分量） | 指数（曝光）映射；系数 **1.590579** 是硬编码常量 |
| `3` | `toneMappingACES(final)`，见下 | ACES 近似曲线 |

```glsl
vec3 toneMappingACES( vec3 color) {
const float A=2.51;
const float B=0.03;
const float C=2.43;
const float D=0.59;
const float E=0.14;
return (color*(A*color+B))/(color*(C*color+D)+E);
}
```

> 注意：模式 1/2/3 都**不是**先 clamp 再映射，模式 2/3 的输入可大于 1；
> 分支用 `#if ... #elif`，因此是编译期选择，切换 `toneMappingMode` 会触发材质 define 变化与 shader 重编译。

---

## 8. 其它方法的完整行为

### 8.1 `isReadyForSubMesh(mesh, subMesh, useInstances)`

按源码顺序（`i`=mesh，`s`=subMesh，`n`=useInstances；`r`=scene，`a`=subMesh._materialDefines，`o`=engine）：

1. **冻结短路**：`if (s.effect && this.isFrozen && this._wasPreviouslyReady) return !0;`
2. **defines 懒创建**：`s._materialDefines || (s._materialDefines = new e)`（`e` 即 PcolCarpetMaterialDefines）
3. **渲染号短路**：`if (!this.checkReadyOnEveryCall && s.effect && a._renderId === r.getRenderId()) return !0;`
4. **灯光 defines**：`a._needNormals = MaterialHelper.PrepareDefinesForLights(r, i, a, !0, this._maxSimultaneousLights, this._disableLighting)`
   （第 4 参 `specular=true`；返回值赋给 `_needNormals`）
5. **纹理分支（`a._areTexturesDirty`）**：
   - 先 `a._needUVs=!1; a.MAINUV1=!1; a.MAINUV2=!1;`
   - 若 `r.texturesEnabled`：对四个纹理依次
     `if(tex){ if(!tex.isReadyOrNotBlocking()) return !1; MaterialHelper.PrepareDefinesForMergedUV(tex, a, "NAME") } else a.NAME=!1;`
   - 否则四个 `NAME` 全部置 `!1`
   - 最后 `a.TONEMAPPINGMODE = this._toneMappingMode;`（**与纹理是否启用无关，只要 `_areTexturesDirty` 就被写入**）
6. **杂项分支**：`a._areMiscDirty && (a.POINTSIZE = this.pointsCloud || r.forcePointsCloud)`
7. `MaterialHelper.PrepareDefinesForAttributes(i, a, !0, !1, !1)`
8. `MaterialHelper.PrepareDefinesForFrameBoundValues(r, o, a, !!n)`
9. **`a.isDirty` 时重建 effect**：
   - `a.markAsProcessed(); r.resetCachedMaterial();`
   - `var l = new t.EffectFallbacks; MaterialHelper.HandleFallbacksForShadows(a, l, this.maxSimultaneousLights);`（注意用的是公开属性 `maxSimultaneousLights`，不是 `_maxSimultaneousLights`）
   - 组装 attributes `h`（见 §3）
   - 组装 uniforms `c`、samplers `d`、uniformBuffers `u`（见 §4.1）并 `PrepareUniformsAndSamplersList(...)`
   - `var _ = a.toString();`
   - `s.setEffect(r.getEngine().createEffect("pcolCarpet", { attributes:h, uniformsNames:c, uniformBuffersNames:u, samplers:d, defines:_, fallbacks:l, onCompiled:this.onCompiled, onError:this.onError, indexParameters:{ maxSimultaneousLights: this._maxSimultaneousLights } }, o), a);`
   - `this.buildUniformLayout();`
10. **收尾**：`return !(!s.effect || !s.effect.isReady()) && (a._renderId = r.getRenderId(), this._wasPreviouslyReady = !0, !0)`

### 8.2 `buildUniformLayout()`

见 §4.3：按固定顺序声明 11 个 UBO 成员并 `create()`；顺序必须与 `pcolCarpetUboDeclaration` 中的字段顺序一致。

### 8.3 `bindForSubMesh(world, mesh, subMesh)`

参数 `e`=world，`i`=mesh，`s`=subMesh；`n`=scene，`r`=`s._materialDefines`，`a`=`s.effect`：

1. 前置：`if (r)` 且 `if (a)`（两者都存在才继续）
2. `this._activeEffect = a;`
3. **`this.bindOnlyWorldMatrix(e);`**（绑定 `world`）
4. `var o = this._mustRebind(n, a, i.visibility);` —— **`if (o) { ...整个绑定块... }`**
5. `this._uniformBuffer.bindToEffect(a, "Material");`
6. `this.bindViewProjection(a);`
7. 若 `!this._uniformBuffer.useUbo || !this.isFrozen || !this._uniformBuffer.isSync`：
   - `n.texturesEnabled && (...)`: 四个纹理各自 `updateFloat2("vXxxInfos", tex.coordinatesIndex, tex.level)` +
     `MaterialHelper.BindTextureMatrix(tex, this._uniformBuffer, "xxx")`
   - `this.pointsCloud && this._uniformBuffer.updateFloat("pointSize", this.pointSize)`
   - `this._uniformBuffer.updateColor4("vDiffuseColor", this.diffuseColor, this.alpha * i.visibility)`
   - `this._uniformBuffer.updateColor3("vReflectivityColor", this.reflectivityColor)`
8. `n.texturesEnabled && (...)`: 四个 `a.setTexture("xxxSampler", tex)`（**在 `o` 块内、UBO 同步块外**）
9. `MaterialHelper.BindClipPlane(a, n);`
10. `var l = n._forcedViewPosition ? n._forcedViewPosition : (n._mirroredCameraPosition ? n._mirroredCameraPosition : n.activeCamera.globalPosition);`
    `var h = n.useRightHandedSystem === (n._mirroredCameraPosition != null);`
    `a.setFloat4("vEyePosition", l.x, l.y, l.z, h ? -1 : 1);`
11. `!o && this.isFrozen || (n.lightsEnabled && !this._disableLighting && MaterialHelper.BindLights(n, i, a, r, this._maxSimultaneousLights));`
    （即：非冻结时，且场景启用灯光、且未禁用光照 → 绑灯）
12. `this._uniformBuffer.update();`
13. `this._afterBind(i, this._activeEffect);`

### 8.4 `getAnimatables()` / `getActiveTextures()` / `hasTexture()`

- `getAnimatables`：依次检查四个纹理的 `animations` 数组长度 > 0 则 push，返回数组。
- `getActiveTextures`：`var t = i.prototype.getActiveTextures.call(this);` 再依次 push 四个非空纹理。
- `hasTexture(t)`：`!!i.prototype.hasTexture.call(this,t) || _chaoticTexture===t || _diffuseBaseTexture===t || _diffuseOverlayTexture===t || _lightmapTexture===t`。

### 8.5 `dispose(forceDisposeEffect, forceDisposeTextures)`

```js
s.prototype.dispose = function (t, e) {
  e && (this._chaoticTexture && this._chaoticTexture.dispose(),
        this._diffuseBaseTexture && this._diffuseBaseTexture.dispose(),
        this._diffuseOverlayTexture && this._diffuseOverlayTexture.dispose(),
        this._lightmapTexture && this._lightmapTexture.dispose()),
  i.prototype.dispose.call(this, t, e);
};
```

即：仅当 `forceDisposeTextures` 为真时释放四个贴图，然后调用基类 `dispose`。

### 8.6 `clone(name)`

```js
s.prototype.clone = function (e) {
  var i = this, n = t.SerializationHelper.Clone(function () { return new s(e, i.getScene()); }, this);
  return n.name = e, n.id = e, n;
};
```

克隆时**名称与 id 都设为传入的 `name`**（非 Babylon 常见做法），纹理通过序列化机制复制。

### 8.7 `serialize()` / 静态 `Parse()`

```js
s.prototype.serialize = function () { return t.SerializationHelper.Serialize(this); };
s.Parse = function (e, i, n) { return t.SerializationHelper.Parse(function () { return new s(e.name, i); }, e, i, n); };
```

---

## 9. 移植到 TypeScript + Babylon 3.2.0 的注意事项

目标形态：`class PcolCarpetMaterial extends PushMaterial`。以下逐条来自逆向出的调用点。

### 9.1 必备 API 与调用顺序

| 事项 | 必须的写法 / 原因 |
| --- | --- |
| **defines 类** | `class PcolCarpetMaterialDefines extends MaterialDefines`，构造末尾**必须**调用 `this.rebuild()`（源码 `e.rebuild()` 在构造函数中无条件调用）；`reset()` 覆写里也要在 `super.reset()` 后恢复 `PBR=true`、`USEPHYSICALLIGHTFALLOFF=true` |
| **`MaterialHelper.PrepareDefinesForLights`** | 第 4 参传 `true`（specular），返回值必须赋给 `defines._needNormals`；默认参数 `_maxSimultaneousLights = 4`、`_disableLighting = false` |
| **`MaterialHelper.PrepareDefinesForMergedUV`** | 四个纹理各调一次，名字必须是 `"CHAOTIC"/"DIFFUSEBASE"/"DIFFUSEOVERLAY"/"LIGHTMAP"`（同时写 `NAME` 与 `NAMEDIRECTUV`）；调用前需自行把 `_needUVs/MAINUV1/MAINUV2` 重置为 `false` |
| **`MaterialHelper.PrepareDefinesForAttributes(mesh, defines, true, false, false)`** | 决定 `NORMAL/UV1/UV2/VERTEXCOLOR`；本材质**不使用 ALPHATEST**（第 4 参 `false`） |
| **`MaterialHelper.PrepareDefinesForFrameBoundValues(scene, engine, defines, !!useInstances)`** | 处理 `CLIPPLANE/INSTANCES` 等帧相关 define |
| **`EffectFallbacks`** | `const fallbacks = new EffectFallbacks(); MaterialHelper.HandleFallbacksForShadows(defines, fallbacks, 4);` 然后传进 `createEffect` |
| **`Effect` 构造（`createEffect`）参数顺序** | `engine.createEffect("pcolCarpet", { attributes, uniformsNames, uniformBuffersNames, samplers, defines, fallbacks, onCompiled, onError, indexParameters: { maxSimultaneousLights } }, engine)`；第三个参数 engine 必须传（否则纹理与 UBO 采样错误），随后 `subMesh.setEffect(effect, defines)` |
| **uniform 列表准备** | 先 `MaterialHelper.PrepareUniformsAndSamplersList({ uniformsNames, uniformBuffersNames, samplers, defines, maxSimultaneousLights })`，再把（可能已被追加的）数组传给 `createEffect`；光源相关 uniform 由该函数按 defines 追加 |
| **UBO** | `buildUniformLayout()` 中顺序必须与 `pcolCarpetUboDeclaration` 字段顺序一致（`vChaoticInfos`→…→`pointSize`），最后 `this._uniformBuffer.create()`；`_uniformBuffer` 由 `PushMaterial` 基类创建 |
| **`bindViewProjection(effect)` / `bindOnlyWorldMatrix(world)`** | 前者绑 `view/projection/viewProjection`，后者绑 `world`；本材质不直接 `setMatrix("worldViewProjection")` |
| **`setTexture`** | 四个 sampler 用 `effect.setTexture("chaoticSampler", tex)` 等；**必须在 `texturesEnabled` 且纹理非空时调用** |
| **纹理矩阵** | `MaterialHelper.BindTextureMatrix(tex, this._uniformBuffer, "chaotic"|"diffuseBase"|"diffuseOverlay"|"lightmap")`（UBO 路径），名字必须与 UBO 字段一致 |
| **`MaterialHelper.BindClipPlane` / `BindLights`** | 前者无条件调用；后者受 `!mustRebind && isFrozen` 短路与 `scene.lightsEnabled && !disableLighting` 约束 |
| **`_afterBind(mesh, effect)`** | `bindForSubMesh` 末尾必须调用（基类钩子） |
| **`_mustRebind`** | 用基类 `this._mustRebind(scene, effect, mesh.visibility)` 作为绑定短路开关，`!mustRebind && isFrozen` 时可跳过 UBO 更新与灯光绑定，但 `setTexture` 仍会执行 |
| **`_wasPreviouslyReady` / `_renderId`** | 必须在 `isReadyForSubMesh` 末尾设置 `defines._renderId = scene.getRenderId()`、`this._wasPreviouslyReady = true`，否则冻结与短路逻辑失效 |
| **属性装饰器** | `@serializeAsTexture()`、`@serializeAsColor3()`、`@serialize()`、`@expandToProperty()` 需从 `"babylonjs"` 导入；`expandToProperty("_markAllSubMeshesAsTexturesDirty")` / `("_markAllSubMeshesAsLightsDirty")` 是 3.2 的 `PushMaterial` 方法名，**不要写成 4.x 的 `_markAllSubMeshesAsAttributesDirty` 之类** |
| **着色器注册** | 模块加载时把 5 个字符串写入 `Effect.ShadersStore` / `Effect.IncludesShadersStore`（键名见 §0.1）；TS 版建议拆成 `.fx`/字符串常量模块并在 `import` 时注册 |
| **`createEffect` 名** | 必须是 `"pcolCarpet"`，与 `pcolCarpetVertexShader` / `pcolCarpetPixelShader` 前缀一致 |

### 9.2 移植时的坑（源码事实 + 影响）

| 坑 | 细节 |
| --- | --- |
| **台呢基色来自 uniform** | 若 TS 版忘记绑定 `vDiffuseColor`，台面会变成黑色；默认 `Color3(1,1,1)` 白台呢也需要某个颜色才能出绿色 |
| **`level` 是双重语义** | `vXxxInfos.y = texture.level` 同时被当作 `diffuseBase` 的 `mix` 因子、`overlay` 的 alpha 倍率、chaotic 法线的强度因子；调 level 会同时改变三处效果 |
| **`coordinatesIndex` 的二分判断** | 顶点着色器只判断 `== 0.` / `else`，坐标索引 2、3 也会走 `uv2`；TS 版若想支持 3 套 UV，需要同步修改着色器 |
| **片元第 244 行缺右括号** | 原样保留会让「无 NORMAL + CHAOTIC」组合编译失败；建议修正为 `cross(dFdx(vPositionW),dFdy(vPositionW))` 并在文档/注释中标注与原始 shader 的差异 |
| **`SPECULARTERM` 分支是死代码** | 3.2 的 `MaterialHelper` 不会为它赋值，因此 `specularBase`、`reflectance *= (1-R)` 都不生效；若 TS 版想恢复台呢的反射/高光，必须显式设置 `defines.SPECULARTERM = true` 并在 defines 类里声明该字段 |
| **`ALPHATEST` / `VERTEXALPHA`** | 均在 defines 类声明但从不打开，`needAlphaTesting()` 恒 `false`、`getAlphaTestTexture()` 恒 `null`；`needAlphaBlending()` 仅看 `alpha < 1` |
| **`TONEMAPPINGMODE` 走 textures dirty** | `toneMappingMode` 的 `expandToProperty` 目标是 `_markAllSubMeshesAsTexturesDirty`，因此改它必须保证 `_areTexturesDirty` 分支会被执行（否则新值不写入 defines，着色器不重编译） |
| **`depthPrepass` 未实现** | defines 里有 `DEPTHPREPASS` 字段但没有 `needDepthPrePass()` 覆写，着色器也未读取它 |
| **`disableLighting` 影响灯光绑定** | `BindLights` 被 `!this._disableLighting` 短路，但 `PrepareDefinesForLights` 也接收 `_disableLighting`，两处都要传 |
| **序列化名与属性名** | `diffuseColor` 序列化为 `"diffuse"`、`reflectivityColor` 为 `"reflectivity"`；`clone()` 会把 `name` 与 `id` 都设成同一个字符串 |
| **版本定位** | 目标库为 Babylon **3.2.0**（从 `0.chunk.js` 验证）；`_markAllSubMeshesAsTexturesDirty`、`PrepareDefinesForMergedUV`、`expandToProperty`、`UniformBuffer.addUniform` 都按 3.2 签名使用 |

### 9.3 已验证「未找到」的项（搜索范围与关键字）

| 想找的东西 | 结论 | 已搜索的关键字 / 范围 |
| --- | --- | --- |
| 构造函数里的纹理初始化 / `new Texture` | 未找到 | 模块范围 285130–296116 内检索 `constructor`、`Texture(`、`new t.Texture` |
| `SPECULARTERM` 的赋值点 | 未找到 | 全 chunk 检索 `SPECULARTERM`（仅 4 处，全部位于着色器字符串内） |
| `ALPHATEST` / `VERTEXALPHA` 的赋值点 | 未找到 | 全 chunk 检索 `ALPHATEST`、`VERTEXALPHA`（仅出现在 defines 初值、着色器、PBR 材质 defines 中） |
| `DEPTHPREPASS` 的赋值点 | 未找到 | 全 chunk 检索 `DEPTHPREPASS`（仅 2 处 defines 初值） |
| 其它 `_` 私有字段（stencil / eventDispatcher 等） | 未找到 | 检索 `stencil`、`_eventDispatcher`、`_onEffectCreatedObservable`、`_uniformBuffer`（均 0 命中） |
| 独立的 `pcolCarpet` 材质实例化代码 | 未找到 | 全 chunk 检索 `PcolCarpet`（仅 3 处：chunk 导出映射 6184、类定义 286672、类导出 296116）；`pcolCarpet`（小写）7 处全部为 effect 名与着色器库键名 |
| `TANGENT` 顶点属性/切线空间 | 未找到 | 全 chunk 检索 `TANGENT`（0 命中）——切线空间由 `cotangent_frame` 在片元中重建，不需要切线属性 |
| `chaoticSampler` 之外的混沌纹理用途 | 未找到 | 全 chunk 检索 `chaotic` 的 40 处偏移，除本模块外均属其它材质/资产表 |

---

## 附录 A · 关键偏移索引

| 偏移 | 内容 |
| --- | --- |
| 6184 | chunk 导出映射中的 `PcolCarpetMaterial` 名字 |
| 285380 | `__extends` / `__decorate` 辅助函数与模块头 |
| 285450 | `PcolCarpetMaterialDefines` 类定义（defines 初值） |
| 286095 | `DEPTHPREPASS` / `TONEMAPPINGMODE` defines 初值区 |
| 286406 | `function s(e,s)` 构造函数 |
| 286622 | `getClassName()` |
| 286672 | `needAlphaBlending()` 起，类原型方法序列开始 |
| 286830 | `isReadyForSubMesh` 开始 |
| 289672 | `buildUniformLayout()` 开始 |
| 289968 | `bindForSubMesh` 开始 |
| 292917 | `getAnimatables` 开始 |
| 293621 | `dispose` 开始 |
| 293885 | `clone` 开始 |
| 295417 | 属性装饰器区开始 |
| 296116 | `s}(t.PushMaterial)` 类定义结束 + 命名空间导出 |
| 296171 | `pcolCarpetVertexShader` 字符串 |
| 298618 | `pcolCarpetPixelShader` 字符串 |
| 303931 | `pcolCarpetFragmentDeclaration` include |
| 304293 | `pcolCarpetUboDeclaration` include |
| 304725 | `pcolCarpetVertexDeclaration` include |
| 305789 | 本模块结束（后续为 NTable / UV 相关另一个模块） |

## 附录 B · 复现提取的命令

```powershell
# 1) 定位
$t = Get-Content -Raw F:\dsh-workspace\web-game\reverse\bundles\1.chunk.js
$t.Length                       # 332587
$t.Substring(286672, 3000)      # 类方法区窗口（可继续 289672 / 292672 / 295672）

# 2) 逐字还原着色器（Python，注意 PowerShell 的 -replace 会把 '\n' 当换行符，不可用于此任务）
#    见本文 §0 提取方式；核心是按 '\' 跳 2 字符收集转义串，再做 unicode_escape 反转义
```

> 文档结束 · 所有 GLSL 均来自 `reverse/bundles/1.chunk.js` 原文，未做任何删改。
