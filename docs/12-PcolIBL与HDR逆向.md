# 12 · PcolDyIBLMaterial / PcolHdrCubeTexture / HDRTools 逆向实现规格

> 本文全部结论来自对线上压缩包的直接读取，未做任何猜测性补全；凡属推断均显式标注「（推断）」。
> 提取方式：按字符偏移 `Substring` 分段打印（文件是单行，不能用 grep 分行），再用脚本把字符串字面量按 `\n`/`\"` 反转义后逐字导出 GLSL。

## 0. 来源、偏移与版本

| 项 | 值 |
| --- | --- |
| 游戏主逻辑包 | `reverse/bundles/1.chunk.js`，长度 **332,587** 字符，**单行** |
| 引擎包 | `reverse/bundles/0.chunk.js`，长度 **1,865,309** 字符（内含 Babylon 本体与全部 ShadersInclude） |
| Babylon 版本（实测） | **3.2.0** — `Object.defineProperty(n,"Version",{get:function(){return"3.2.0"}})` @ `0.chunk.js:146260` |
| 命名空间 | 全部挂在 babylon 命名空间对象上：`t.PcolDyIBLMaterial=...`、`t.PcolHdrCubeTexture=...`、`t.PcolCubeMapData=...`、`t.PcolCubeMapDataManager=...`、`t.PcolLightProbeManager=...`、`t.PcolLightProbe=...`、`t.PcolLightProbeGroupCube=...`、`t.PcolLightProbeAABB=...`、`t.PcolIBLMeshData=...`；`t.HDRTools` 在 **0.chunk.js** |

### 0.1 关键字偏移表（本次实际收集）

`1.chunk.js`：

| 关键字 | 偏移 |
| --- | --- |
| `PcolDyIBLMaterial` | 6233(别名注释), 23197, **217972**(getClassName), 226983(dispose 附近), 228278(导出) |
| `PcolHdrCubeTexture` | 6255, **229505**(clone 抛错文案), 229657, 234729, 235354 |
| `PcolCubeMapData` | 229004, 229965, **230094**(导出 `t.PcolCubeMapData=e`), 232037 |
| `HDRTools` | 231607, 231639（**仅引用**：`t.HDRTools.RGBE_ReadHeader` / `RGBE_ReadPixels`） |
| `toneMappingMode` | 8303, 9630, 23575, 217539, 220079, 228102, 228135, 228232, 286595, 288223, 295940, 295973, 296070 |
| `pcolDyIBL` | 205163(VertexShader), 205203, 207433(PixelShader), 207652, 214443(FragmentDeclaration), 214942(UboDeclaration), 215376(VertexDeclaration), 221650(`createEffect("pcolDyIBL")`) |
| `radianceLevel` | 23430, 23452, 217500(材质), 223516, 223535, 223553, 223574, 223647, 223666, 223684, 223705, 234393, 234438(管理器) |
| `irradianceLevel` | 23450, 217518, 223551, 223572, 223682, 223703, 234436 |
| `useRadianceLodRoughness` | 23484, 217559, 218669 |

`0.chunk.js`：

| 关键字 | 偏移 |
| --- | --- |
| `HDRTools` | **1329895**(`e.HDRTools=t` 导出), 1331645 |
| `Ldexp` | 1327872(定义), 1328055(调用) |
| `RGBE_ReadHeader` | 1328258(定义), 1328908(调用) |
| `RGBE_ReadPixels` | 1328934, 1329041, 1329083, 1329111 |
| `GetEnvironmentBRDFTexture` | 689271, 722537, **1580554**(定义) |

### 0.2 游戏侧别名（`1.chunk.js:6040` 起）

```js
const R=s.Texture, k=s.Color3, P=s.HDRCubeTexture, D=s.PBRMetallicRoughnessMaterial,
      L=s.PcolCarpetMaterial, O=s.PcolLightProbeManager, M=s.PcolDyIBLMaterial, U=s.PcolHdrCubeTexture;
```

即游戏代码里：`M` = `PcolDyIBLMaterial`、`U` = `PcolHdrCubeTexture`、`O` = `PcolLightProbeManager`。

---

## 1. `PcolDyIBLMaterial`

### 1.1 继承与位置

- 定义区间约 `1.chunk.js:216760 – 228300`（IIFE `!function(t){...}(s||(s={}))`）。
- 继承：`s}(t.PushMaterial)` → **`BABYLON.PushMaterial`**。
- 同一 IIFE 内先定义了一个 `MaterialDefines` 子类（`e = function(t){function e(){...}}(t.MaterialDefines)`）。
- `getClassName()` 返回 **`"PcolDyIBLMaterial"`**。
- `clone(name)` 直接抛错：`throw new Error("PcolDyIBLMaterial no clone implemented")`。
- `needAlphaBlending()` → `false`；`needAlphaTesting()` → `false`；`getAlphaTestTexture()` → `null`。
- 着色器名：`createEffect("pcolDyIBL", ...)`，即必须在 `Effect.ShadersStore` 注册 `pcolDyIBLVertexShader` 与 `pcolDyIBLPixelShader`。

### 1.2 构造参数（逐字还原）

```js
function s(e, s, n) {                       // (name, scene, lightProbeManager)
    void 0 === n && (n = null);
    var r = i.call(this, e, s) || this;      // i = PushMaterial → super(name, scene)
    r._environmentBRDFTexture = null;
    r._diffuseColor           = new t.Color3(1, 1, 1);
    r._lastBindedLPGroupId    = -1;
    r._lightProbeManager      = null;
    r._reflectivityColor      = new t.Color3(.04, .04, .04);
    r._roughness              = 0;
    r.radianceLevel           = 1;
    r.irradianceLevel         = 1;
    r._toneMappingMode        = 1;
    r.useRadianceLodRoughness = !1;
    r.lodFallOffFactor        = { near: 0, farSubNear: 0, radMax: 0, iradMax: 0 };
    r._lightProbeManager      = n;
    r._environmentBRDFTexture = t.TextureTools.GetEnvironmentBRDFTexture(s);   // s = scene
    return r;
}
```

- 参数：`(name: string, scene: Scene, lightProbeManager: PcolLightProbeManager | null = null)`。
- **`_environmentBRDFTexture` 由引擎自建**：`TextureTools.GetEnvironmentBRDFTexture(scene)` 在 3.2.0 里用内置 base64 PNG 调 `Texture.CreateFromBase64String(this._environmentBRDFBase64Texture,"EnvironmentBRDFTexture",scene,!0,!1,Texture.BILINEAR_SAMPLINGMODE)`，并缓存到 `scene._environmentBRDFTexture`（证据：`0.chunk.js:1580554`）。**移植时无需任何美术资产**。

### 1.3 全部属性（以源码为准）

| 成员 | 类型 / 默认值 | 公共可写名 | 序列化装饰器 |
| --- | --- | --- | --- |
| `_diffuseColor` | `Color3(1,1,1)` | `diffuseColor` | `@serializeAsColor3("diffuseColor")` |
| `_diffuseTexture` | Texture，初始 `undefined` | `diffuseTexture` | `@serializeAsTexture("diffuseTexture")` |
| `_aoTexture` | Texture，初始 `undefined` | `aoTexture` | `@serializeAsTexture("aoTexture")` |
| `_reflectivityRoughnessTexture` | Texture，初始 `undefined` | `reflectivityRoughnessTexture` | `@serializeAsTexture("reflectivityRoughnessTexture")` |
| `_reflectivityColor` | `Color3(0.04,0.04,0.04)` | `reflectivityColor` | `@serializeAsColor3("reflectivity")` |
| `_roughness` | `0` | `roughness` | `@serialize("roughness")` |
| `_toneMappingMode` | `1` | `toneMappingMode` | `@serialize("toneMappingMode")` |
| `radianceLevel` | `1` | 同名公开字段 | 无 |
| `irradianceLevel` | `1` | 同名公开字段 | 无 |
| `useRadianceLodRoughness` | `false` | 同名公开字段 | 无 |
| `lodFallOffFactor` | `{near:0, farSubNear:0, radMax:0, iradMax:0}` | 同名公开字段 | 无 |
| `_lightProbeManager` | 构造注入，可为 `null` | 无 | 无 |
| `_environmentBRDFTexture` | 构造时取自场景 | 无 | 无 |
| `_lastBindedLPGroupId` | `-1` | 无 | 无 |

公共属性用 `@expandToProperty("_markAllSubMeshesAsTexturesDirty")` 生成，即 setter 会标记纹理脏位。

**本类不存在**这些属性（任务清单里点名的）：`radianceTexture`、`irradianceTexture`、`environmentTexture`、`occlusionTexture`、`normalTexture`、`baseTexture`、`metallic`、`metallicRoughnessTexture`、`sphericalPolynomial`。
关键字 `radianceTexture` / `irradianceTexture` / `sphericalPolynomial` / `CubeMapToSphericalPolynomialTools` / `Ldexp` 在 `1.chunk.js` 中**出现 0 次**；`environmentTexture`(8909) / `occlusionTexture`(8979) / `normalTexture`(9036) / `baseTexture`(8623,8774,8795) / `metallic`(8677,8705,8818,8852) / `metallicRoughnessTexture`(8705,8818,8852) 只出现在 `buildFrame()` 里的 `new D("FrameMat",t)`（`D = PBRMetallicRoughnessMaterial`），与 IBL 材质无关。

方法清单：`setLodFallOff(near, far, radMax, iradMax)`、`getClassName`、`needAlphaBlending`、`needAlphaTesting`、`getAlphaTestTexture`、`isReadyForSubMesh`、`buildUniformLayout`、`bindForSubMesh`、`getAnimatables`、`getActiveTextures`、`hasTexture`、`dispose(forceDisposeEffect, forceDisposeTextures)`、`clone`（抛错）。

```js
setLodFallOff = function (near, far, radMax, iradMax) {
    this.lodFallOffFactor.near = near;
    this.lodFallOffFactor.farSubNear = far - near;   // 注意：存的是差值
    this.lodFallOffFactor.radMax = radMax;
    this.lodFallOffFactor.iradMax = iradMax;
}
```

### 1.4 defines 全集

`MaterialDefines` 子类构造里逐项赋默认值，最后 `rebuild()`：

```
MAINUV1=false  MAINUV2=false  DIFFUSE=false  DIFFUSEDIRECTUV=0  AO=false  AODIRECTUV=0
DYAO=false  REFLECTIVITYROUGHNESS=false  REFLECTIVITYROUGHNESSDIRECTUV=0  TONEMAPPINGMODE=0
RADIANCE=false  IRRADIANCE=false  USEPARALLAXCORRECTION=false  USELODFALLOFF=false
USERADIANCELODROUGHNESS=false  LODBASEDMICROSURFACE=false  ENVIRONMENTBRDF=false
CLIPPLANE=false  ALPHATEST=false  DEPTHPREPASS=false  POINTSIZE=false  NORMAL=false
UV1=false  UV2=false  VERTEXCOLOR=false  VERTEXALPHA=false  INSTANCES=false
PBR=true  USEPHYSICALLIGHTFALLOFF=true
```

