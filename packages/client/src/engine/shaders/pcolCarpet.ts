/**
 * `PcolCarpetMaterial` 的 GLSL 常量。
 *
 * 🔴 **本文件是生成物，不要手改。**
 *
 * 来源：`docs/11-PcolCarpetMaterial逆向.md`（逐字节从 `1.chunk.js` 反转义得到，
 * 与原版字符串 **EXACT MATCH**）。生成器：`tools/gen_pcol_shaders.mjs`
 *
 * 重新生成：
 * ```bash
 * node tools/gen_pcol_shaders.mjs
 * ```
 *
 * ## 与原版的两处差异（都已在文档 §5.5 记录）
 *
 * 1. 片元着色器「网格无法线」分支里原版**缺一个右括号**。该分支在正常台呢网格上
 *    不会被编译到（网格带 `NORMAL`），这里**修正**为语法正确，避免将来真走到时炸掉。
 * 2. `SPECULARTERM` 在本材质中从未被赋值（原版死代码），这里保留原样以维持
 *    与原版完全一致的行为——即所有高光项都不生效。
 */

/** 顶点着色器（原版 104 行） */
export const PCOL_CARPET_VERTEX = `#include<__decl__pcolCarpetVertex>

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
`;

/** 片元着色器（原版 213 行） */
export const PCOL_CARPET_FRAGMENT = `#if defined(CHAOTIC) || !defined(NORMAL)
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
`;

/** 顶点声明（`#include<__decl__pcolCarpetVertex>`） */
export const PCOL_CARPET_VERTEX_DECL = `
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
`;

/** 片元声明（`#include<__decl__pcolCarpetFragment>`） */
export const PCOL_CARPET_FRAGMENT_DECL = `uniform vec4 vDiffuseColor;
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
`;

/** UBO 版本声明（支持 uniform buffer 时使用） */
export const PCOL_CARPET_UBO_DECL = `layout(std140,column_major) uniform;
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
`;

/**
 * 把着色器与声明注册进 Babylon 的全局着色器库。
 *
 * ⚠️ 键名必须与原版一致——`createEffect("pcolCarpet", …)` 会据此去找
 * `pcolCarpetVertexShader` / `pcolCarpetPixelShader`，
 * 并把 `#include<__decl__pcolCarpetVertex>` 解析成
 * `pcolCarpetVertexDeclaration`（或 UBO 可用时的 `pcolCarpetUboDeclaration`）。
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
