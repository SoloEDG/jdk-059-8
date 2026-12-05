import type { ClampPoint, ClothMaterial, Tension } from './types';

/** 固定夹点构成的桁架框（世界坐标，米；Z=0 为幕面基准平面） */
export const FRAME_W = 6.16;
export const FRAME_H = 3.30;

/** 网格分辨率（主分析） */
export const GRID_NX = 72;
export const GRID_NY = 40;
/** 张力扫描用粗网格 */
export const SWEEP_NX = 30;
export const SWEEP_NY = 18;

/** 参考测量分辨率（席位视图线宽以该分辨率像素计，偏差为无量纲百分比） */
export const MEAS_W = 1600;
export const MEAS_H = 900;
export const SEAT_FOV_V = 40;

/** 几何预畸变允许的源线宽倍率量程 */
export const CORRECT_MIN = 0.62;
export const CORRECT_MAX = 1.65;

export const MATERIALS: ClothMaterial[] = [
  {
    id: 'linen',
    name: '平纹棉麻幕布',
    tag: '两种布面 · A',
    cutW: 6.10,
    cutH: 3.26,
    kw: 16000,
    kf: 14000,
    strainLimit: 0.05,
    wrinkleAmp: 0.26,
    foldSeed: 1337,
    bend: 0.18,
    color: [214, 199, 178],
    weave: '经纬平纹 · 粗纱 · 褶棱深',
    limitNote: '应变上限 5.0%，极限张力组已越过应变墙',
  },
  {
    id: 'poly',
    name: '涂塑聚酯幕',
    tag: '两种布面 · B',
    cutW: 6.10,
    cutH: 3.26,
    kw: 5200,
    kf: 4300,
    strainLimit: 0.10,
    wrinkleAmp: 0.09,
    foldSeed: 90210,
    bend: 0.07,
    color: [228, 231, 236],
    weave: 'PVC 涂层 · 高弹 · 褶细纹密',
    limitNote: '应变上限 10%，可承受更高张力把褶拉平',
  },
];

export function materialById(id: string): ClothMaterial {
  return MATERIALS.find(item => item.id === id) ?? MATERIALS[0];
}

/** 8 个固定夹点：四角 + 四边中点；位置不随张力/试排改变 */
export const CLAMPS: ClampPoint[] = [
  { id: 'clamp-bl', name: '夹点 1 · 左下', role: 'corner', uv: { u: 0, v: 0 }, world: { x: -FRAME_W / 2, y: -FRAME_H / 2, z: 0 } },
  { id: 'clamp-br', name: '夹点 2 · 右下', role: 'corner', uv: { u: 1, v: 0 }, world: { x: FRAME_W / 2, y: -FRAME_H / 2, z: 0 } },
  { id: 'clamp-tr', name: '夹点 3 · 右上', role: 'corner', uv: { u: 1, v: 1 }, world: { x: FRAME_W / 2, y: FRAME_H / 2, z: 0 } },
  { id: 'clamp-tl', name: '夹点 4 · 左上', role: 'corner', uv: { u: 0, v: 1 }, world: { x: -FRAME_W / 2, y: FRAME_H / 2, z: 0 } },
  { id: 'clamp-cb', name: '夹点 5 · 下边中', role: 'edge', uv: { u: 0.5, v: 0 }, world: { x: 0, y: -FRAME_H / 2, z: 0 } },
  { id: 'clamp-ct', name: '夹点 6 · 上边中', role: 'edge', uv: { u: 0.5, v: 1 }, world: { x: 0, y: FRAME_H / 2, z: 0 } },
  { id: 'clamp-cl', name: '夹点 7 · 左边中', role: 'edge', uv: { u: 0, v: 0.5 }, world: { x: -FRAME_W / 2, y: 0, z: 0 } },
  { id: 'clamp-cr', name: '夹点 8 · 右边中', role: 'edge', uv: { u: 1, v: 0.5 }, world: { x: FRAME_W / 2, y: 0, z: 0 } },
];

export interface TensionPreset {
  id: 'loose' | 'standard' | 'taut' | 'limit';
  name: string;
  hint: string;
  tension: Tension;
}

/** 几组可改张力（N/m），两种布面共用同一组档位 */
export const TENSION_PRESETS: TensionPreset[] = [
  { id: 'loose', name: '松弛', hint: '低张力 · 深褶', tension: { warp: 110, weft: 85 } },
  { id: 'standard', name: '标准', hint: '演出常用', tension: { warp: 280, weft: 220 } },
  { id: 'taut', name: '张紧', hint: '褶幅收窄', tension: { warp: 460, weft: 370 } },
  { id: 'limit', name: '极限', hint: '逼近应变墙', tension: { warp: 640, weft: 520 } },
];

export const TENSION_RANGE = { min: 40, max: 700, step: 5 };

export const DEFAULT_PROJECTOR = { yaw: 8, pitch: 8, distance: 9.2, offsetX: 0 };
export const DEFAULT_SEAT = { angle: -13, elevation: 7, distance: 9.6 };

/**
 * 面板读数用的名义总应变 = 夹点框安装应变（FRAME/裁片 − 1）+ 张力 Hooke 预应变。
 * 分析结果中的峰值另含夹点局部应力集中项。
 */
export function nominalStrain(material: ClothMaterial, t: Tension) {
  return {
    warp: FRAME_W / material.cutW - 1 + t.warp / material.kw,
    weft: FRAME_H / material.cutH - 1 + t.weft / material.kf,
  };
}

/** 与分析口径接近的峰值应变估计（含夹点集中上限），用于卡片配色 */
export function peakStrainEstimate(material: ClothMaterial, t: Tension): number {
  const e = nominalStrain(material, t);
  return Math.max(e.warp, e.weft) + 0.006;
}