`reset()` 只把 `PBR=true`、`USEPHYSICALLIGHTFALLOFF=true` 复位（这两个宏是从 PBRMaterialDefines 抄来的遗留项，着色器里**从未使用**）。

`isReadyForSubMesh(subMesh, mesh, useInstances)` 中动态写入的宏（逐字逻辑）：

```js
defines._needNormals = true;
if (defines._areTexturesDirty) {
    defines._needUVs = false; defines.MAINUV1 = false; defines.MAINUV2 = false;
    if (scene.texturesEnabled) {
        if (lightProbeManager) {
            if (!lightProbeManager.isReady()) return false;
            if (lightProbeManager.radianceMap) { defines.RADIANCE = true; defines.USERADIANCELODROUGHNESS = this.useRadianceLodRoughness; }
            else { defines.RADIANCE = false; defines.USERADIANCELODROUGHNESS = false; }
            defines.IRRADIANCE = lightProbeManager.hasGroup();
            defines.USEPARALLAXCORRECTION = !!lightProbeManager.aabb;
            defines.USELODFALLOFF = this.lodFallOffFactor.farSubNear > 0;
        } else { RADIANCE=USERADIANCELODROUGHNESS=IRRADIANCE=USEPARALLAXCORRECTION=USELODFALLOFF = false; }
        if (engine.getCaps().textureLOD) defines.LODBASEDMICROSURFACE = true;
        if (this._diffuseTexture) { if (!isReadyOrNotBlocking()) return false; PrepareDefinesForMergedUV(_diffuseTexture, defines, "DIFFUSE"); } else DIFFUSE=false;
        if (this._aoTexture) { if (!ready) return false; AO=true;
            if (_aoTexture.isCube) AODIRECTUV=10; else PrepareDefinesForMergedUV(_aoTexture, defines, "AO");
            DYAO = !!(lightProbeManager && lightProbeManager.aabb && lightProbeManager.aabb.useDyao);
        } else { AO=false; AODIRECTUV=0; DYAO=false; }
        if (this._reflectivityRoughnessTexture) { if (!ready) return false; PrepareDefinesForMergedUV(_reflectivityRoughnessTexture, defines, "REFLECTIVITYROUGHNESS"); } else REFLECTIVITYROUGHNESS=false;
        if (this._environmentBRDFTexture) { if (!isReady()) return false; ENVIRONMENTBRDF=true; } else ENVIRONMENTBRDF=false;
    } else { 全部置 false }
    defines.TONEMAPPINGMODE = this._toneMappingMode;      // 每帧无条件写入
}
if (defines._areMiscDirty) defines.POINTSIZE = this.pointsCloud || scene.forcePointsCloud;
MaterialHelper.PrepareDefinesForAttributes(mesh, defines, true, false, false);   // NORMAL/UV1/UV2/VERTEXCOLOR/INSTANCES…
MaterialHelper.PrepareDefinesForFrameBoundValues(scene, engine, defines, !!useInstances);  // CLIPPLANE 等
```

注意顺序陷阱：`MAINUV1/MAINUV2` 先被清成 `false`，但随后的 `MaterialHelper.PrepareDefinesForMergedUV` 在「纹理矩阵是单位阵」时会重新把 `MAINUV1`（coordinatesIndex==0）或 `MAINUV2` 置 `true`（实测实现：`0.chunk.js:637680`）。因为片元着色器用 `#define vDiffuseUV vMainUV1` 这种宏，`MAINUV1` 必须真的被置位，否则片元着色器会引用未声明的 varying。

其余 ready 判定：`s.effect && this.isFrozen && this._wasPreviouslyReady` 直接 true；`s.effect && defines._renderId === scene.getRenderId()` 直接 true；最后 `defines._renderId = scene.getRenderId(); this._wasPreviouslyReady = true;`。

### 1.5 attributes

```js
var c = [VertexBuffer.PositionKind];
if (defines.NORMAL)     c.push(VertexBuffer.NormalKind);
if (defines.UV1)        c.push(VertexBuffer.UVKind);
if (defines.UV2)        c.push(VertexBuffer.UV2Kind);
if (defines.VERTEXCOLOR)c.push(VertexBuffer.ColorKind);
MaterialHelper.PrepareAttributesForInstances(c, defines);   // INSTANCES → world0..world3
```

### 1.6 uniforms / samplers / UBO 布局

```js
// 额外 uniform 与 UBO 成员（name, len）
var d = [
  {name:"vDiffuseColor",len:4}, {name:"vDiffuseInfos",len:2}, {name:"diffuseMatrix",len:16},
  {name:"vAoInfos",len:2}, {name:"aoMatrix",len:16},
  {name:"vReflectivityRoughnessInfos",len:2}, {name:"reflectivityRoughnessMatrix",len:16},
  {name:"vLodFallOff",len:4}, {name:"vLightProbeInfos",len:4}, {name:"vReflectivity",len:4},
  {name:"vAABB",len:16}, {name:"pointSize",len:1}
];

var u = ["world","view","viewProjection","vEyePosition","vFogInfos","vFogColor","vClipPlane","vDynamicRatios"];
for (i = 0; i < d.length; ++i) u.push(d[i].name);

var g = ["Material","Scene"];                       // uniformBuffersNames

var _ = ["diffuseSampler","aoSampler","radSampler",
         "iradSampler0","iradSampler1","iradSampler2","iradSampler3",
         "iradSampler4","iradSampler5","iradSampler6","iradSampler7",
         "reflectivityRoughnessSampler","environmentBrdfSampler"];

MaterialHelper.PrepareUniformsAndSamplersList({uniformsNames:u, uniformBuffersNames:g, samplers:_, defines:defines});
subMesh.setEffect(engine.createEffect("pcolDyIBL",
    {attributes:c, uniformsNames:u, uniformBuffersNames:g, samplers:_,
     defines:defines.toString(), fallbacks:new EffectFallbacks(),
     onCompiled:this.onCompiled, onError:this.onError}, engine), defines);
lightProbeManager && lightProbeManager.watchMesh(mesh);
```

`buildUniformLayout(d)`：按上表顺序 `this._uniformBuffer.addUniform(name, len)` 然后 `create()`。

`bindForSubMesh` 里的实际绑定（逐字语义）：

- `bindOnlyWorldMatrix(world)` → `bindViewProjection(effect)`。
- `a = this._mustRebind(scene, effect, subMesh.visibility)`。
- **仅当** `!(this._uniformBuffer.useUbo && this.isFrozen && this._uniformBuffer.isSync)` 时刷新数据：
  - `vDiffuseInfos = (diffuseTexture.coordinatesIndex, diffuseTexture.level)` + `BindTextureMatrix(diffuseTexture, ub, "diffuse")`
  - `vAoInfos = (aoTexture.coordinatesIndex, aoTexture.level)` + `BindTextureMatrix(aoTexture, ub, "ao")`（`aoTexture.isCube` 时跳过矩阵）
  - `vReflectivityRoughnessInfos = (…coordinatesIndex, …level)` + `BindTextureMatrix(…, "reflectivityRoughness")`
  - `vReflectivity = (reflectivityColor.r, .g, .b, _roughness)`
  - `vLightProbeInfos = (radianceMap.getSize().width, manager.radianceLevel*this.radianceLevel, manager.irradianceLevel*this.irradianceLevel, 0)`；无 radianceMap 时第一分量为 `0`
  - `vAABB = manager.aabb.array`（`updateMatrix3x3`）
  - `farSubNear > 0` 时 `vLodFallOff = (near, farSubNear, radMax, iradMax)`
  - `pointsCloud` 时 `pointSize`
  - `updateColor4("vDiffuseColor", _diffuseColor, alpha * subMesh.visibility)`
  - 纹理：`setTexture("diffuseSampler", _diffuseTexture)`（受 `StandardMaterial.DiffuseTextureEnabled` 开关约束）、`setTexture("aoSampler", _aoTexture)`、`setTexture("reflectivityRoughnessSampler", …)`、`setTexture("radSampler", manager.radianceMap)`、`setTexture("environmentBrdfSampler", _environmentBRDFTexture)`
  - `MaterialHelper.BindClipPlane(effect, scene)`；`setFloat4("vEyePosition", camera.globalPosition.xyz, rightHanded ? -1 : 1)`
- **不受上述冻结分支保护**（只要有 effect 就执行）：

```js
var c = manager.getIBLData(subMesh.uniqueId);
if (c.isDirty) manager.updateDynamicRatios(subMesh, c);
if (manager.hasGroup() && (a || c.groupId !== this._lastBindedLPGroupId)) {
    this._lastBindedLPGroupId = c.groupId;
    var probes = manager.getGroup(c.groupId).probes;
    effect.setTexture("iradSampler0", probes[0].texture);
    effect.setTexture("iradSampler1", probes[1].texture);
    effect.setTexture("iradSampler4", probes[4].texture);
    effect.setTexture("iradSampler5", probes[5].texture);
    effect.setTexture("iradSampler2", probes[2].texture);
    effect.setTexture("iradSampler3", probes[3].texture);
    effect.setTexture("iradSampler6", probes[6].texture);
    effect.setTexture("iradSampler7", probes[7].texture);
}
if (manager.hasGroup() || (manager.aabb && manager.aabb.useDyao))
    effect.setArray("vDynamicRatios", c.dynamicRatios);
this._uniformBuffer.update();
this._afterBind(subMesh, this._activeEffect);
```

其它生命周期：`getAnimatables()` 收集 diffuse/ao/reflectivityRoughness 三张有动画的纹理；`getActiveTextures()` 在上述三张之外再叠加父类结果；`hasTexture(t)` 判定上述三张 + 父类；`dispose(forceDisposeEffect, forceDisposeTextures)` 在 `forceDisposeTextures` 时释放 diffuse/ao/reflectivityRoughness，并在 `scene._environmentBRDFTexture !== this._environmentBRDFTexture` 时释放 BRDF 纹理，随后置 `_lightProbeManager = null`。

> 注：着色器里**没有雾效实现**，`vFogInfos` / `vFogColor` 只是从 PBRMaterial 模板抄下来的空转 uniform，永远不会有 uniform location。

### 1.7 GLSL（逐字完整，来自 `Effect.ShadersStore` / `Effect.IncludesShadersStore`）

行数统计（按 `\n` 计，字符串末尾各带一个换行）：

