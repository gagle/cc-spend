// Quality presets: shadow map size, grass count, post-processing, resolution and reflection scale.

export const QUALITY_PRESETS = {
  low: {
    name: 'low',
    pixelRatio: 1,
    shadowMapSize: 1024,
    shadowSoft: false,
    grassCount: 50000,
    grassTile: 56,
    postProcessing: false,
    bloom: false,
    ssao: false,
    dof: false,
    smaa: false,
    reflectionScale: 0.25,
    treeNear: 45,
    treeMid: 120,
    leaves: 120,
  },
  medium: {
    name: 'medium',
    pixelRatio: 1.25,
    shadowMapSize: 2048,
    shadowSoft: true,
    grassCount: 90000,
    grassTile: 66,
    postProcessing: true,
    bloom: true,
    ssao: true,
    dof: true,
    smaa: true,
    reflectionScale: 0.4,
    treeNear: 70,
    treeMid: 170,
    leaves: 220,
  },
  high: {
    name: 'high',
    pixelRatio: 2,
    shadowMapSize: 4096,
    shadowSoft: true,
    grassCount: 180000,
    grassTile: 84,
    postProcessing: true,
    bloom: true,
    ssao: true,
    dof: true,
    smaa: true,
    reflectionScale: 0.6,
    treeNear: 100,
    treeMid: 240,
    leaves: 350,
  },
};

export function getPreset(name) {
  return QUALITY_PRESETS[name] || QUALITY_PRESETS.medium;
}
