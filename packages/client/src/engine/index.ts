export * from './babylon.js';
export * from './sceneLoader.js';
export * from './PcolMaterialBase.js';
export * from './hdrTools.js';
export * from './hdrCube.js';
export * from './ldrCube.js';

/**
 * TODO(M1-2)：待移植的 Pcol* 类（每个一个文件）
 *
 * - PcolCarpetMaterial.ts            台呢/木框材质（4 通道 + PBR + 色调映射）
 * - PcolDyIBLMaterial.ts             球体/球杆材质（radiance + irradiance）
 * - PcolLightProbeManager.ts         30 探针球谐插值
 * - PcolHdrCubeTexture.ts            立方体条带贴图（HDR 走 RGBE，其它后缀走 LDR 图片）
 * - PcolCubeMapData.ts               立方体环境数据容器
 * - panoramaToCubeMapTools.ts        全景图 → 立方体
 * - cubeMapToSphericalPolynomialTools.ts  立方体 → 球谐系数
 *
 * 参考 docs/05 §1（各类详解）。迁移策略见 PcolMaterialBase.ts 顶部注释。
 */
export * from './PcolHdrCubeTexture.js';
export * from './lightProbes.js';
export * from './probeGrid.js';
export * from './PcolLightProbeManager.js';
export * from './materials/PcolDyIBLMaterial.js';
export * from './shaders/pcolDyIBL.js';