| 键 | 字符数 | 行数 |
| --- | --- | --- |
| `ShadersStore.pcolDyIBLVertexShader` | 2123 | **100** |
| `ShadersStore.pcolDyIBLPixelShader` | 6679 | **277** |
| `IncludesShadersStore.pcolDyIBLFragmentDeclaration` | 415 | 22 |
| `IncludesShadersStore.pcolDyIBLUboDeclaration` | 358 | 19 |
| `IncludesShadersStore.pcolDyIBLVertexDeclaration` | 413 | 20 |
| **合计** | | **438** |

#### 1.7.1 `pcolDyIBLVertexShader`（顶点，100 行）

```glsl
#include<__decl__pcolDyIBLVertex>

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
#if defined(DIFFUSE) && DIFFUSEDIRECTUV == 0
varying vec2 vDiffuseUV;
#endif
#if defined(AO) && AODIRECTUV == 0
varying vec2 vAoUV;
#endif
#if defined(REFLECTIVITYROUGHNESS) && REFLECTIVITYROUGHNESSDIRECTUV == 0
varying vec2 vReflectivityRoughnessUV;
#endif

varying vec3 vPositionW;
#ifdef NORMAL
varying vec3 vNormalW;
#endif
#ifdef VERTEXCOLOR
varying vec4 vColor;
#endif
#ifdef USELODFALLOFF
uniform vec4 vEyePosition;
varying float vLodFallOffFactor;
#endif
#include<clipPlaneVertexDeclaration>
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
#if defined(DIFFUSE) && DIFFUSEDIRECTUV == 0
if (vDiffuseInfos.x == 0.){
vDiffuseUV=vec2(diffuseMatrix*vec4(uv,1.0,0.0));
}else{
vDiffuseUV=vec2(diffuseMatrix*vec4(uv2,1.0,0.0));
}
#endif
#if defined(AO) && AODIRECTUV == 0
if (vAoInfos.x == 0.){
vAoUV=vec2(aoMatrix*vec4(uv,1.0,0.0));
}else{
vAoUV=vec2(aoMatrix*vec4(uv2,1.0,0.0));
}
#endif
#if defined(REFLECTIVITYROUGHNESS) && REFLECTIVITYROUGHNESSDIRECTUV == 0
if (vReflectivityRoughnessInfos.x == 0.){
vReflectivityRoughnessUV=vec2(reflectivityRoughnessMatrix*vec4(uv,1.0,0.0));
}else{
vReflectivityRoughnessUV=vec2(reflectivityRoughnessMatrix*vec4(uv2,1.0,0.0));
}
#endif
#ifdef USELODFALLOFF
float dis=distance(vPositionW,vEyePosition.xyz);

vLodFallOffFactor=clamp( (dis-vLodFallOff.x)/vLodFallOff.y,0.0,1.0);
#endif

#include<clipPlaneVertex>

#ifdef VERTEXCOLOR
vColor=color;
#endif
#include<pointCloudVertex>
}

```

#### 1.7.2 `pcolDyIBLPixelShader`（片元，277 行）

```glsl
#ifdef NORMAL
#extension GL_OES_standard_derivatives : enable
#endif
#ifdef LODBASEDMICROSURFACE
#extension GL_EXT_shader_texture_lod : enable
#endif
precision highp float;
#include<__decl__pcolDyIBLFragment>

uniform vec4 vEyePosition;
#if defined(IRRADIANCE) || defined(DYAO)

uniform float vDynamicRatios[9];
#endif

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
#ifdef USELODFALLOFF
varying float vLodFallOffFactor;
#endif

#include<helperFunctions>
#include<pbrFunctions>

#ifdef DIFFUSE
#if DIFFUSEDIRECTUV == 1
#define vDiffuseUV vMainUV1
#elif DIFFUSEDIRECTUV == 2
#define vDiffuseUV vMainUV2
#else
varying vec2 vDiffuseUV;
#endif
uniform sampler2D diffuseSampler;
#endif
#ifdef AO
#if AODIRECTUV == 10
uniform samplerCube aoSampler;
#else
uniform sampler2D aoSampler;
#if AODIRECTUV == 1
#define vAoUV vMainUV1
#elif AODIRECTUV == 2
#define vAoUV vMainUV2
#else
varying vec2 vAoUV;
#endif
#endif
#endif
#define sampleCube(s,c) textureCube(s,c)
#ifdef LODBASEDMICROSURFACE
#define sampleCubeLod(s,c,l) textureCubeLodEXT(s,c,l)
#endif

#ifdef IRRADIANCE
uniform samplerCube iradSampler0;
uniform samplerCube iradSampler1;
uniform samplerCube iradSampler2;
uniform samplerCube iradSampler3;
uniform samplerCube iradSampler4;
uniform samplerCube iradSampler5;
uniform samplerCube iradSampler6;
uniform samplerCube iradSampler7;
#endif

#ifdef RADIANCE
uniform samplerCube radSampler;
#endif
#ifdef ENVIRONMENTBRDF
uniform sampler2D environmentBrdfSampler;
#endif
#ifdef REFLECTIVITYROUGHNESS
#if REFLECTIVITYROUGHNESSDIRECTUV == 1
#define vReflectivityRoughnessUV vMainUV1
#elif REFLECTIVITYROUGHNESSDIRECTUV == 2
#define vReflectivityRoughnessUV vMainUV2
#else
varying vec2 vReflectivityRoughnessUV;
#endif
uniform sampler2D reflectivityRoughnessSampler;
#endif
#include<clipPlaneFragmentDeclaration>






vec3 fresnelSchlickRoughness(float cosTheta,vec3 F0,float roughness){
return F0+(max(vec3(1.0-roughness),F0)-F0)*pow(1.0-cosTheta,5.0);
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


#ifdef NORMAL
vec3 normalW=normalize(vNormalW)*-vEyePosition.w;
#else

vec3 normalW=normalize(cross(dFdx(vPositionW),dFdy(vPositionW)))*-vEyePosition.w;
#endif


vec3 surfaceAlbedo=vDiffuseColor.rgb;
float alpha=vDiffuseColor.a;
#ifdef DIFFUSE
vec4 baseDiffuseTexture=texture2D(diffuseSampler,vDiffuseUV);
#ifdef ALPHATEST
alpha*=baseDiffuseTexture.a;
#endif
surfaceAlbedo*=toLinearSpace(baseDiffuseTexture.rgb);
surfaceAlbedo*=vDiffuseInfos.y;
#endif


#ifdef VERTEXCOLOR
surfaceAlbedo*=vColor.rgb;
#ifdef VERTEXALPHA
alpha*=vColor.a;
#endif
#endif


#ifdef ALPHATEST
if (alpha<=0.4)discard;
#endif


float NdotVUnclamped=dot( normalW,viewDirectionW ); 
float NdotV=max(NdotVUnclamped,0.0); 
float roughness=vReflectivity.a;
#ifdef REFLECTIVITYROUGHNESS
vec4 specularRoughness=texture2D(reflectivityRoughnessSampler,vReflectivityRoughnessUV);
roughness*=1.0-specularRoughness.a;
vec3 F0=specularRoughness.rgb;
#else
vec3 F0=vReflectivity.rgb;
#endif
vec3 F=fresnelSchlickRoughness( NdotV,F0,roughness);

#ifdef RADIANCE
vec3 radCoords=reflect(-1.*viewDirectionW,normalW);
#ifdef USEPARALLAXCORRECTION
vec3 localPos=vPositionW-vAABB[0].xyz;
vec3 intersect1=(vAABB[2].xyz-localPos)/radCoords;
vec3 intersect2=(vAABB[1].xyz-localPos)/radCoords;
vec3 intersect=max(intersect1,intersect2);
float dis=min(min(intersect.x,intersect.y),intersect.z);

intersect=vPositionW+radCoords*dis;
radCoords=intersect-vAABB[0].xyz;
#endif
#ifdef LODBASEDMICROSURFACE
#ifdef USERADIANCELODROUGHNESS
float radLod=log2(vLightProbeInfos.x*roughness*roughness);
#else
float radLod=0.0;
#endif
#ifdef USELODFALLOFF
radLod+=vLodFallOffFactor*vLodFallOff.z;
#endif
vec3 radiance=sampleCubeLod(radSampler,radCoords,radLod).rgb;
#else
vec3 radiance=sampleCube(radSampler,radCoords ).rgb;
#endif
radiance*=vLightProbeInfos.y;
#else
vec3 radiance=vec3(0.0);
#endif



#ifdef IRRADIANCE
vec3 irradiance=vec3(0.0);
#ifdef LODBASEDMICROSURFACE
#ifdef USELODFALLOFF
float lmLOD=vLodFallOffFactor*vLodFallOff.w;
#else
float lmLOD=0.;
#endif




irradiance+=sampleCubeLod( iradSampler0,normalW,lmLOD).rgb*vDynamicRatios[0];
irradiance+=sampleCubeLod( iradSampler1,normalW,lmLOD).rgb*vDynamicRatios[1];
irradiance+=sampleCubeLod( iradSampler4,normalW,lmLOD).rgb*vDynamicRatios[4];
irradiance+=sampleCubeLod( iradSampler5,normalW,lmLOD).rgb*vDynamicRatios[5];
if( vDynamicRatios[2]>=0.) {
irradiance+=sampleCubeLod( iradSampler2,normalW,lmLOD).rgb*vDynamicRatios[2];
irradiance+=sampleCubeLod( iradSampler3,normalW,lmLOD).rgb*vDynamicRatios[3];
irradiance+=sampleCubeLod( iradSampler6,normalW,lmLOD).rgb*vDynamicRatios[6];
irradiance+=sampleCubeLod( iradSampler7,normalW,lmLOD).rgb*vDynamicRatios[7];
}
#else
irradiance+=sampleCube( iradSampler0,normalW).rgb*vDynamicRatios[0];
irradiance+=sampleCube( iradSampler1,normalW).rgb*vDynamicRatios[1];
irradiance+=sampleCube( iradSampler4,normalW).rgb*vDynamicRatios[4];
irradiance+=sampleCube( iradSampler5,normalW).rgb*vDynamicRatios[5];
if( vDynamicRatios[2]>=0. ) {
irradiance+=sampleCube( iradSampler2,normalW).rgb*vDynamicRatios[2];
irradiance+=sampleCube( iradSampler3,normalW).rgb*vDynamicRatios[3];
irradiance+=sampleCube( iradSampler6,normalW).rgb*vDynamicRatios[6];
irradiance+=sampleCube( iradSampler7,normalW).rgb*vDynamicRatios[7];
}
#endif
irradiance=mix( vec3(1.0),irradiance,vLightProbeInfos.z);
#else

vec3 irradiance=vec3(0.6);
#endif


vec3 brdf=vec3(0.0);
#ifdef ENVIRONMENTBRDF
vec2 envBRDF=texture2D( environmentBrdfSampler,vec2(NdotV,roughness) ).xy;
brdf=F*envBRDF.x+envBRDF.y;
#endif


#ifdef AO
#if AODIRECTUV == 10
float ao=textureCube(aoSampler,normalW).r;
#else
float ao=toLinearSpace( texture2D(aoSampler,vAoUV).rgb).r;
#endif
#ifdef DYAO
ao=mix(1.0,ao,vAoInfos.y*vDynamicRatios[8] );

#else
ao=mix(1.0,ao,vAoInfos.y );
#endif
brdf*=environmentRadianceOcclusion(ao,NdotVUnclamped);
#else
float ao=1.0;
#endif


vec3 diffuse=surfaceAlbedo*irradiance*(1.0-F)*ao;
vec3 specular=brdf*radiance*ao;
vec3 final=diffuse+specular;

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

#### 1.7.3 `pcolDyIBLFragmentDeclaration`（非 UBO 路径的片元声明，22 行）

```glsl
uniform vec4 vDiffuseColor;

