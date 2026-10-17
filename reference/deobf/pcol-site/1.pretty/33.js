const s = require(/*webcrack:missing*/"./11.js");
s.Effect.ShadersStore.pcolDyIBLVertexShader = "#include<__decl__pcolDyIBLVertex>\n\nattribute vec3 position;\n#ifdef NORMAL\nattribute vec3 normal;\n#endif\n#ifdef UV1\nattribute vec2 uv;\n#endif\n#ifdef UV2\nattribute vec2 uv2;\n#endif\n#ifdef VERTEXCOLOR\nattribute vec4 color;\n#endif\n\n#include<instancesDeclaration>\n#ifdef MAINUV1\nvarying vec2 vMainUV1;\n#endif\n#ifdef MAINUV2\nvarying vec2 vMainUV2;\n#endif\n#if defined(DIFFUSE) && DIFFUSEDIRECTUV == 0\nvarying vec2 vDiffuseUV;\n#endif\n#if defined(AO) && AODIRECTUV == 0\nvarying vec2 vAoUV;\n#endif\n#if defined(REFLECTIVITYROUGHNESS) && REFLECTIVITYROUGHNESSDIRECTUV == 0\nvarying vec2 vReflectivityRoughnessUV;\n#endif\n\nvarying vec3 vPositionW;\n#ifdef NORMAL\nvarying vec3 vNormalW;\n#endif\n#ifdef VERTEXCOLOR\nvarying vec4 vColor;\n#endif\n#ifdef USELODFALLOFF\nuniform vec4 vEyePosition;\nvarying float vLodFallOffFactor;\n#endif\n#include<clipPlaneVertexDeclaration>\nvoid main(void) {\n#include<instancesVertex>\ngl_Position=viewProjection*finalWorld*vec4(position,1.0);\nvec4 worldPos=finalWorld*vec4(position,1.0);\nvPositionW=vec3(worldPos);\n#ifdef NORMAL\nvNormalW=normalize(vec3(finalWorld*vec4(normal,0.0)));\n#endif\n\n#ifndef UV1\nvec2 uv=vec2(0.,0.);\n#endif\n#ifndef UV2\nvec2 uv2=vec2(0.,0.);\n#endif\n#ifdef MAINUV1\nvMainUV1=uv;\n#endif\n#ifdef MAINUV2\nvMainUV2=uv2;\n#endif\n#if defined(DIFFUSE) && DIFFUSEDIRECTUV == 0\nif (vDiffuseInfos.x == 0.){\nvDiffuseUV=vec2(diffuseMatrix*vec4(uv,1.0,0.0));\n}else{\nvDiffuseUV=vec2(diffuseMatrix*vec4(uv2,1.0,0.0));\n}\n#endif\n#if defined(AO) && AODIRECTUV == 0\nif (vAoInfos.x == 0.){\nvAoUV=vec2(aoMatrix*vec4(uv,1.0,0.0));\n}else{\nvAoUV=vec2(aoMatrix*vec4(uv2,1.0,0.0));\n}\n#endif\n#if defined(REFLECTIVITYROUGHNESS) && REFLECTIVITYROUGHNESSDIRECTUV == 0\nif (vReflectivityRoughnessInfos.x == 0.){\nvReflectivityRoughnessUV=vec2(reflectivityRoughnessMatrix*vec4(uv,1.0,0.0));\n}else{\nvReflectivityRoughnessUV=vec2(reflectivityRoughnessMatrix*vec4(uv2,1.0,0.0));\n}\n#endif\n#ifdef USELODFALLOFF\nfloat dis=distance(vPositionW,vEyePosition.xyz);\n\nvLodFallOffFactor=clamp( (dis-vLodFallOff.x)/vLodFallOff.y,0.0,1.0);\n#endif\n\n#include<clipPlaneVertex>\n\n#ifdef VERTEXCOLOR\nvColor=color;\n#endif\n#include<pointCloudVertex>\n}\n";
s.Effect.ShadersStore.pcolDyIBLPixelShader = "#ifdef NORMAL\n#extension GL_OES_standard_derivatives : enable\n#endif\n#ifdef LODBASEDMICROSURFACE\n#extension GL_EXT_shader_texture_lod : enable\n#endif\nprecision highp float;\n#include<__decl__pcolDyIBLFragment>\n\nuniform vec4 vEyePosition;\n#if defined(IRRADIANCE) || defined(DYAO)\n\nuniform float vDynamicRatios[9];\n#endif\n\nvarying vec3 vPositionW;\n#ifdef NORMAL\nvarying vec3 vNormalW;\n#endif\n#ifdef VERTEXCOLOR\nvarying vec4 vColor;\n#endif\n#ifdef MAINUV1\nvarying vec2 vMainUV1;\n#endif\n#ifdef MAINUV2\nvarying vec2 vMainUV2;\n#endif\n#ifdef USELODFALLOFF\nvarying float vLodFallOffFactor;\n#endif\n\n#include<helperFunctions>\n#include<pbrFunctions>\n\n#ifdef DIFFUSE\n#if DIFFUSEDIRECTUV == 1\n#define vDiffuseUV vMainUV1\n#elif DIFFUSEDIRECTUV == 2\n#define vDiffuseUV vMainUV2\n#else\nvarying vec2 vDiffuseUV;\n#endif\nuniform sampler2D diffuseSampler;\n#endif\n#ifdef AO\n#if AODIRECTUV == 10\nuniform samplerCube aoSampler;\n#else\nuniform sampler2D aoSampler;\n#if AODIRECTUV == 1\n#define vAoUV vMainUV1\n#elif AODIRECTUV == 2\n#define vAoUV vMainUV2\n#else\nvarying vec2 vAoUV;\n#endif\n#endif\n#endif\n#define sampleCube(s,c) textureCube(s,c)\n#ifdef LODBASEDMICROSURFACE\n#define sampleCubeLod(s,c,l) textureCubeLodEXT(s,c,l)\n#endif\n\n#ifdef IRRADIANCE\nuniform samplerCube iradSampler0;\nuniform samplerCube iradSampler1;\nuniform samplerCube iradSampler2;\nuniform samplerCube iradSampler3;\nuniform samplerCube iradSampler4;\nuniform samplerCube iradSampler5;\nuniform samplerCube iradSampler6;\nuniform samplerCube iradSampler7;\n#endif\n\n#ifdef RADIANCE\nuniform samplerCube radSampler;\n#endif\n#ifdef ENVIRONMENTBRDF\nuniform sampler2D environmentBrdfSampler;\n#endif\n#ifdef REFLECTIVITYROUGHNESS\n#if REFLECTIVITYROUGHNESSDIRECTUV == 1\n#define vReflectivityRoughnessUV vMainUV1\n#elif REFLECTIVITYROUGHNESSDIRECTUV == 2\n#define vReflectivityRoughnessUV vMainUV2\n#else\nvarying vec2 vReflectivityRoughnessUV;\n#endif\nuniform sampler2D reflectivityRoughnessSampler;\n#endif\n#include<clipPlaneFragmentDeclaration>\n\n\n\n\n\n\nvec3 fresnelSchlickRoughness(float cosTheta,vec3 F0,float roughness){\nreturn F0+(max(vec3(1.0-roughness),F0)-F0)*pow(1.0-cosTheta,5.0);\n}\n\n\nvec3 toneMappingACES( vec3 color) {\nconst float A=2.51;\nconst float B=0.03;\nconst float C=2.43;\nconst float D=0.59;\nconst float E=0.14;\nreturn (color*(A*color+B))/(color*(C*color+D)+E);\n}\nvoid main(void) {\n#include<clipPlaneFragment>\n\nvec3 viewDirectionW=normalize(vEyePosition.xyz-vPositionW);\n\n\n#ifdef NORMAL\nvec3 normalW=normalize(vNormalW)*-vEyePosition.w;\n#else\n\nvec3 normalW=normalize(cross(dFdx(vPositionW),dFdy(vPositionW)))*-vEyePosition.w;\n#endif\n\n\nvec3 surfaceAlbedo=vDiffuseColor.rgb;\nfloat alpha=vDiffuseColor.a;\n#ifdef DIFFUSE\nvec4 baseDiffuseTexture=texture2D(diffuseSampler,vDiffuseUV);\n#ifdef ALPHATEST\nalpha*=baseDiffuseTexture.a;\n#endif\nsurfaceAlbedo*=toLinearSpace(baseDiffuseTexture.rgb);\nsurfaceAlbedo*=vDiffuseInfos.y;\n#endif\n\n\n#ifdef VERTEXCOLOR\nsurfaceAlbedo*=vColor.rgb;\n#ifdef VERTEXALPHA\nalpha*=vColor.a;\n#endif\n#endif\n\n\n#ifdef ALPHATEST\nif (alpha<=0.4)discard;\n#endif\n\n\nfloat NdotVUnclamped=dot( normalW,viewDirectionW ); \nfloat NdotV=max(NdotVUnclamped,0.0); \nfloat roughness=vReflectivity.a;\n#ifdef REFLECTIVITYROUGHNESS\nvec4 specularRoughness=texture2D(reflectivityRoughnessSampler,vReflectivityRoughnessUV);\nroughness*=1.0-specularRoughness.a;\nvec3 F0=specularRoughness.rgb;\n#else\nvec3 F0=vReflectivity.rgb;\n#endif\nvec3 F=fresnelSchlickRoughness( NdotV,F0,roughness);\n\n#ifdef RADIANCE\nvec3 radCoords=reflect(-1.*viewDirectionW,normalW);\n#ifdef USEPARALLAXCORRECTION\nvec3 localPos=vPositionW-vAABB[0].xyz;\nvec3 intersect1=(vAABB[2].xyz-localPos)/radCoords;\nvec3 intersect2=(vAABB[1].xyz-localPos)/radCoords;\nvec3 intersect=max(intersect1,intersect2);\nfloat dis=min(min(intersect.x,intersect.y),intersect.z);\n\nintersect=vPositionW+radCoords*dis;\nradCoords=intersect-vAABB[0].xyz;\n#endif\n#ifdef LODBASEDMICROSURFACE\n#ifdef USERADIANCELODROUGHNESS\nfloat radLod=log2(vLightProbeInfos.x*roughness*roughness);\n#else\nfloat radLod=0.0;\n#endif\n#ifdef USELODFALLOFF\nradLod+=vLodFallOffFactor*vLodFallOff.z;\n#endif\nvec3 radiance=sampleCubeLod(radSampler,radCoords,radLod).rgb;\n#else\nvec3 radiance=sampleCube(radSampler,radCoords ).rgb;\n#endif\nradiance*=vLightProbeInfos.y;\n#else\nvec3 radiance=vec3(0.0);\n#endif\n\n\n\n#ifdef IRRADIANCE\nvec3 irradiance=vec3(0.0);\n#ifdef LODBASEDMICROSURFACE\n#ifdef USELODFALLOFF\nfloat lmLOD=vLodFallOffFactor*vLodFallOff.w;\n#else\nfloat lmLOD=0.;\n#endif\n\n\n\n\nirradiance+=sampleCubeLod( iradSampler0,normalW,lmLOD).rgb*vDynamicRatios[0];\nirradiance+=sampleCubeLod( iradSampler1,normalW,lmLOD).rgb*vDynamicRatios[1];\nirradiance+=sampleCubeLod( iradSampler4,normalW,lmLOD).rgb*vDynamicRatios[4];\nirradiance+=sampleCubeLod( iradSampler5,normalW,lmLOD).rgb*vDynamicRatios[5];\nif( vDynamicRatios[2]>=0.) {\nirradiance+=sampleCubeLod( iradSampler2,normalW,lmLOD).rgb*vDynamicRatios[2];\nirradiance+=sampleCubeLod( iradSampler3,normalW,lmLOD).rgb*vDynamicRatios[3];\nirradiance+=sampleCubeLod( iradSampler6,normalW,lmLOD).rgb*vDynamicRatios[6];\nirradiance+=sampleCubeLod( iradSampler7,normalW,lmLOD).rgb*vDynamicRatios[7];\n}\n#else\nirradiance+=sampleCube( iradSampler0,normalW).rgb*vDynamicRatios[0];\nirradiance+=sampleCube( iradSampler1,normalW).rgb*vDynamicRatios[1];\nirradiance+=sampleCube( iradSampler4,normalW).rgb*vDynamicRatios[4];\nirradiance+=sampleCube( iradSampler5,normalW).rgb*vDynamicRatios[5];\nif( vDynamicRatios[2]>=0. ) {\nirradiance+=sampleCube( iradSampler2,normalW).rgb*vDynamicRatios[2];\nirradiance+=sampleCube( iradSampler3,normalW).rgb*vDynamicRatios[3];\nirradiance+=sampleCube( iradSampler6,normalW).rgb*vDynamicRatios[6];\nirradiance+=sampleCube( iradSampler7,normalW).rgb*vDynamicRatios[7];\n}\n#endif\nirradiance=mix( vec3(1.0),irradiance,vLightProbeInfos.z);\n#else\n\nvec3 irradiance=vec3(0.6);\n#endif\n\n\nvec3 brdf=vec3(0.0);\n#ifdef ENVIRONMENTBRDF\nvec2 envBRDF=texture2D( environmentBrdfSampler,vec2(NdotV,roughness) ).xy;\nbrdf=F*envBRDF.x+envBRDF.y;\n#endif\n\n\n#ifdef AO\n#if AODIRECTUV == 10\nfloat ao=textureCube(aoSampler,normalW).r;\n#else\nfloat ao=toLinearSpace( texture2D(aoSampler,vAoUV).rgb).r;\n#endif\n#ifdef DYAO\nao=mix(1.0,ao,vAoInfos.y*vDynamicRatios[8] );\n\n#else\nao=mix(1.0,ao,vAoInfos.y );\n#endif\nbrdf*=environmentRadianceOcclusion(ao,NdotVUnclamped);\n#else\nfloat ao=1.0;\n#endif\n\n\nvec3 diffuse=surfaceAlbedo*irradiance*(1.0-F)*ao;\nvec3 specular=brdf*radiance*ao;\nvec3 final=diffuse+specular;\n\n#if TONEMAPPINGMODE == 3\nfinal=toneMappingACES( final );\n#elif TONEMAPPINGMODE == 2\nconst float tonemappingCalibration=1.590579;\nfinal=1.0-exp2(-tonemappingCalibration*final);\n#elif TONEMAPPINGMODE == 1\nfinal=final/(final+vec3(1.0));\n#endif\n\nfinal=toGammaSpace( final );\ngl_FragColor=vec4( final,alpha );\n\n}\n";
s.Effect.IncludesShadersStore.pcolDyIBLFragmentDeclaration = "uniform vec4 vDiffuseColor;\n\n#ifdef DIFFUSE\nuniform vec2 vDiffuseInfos;\n#endif\n#ifdef AO\nuniform vec2 vAoInfos;\n#endif\n#ifdef REFLECTIVITYROUGHNESS\nuniform vec2 vReflectivityRoughnessInfos;\n#endif\n#ifdef USELODFALLOFF\nuniform vec4 vLodFallOff;\n#endif\nuniform vec4 vLightProbeInfos;\nuniform vec4 vReflectivity;\n#ifdef USEPARALLAXCORRECTION\nuniform mat3 vAABB;\n#endif\n#ifdef POINTSIZE\nuniform float pointSize;\n#endif\n";
s.Effect.IncludesShadersStore.pcolDyIBLUboDeclaration = "layout(std140,column_major) uniform;\nuniform Material {\nvec4 vDiffuseColor;\nvec2 vDiffuseInfos;\nmat4 diffuseMatrix;\nvec2 vAoInfos;\nmat4 aoMatrix;\nvec2 vReflectivityRoughnessInfos;\nmat4 reflectivityRoughnessMatrix;\nvec4 vLodFallOff;\nvec4 vLightProbeInfos;\nvec4 vReflectivity;\nmat4 vAABB;\nfloat pointSize;\n};\nuniform Scene {\nmat4 viewProjection;\nmat4 view;\n};\n";
s.Effect.IncludesShadersStore.pcolDyIBLVertexDeclaration = "\nuniform mat4 viewProjection;\nuniform mat4 view;\n#ifdef DIFFUSE\nuniform mat4 diffuseMatrix;\nuniform vec2 vDiffuseInfos;\n#endif\n#ifdef AO\nuniform mat4 aoMatrix;\nuniform vec2 vAoInfos;\n#endif\n#ifdef REFLECTIVITYROUGHNESS\nuniform mat4 reflectivityRoughnessMatrix;\nuniform vec2 vReflectivityRoughnessInfos; \n#endif\n#ifdef USELODFALLOFF\nuniform vec4 vLodFallOff;\n#endif\n#ifdef POINTSIZE\nuniform float pointSize;\n#endif";
var n;
var r = this && this.__extends || (n = Object.setPrototypeOf || {
  __proto__: []
} instanceof Array && function (t, e) {
  t.__proto__ = e;
} || function (t, e) {
  for (var i in e) {
    if (e.hasOwnProperty(i)) {
      t[i] = e[i];
    }
  }
}, function (t, e) {
  function i() {
    this.constructor = t;
  }
  n(t, e);
  t.prototype = e === null ? Object.create(e) : (i.prototype = e.prototype, new i());
});
var a = this && this.__decorate || function (t, e, i, s) {
  var n;
  var r = arguments.length;
  var a = r < 3 ? e : s === null ? s = Object.getOwnPropertyDescriptor(e, i) : s;
  if (typeof Reflect == "object" && typeof Reflect.decorate == "function") {
    a = Reflect.decorate(t, e, i, s);
  } else {
    for (var o = t.length - 1; o >= 0; o--) {
      if (n = t[o]) {
        a = (r < 3 ? n(a) : r > 3 ? n(e, i, a) : n(e, i)) || a;
      }
    }
  }
  if (r > 3 && a) {
    Object.defineProperty(e, i, a);
  }
  return a;
};
(function (t) {
  var e = function (t) {
    function e() {
      var e = t.call(this) || this;
      e.MAINUV1 = false;
      e.MAINUV2 = false;
      e.DIFFUSE = false;
      e.DIFFUSEDIRECTUV = 0;
      e.AO = false;
      e.AODIRECTUV = 0;
      e.DYAO = false;
      e.REFLECTIVITYROUGHNESS = false;
      e.REFLECTIVITYROUGHNESSDIRECTUV = 0;
      e.TONEMAPPINGMODE = 0;
      e.RADIANCE = false;
      e.IRRADIANCE = false;
      e.USEPARALLAXCORRECTION = false;
      e.USELODFALLOFF = false;
      e.USERADIANCELODROUGHNESS = false;
      e.LODBASEDMICROSURFACE = false;
      e.ENVIRONMENTBRDF = false;
      e.CLIPPLANE = false;
      e.ALPHATEST = false;
      e.DEPTHPREPASS = false;
      e.POINTSIZE = false;
      e.NORMAL = false;
      e.UV1 = false;
      e.UV2 = false;
      e.VERTEXCOLOR = false;
      e.VERTEXALPHA = false;
      e.INSTANCES = false;
      e.PBR = true;
      e.USEPHYSICALLIGHTFALLOFF = true;
      e.rebuild();
      return e;
    }
    r(e, t);
    e.prototype.reset = function () {
      t.prototype.reset.call(this);
      this.PBR = true;
      this.USEPHYSICALLIGHTFALLOFF = true;
    };
    return e;
  }(t.MaterialDefines);
  var i = function (i) {
    function s(e, s, n = null) {
      var r = i.call(this, e, s) || this;
      r._environmentBRDFTexture = null;
      r._diffuseColor = new t.Color3(1, 1, 1);
      r._lastBindedLPGroupId = -1;
      r._lightProbeManager = null;
      r._reflectivityColor = new t.Color3(0.04, 0.04, 0.04);
      r._roughness = 0;
      r.radianceLevel = 1;
      r.irradianceLevel = 1;
      r._toneMappingMode = 1;
      r.useRadianceLodRoughness = false;
      r.lodFallOffFactor = {
        near: 0,
        farSubNear: 0,
        radMax: 0,
        iradMax: 0
      };
      r._lightProbeManager = n;
      r._environmentBRDFTexture = t.TextureTools.GetEnvironmentBRDFTexture(s);
      return r;
    }
    r(s, i);
    s.prototype.setLodFallOff = function (t, e, i, s) {
      this.lodFallOffFactor.near = t;
      this.lodFallOffFactor.farSubNear = e - t;
      this.lodFallOffFactor.radMax = i;
      this.lodFallOffFactor.iradMax = s;
    };
    s.prototype.getClassName = function () {
      return "PcolDyIBLMaterial";
    };
    s.prototype.needAlphaBlending = function () {
      return false;
    };
    s.prototype.needAlphaTesting = function () {
      return false;
    };
    s.prototype.getAlphaTestTexture = function () {
      return null;
    };
    s.prototype.isReadyForSubMesh = function (i, s, n) {
      if (s.effect && this.isFrozen && this._wasPreviouslyReady) {
        return true;
      }
      s._materialDefines ||= new e();
      var r = this.getScene();
      var a = s._materialDefines;
      if (!this.checkReadyOnEveryCall && s.effect && a._renderId === r.getRenderId()) {
        return true;
      }
      var o = this._lightProbeManager;
      var l = r.getEngine();
      a._needNormals = true;
      if (a._areTexturesDirty) {
        a._needUVs = false;
        a.MAINUV1 = false;
        a.MAINUV2 = false;
        if (r.texturesEnabled) {
          if (o) {
            if (!o.isReady()) {
              return false;
            }
            if (o.radianceMap) {
              a.RADIANCE = true;
              a.USERADIANCELODROUGHNESS = this.useRadianceLodRoughness;
            } else {
              a.RADIANCE = false;
              a.USERADIANCELODROUGHNESS = false;
            }
            a.IRRADIANCE = o.hasGroup();
            a.USEPARALLAXCORRECTION = !!o.aabb;
            a.USELODFALLOFF = this.lodFallOffFactor.farSubNear > 0;
          } else {
            a.RADIANCE = false;
            a.USERADIANCELODROUGHNESS = false;
            a.IRRADIANCE = false;
            a.USEPARALLAXCORRECTION = false;
            a.USELODFALLOFF = false;
          }
          if (r.getEngine().getCaps().textureLOD) {
            a.LODBASEDMICROSURFACE = true;
          }
          if (this._diffuseTexture) {
            if (!this._diffuseTexture.isReadyOrNotBlocking()) {
              return false;
            }
            t.MaterialHelper.PrepareDefinesForMergedUV(this._diffuseTexture, a, "DIFFUSE");
          } else {
            a.DIFFUSE = false;
          }
          if (this._aoTexture) {
            if (!this._aoTexture.isReadyOrNotBlocking()) {
              return false;
            }
            a.AO = true;
            if (this._aoTexture.isCube) {
              a.AODIRECTUV = 10;
            } else {
              t.MaterialHelper.PrepareDefinesForMergedUV(this._aoTexture, a, "AO");
            }
            a.DYAO = !!o && !!o.aabb && !!o.aabb.useDyao;
          } else {
            a.AO = false;
            a.AODIRECTUV = 0;
            a.DYAO = false;
          }
          if (this._reflectivityRoughnessTexture) {
            if (!this._reflectivityRoughnessTexture.isReadyOrNotBlocking()) {
              return false;
            }
            t.MaterialHelper.PrepareDefinesForMergedUV(this._reflectivityRoughnessTexture, a, "REFLECTIVITYROUGHNESS");
          } else {
            a.REFLECTIVITYROUGHNESS = false;
          }
          if (this._environmentBRDFTexture) {
            if (!this._environmentBRDFTexture.isReady()) {
              return false;
            }
            a.ENVIRONMENTBRDF = true;
          } else {
            a.ENVIRONMENTBRDF = false;
          }
        } else {
          a.LODBASEDMICROSURFACE = false;
          a.DIFFUSE = false;
          a.AO = false;
          a.DYAO = false;
          a.REFLECTIVITYROUGHNESS = false;
          a.RADIANCE = false;
          a.USERADIANCELODROUGHNESS = false;
          a.IRRADIANCE = false;
          a.USEPARALLAXCORRECTION = false;
          a.USELODFALLOFF = false;
          a.ENVIRONMENTBRDF = false;
        }
        a.TONEMAPPINGMODE = this._toneMappingMode;
      }
      if (a._areMiscDirty) {
        a.POINTSIZE = this.pointsCloud || r.forcePointsCloud;
      }
      if (t.MaterialHelper.PrepareDefinesForAttributes(i, a, true, false, false) && i) {
        if (!l.getCaps().standardDerivatives && !i.isVerticesDataPresent(t.VertexBuffer.NormalKind)) {
          i.createNormals(true);
        }
      }
      t.MaterialHelper.PrepareDefinesForFrameBoundValues(r, l, a, !!n);
      if (a.isDirty) {
        a.markAsProcessed();
        r.resetCachedMaterial();
        var h = new t.EffectFallbacks();
        var c = [t.VertexBuffer.PositionKind];
        if (a.NORMAL) {
          c.push(t.VertexBuffer.NormalKind);
        }
        if (a.UV1) {
          c.push(t.VertexBuffer.UVKind);
        }
        if (a.UV2) {
          c.push(t.VertexBuffer.UV2Kind);
        }
        if (a.VERTEXCOLOR) {
          c.push(t.VertexBuffer.ColorKind);
        }
        t.MaterialHelper.PrepareAttributesForInstances(c, a);
        var d = [{
          name: "vDiffuseColor",
          len: 4
        }, {
          name: "vDiffuseInfos",
          len: 2
        }, {
          name: "diffuseMatrix",
          len: 16
        }, {
          name: "vAoInfos",
          len: 2
        }, {
          name: "aoMatrix",
          len: 16
        }, {
          name: "vReflectivityRoughnessInfos",
          len: 2
        }, {
          name: "reflectivityRoughnessMatrix",
          len: 16
        }, {
          name: "vLodFallOff",
          len: 4
        }, {
          name: "vLightProbeInfos",
          len: 4
        }, {
          name: "vReflectivity",
          len: 4
        }, {
          name: "vAABB",
          len: 16
        }, {
          name: "pointSize",
          len: 1
        }];
        var u = ["world", "view", "viewProjection", "vEyePosition", "vFogInfos", "vFogColor", "vClipPlane", "vDynamicRatios"];
        var _ = ["diffuseSampler", "aoSampler", "radSampler", "iradSampler0", "iradSampler1", "iradSampler2", "iradSampler3", "iradSampler4", "iradSampler5", "iradSampler6", "iradSampler7", "reflectivityRoughnessSampler", "environmentBrdfSampler"];
        for (var p = 0, f = d.length; p !== f; ++p) {
          u.push(d[p].name);
        }
        var g = ["Material", "Scene"];
        t.MaterialHelper.PrepareUniformsAndSamplersList({
          uniformsNames: u,
          uniformBuffersNames: g,
          samplers: _,
          defines: a
        });
        s.setEffect(r.getEngine().createEffect("pcolDyIBL", {
          attributes: c,
          uniformsNames: u,
          uniformBuffersNames: g,
          samplers: _,
          defines: a.toString(),
          fallbacks: h,
          onCompiled: this.onCompiled,
          onError: this.onError
        }, l), a);
        this.buildUniformLayout(d);
        if (o) {
          o.watchMesh(i);
        }
      }
      return !!s.effect && !!s.effect.isReady() && (a._renderId = r.getRenderId(), this._wasPreviouslyReady = true, true);
    };
    s.prototype.buildUniformLayout = function (t) {
      for (var e = 0, i = t.length; e !== i; ++e) {
        this._uniformBuffer.addUniform(t[e].name, t[e].len);
      }
      this._uniformBuffer.create();
    };
    s.prototype.bindForSubMesh = function (e, i, s) {
      var n = this.getScene();
      if (s._materialDefines) {
        var r = s.effect;
        if (r) {
          this._activeEffect = r;
          this.bindOnlyWorldMatrix(e);
          var a = this._mustRebind(n, r, i.visibility);
          var o = this._lightProbeManager;
          if (a) {
            this._uniformBuffer.bindToEffect(r, "Material");
            this.bindViewProjection(r);
            if (!this._uniformBuffer.useUbo || !this.isFrozen || !this._uniformBuffer.isSync) {
              if (n.texturesEnabled) {
                if (this._diffuseTexture) {
                  this._uniformBuffer.updateFloat2("vDiffuseInfos", this._diffuseTexture.coordinatesIndex, this._diffuseTexture.level);
                  t.MaterialHelper.BindTextureMatrix(this._diffuseTexture, this._uniformBuffer, "diffuse");
                }
                if (this._aoTexture) {
                  this._uniformBuffer.updateFloat2("vAoInfos", this._aoTexture.coordinatesIndex, this._aoTexture.level);
                  if (!this._aoTexture.isCube) {
                    t.MaterialHelper.BindTextureMatrix(this._aoTexture, this._uniformBuffer, "ao");
                  }
                }
                if (this._reflectivityRoughnessTexture) {
                  this._uniformBuffer.updateFloat2("vReflectivityRoughnessInfos", this._reflectivityRoughnessTexture.coordinatesIndex, this._reflectivityRoughnessTexture.level);
                  t.MaterialHelper.BindTextureMatrix(this._reflectivityRoughnessTexture, this._uniformBuffer, "reflectivityRoughness");
                }
                this._uniformBuffer.updateFloat4("vReflectivity", this._reflectivityColor.r, this._reflectivityColor.g, this._reflectivityColor.b, this._roughness);
                if (o) {
                  if (o.radianceMap) {
                    this._uniformBuffer.updateFloat4("vLightProbeInfos", o.radianceMap.getSize().width, o.radianceLevel * this.radianceLevel, o.irradianceLevel * this.irradianceLevel, 0);
                  } else {
                    this._uniformBuffer.updateFloat4("vLightProbeInfos", 0, o.radianceLevel * this.radianceLevel, o.irradianceLevel * this.irradianceLevel, 0);
                  }
                  if (o.aabb) {
                    this._uniformBuffer.updateMatrix3x3("vAABB", o.aabb.array);
                  }
                }
              }
              if (this.lodFallOffFactor.farSubNear > 0) {
                this._uniformBuffer.updateFloat4("vLodFallOff", this.lodFallOffFactor.near, this.lodFallOffFactor.farSubNear, this.lodFallOffFactor.radMax, this.lodFallOffFactor.iradMax);
              }
              if (this.pointsCloud) {
                this._uniformBuffer.updateFloat("pointSize", this.pointSize);
              }
              this._uniformBuffer.updateColor4("vDiffuseColor", this._diffuseColor, this.alpha * i.visibility);
            }
            if (n.texturesEnabled) {
              if (this._diffuseTexture && t.StandardMaterial.DiffuseTextureEnabled) {
                r.setTexture("diffuseSampler", this._diffuseTexture);
              }
              if (this._aoTexture) {
                r.setTexture("aoSampler", this._aoTexture);
              }
              if (this._reflectivityRoughnessTexture) {
                r.setTexture("reflectivityRoughnessSampler", this._reflectivityRoughnessTexture);
              }
              if (o && o.radianceMap) {
                r.setTexture("radSampler", o.radianceMap);
              }
              if (this._environmentBRDFTexture) {
                r.setTexture("environmentBrdfSampler", this._environmentBRDFTexture);
              }
            }
            t.MaterialHelper.BindClipPlane(r, n);
            var l = n._forcedViewPosition ? n._forcedViewPosition : n._mirroredCameraPosition ? n._mirroredCameraPosition : n.activeCamera.globalPosition;
            var h = n.useRightHandedSystem === (n._mirroredCameraPosition != null);
            r.setFloat4("vEyePosition", l.x, l.y, l.z, h ? -1 : 1);
          }
          if (o) {
            var c = o.getIBLData(i.uniqueId);
            var d = o.hasGroup();
            var u = d || o.aabb && o.aabb.useDyao;
            if (c.isDirty) {
              o.updateDynamicRatios(i, c);
            }
            if (d && (a || c.groupId !== this._lastBindedLPGroupId)) {
              this._lastBindedLPGroupId = c.groupId;
              var _ = o.getGroup(c.groupId).probes;
              r.setTexture("iradSampler0", _[0].texture);
              r.setTexture("iradSampler1", _[1].texture);
              r.setTexture("iradSampler4", _[4].texture);
              r.setTexture("iradSampler5", _[5].texture);
              r.setTexture("iradSampler2", _[2].texture);
              r.setTexture("iradSampler3", _[3].texture);
              r.setTexture("iradSampler6", _[6].texture);
              r.setTexture("iradSampler7", _[7].texture);
            }
            if (u) {
              r.setArray("vDynamicRatios", c.dynamicRatios);
            }
          }
          this._uniformBuffer.update();
          this._afterBind(i, this._activeEffect);
        }
      }
    };
    s.prototype.getAnimatables = function () {
      var t = [];
      if (this._diffuseTexture && this._diffuseTexture.animations && this._diffuseTexture.animations.length > 0) {
        t.push(this._diffuseTexture);
      }
      if (this._aoTexture && this._aoTexture.animations && this._aoTexture.animations.length > 0) {
        t.push(this._aoTexture);
      }
      if (this._reflectivityRoughnessTexture && this._reflectivityRoughnessTexture.animations && this._reflectivityRoughnessTexture.animations.length > 0) {
        t.push(this._reflectivityRoughnessTexture);
      }
      return t;
    };
    s.prototype.getActiveTextures = function () {
      var t = i.prototype.getActiveTextures.call(this);
      if (this._diffuseTexture) {
        t.push(this._diffuseTexture);
      }
      if (this._aoTexture) {
        t.push(this._aoTexture);
      }
      if (this._reflectivityRoughnessTexture) {
        t.push(this._reflectivityRoughnessTexture);
      }
      return t;
    };
    s.prototype.hasTexture = function (t) {
      return !!i.prototype.hasTexture.call(this, t) || this._diffuseTexture === t || this._aoTexture === t || this._reflectivityRoughnessTexture === t;
    };
    s.prototype.dispose = function (t, e) {
      if (e) {
        if (this._diffuseTexture) {
          this._diffuseTexture.dispose();
        }
        if (this._aoTexture) {
          this._aoTexture.dispose();
        }
        if (this._reflectivityRoughnessTexture) {
          this._reflectivityRoughnessTexture.dispose();
        }
        if (this._environmentBRDFTexture && this.getScene()._environmentBRDFTexture !== this._environmentBRDFTexture) {
          this._environmentBRDFTexture.dispose();
        }
      }
      this._lightProbeManager = null;
      i.prototype.dispose.call(this, t, e);
    };
    s.prototype.clone = function (t) {
      throw new Error("PcolDyIBLMaterial no clone implemented");
    };
    a([t.serializeAsTexture("diffuseTexture")], s.prototype, "_diffuseTexture", undefined);
    a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "diffuseTexture", undefined);
    a([t.serializeAsTexture("aoTexture")], s.prototype, "_aoTexture", undefined);
    a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "aoTexture", undefined);
    a([t.serializeAsTexture("reflectivityRoughnessTexture")], s.prototype, "_reflectivityRoughnessTexture", undefined);
    a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "reflectivityRoughnessTexture", undefined);
    a([t.serializeAsColor3("diffuseColor")], s.prototype, "_diffuseColor", undefined);
    a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "diffuseColor", undefined);
    a([t.serializeAsColor3("reflectivity")], s.prototype, "_reflectivityColor", undefined);
    a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "reflectivityColor", undefined);
    a([t.serialize("roughness")], s.prototype, "_roughness", undefined);
    a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "roughness", undefined);
    a([t.serialize("toneMappingMode")], s.prototype, "_toneMappingMode", undefined);
    a([t.expandToProperty("_markAllSubMeshesAsTexturesDirty")], s.prototype, "toneMappingMode", undefined);
    return s;
  }(t.PushMaterial);
  t.PcolDyIBLMaterial = i;
})(s ||= {});
r = this && this.__extends || function () {
  var t = Object.setPrototypeOf || {
    __proto__: []
  } instanceof Array && function (t, e) {
    t.__proto__ = e;
  } || function (t, e) {
    for (var i in e) {
      if (e.hasOwnProperty(i)) {
        t[i] = e[i];
      }
    }
  };
  return function (e, i) {
    function s() {
      this.constructor = e;
    }
    t(e, i);
    e.prototype = i === null ? Object.create(i) : (s.prototype = i.prototype, new s());
  };
}();
(function (t) {
  var e = function (e) {
    function i(i, s, n, r = 0) {
      var a = e.call(this, i) || this;
      a.coordinatesMode = t.Texture.CUBIC_MODE;
      a.isGC = false;
      a.hasAlpha = false;
      a.isCube = true;
      a.gammaSpace = false;
      a.lodGenerationScale = 1;
      a.name = s;
      a.url = n;
      a.dataIndex = r;
      a.__initInternalTexture();
      return a;
    }
    r(i, e);
    i.prototype.__initInternalTexture = function () {
      var e = this.getScene();
      if (e) {
        var i = t.PcolCubeMapDataManager.getInstance().getData(e, this.url, this.dataIndex);
        if (i) {
          var s = e.getEngine();
          this._texture = s.createRawCubeTexture(i.getFaceArray(), i.fsize, t.Engine.TEXTUREFORMAT_RGB, s.getCaps().textureFloat ? t.Engine.TEXTURETYPE_FLOAT : t.Engine.TEXTURETYPE_UNSIGNED_INT, true, false, t.Texture.TRILINEAR_SAMPLINGMODE);
          this._texture.isReady = true;
        }
      }
    };
    i.prototype.isReady = function () {
      if (!this._texture) {
        this.__initInternalTexture();
      }
      return e.prototype.isReady.call(this);
    };
    i.prototype.clone = function () {
      throw new Error("PcolHdrCubeTexture no clone implemented");
    };
    i.prototype.dispose = function () {
      if (!this.isGC) {
        this.isGC = true;
        e.prototype.dispose.call(this);
      }
    };
    return i;
  }(t.BaseTexture);
  t.PcolHdrCubeTexture = e;
})(s ||= {});
(function (t) {
  var e = function () {
    function t(t) {
      this._faceDatas = [];
      this.fsize = t;
      for (var e = 0; e < 6; ++e) {
        this._faceDatas[e] = new Float32Array(t * t * 3);
      }
    }
    t.prototype.getFaceData = function (t) {
      return this._faceDatas[t];
    };
    t.prototype.getFaceArray = function () {
      return this._faceDatas;
    };
    return t;
  }();
  t.PcolCubeMapData = e;
  var i = function () {
    function i() {
      this._cachedDatas = {};
      this._pendingDatas = {};
      if (i._sharedInstance) {
        throw new Error("PcolCubeMapDataManager should be singleton");
      }
    }
    i.tmpCanvas = function () {
      i._tmpCanvas ||= document.createElement("canvas");
      return i._tmpCanvas;
    };
    i.getInstance = function () {
      i._sharedInstance ||= new i();
      return i._sharedInstance;
    };
    i.prototype.getData = function (t, e, i = 0, s = false) {
      var n = this._cachedDatas[e];
      if (n) {
        if (i >= n.length || i < 0) {
          i = 0;
        }
        return n[i];
      } else {
        if (!s && !this._pendingDatas[e]) {
          this.__loadAndCache(t, e);
        }
        return null;
      }
    };
    i.prototype.getDataLen = function (t) {
      var e = this._cachedDatas[t];
      if (e) {
        return e.length;
      } else {
        return 0;
      }
    };
    i.prototype.clear = function () {
      this._cachedDatas = {};
      this._pendingDatas = {};
    };
    i.prototype.__loadAndCache = function (e, i) {
      this._pendingDatas[i] = true;
      var s = this;
      if (/\.hdr$/.test(i)) {
        t.Tools.LoadFile(i, function (t) {
          if (s._pendingDatas[i]) {
            s.__parseAndCacheHdrData(t, i);
          }
        }, undefined, e.database, true, undefined);
      } else {
        t.Tools.LoadImage(i, function (t) {
          if (s._pendingDatas[i]) {
            s.__parseAndCacheLdrData(t, i);
          }
        }, function (t, e) {
          if (t) {
            throw new Error(t);
          }
          if (e) {
            throw e;
          }
        }, e.database);
      }
    };
    i.prototype.__parseAndSaveCubeMapDatas = function (t, i, s, n, r, a, o) {
      var l = n / 6;
      var h = s / l;
      if (h < 1 || h !== Math.floor(h) || l !== Math.floor(l)) {
        throw new Error("data size error: " + t);
      }
      var c = [];
      for (var d = 0, u = h; d < u; ++d) {
        var _ = new e(l);
        for (var p = 0; p < 6; ++p) {
          var f = _.getFaceData(p);
          for (var g = 0; g < l; ++g) {
            var m = g * l;
            var y = (g + l * p) * s + d * l;
            for (var v = 0; v < l; ++v) {
              var b = m + v;
              var x = y + v;
              f[b * 3] = Math.pow(i[r * x] / a, o);
              f[b * 3 + 1] = Math.pow(i[r * x + 1] / a, o);
              f[b * 3 + 2] = Math.pow(i[r * x + 2] / a, o);
            }
          }
        }
        c[d] = _;
      }
      this._cachedDatas[t] = c;
      this._pendingDatas[t] = false;
    };
    i.prototype.__parseAndCacheHdrData = function (e, i) {
      var s = new Uint8Array(e);
      var n = t.HDRTools.RGBE_ReadHeader(s);
      var r = t.HDRTools.RGBE_ReadPixels(s, n);
      this.__parseAndSaveCubeMapDatas(i, r, n.width, n.height, 3, 1, 1);
    };
    i.prototype.__parseAndCacheLdrData = function (t, e) {
      var s = t.width;
      var n = t.height;
      var r = i.tmpCanvas();
      r.width = s;
      r.height = n;
      var a = r.getContext("2d");
      if (!a) {
        throw new Error("No canvas2D support");
      }
      a.clearRect(0, 0, s, n);
      a.drawImage(t, 0, 0);
      this.__parseAndSaveCubeMapDatas(e, a.getImageData(0, 0, s, n).data, s, n, 4, 255, 2.2);
    };
    return i;
  }();
  t.PcolCubeMapDataManager = i;
})(s ||= {});
r = this && this.__extends || function () {
  var t = Object.setPrototypeOf || {
    __proto__: []
  } instanceof Array && function (t, e) {
    t.__proto__ = e;
  } || function (t, e) {
    for (var i in e) {
      if (e.hasOwnProperty(i)) {
        t[i] = e[i];
      }
    }
  };
  return function (e, i) {
    function s() {
      this.constructor = e;
    }
    t(e, i);
    e.prototype = i === null ? Object.create(i) : (s.prototype = i.prototype, new s());
  };
}();
(function (t) {
  var e = function (t) {
    function e(e, i, s, n = null) {
      var r = t.call(this, e, i, s) || this;
      r.texture = n;
      return r;
    }
    r(e, t);
    e.prototype.dispose = function () {
      if (this.texture) {
        this.texture.dispose();
        this.texture = null;
      }
    };
    return e;
  }(t.Vector3);
  t.PcolLightProbe = e;
})(s ||= {});
(function (t) {
  var e = function () {
    function e(i, s) {
      this.left = null;
      this.right = null;
      this.front = null;
      this.back = null;
      this.size = new t.Vector3(0, 0, 0);
      this.id = i;
      this.probes = s;
      this.size.copyFromFloats(s[1].x - s[0].x, s[3].y - s[0].y, s[4].z - s[0].z);
      if (!e.validate(this)) {
        console.error("Invalid cube: id " + i);
        this.log();
        throw new Error("Invalid cube: id " + i);
      }
    }
    e.prototype.release = function () {
      this.probes.length = 0;
      this.left = null;
      this.right = null;
      this.front = null;
      this.back = null;
    };
    e.prototype.log = function (t = null) {
      var e;
      var i;
      var s = "";
      var n = this.probes;
      if (n) {
        if (t) {
          e = 0;
          i = t.length;
          for (; e !== i; ++e) {
            var r = t[e];
            s += r + ": " + n[r].x + "|" + n[r].y + "|" + n[r].z + "\n";
          }
        } else {
          e = 0;
          i = n.length;
          for (; e !== i; ++e) {
            s += e + ": " + n[e].x + "|" + n[e].y + "|" + n[e].z + "\n";
          }
        }
        console.log(s + "\nsize: {" + this.size.x + "," + this.size.y + "," + this.size.z + "}");
      } else {
        console.log("NO probes...");
      }
    };
    e.validate = function (t) {
      var e = t.probes;
      var i = 0.000001;
      var s = t.size;
      return !!e && !(s.x < i) && !(Math.abs(e[2].x - e[3].x - s.x) > i) && !(Math.abs(e[6].x - e[7].x - s.x) > i) && !(Math.abs(e[5].x - e[4].x - s.x) > i) && !(s.y < i) && !(Math.abs(e[2].y - e[1].y - s.y) > i) && !(Math.abs(e[6].y - e[5].y - s.y) > i) && !(Math.abs(e[7].y - e[4].y - s.y) > i) && !(s.z < i) && !(Math.abs(e[5].z - e[1].z - s.z) > i) && !(Math.abs(e[6].z - e[2].z - s.z) > i) && !(Math.abs(e[7].z - e[3].z - s.z) > i);
    };
    return e;
  }();
  t.PcolLightProbeGroupCube = e;
})(s ||= {});
(function (t) {
  var e = function () {
    return function (t, e, i) {
      this.array = new Float32Array(9);
      this.useDyao = false;
      this.aoCenter = 1;
      this.aoOffset = 0;
      this.aoRangeY = 0;
      this.aoRangeXZSq = 0;
      var s = this.array;
      s[0] = t[0];
      s[1] = t[1];
      s[2] = t[2];
      s[3] = e[0] - t[0];
      s[4] = e[1] - t[1];
      s[5] = e[2] - t[2];
      s[6] = i[0] - t[0];
      s[7] = i[1] - t[1];
      s[8] = i[2] - t[2];
      this.aoRangeY = s[7];
      var n = (i[0] - e[0]) * 0.5;
      var r = (i[2] - e[2]) * 0.5;
      this.aoRangeXZSq = n * n + r * r;
    };
  }();
  t.PcolLightProbeAABB = e;
  var i = function () {
    function i(i, s, n, r) {
      var a = this;
      this._isReady = false;
      this.radianceLevel = 1;
      this.radianceMap = null;
      this.irradianceLevel = 1;
      this._probes = [];
      this._groups = [];
      this._cachedIBLDatas = Object.create(null);
      this.aabb = null;
      this._id = r.id;
      this._onMeshTransformDirty = function (t) {
        a.getIBLData(t.uniqueId).isDirty = true;
      };
      this._onMeshDisposed = function (t) {
        a.deleteIBLData(t.uniqueId);
      };
      if (s && s.length) {
        this.radianceMap = new t.PcolHdrCubeTexture(i, this._id + "-r", s);
      } else {
        this.radianceMap = null;
      }
      if (r.aabbPosition && r.aabbSizeMin && r.aabbSizeMax) {
        this.aabb = new e(r.aabbPosition, r.aabbSizeMin, r.aabbSizeMax);
        if (r.aabbAO) {
          this.aabb.aoCenter = r.aabbAO[0];
          this.aabb.aoOffset = r.aabbAO[1] - r.aabbAO[0];
          this.aabb.aoRangeY = r.aabbAO[2];
          this.aabb.useDyao = true;
        }
      } else {
        this.aabb = null;
      }
      var o;
      var l = r.lpx;
      var h = r.lpy;
      var c = r.lpz;
      if (l && l.length !== 0 && h && c && c.length !== 0 && n && n.length !== 0) {
        if (h.length !== 2) {
          throw new Error("Invalid config: Length of py not 2");
        }
        var d = this._probes;
        var u = this._groups;
        for (var _ = 0, p = h.length; _ !== p; ++_) {
          var f = n[_];
          var g = 0;
          for (var m = 0, y = c.length; m !== y; ++m) {
            for (var v = 0, b = l.length; v !== b; ++v) {
              o = new t.PcolHdrCubeTexture(i, this._id + "-i" + g, f, g++);
              d.push(new t.PcolLightProbe(l[v], h[_], c[m], o));
            }
          }
        }
        var x;
        var S;
        var C;
        var I;
        var T;
        var A = l.length - 1;
        var E = c.length - 1;
        var w = l.length * c.length;
        var R = A * E;
        for (var k = 0, P = R; k !== P; ++k) {
          I = (C = (S = (x = k + Math.floor(k / A)) + 1) + A) + 1;
          T = new t.PcolLightProbeGroupCube(k, [d[x], d[S], d[S + w], d[x + w], d[C], d[I], d[I + w], d[C + w]]);
          u.push(T);
        }
        k = 0;
        P = R;
        for (; k !== P; ++k) {
          (T = u[k]).right = k - A >= 0 ? u[k - A] : null;
          T.front = k % A < A - 1 ? u[k + 1] : null;
          T.left = k + A < R ? u[k + A] : null;
          T.back = k % A > 0 ? u[k - 1] : null;
        }
      } else {
        this._probes.length = 0;
        this._groups.length = 0;
      }
    }
    Object.defineProperty(i.prototype, "id", {
      get: function () {
        return this._id;
      },
      enumerable: true,
      configurable: true
    });
    i.prototype.hasGroup = function () {
      return this._groups.length > 0;
    };
    i.prototype.getGroup = function (t) {
      return this._groups[t];
    };
    i.prototype.isReady = function () {
      if (!this._isReady) {
        if (this.radianceMap && !this.radianceMap.isReadyOrNotBlocking()) {
          return false;
        }
        var t = this._probes;
        for (var e = 0, i = t.length; e !== i; ++e) {
          var s = t[e].texture;
          if (s && !s.isReadyOrNotBlocking()) {
            return false;
          }
        }
        this._isReady = true;
      }
      return this._isReady;
    };
    i.prototype.dispose = function () {
      this._isReady = false;
      for (var t = 0, e = this._groups.length; t !== e; ++t) {
        this._groups[t].release();
      }
      t = 0;
      e = this._probes.length;
      for (; t !== e; ++t) {
        this._probes[t].dispose();
      }
      this._groups.length = 0;
      this._probes.length = 0;
      if (this.radianceMap) {
        this.radianceMap.dispose();
        this.radianceMap = null;
      }
      this._cachedIBLDatas = Object.create(null);
    };
    i.prototype.watchMesh = function (t) {
      if (!this.getIBLData(t.uniqueId, true)) {
        this.getIBLData(t.uniqueId);
        t.registerAfterWorldMatrixUpdate(this._onMeshTransformDirty);
        t.onDispose = this._onMeshDisposed;
      }
    };
    i.prototype.getIBLData = function (e, i = false) {
      var s = e + "";
      var n = this._cachedIBLDatas[s];
      if (!n && !i) {
        n = new t.PcolIBLMeshData();
        this._cachedIBLDatas[s] = n;
      }
      return n;
    };
    i.prototype.deleteIBLData = function (t) {
      var e = t + "";
      if (this._cachedIBLDatas[e]) {
        delete this._cachedIBLDatas[e];
      }
    };
    i.prototype.updateDynamicRatios = function (t, e) {
      e.isDirty = false;
      var i;
      var s;
      var n = e.dynamicRatios;
      var r = t.position;
      var a = 0;
      if (this._groups.length > 0) {
        var o;
        var l;
        var h;
        var c = 0.00001;
        var d = e.groupId !== -1 ? this._groups[e.groupId] : this._groups[0];
        i = r.x - d.probes[0].x;
        s = r.z - d.probes[0].z;
        if (i < -c) {
          while (d.back && (d = d.back, !((i = r.x - d.probes[0].x) >= -c)));
        } else {
          while (i > d.size.x + c && d.front) {
            d = d.front;
            i = r.x - d.probes[0].x;
          }
        }
        if (s < -c) {
          while (d.right && (d = d.right, !((s = r.z - d.probes[0].z) >= -c)));
        } else {
          while (s > d.size.z + c && d.left) {
            d = d.left;
            s = r.z - d.probes[0].z;
          }
        }
        e.groupId = d.id;
        i /= d.size.x;
        a = (r.y - d.probes[0].y) / d.size.y;
        s /= d.size.z;
        if (i < c) {
          i = 0;
        } else if (i > 1 - c) {
          i = 1;
        }
        if (a < c) {
          a = 0;
        } else if (a > 1 - c) {
          a = 1;
        }
        if (s < c) {
          s = 0;
        } else if (s > 1 - c) {
          s = 1;
        }
        o = 1 - i;
        l = 1 - a;
        h = 1 - s;
        n[0] = o * l * h;
        n[1] = i * l * h;
        n[4] = o * l * s;
        n[5] = i * l * s;
        if (a > c) {
          n[2] = i * a * h;
          n[3] = o * a * h;
          n[6] = i * a * s;
          n[7] = o * a * s;
        } else {
          n[2] = -1;
        }
      }
      var u = this.aabb;
      if (u && u.useDyao) {
        var _ = undefined;
        if ((a = Math.max(0, r.y - u.array[1])) < u.aoRangeY) {
          n[8] = 1 - a / u.aoRangeY;
          _ = (i = r.x - u.array[0]) * i + (s = r.z - u.array[2]) * s;
          n[8] *= u.aoCenter + u.aoOffset * Math.min(1, _ / u.aoRangeXZSq);
        } else {
          n[8] = 0;
        }
      } else {
        n[8] = 1;
      }
    };
    return i;
  }();
  t.PcolLightProbeManager = i;
})(s ||= {});
(function (t) {
  var e = function () {
    return function () {
      this.groupId = -1;
      this.dynamicRatios = new Float32Array(9);
      this.isDirty = false;
      this.isDirty = true;
    };
  }();
  t.PcolIBLMeshData = e;
})(s ||= {});