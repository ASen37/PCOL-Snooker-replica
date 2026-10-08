/**
 * `PcolDyIBLMaterial` 的 GLSL 常量。
 *
 * 🔴 **本文件是生成物，不要手改。**
 *
 * 来源：`docs/12-PcolIBL与HDR逆向.md` §1.7（从 `1.chunk.js` 的
 * `Effect.ShadersStore` / `Effect.IncludesShadersStore` 反转义得到）。
 * 生成器：`tools/gen_pcol_ibl_shaders.mjs`
 *
 * 重新生成：
 * ```bash
 * node tools/gen_pcol_ibl_shaders.mjs
 * ```
 *
 * 生成器会校验五段的**字符数**（2123 / 6679 / 415 / 358 / 413）——字符数相等
 * 即内容逐字节一致；行数按 `split('\n').length` 实测为
 * **101 / 278 / 23 / 20 / 21（合计 443）**。
 *
 * 🔴 **行数与 `docs/12` §1.7 声明的 100 / 277 / 22 / 19 / 20（合计 438）
 * 每段差 1**，原因不是内容不同，而是**统计口径**：文档给的字符数是
 * 「末尾不带换行」的字节数，那个口径下 `split('\n').length` 正好是声明的行数；
 * 这里生成的是 `内容 + '\n'`（= `Effect.ShadersStore` 里字符串「以换行结尾」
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
 * `#include<__decl__pcolDyIBLVertex>` 与 `#include<__decl__pcolDyIBLFragment>`
 * 这两句在 `Effect._processIncludes` 里会被改写（3.2.0 实测）：
 * 名字里含 `__decl__` 时先去掉它，**若引擎支持 Uniform Buffer，
 * `Vertex`/`Fragment` 都被替换成 `Ubo`**，最后再加 `Declaration` 后缀。
 * 于是：
 *
 * - **WebGL2（支持 UBO）**：顶点与片元**都**解析成 `pcolDyIBLUboDeclaration`
 *   这一份 `uniform Material{…}; uniform Scene{…};`；
 * - **WebGL1（不支持 UBO）**：顶点用 `pcolDyIBLVertexDeclaration`、
 *   片元用 `pcolDyIBLFragmentDeclaration`，两者互补且不重复。
 *
 * 所以**三份 declaration 必须全部注册**，少一份就会在对应的那条路径上编译失败。
 * 又因为 `vAABB` 在 UBO 里是 `mat4`、在非 UBO 里是 `mat3`，
 * `buildUniformLayout` 里它必须按 **16** 记长（UBO 布局以 mat4 为准）。
 */

/** 顶点着色器（原版 100 行 / 2123 字符） */
export const PCOL_DY_IBL_VERTEX = `#include<__decl__pcolDyIBLVertex>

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
`;

/** 片元着色器（原版 277 行 / 6679 字符） */
export const PCOL_DY_IBL_FRAGMENT = `#ifdef NORMAL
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
`;

/**
 * 非 UBO 路径的顶点声明（`#include<__decl__pcolDyIBLVertex>`）。
 *
 * ⚠️ 首行是 `uniform mat4 viewProjection;`——`docs/12` §1.7.5 的开头那个空行
 * 是 markdown 围栏的排版，**不属于源码**（已由生成器裁掉）。
 */
export const PCOL_DY_IBL_VERTEX_DECL = `uniform mat4 viewProjection;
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
`;

/** 非 UBO 路径的片元声明（`#include<__decl__pcolDyIBLFragment>`） */
export const PCOL_DY_IBL_FRAGMENT_DECL = `uniform vec4 vDiffuseColor;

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
`;

/** UBO 路径声明（WebGL2 下顶点与片元共用这一份） */
export const PCOL_DY_IBL_UBO_DECL = `layout(std140,column_major) uniform;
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
`;

/**
 * 把 5 段 GLSL 注册进 Babylon 的全局着色器库。
 *
 * ⚠️ 键名必须与原版一字不差：`createEffect("pcolDyIBL", …)` 会据此去找
 * `pcolDyIBLVertexShader` / `pcolDyIBLPixelShader`，并把 `__decl__` 那两句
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