#ifdef DIFFUSE
uniform vec2 vDiffuseInfos;
#endif
#ifdef AO
uniform vec2 vAoInfos;
#endif
#ifdef REFLECTIVITYROUGHNESS
uniform vec2 vReflectivityRoughnessInfos;
#endif
#ifdef USELODFALLOFF
uniform vec4 vLodFallOff;
#endif
uniform vec4 vLightProbeInfos;
uniform vec4 vReflectivity;
#ifdef USEPARALLAXCORRECTION
uniform mat3 vAABB;
#endif
#ifdef POINTSIZE
uniform float pointSize;
#endif

```

#### 1.7.4 `pcolDyIBLUboDeclaration`（UBO 路径声明，19 行）

```glsl
layout(std140,column_major) uniform;
uniform Material {
vec4 vDiffuseColor;
vec2 vDiffuseInfos;
mat4 diffuseMatrix;
vec2 vAoInfos;
mat4 aoMatrix;
vec2 vReflectivityRoughnessInfos;
mat4 reflectivityRoughnessMatrix;
vec4 vLodFallOff;
vec4 vLightProbeInfos;
vec4 vReflectivity;
mat4 vAABB;
float pointSize;
};
uniform Scene {
mat4 viewProjection;
mat4 view;
};

```

#### 1.7.5 `pcolDyIBLVertexDeclaration`（非 UBO 路径的顶点声明，20 行）

```glsl

uniform mat4 viewProjection;
uniform mat4 view;
#ifdef DIFFUSE
uniform mat4 diffuseMatrix;
uniform vec2 vDiffuseInfos;
#endif
#ifdef AO
uniform mat4 aoMatrix;
uniform vec2 vAoInfos;
#endif
#ifdef REFLECTIVITYROUGHNESS
uniform mat4 reflectivityRoughnessMatrix;
uniform vec2 vReflectivityRoughnessInfos; 
#endif
#ifdef USELODFALLOFF
uniform vec4 vLodFallOff;
#endif
#ifdef POINTSIZE
uniform float pointSize;
#endif
```

#### 1.7.6 `#include<__decl__pcolDyIBL*>` 的真实展开规则（关键）

`Effect._processIncludes`（实测 `0.chunk.js:8287`）：

```js
if (-1 !== name.indexOf("__decl__")) {
    name = name.replace(/__decl__/, "");
    if (this._engine.supportsUniformBuffers) {
        name = name.replace(/Vertex/, "Ubo").replace(/Fragment/, "Ubo");
    }
    name += "Declaration";
}
```

- **支持 UBO 的引擎**：顶点与片元的 `__decl__` 都解析为 `pcolDyIBLUboDeclaration`（一份 `uniform Material{...}; uniform Scene{...};`）。此时 `vDynamicRatios` 由 PixelShader 自己声明（`uniform float vDynamicRatios[9];`），不在 UBO 内，所以 `setArray` 正常工作。
- **不支持 UBO（WebGL1）**：顶点用 `pcolDyIBLVertexDeclaration`，片元用 `pcolDyIBLFragmentDeclaration`，两者互补且不重复。
- 因此这两个 declaration 必须同时注册；`vAABB` 在 UBO 里是 `mat4`、在非 UBO 里是 `mat3`，着色器只用 `vAABB[0..2].xyz` 常量下标，两种布局都能编译（（推断）这是作者刻意/巧合的兼容写法）。

### 1.8 PBR / IBL 数学（逐行对应片元着色器）

1. 视线/法线：`viewDirectionW = normalize(vEyePosition.xyz - vPositionW)`；`normalW = normalize(vNormalW) * -vEyePosition.w`（`vEyePosition.w` 在右手系为 `-1`，用于翻法线）；无 `NORMAL` 宏时用 `cross(dFdx(vPositionW), dFdy(vPositionW))` 求几何法线。
2. 反照率：`surfaceAlbedo = vDiffuseColor.rgb`；有 `DIFFUSE` 时乘 `toLinearSpace(tex.rgb) * vDiffuseInfos.y`（`toLinearSpace(c)=pow(c,vec3(2.2))`，来自 `helperFunctions`）；有 `VERTEXCOLOR` 再乘 `vColor.rgb`。
3. 材质参数：`roughness = vReflectivity.a`（即 `material.roughness`），`F0 = vReflectivity.rgb`（即 `reflectivityColor`，本作 0.04）；若定义 `REFLECTIVITYROUGHNESS`，则 `roughness *= 1.0 - tex.a`、`F0 = tex.rgb`。`NdotV = max(dot(normalW, viewDirectionW), 0.0)`，另存未 clamp 的 `NdotVUnclamped` 供 AO 用。
4. Fresnel：`F = F0 + (max(vec3(1.0-roughness), F0) - F0) * pow(1.0-NdotV, 5.0)`（局部函数 `fresnelSchlickRoughness`；实测 Babylon 3.2.0 的 `pbrFunctions` **不含**同名函数，所以这里是自己定义，不会重定义冲突）。
5. **镜面辐照（radiance）**：`radCoords = reflect(-viewDirectionW, normalW)`；若 `USEPARALLAXCORRECTION` 用 `manager.aabb` 做射线-AABB 求交，把反射向量改成「从 AABB 近端出发」的视差校正方向。采样 `radSampler`（`samplerCube`）：
   - `LODBASEDMICROSURFACE`（`engine.getCaps().textureLOD`）时用 `textureCubeLodEXT`，LOD 为
     `radLod = (USERADIANCELODROUGHNESS ? log2(vLightProbeInfos.x * roughness * roughness) : 0.0) + (USELODFALLOFF ? vLodFallOffFactor * vLodFallOff.z : 0)`，
     其中 `vLightProbeInfos.x` = radiance 立方体边长（像素），`vLodFallOff.z` = `lodFallOffFactor.radMax`；
   - 否则 `textureCube(radSampler, radCoords)`（LOD 0）。
   - `radiance *= vLightProbeInfos.y`（= `manager.radianceLevel * material.radianceLevel`）。
   - 没有 `RADIANCE` 宏时 `radiance = vec3(0.0)`。
6. **漫反射辐射（irradiance）**：8 个 `samplerCube` 按 `vDynamicRatios[0..7]` 加权求和（顺序 0,1,4,5 无条件 + 2,3,6,7 仅在 `vDynamicRatios[2] >= 0.0` 时），LOD 为 `lmLOD = USELODFALLOFF ? vLodFallOffFactor * vLodFallOff.w : 0.`（`vLodFallOff.w` = `iradMax`）。求和后 `irradiance = mix(vec3(1.0), irradiance, vLightProbeInfos.z)`（`vLightProbeInfos.z` = `manager.irradianceLevel * material.irradianceLevel`）。没有 `IRRADIANCE` 宏时硬编码 `irradiance = vec3(0.6)`。
7. 环境 BRDF：`envBRDF = texture2D(environmentBrdfSampler, vec2(NdotV, roughness)).xy; brdf = F * envBRDF.x + envBRDF.y`（未定义 `ENVIRONMENTBRDF` 时 `brdf = vec3(0.0)`）。
8. 环境光遮蔽：`AO` 且 `AODIRECTUV == 10` 用 `textureCube(aoSampler, normalW).r`，否则 `toLinearSpace(texture2D(aoSampler, vAoUV).rgb).r`；`DYAO` 时 `ao = mix(1.0, ao, vAoInfos.y * vDynamicRatios[8])`，否则 `ao = mix(1.0, ao, vAoInfos.y)`（`vAoInfos.y` = aoTexture.level）；`brdf *= environmentRadianceOcclusion(ao, NdotVUnclamped)`（该函数来自 `pbrFunctions`：`temp = NdotVUnclamped + ao; return clamp(square(temp) - 1.0 + ao, 0.0, 1.0);`，实测 `0.chunk.js:1855385`）。
9. 合成：`diffuse = surfaceAlbedo * irradiance * (1.0 - F) * ao`；`specular = brdf * radiance * ao`；`final = diffuse + specular`。
   注意：**没有** `/π`、**没有** metalness 拆分的 `kD`、**没有** 能量守恒的 `(1-F)` 只作用于漫反射的完整 PBR 形式；这是把 irradiance cubemap 视作「已除过 π」的自定义近似（推断）。
10. 色调映射（按宏值分支，`toneMappingMode` 直接来自材质字段）：

```glsl
#if TONEMAPPINGMODE == 3
final = toneMappingACES(final);          // Narkowicz 拟合：A=2.51 B=0.03 C=2.43 D=0.59 E=0.14
#elif TONEMAPPINGMODE == 2
const float tonemappingCalibration = 1.590579;
final = 1.0 - exp2(-tonemappingCalibration * final);   // 曝光式
#elif TONEMAPPINGMODE == 1
final = final / (final + vec3(1.0));     // Reinhard
#endif
final = toGammaSpace(final);             // pow(color, vec3(1.0/2.2))
gl_FragColor = vec4(final, alpha);
```

`TONEMAPPINGMODE == 0`（defines 默认值）时不做任何映射。

游戏中实际用法（`1.chunk.js:9630` 附近 `createBallMaterial`）：

```js
let n = new M("ballMat" + t, scene, lightProbeManager);
n.reflectivityColor = new k(.04, .04, .04);
n.roughness = .1;
n.aoTexture = sharedTextures.ballAO;
n.toneMappingMode = 2;                 // → 1 - exp2(-1.590579*x)
n.setLodFallOff(1.5, 3, 5, 2);         // near=1.5, farSubNear=1.5, radMax=5, iradMax=2
n.diffuseColor = new k(...);
n.freeze();
```

即：球体材质**只给了 aoTexture**，F0 走 `reflectivityColor`（没有 reflectivityRoughnessTexture），漫反射反照率走 `diffuseColor`（没有 diffuseTexture）。`setLodFallOff(1.5,3,5,2)` 的含义是：离相机 1.5 世界单位内用 LOD0 的 radiance 与 LOD0 的 irradiance；到 3.0 单位处渐变到 radiance LOD +5（更模糊）、irradiance LOD +2，用来省掉真实的多级反射率预滤波。

---

## 2. `PcolHdrCubeTexture`

继承 `t.BaseTexture`（`i}(t.BaseTexture)`），是一张**从预烘焙立方体条带图直接建 raw cube texture** 的立方体贴图。

### 2.1 构造与字段（逐字）

```js
function i(i, s, n, r) {            // (scene, name, url, dataIndex)
    void 0 === r && (r = 0);
    var a = e.call(this, i) || this; // e = BaseTexture，第一个实参传的是 scene
    a.coordinatesMode   = t.Texture.CUBIC_MODE;
    a.isGC              = false;
    a.hasAlpha          = false;
    a.isCube            = true;
    a.gammaSpace        = false;     // 数据已是线性浮点，不要再做 sRGB 转换
    a.lodGenerationScale = 1;
    a.name              = s;         // 显示名
    a.url               = n;         // 缓存键，同时也是 HDR 文件 URL
    a.dataIndex         = r;         // 取文件里第几「帧」（水平方向第几个立方体）
    a.__initInternalTexture();
    return a;
}
```

- 传参顺序容易被误导：第一个形参 `i` 实际是 **scene**（用 `e.call(this, i)` 传给 BaseTexture），真正的 URL 是第三个形参。
- `isGC = false` 让基类 `dispose()` 不会走 GC 分支，也避免延迟加载/缓存路径介入。
- `dataIndex` 只在读取缓存时使用，**同一个 HDR 文件里的多个立方体帧**由此区分。

### 2.2 纹理创建与就绪

```js
__initInternalTexture = function () {
    var scene = this.getScene();
    if (scene) {
        var data = t.PcolCubeMapDataManager.getInstance().getData(scene, this.url, this.dataIndex);
        if (data) {
            var engine = scene.getEngine();
            this._texture = engine.createRawCubeTexture(
                data.getFaceArray(), data.fsize,
                t.Engine.TEXTUREFORMAT_RGB,
                engine.getCaps().textureFloat ? t.Engine.TEXTURETYPE_FLOAT : t.Engine.TEXTURETYPE_UNSIGNED_INT,
                /*generateMipMaps*/ true, /*invertY*/ false,
                t.Texture.TRILINEAR_SAMPLINGMODE);
            this._texture.isReady = true;
        }
    }
};

isReady = function () {
    return this._texture || this.__initInternalTexture(), e.prototype.isReady.call(this);
};

clone = function () { throw new Error("PcolHdrCubeTexture no clone implemented"); };

dispose = function () { this.isGC || (this.isGC = true, e.prototype.dispose.call(this)); };
```

要点：

- **异步加载 + 惰性重试**：HDR 文件由 `PcolCubeMapDataManager` 用 `Tools.LoadFile` 异步读；没读完时 `getData` 返回 `null`，`_texture` 保持 `undefined`。`isReady()` **每次被调用都会重试初始化**，材质侧通过 `lightProbeManager.isReady()` / `isReadyOrNotBlocking()` 轮询，直到数据就绪。
- **Mipmap 由 GPU 生成**（第 5 个实参 `true`），这正是 `USERADIANCELODROUGHNESS` 能用 `textureCubeLodEXT` 选 LOD 的前提。
- `textureFloat` 不支持时退化成 `UNSIGNED_INT`（RGB8），但数据仍是 `Float32Array`（取值 0..1 假设由驱动裁剪）——（推断）为老设备兜底，精度/范围会有明显损失。
- 6 个面来自 `PcolCubeMapData.getFaceArray()`（长度 6 的 `Float32Array[]`），**没有**单独的一次一个面的加载逻辑，也**没有** 调用 `CubeMapToSphericalPolynomialTools`（全包搜 `CubeMapToSphericalPolynomialTools` / `sphericalPolynomial` 得 0 命中）。真正的经纬全景 → 立方体 + 球谐系数那条路只存在于 stock `HDRCubeTexture`（`0.chunk.js:1333300` 起，`_facesMapping=["right","left","up","down","front","back"]`，并被 `frame-ref` 材质用到）。

---

## 3. `PcolCubeMapData` / `PcolCubeMapDataManager`

### 3.1 `PcolCubeMapData`（数据结构）

```js
function PcolCubeMapData(fsize) {
    this._faceDatas = [];
    this.fsize = fsize;                        // 单面边长（像素）
    for (var i = 0; i < 6; ++i) this._faceDatas[i] = new Float32Array(fsize * fsize * 3);
}
PcolCubeMapData.prototype.getFaceData  = function (i) { return this._faceDatas[i]; };
PcolCubeMapData.prototype.getFaceArray = function ()  { return this._faceDatas; };
```

- 用途：一张**已解码为线性浮点、且拆好 6 个面**的立方体数据，`fsize × fsize × RGB float`，按面顺序 0..5 直线排列。
- 直接喂给 `Engine.createRawCubeTexture`（引擎按 `[face][row][col]` 顺序消费 `Float32Array` 列表）。

### 3.2 `PcolCubeMapDataManager`（单例加载器/缓存）

- 单例：`getInstance()`；重复 `new` 抛 `"PcolCubeMapDataManager should be singleton"`。
- 字段：`_cachedDatas: {url → PcolCubeMapData[]}`、`_pendingDatas: {url → true}`、静态 `_tmpCanvas`。
- API：

| 方法 | 语义 |
| --- | --- |
| `getData(scene, url, dataIndex = 0, force = false)` | 命中则返回 `_cachedDatas[url][dataIndex]`（越界/负数回退 0）；未命中且 `!force && !_pendingDatas[url]` 时触发 `__loadAndCache` 并返回 `null` |
| `getDataLen(url)` | 该 URL 有几帧 |
| `clear()` | 清空缓存与 pending |
| `tmpCanvas()` | 复用的 `document.createElement("canvas")` |

- 加载分派（**按 URL 后缀字面判定**）：

```js
/\.hdr$/.test(url)
  ? Tools.LoadFile(url, cb, undefined, scene.database, /*useArrayBuffer*/ true, undefined)
  : Tools.LoadImage(url, cb, onError, scene.database);
```

- HDR 分支：`__parseAndCacheHdrData(buf, url)`：

```js
var bytes = new Uint8Array(buf);
var header = t.HDRTools.RGBE_ReadHeader(bytes);
var pixels = t.HDRTools.RGBE_ReadPixels(bytes, header);
this.__parseAndSaveCubeMapDatas(url, pixels, header.width, header.height, 3, 1, 1);
```

- LDR 分支：`__parseAndCacheLdrData(image, url)`：画到 canvas → `getImageData` → `__parseAndSaveCubeMapDatas(url, data, w, h, 4, 255, 2.2)`。

- 切分与线性化（逐字逻辑）：

```js
__parseAndSaveCubeMapDatas = function (url, src, width, height, channels, divisor, exponent) {
    var fsize  = height / 6;             // 单面边长
    var frames = width / fsize;          // 水平方向帧数
    if (frames < 1 || frames !== Math.floor(frames) || fsize !== Math.floor(fsize))
        throw new Error("data size error: " + url);
    var list = [];
    for (var d = 0; d < frames; ++d) {
        var cube = new PcolCubeMapData(fsize);
        for (var p = 0; p < 6; ++p) {
            var face = cube.getFaceData(p);
            for (var g = 0; g < fsize; ++g) {            // 行
                var m = g * fsize;                       // 目标面内偏移
                var y = (g + fsize * p) * width + d * fsize;   // 源行内偏移
                for (var v = 0; v < fsize; ++v) {        // 列
                    var b = m + v;                       // 目标：面内像素序号
                    var x = y + v;                       // 源：像素序号
                    face[3*b+0] = Math.pow(src[channels*x+0] / divisor, exponent);
                    face[3*b+1] = Math.pow(src[channels*x+1] / divisor, exponent);
                    face[3*b+2] = Math.pow(src[channels*x+2] / divisor, exponent);
                }
            }
        }
        list[d] = cube;
    }
    this._cachedDatas[url] = list;
    this._pendingDatas[url] = false;
};
```

**源图布局（这是本工程最反直觉的一点）**：
- 高度必须是 `6 × fsize`：**6 个立方体面在竖直方向从上到下依次堆叠**（`p=0` 是图像最上面 1/6）。
- 宽度必须是 `fsize` 的整数倍：`frames = width / fsize`，**每个帧是一个完整的「6 面竖条」**，帧之间水平并排。
- 于是「一个 HDR 文件 = 若干张立方体贴图并排拼成的一张长图」，`dataIndex` 选帧。
- HDR：`channels=3, divisor=1, exponent=1` → 数值原样取（已是线性 HDR 浮点）。
- LDR：`channels=4, divisor=255, exponent=2.2` → sRGB 转线性。
- 帧数/面尺寸的整除校验放在这里；不合法直接 `throw new Error("data size error: " + url)`。

---

## 4. `HDRTools`（定义在 `0.chunk.js:1327856 – 1331600`）

`HDRTools` 在 `1.chunk.js` 里只被**引用**两处（`RGBE_ReadHeader` / `RGBE_ReadPixels`），定义整体在引擎包里。

### 4.1 函数清单

| 函数 | 作用 |
| --- | --- |
| `Ldexp(x, exp)` | 安全版 `x * 2^exp`，对 `exp > 1023` / `exp < -1074` 分段防溢出 |
| `Rgbe2float(out, r, g, b, e, offset)` | RGBE 四字节 → 线性浮点 RGB，写入 `out[offset..offset+2]` |
| `readStringLine(u8, startOffset)` | 从字节数组按 `\n` 读一行 ASCII 字符串 |
| `RGBE_ReadHeader(u8)` | 解析 `#?RADIANCE` 头，返回 `{height, width, dataPosition}` |
| `RGBE_ReadPixels(u8, header)` | 别名，直接委托 `RGBE_ReadPixels_RLE` |
| `RGBE_ReadPixels_RLE(u8, header)` | RLE 解码全部扫描线 → `Float32Array(width*height*3)`，行主序、自上而下 |
| `GetCubeMapTextureData(u8, size)` | 标准 Babylon 路径：`RGBE_ReadHeader` + `RGBE_ReadPixels_RLE` + `PanoramaToCubeMapTools.ConvertPanoramaToCubemap`（**只被 stock `HDRCubeTexture` 使用，Pcol 路径不调用**） |

### 4.2 逐行实现逻辑

```js
Ldexp = function (x, exp) {
    return exp > 1023  ? x * Math.pow(2, 1023)  * Math.pow(2, exp - 1023)
         : exp < -1074 ? x * Math.pow(2, -1074) * Math.pow(2, exp + 1074)
         :               x * Math.pow(2, exp);
};

Rgbe2float = function (out, r, g, b, e, offset) {
    if (e > 0) {
        var scale = this.Ldexp(1, e - 136);      // = 2^(e-136) = 2^(e-128)/256
        out[offset + 0] = r * scale;
        out[offset + 1] = g * scale;
        out[offset + 2] = b * scale;
    } else {
        out[offset + 0] = out[offset + 1] = out[offset + 2] = 0;
    }
};

readStringLine = function (u8, startOffset) {
    var line = "", ch = "";
    for (var i = startOffset; i < u8.length - startOffset && "\n" != (ch = String.fromCharCode(u8[i])); i++) line += ch;
    return line;
};

RGBE_ReadHeader = function (u8) {
    var height = 0, width = 0;
    var line = this.readStringLine(u8, 0);
    if ("#" != line[0] || "?" != line[1]) throw "Bad HDR Format.";     // 只校前两字符
    var endOfHeader = false, formatFound = false, pos = 0;
    do {
        pos += line.length + 1;
        line = this.readStringLine(u8, pos);
        if ("FORMAT=32-bit_rle_rgbe" == line) formatFound = true;
        else if (0 == line.length) endOfHeader = true;
    } while (!endOfHeader);
    if (!formatFound) throw "HDR Bad header format, unsupported FORMAT";
    pos += line.length + 1;                        // 跳过空行
    line = this.readStringLine(u8, pos);           // 分辨率行
    var m = /^\-Y (.*) \+X (.*)$/g.exec(line);
    if (!m || m.length < 3) throw "HDR Bad header format, no size";
    width  = parseInt(m[2]);
    height = parseInt(m[1]);
    if (width < 8 || width > 32767) throw "HDR Bad header format, unsupported size";
    pos += line.length + 1;
    return { height: height, width: width, dataPosition: pos };
};

RGBE_ReadPixels = function (u8, header) { return this.RGBE_ReadPixels_RLE(u8, header); };

RGBE_ReadPixels_RLE = function (u8, header) {
    var remaining = header.height, width = header.width, pos = header.dataPosition,
        scan = new Uint8Array(new ArrayBuffer(4 * width)),
        out  = new Float32Array(new ArrayBuffer(width * header.height * 4 * 3));
    while (remaining > 0) {
        var b0 = u8[pos++], b1 = u8[pos++], b2 = u8[pos++], b3 = u8[pos++];
        if (b0 != 2 || b1 != 2 || (b2 & 128)) throw "HDR Bad header format, not RLE";
        if (((b2 << 8) | b3) != width)        throw "HDR Bad header format, wrong scan line width";
        // 4 个通道各自连续 RLE：先 R 平面整行，再 G、B、E
        var c = 0;
        for (var ch = 0; ch < 4; ch++) {
            var stop = (ch + 1) * width;
            while (c < stop) {
                var count = u8[pos++], value = u8[pos++];
                if (count > 128) {                       // run
                    var n = count - 128;
                    if (n == 0 || n > stop - c) throw "HDR Bad Format, bad scanline data (run)";
                    while (n-- > 0) scan[c++] = value;
                } else {                                 // literal
                    if (count == 0 || count > stop - c) throw "HDR Bad Format, bad scanline data (non-run)";
                    scan[c++] = value;
                    for (var k = 0; k < count - 1; k++) scan[c++] = u8[pos++];
                }
            }
        }
        // 拼回逐像素 rgbe 并转浮点
        for (var f = 0; f < width; f++)
            this.Rgbe2float(out, scan[f], scan[f+width], scan[f+2*width], scan[f+3*width],
                            (header.height - remaining) * width * 3 + 3 * f);
        remaining--;
    }
    return out;
};
```

（上面为忠实还原的最小语义重写；原包里的循环变量名是压缩名 `i,r,n,o,s,a,l,h,c,u,f,d,p,_,m,g,v,b,x,y`，等价。）

### 4.3 这个游戏用的「非标准 RGBE」到底是什么

拆开看，**像素级 RGBE 编码是标准的 Radiance RGBE**，非标准之处全在**容器与使用约定**上：

1. **指数还原公式（标准）**：`value = mantissa * 2^(E-136)`，即 `2^(E-128)/256`；`E == 0` 视为全黑（代码直接写 0，而不是 `2^-136` 的极小值）。`Ldexp(1, E-136)` 只是为了避免 `Math.pow` 溢出而做的分段实现。
2. **文件头（标准 Radiance，但校验很松）**：必须以 `#?` 开头（**只检查前两个字符**，不校验 `RADIANCE` 字样）；循环读行直到**空行**；期间必须出现 `FORMAT=32-bit_rle_rgbe`，否则抛 `"HDR Bad header format, unsupported FORMAT"`；随后必须有一行严格匹配 `/^\-Y (\d+) \+X (\d+)$/`（**大小写敏感、顺序固定 `-Y` 在前 `+X` 在后、两个数字之间必须是一个空格、行内无其他内容**）；`width` 必须 `8 ≤ width ≤ 32767`，`height` **完全不校验**。`EXPOSURE=` / `GAMMA=` / `PRIMARIES=` 等行一律被忽略（**不做曝光补偿**）。
3. **扫描线头（标准）**：每条扫描线 4 字节 `02 02 hi lo`，`(hi<<8)|lo` 必须等于 `width`，且第 3 字节最高位必须为 0（`128 & b2` 判非 RLE 的老式 flat RGBE）。
4. **RLE 规则（标准）**：一个扫描线的数据按 **4 个通道平面分别连续编码**（R 的 width 个值 → G → B → E），不是逐像素交错；每段以 1 字节计数开头：`count > 128` 表示重复 `count-128` 次后随的 1 个字节，`count <= 128`（且非 0）表示后随 `count` 个原始字节。`count == 0` 与越界都抛错。
5. **严格性（比官方更严）**：官方 Babylon 的 `RGBE_ReadPixels` 也是委托 RLE，但这里**完全没有任何非 RLE 回退分支**：只要不是 RLE 就抛 `"HDR Bad header format, not RLE"`。
6. **游戏自己的「非标准」约定（关键）**：
   - **HDR 文件被当作立方体条带图**，不是经纬全景：`height` 必须能被 6 整除（得到 `fsize`），`width` 必须是 `fsize` 的整数倍（得到帧数）；每个「帧」= 6 个面**竖直堆叠**。
   - 因此 `RGBE_ReadPixels` 返回的「一行像素」实际上跨越了立方体面边界，`__parseAndSaveCubeMapDatas` 用 `y = (g + fsize*p)*width + d*fsize` 一次性完成「帧选择 + 面选择 + 行」。
   - **文件名与实际格式不一致的坑**：资产键名是 `ball-ref-g8.rad`（`.rad` 是 Radiance 系列的另一个后缀），但 webpack 映射出来的真实 URL 是 `...b5198a9d33ee6ddd70a2b62c32cbc866.hdr`（见 §6 映射表），所以 `PcolCubeMapDataManager` 的 `/\.hdr$/` 判定成立、走 HDR 分支。**若在复刻工程里把资产真的命名成 `.rad`，会被判为 LDR，结果交给 `LoadImage` 解码而失败**（（推断）这是原工程「键名/文件名不一致」的遗留）。
   - `.hdr` 分支用 `Tools.LoadFile(url, cb, undefined, scene.database, true /*useArrayBuffer*/)` 读**二进制**；`new Uint8Array(buffer)` 直接喂给解码器。

---

## 5. 让 IBL 跑起来的完整链路（`PcolLightProbeManager` 一族）

### 5.1 `PcolLightProbe` / `PcolLightProbeGroupCube` / `PcolLightProbeAABB` / `PcolIBLMeshData`

```js
PcolLightProbe        = Vector3 子类：(x, y, z, texture)  // 探针位置 + 该探针的 irradiance 立方体贴图；dispose() 连纹理一起释放
PcolLightProbeGroupCube(id, probes[8])  // 8 个探针构成一个立方体单元；size = (probes[1].x-probes[0].x, probes[3].y-probes[0].y, probes[4].z-probes[0].z)
                                        // validate() 用 1e-6 容差校验 8 个角能否构成合法长方体；right/front/left/back 为邻接单元
PcolLightProbeAABB(position, sizeMin, sizeMax)  // array = Float32Array(9)：
                                        //   [0..2]=origin, [3..5]=sizeMin-origin, [6..8]=sizeMax-origin
                                        //   aoRangeY = array[7]; aoRangeXZSq = (dx/2)^2+(dz/2)^2；aoCenter/aoOffset/useDyao
PcolIBLMeshData                        // { groupId:-1, dynamicRatios:Float32Array(9), isDirty:false, isDirty:true }
                                        // 注意最后一句覆盖前一句 → 初始 isDirty === true
```

### 5.2 管理器构造参数

```js
new PcolLightProbeManager(scene, radianceUrls, irradianceUrls, config)
// config: { id, lpx:[x…], lpy:[y0,y1], lpz:[z…], aabbPosition, aabbSizeMin, aabbSizeMax, aabbAO:[center, max, ?] }
```

- `radianceUrls`：字符串或数组；只要 `truthy` 且有 `length` → `radianceMap = new PcolHdrCubeTexture(scene, id + "-r", radianceUrls)`（**未传 dataIndex，取第 0 帧**）。否则 `radianceMap = null`。
- 探针网格：`lpy` 必须**正好 2 个元素**（否则抛 `"Invalid config: Length of py not 2"`）。外层按 `lpy` 行（`_`），每行取 `irradianceUrls[_]` 并把 `g` 重置为 0；内层 `m` 遍历 `lpz`、`v` 遍历 `lpx`：

```js
probes.push(new PcolLightProbe(lpx[v], lpy[_], lpz[m],
             new PcolHdrCubeTexture(scene, id + "-i" + g, irradianceUrls[_], g++)));
// probes 下标 = _ * (lpz.length * lpx.length) + m * lpx.length + v
```
  → **每个探针用同一个 HDR 文件的不同 `dataIndex`（帧）**，`dataIndex` 顺序 = (z 行, x 列) 扫描序。
- 单元（cell）：`A = lpx.length-1`，`E = lpz.length-1`，`w = lpx.length*lpz.length`，单元数 `R = A*E`；对 `k in [0,R)`：`x = k + floor(k/A)`，`S = x+1`，`C = S+A`，`I = C+1`，单元角点 `[d[x], d[S], d[S+w], d[x+w], d[C], d[I], d[I+w], d[C+w]]`（前 4 个属于下层 y，后 4 个属于上层 y）；再串 `right/front/left/back` 邻接指针。
- `isReady()`：radianceMap 与所有探针纹理都 `isReadyOrNotBlocking()` 才 true。
- `watchMesh(mesh)`：注册 `registerAfterWorldMatrixUpdate(_onMeshTransformDirty)`（移动即把该 mesh 的 IBL 数据置脏）与 `onDispose`。
- `getIBLData(uniqueId, ?)` / `deleteIBLData` / `hasGroup` / `getGroup(i)`。
- `updateDynamicRatios(mesh, data)`：在单元网格里顺着 `front/back/left/right` 找到 mesh 所在单元，算归一化 `i`（x）、`a`（y）、`s`（z），并写出 8 个角权重 + DYAO 权重：

```js
n[0] = (1-i)*(1-a)*(1-s);  n[1] = i*(1-a)*(1-s);
n[4] = (1-i)*(1-a)*s;      n[5] = i*(1-a)*s;
if (a > 1e-5) { n[2] = i*a*(1-s); n[3] = (1-i)*a*(1-s); n[6] = i*a*s; n[7] = (1-i)*a*s; }
else n[2] = -1;                       // 负值 = 着色器里的「跳过上层 4 个采样」哨兵
n[8] = 1;                             // 默认不压暗
// DYAO：aabb.useDyao 时
n[8] = 1 - (y - array[1]) / aoRangeY;
n[8] *= aoCenter + aoOffset * Math.min(1, ((x-array[0])^2 + (z-array[2])^2) / aoRangeXZSq);
// y 超过 aabb 顶面 → n[8] = 0
```

  与着色器采样顺序的对应关系：`iradSampler0↔n[0]`、`1↔n[1]`、`4↔n[4]`、`5↔n[5]`、`2↔n[2]`、`3↔n[3]`、`6↔n[6]`、`7↔n[7]`、`AODYAO↔n[8]`。

### 5.3 游戏里的实际配置（`1.chunk.js:9241` 起，场景 `tigerClubSno`）

```js
createLightProbeManager: function (scene) {
    return new O(scene,
        this.manifest["ball-ref-g8.rad"],                          // radiance：单个 HDR URL
        [this.manifest["com-irrd0"], this.manifest["com-irrd1"]],  // irradiance：两层 y，各一个 HDR
        { id: "tcs",
          lpx: [-1.6, -1.04, 0, 1.04, 1.6],   // 5
          lpz: [-.7, 0, .7],                  // 3
          lpy: [.90625, 1.65],                // 必须 2
          aabbPosition: [0, .90625, 0],
          aabbSizeMin: [-2.2, 0, -1.3],
          aabbSizeMax: [2.2, 1.74, 1.3],
          aabbAO: [.4, 1.1, .1] });           // aoCenter=0.4, aoOffset=0.7, aoRangeY=0.1
}
```

→ 探针 2×3×5 = **30 个**，单元 `(5-1)*(3-1) = 8` 个；`com-irrd0/1` 每个文件里必须有 **15 帧**（见 §6 实测）。

### 5.4 一张 IBL 材质跑起来最少需要什么

| 依赖 | 是否必需 | 本作来源 | 缺失后果 |
| --- | --- | --- | --- |
| radiance 立方体（`radSampler`） | 需要（否则只有 0.6 常量漫反射） | `ball-ref-g8.rad` → `b5198a9d….hdr`，256×1536 = 1 帧 × 6 面 × 256² | `RADIANCE` 宏为假，`radiance = vec3(0.0)` |
| irradiance 立方体（`iradSampler0..7`） | 需要 | `com-irrd0`（960×384 = 15 帧 × 6 面 × 64²）、`com-irrd1`（480×192 = 15 帧 × 6 面 × 32²） | `IRRADIANCE` 宏为假 → `irradiance = vec3(0.6)` 硬编码兜底 |
| `vDynamicRatios` | 需要（由网格位置算出） | `PcolLightProbeManager.updateDynamicRatios` | 全部为 0（未更新）→ 无漫反射 |
| environment BRDF LUT | 需要 | **引擎内置 base64 PNG 自动生成** | `brdf = vec3(0.0)`，只剩漫反射 |
| `aoTexture`（可选） | 可选 | `ball-ao-new`（png，`sharedTextures.ballAO`） | 无 `AO` 宏 → `ao = 1.0` |
| `reflectivityRoughnessTexture`（可选） | 可选 | 球体材质**未使用** | `F0` 走 `reflectivityColor`，`roughness` 走 `material.roughness` |
| `diffuseTexture`（可选） | 可选 | 球体材质**未使用** | 反照率纯 `diffuseColor` |
| `PcolHdrCubeTexture` 的 `textureFloat` 能力 | 需要（否则精度退化） | `engine.getCaps().textureFloat` | 退化成 RGB8 整型纹理 |

---

## 6. 本地资产实测（对 `assets/hdr/*.hdr` 的真实解码）

用与 §4.2 完全相同的算法（PowerShell 复刻）解码，**6 个文件的字节都被精确消费到文件末尾**（`pos == length`），可作为解码逻辑正确性的交叉验证。

| 文件 | 头 | 宽×高 | 面尺寸 | 帧数 | 用途 | 解码消费 |
| --- | --- | --- | --- | --- | --- | --- |
| `b5198a9d33ee6ddd70a2b62c32cbc866.hdr` | `#?RADIANCE / Written by stb_image_write.h / FORMAT=32-bit_rle_rgbe / EXPOSURE=1.0 / -Y 1536 +X 256` | 256×1536 | 256 | **1** | radiance（`ball-ref-g8.rad`） | 869891 / 869891 |
| `819e348970711b27f3ad5f5ffeeac62e.hdr` | `#?RADIANCE / Created with Blender / FORMAT=… / -Y 384 +X 960` | 960×384 | 64 | **15** | irradiance 下层 `com-irrd0` | 1103949 / 1103949 |
| `19cfc57b94b49b3ebac00319a7b7a0f0.hdr` | `#?RADIANCE / Created with Blender / … / -Y 192 +X 480` | 480×192 | 32 | **15** | irradiance 上层 `com-irrd1` | 295463 / 295463 |
| `49d071e163c3ec19a212dd057dad38a1.hdr` | `#?RADIANCE / Created with Blender / … / -Y 256 +X 256` | 256×256 | —（256/6 非整数） | — | **不是** Pcol 条带图；供 stock `HDRCubeTexture` 作 `frame-ref` 环境贴图（`buildFrame` 里 `new P(frame-ref, scene, 256, false, false, false)`） | 未解（不适用） |

`PcolCubeMapDataManager` 与 `manifest` 的 id 映射（`1.chunk.js:6281` 起 `manifest` + 283407 起资产模块顺序，两处交叉验证）：

| manifest 键 | 模块 | 实际 URL | 类型 |
| --- | --- | --- | --- |
| `ball-ref-g8.rad` | `i(77)` | `pcol_1_0_0/b5198a9d33ee6ddd70a2b62c32cbc866.hdr` | HDR |
| `com-irrd0` | `i(72)` | `pcol_1_0_0/819e348970711b27f3ad5f5ffeeac62e.hdr` | HDR |
| `com-irrd1` | `i(71)` | `pcol_1_0_0/19cfc57b94b49b3ebac00319a7b7a0f0.hdr` | HDR |
| `frame-ref` | `i(67)` | `pcol_1_0_0/49d071e163c3ec19a212dd057dad38a1.hdr` | HDR（stock HDRCubeTexture） |
| `ball-ao-new` | `i(78)` | `pcol_1_0_0/bccbcdf0859ab8fd3ba7f7adac09c284.png` | LDR |

**面序推断（推断，有实测证据）**：`b5198a9d….hdr` 的 6 个竖直块（每块 256×256）平均线性 RGB 为：

| 块 | 均值 R/G/B | 观察 |
| --- | --- | --- |
| 0 | 1.628 / 1.665 / 1.628 | 中性灰（环境） |
| 1 | 1.646 / 1.662 / 1.596 | 中性灰（环境） |
| 2 | **21.726 / 21.725 / 21.721** | 极高且完全中性的均匀亮面 → **天花板灯** |
| 3 | 0.013 / **0.101** / 0.018 | 暗且偏绿 → **桌面绿呢** |
| 4 | 0.068 / 0.087 / 0.034 | 暗橄榄 |
| 5 | 0.081 / 0.108 / 0.057 | 暗橄榄 |

块 2 是唯一的天花板灯面、块 3 是唯一的绿色桌面面，这与 Babylon 官方面序 `["right","left","up","down","front","back"]`（`0.chunk.js` 中 `_facesMapping`）**完全吻合**（`2=up` 灯、`3=down` 桌面）。因此推断：**Pcol 条带图的块顺序与 Babylon 的 `right, left, up, down, front, back` 一致**。移植时务必用一张已知环境的图二次确认。
`819e3489…`（下层 irradiance）帧 0..14 的均值随位置明显变化：帧 7（x=0, z=0，即桌面中心）最亮（up 面 7.33），四角帧（0/4/10/14）明显偏暗偏绿，与「每帧 = 该探针位置处预卷积的 irradiance」一致。

---

## 7. 移植到 TypeScript（目标：Babylon **3.2.0** 的 `PushMaterial` 子类 + `CubeTexture` 子类）

引擎版本吻合：线上包内实测 `Version === "3.2.0"`，所以下面这些 3.2 特有写法可以直接照搬，不需要降级/升级适配。

### 7.1 `PcolDyIBLMaterial extends PushMaterial`

必须实现（基类抽象/虚函数）：

| 成员 | 说明 |
| --- | --- |
| `isReadyForSubMesh(mesh, subMesh, useInstances = false)` | 全流程见 §1.4；必须返回 boolean，且在就绪时写 `defines._renderId = scene.getRenderId(); this._wasPreviouslyReady = true;` |
| `bindForSubMesh(world, mesh, subMesh)` | 见 §1.6；`subMesh._materialDefines` 在 3.2 里是**私有字段**（TS 下需 `(subMesh as any)._materialDefines` 或用 `subMesh.getMaterialDefines?.()`（3.2 没有该 API）） |
| `getClassName()` | 返回 `"PcolDyIBLMaterial"` |
| `needAlphaBlending()` / `needAlphaTesting()` / `getAlphaTestTexture()` | 分别 `false`/`false`/`null` |

建议一并实现：`clone()`（抛错或真实现）、`dispose(forceDisposeEffect, forceDisposeTextures)`、`getAnimatables()`、`getActiveTextures()`、`hasTexture()`。

3.2 特有的写法要点：

1. **`MaterialDefines` 子类**：3.2 用 `_needNormals` / `_needUVs` / `_areTexturesDirty` / `_areMiscDirty` 这些「脏位」必须在 `isReadyForSubMesh` 里读取；4.x 起 `_needNormals` 被移除（改用 `_needNormals` 的逻辑被并入 `MaterialHelper`），移植到 4/5 需重写这一段。
2. **`new EffectFallbacks()`**：3.2 的 `createEffect` 需要传入（4.x 起该参数仍在但 `EffectFallbacks` 类型更简单；5.x 里 `shaderLanguage` 成为新参数）。
3. **`createEffect` 五段式参数**必须完整：`{ attributes, uniformsNames, uniformBuffersNames, samplers, defines, fallbacks, onCompiled, onError }`（3.2 的签名），其中 `uniformBuffersNames = ["Material","Scene"]` 决定了 UBO 声明走 `__decl__` 的 Ubo 分支。
4. **UniformBuffer 用法**：`this._uniformBuffer.addUniform(name, length)` 逐个加 + `create()`；绑定时 `this._uniformBuffer.bindToEffect(effect, "Material")`。数据要不要刷新由 `!(this._uniformBuffer.useUbo && this.isFrozen && this._uniformBuffer.isSync)` 决定；非 UBO 环境下 `update()` 内部会自动逐个 `effect.setFloat*/setMatrix*`，所以同一份 `updateFloat4` 代码两种环境都能用。
5. **`MaterialHelper`**（不是 4.x 以后的 `MaterialHelper` 重命名，3.2 就叫这个名字）：`PrepareDefinesForMergedUV` / `PrepareDefinesForAttributes` / `PrepareDefinesForFrameBoundValues` / `PrepareUniformsAndSamplersList` / `PrepareAttributesForInstances` / `BindTextureMatrix` / `BindClipPlane` 全部可用。注意 `PrepareDefinesForMergedUV` 会顺手置 `MAINUV1/MAINUV2`（§1.4）。
6. **装饰器**：`@serializeAsTexture`、`@serializeAsColor3`、`@serialize`、`@expandToProperty`（3.2 的 `Decorators` 已在 `BABYLON` 上导出可直接用）。
7. **私有字段访问**：`scene._forcedViewPosition`、`scene._mirroredCameraPosition`、`scene._environmentBRDFTexture`、`subMesh._materialDefines`、`mesh.uniqueId`、`engine.getCaps()` 都是 3.2 的真实成员；TS 下用类型断言即可，不要试图改成公开 API。
8. **着色器注册**：`Effect.ShadersStore["pcolDyIBLVertexShader"] = ...`、`Effect.ShadersStore["pcolDyIBLPixelShader"] = ...`、`Effect.IncludesShadersStore["pcolDyIBLFragmentDeclaration"/"pcolDyIBLUboDeclaration"/"pcolDyIBLVertexDeclaration"] = ...`。**五个**都要注册（两份 declaration 是因为 `supportsUniformBuffers` 二选一，见 §1.7.6）。
9. **依赖的引擎内建 include**：`helperFunctions`、`pbrFunctions`、`clipPlaneVertexDeclaration`、`clipPlaneVertex`、`clipPlaneFragmentDeclaration`、`clipPlaneFragment`、`instancesDeclaration`、`instancesVertex`、`pointCloudVertex`。3.2.0 的 `pbrFunctions` **提供** `environmentRadianceOcclusion`，但**不提供** `fresnelSchlickRoughness` / `toneMappingACES`——后两个正是 Pcol 片元着色器自己定义的，所以照抄不会重定义冲突（这一点在 4.x+ 需要重新核对，因为官方 `pbrFunctions` 后来加了 `fresnelSchlickRoughness`，此时必须删掉本地定义）。
10. **`textureCubeLodEXT` / `#extension`**：`LODBASEDMICROSURFACE` 依赖 `engine.getCaps().textureLOD`。3.2 在切到 GLSL ES 3.00 时会做 `.replace(/textureCubeLodEXT\s*\(/g,"textureLod(")`（实测 `0.chunk.js:7700`），所以 WebGL2 下不会因为 `#extension` 而失败；但如果你把工程迁到更新版本的 Babylon 或自己写 shader processor，这一步替换必须保留。
11. **`vAABB` 双形态**：UBO 声明里是 `mat4`，非 UBO 声明里是 `mat3`，`buildUniformLayout` 中长度记 16（按 mat4）。移植时两者必须保持一致，否则 `pointSize` 的 UBO 偏移会错位。

### 7.2 `PcolHdrCubeTexture extends BaseTexture`（或 `CubeTexture`）

任务里提到「`CubeTexture` 子类」，但**源码继承的是 `BaseTexture`**（`i}(t.BaseTexture)`）。移植建议：

- 若目标是 3.2 且要最小改动：**照抄继承 `BaseTexture`**，只需实现
  - `constructor(scene, name, url, dataIndex = 0)`：设置 `coordinatesMode = Texture.CUBIC_MODE`、`isCube = true`、`gammaSpace = false`、`lodGenerationScale = 1`、`isGC = false`、`hasAlpha = false`，然后调用自定义的 `__initInternalTexture()`；
  - `__initInternalTexture()`：从 `PcolCubeMapDataManager` 取数据 → `engine.createRawCubeTexture(...)` → `_texture.isReady = true`（取不到就什么都不做）；
  - `isReady()`：先尝试初始化，再调 `super.isReady()` → 这实现了「异步数据到位后自动就绪」；
  - `clone()` / `dispose()`。
- 若一定要继承 `CubeTexture`：`CubeTexture` 的构造函数会立刻走 `_getFromCache` / `loadTexture`（从 6 个 URL 或 `createRawCubeTextureFromUrl` 加载），与本类的「单 URL + 多帧」模型冲突，必须重写 `loadTexture()`、`_getFromCache` 路径与 `isReady`，并且**不要**触发 `CubeTexture` 的 `_files` 校验（要求 6 个文件）。**（推断）继承 `CubeTexture` 得不偿失**。
- 3.2 特有：`BaseTexture.__initInternalTexture()` 是真实存在的私有方法（本类自己重写了一个同名方法，注意别调错）；`Engine.createRawCubeTexture(data: ArrayBufferView[], size, format, type, generateMipMaps, invertY, samplingMode)` 在 3.2 可用；`Texture.TRILINEAR_SAMPLINGMODE`、`Engine.TEXTUREFORMAT_RGB`、`Engine.TEXTURETYPE_FLOAT/UNSIGNED_INT` 常量名与 3.2 一致。
- 纹理类型选择：`getCaps().textureFloat` 决定 `FLOAT` 还是 `UNSIGNED_INT`；若目标平台没有浮点纹理，需要像 stock `HDRCubeTexture` 那样做 RGBM/RGBE 打包（本包里的 Pcol 版本**没有**实现打包，直接传 `Float32Array` 给整型纹理，属于原实现的短板）。

---

## 8. 未找到项与搜索关键字记录

| 任务要求 | 结论 | 搜过的关键字（`1.chunk.js` / `0.chunk.js`） |
| --- | --- | --- |
| `PcolDyIBLMaterial.radianceTexture` / `irradianceTexture` | **未找到**，本类没有这两个属性；radiance/irradiance 全部来自 `lightProbeManager` 的贴图与全局 sampler | `radianceTexture`, `irradianceTexture`, `irradianceMap` |
| `PcolDyIBLMaterial.environmentTexture` / `occlusionTexture` / `normalTexture` / `baseTexture` / `metallic` / `metallicRoughnessTexture` | **不在本类**，只出现在 `FrameMat`（`PBRMetallicRoughnessMaterial`） | 同上，命中位置均在 8623–9036（`buildFrame`） |
| `PcolDyIBLMaterial` 的 `metallic` 属性 | **未找到**（只有 `reflectivityColor` + `roughness`） | `metallic`, `metallicRoughnessTexture` |
| `CubeMapToSphericalPolynomialTools` / 球谐系数 | Pcol 路径**完全没有**；只有 stock `HDRCubeTexture` 用（`_generateHarmonics`，本作 `frame-ref` 传的 `generateHarmonics=false`） | `CubeMapToSphericalPolynomialTools`, `sphericalPolynomial`, `_generateHarmonics` |
| `HDRTools` 在 `1.chunk.js` 的实现 | **不在**，只有 2 处调用；实现在 `0.chunk.js:1327856–1331600` | `HDRTools`, `RGBE`, `LEDexp`→`Ldexp` |
| `PcolDyIBLMaterial` 的顶点/片元 GLSL | **找到**，5 个字符串全量抄录于 §1.7 | `pcolDyIBL`, `ShadersStore`, `IncludesShadersStore`, `void main`, `gl_FragColor`, `textureCubeLodEXT` |
| 线性的 `toGammaSpace` / `toLinearSpace` / `environmentRadianceOcclusion` 定义 | 在引擎内建 include（`helperFunctions` / `pbrFunctions`）里，不在游戏包 | `toGammaSpace(vec3`, `toLinearSpace(vec3`, `environmentRadianceOcclusion` |
| `assets/shader/*.fx` 里是否有 pcol 着色器 | **没有**，那 4 个 `.fx` 是 `planebatch` / `powerview`，与 IBL 无关 | 目录枚举 |

### 复刻时的落地检查清单

1. 复制 §1.7 的 **5 个** GLSL 字符串到 `Effect.ShadersStore` / `Effect.IncludesShadersStore`（名字必须一字不差：`pcolDyIBL` + `VertexShader`/`PixelShader`/`FragmentDeclaration`/`UboDeclaration`/`VertexDeclaration`）。
2. 实现 `PcolCubeMapDataManager`（含 `/\.hdr$/` 判定 + `RGBE_ReadHeader` / `RGBE_ReadPixels_RLE` / 条带切分）。
3. 实现 `PcolHdrCubeTexture`（惰性 `__initInternalTexture` + `createRawCubeTexture`）。
4. 实现 `PcolLightProbeManager` 一族（探针网格、8 角权重、AABB/DYAO）。
5. 资产：1 张 radiance 条带（6 面 × 256²，竖直堆叠）+ 每层 1 张 irradiance 条带（6 面竖直堆叠 × 15 帧水平并排）；面序建议按 `right,left,up,down,front,back` 先用已知环境验证。
6. 材质参数照抄球体用法：`roughness=0.1`、`reflectivityColor=(.04,.04,.04)`、`toneMappingMode=2`、`setLodFallOff(1.5,3,5,2)`、`aoTexture=ballAO`、`freeze()`。
