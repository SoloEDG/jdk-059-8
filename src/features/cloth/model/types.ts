// 布幕线宽校验 · 共享类型
// 同一状态驱动：布形网格 / 局部应变 / 投影映射 / 席位视图 / 求解诊断

export type Vec3 = { x: number; y: number; z: number };
export type Vec2 = { u: number; v: number };

export type MaterialId = 'linen' | 'poly';

export interface ClothMaterial {
  id: MaterialId;
  name: string;
  tag: string;
  /** 裁片无张力参考尺寸（米） */
  cutW: number;
  cutH: number;
  /** 膜刚度 N/m：张力 T = K · 应变 */
  kw: number;
  kf: number;
  /** 应变上限（工程应变，小数） */
  strainLimit: number;
  /** 褶皱基幅（米） */
  wrinkleAmp: number;
  foldSeed: number;
  /** PBD 抗弯刚度 */
  bend: number;
  /** 布面基色 RGB */
  color: [number, number, number];
  weave: string;
  limitNote: string;
}

export interface ClampPoint {
  id: string;
  name: string;
  role: 'corner' | 'edge';
  uv: Vec2;
  world: Vec3;
}

export type TensionPresetId = 'loose' | 'standard' | 'taut' | 'limit' | 'custom';
export interface Tension {
  warp: number; // 经向张力 N/m
  weft: number; // 纬向张力 N/m
}

export type LockId = 'epL' | 'epR' | 'caption';
export interface LockPoint {
  id: LockId;
  label: string;
  kind: 'endpoint' | 'caption';
  /** 锁定在实际幕面材料坐标上的位置 */
  uv: Vec2;
  locked: boolean;
}

export type StrategyId = 'geometric' | 'brightness' | 'none';

export interface ProjectorRig {
  /** 投影机方位偏角（度，相对幕面法线） */
  yaw: number;
  /** 投影机俯仰角（度） */
  pitch: number;
  /** 投影机到幕心距离（米） */
  distance: number;
  /** 横向机位偏移（米） */
  offsetX: number;
}

export interface SeatRig {
  /** 观众席位方位角（度） */
  angle: number;
  /** 观看俯仰（度） */
  elevation: number;
  /** 席位到幕心距离（米） */
  distance: number;
}

export interface ClothSetup {
  materialId: MaterialId;
  tension: Tension;
  presetId: TensionPresetId;
  strategy: StrategyId;
  /** 几何预畸变强度 0..1（1 = 完全按实测宽度场补偿） */
  alpha: number;
  /** 亮度/加粗补偿强度 0..1 */
  brightness: number;
  /** 线宽均匀容差（小数，0.05 = ±5%） */
  tol: number;
  projector: ProjectorRig;
  locks: LockPoint[];
}

export type ViewMode = 'compare' | 'trial' | 'confirmed';

export interface ViewToggles {
  heat: boolean;
  playable: boolean;
  grid: boolean;
  diff: boolean;
}

export interface ClothState extends ClothSetup {
  seat: SeatRig;
  viewMode: ViewMode;
  toggles: ViewToggles;
  selectedLock: LockId;
}

export type BindingId = 'none' | 'clamp' | 'strain' | 'occlusion' | 'range';

/** 网格单元状态（可播放域图用） */
export const CELL = {
  playable: 0,
  outside: 1,
  strain: 2,
  occluded: 3,
} as const;
export type CellStatus = (typeof CELL)[keyof typeof CELL];

export interface WidthSample {
  ruleId: string;
  label: string;
  kind: 'h' | 'v' | 'caption';
  /** 沿基准线方向的位置 0..1 */
  frac: number;
  /** 测点在布面材料 UV 上的中心 */
  uv: Vec2;
  /** 原始（未补偿）席位视图线宽，参考分辨率像素 */
  wSeatRaw: number;
  /** 幕面上的实物线宽（米） */
  wWorld: number;
  /** 材料坐标下的线宽（米，含裁片缩放） */
  wMat: number;
  /** 该点相对席位是否可见（射线检测） */
  visible: boolean;
  /** 投影入射角亮度系数 0..1 */
  shade: number;
  /** 该点局部最大应变 */
  strain: number;
  /** 把线宽拉到中位数所需的源线宽倍率（未钳制） */
  cOpt: number;
  /** 钳制到校正量程后的倍率 */
  cClamp: number;
  /** 当前几何策略实际使用的倍率 */
  cEff: number;
  /** 当前亮度策略使用的增益 */
  bUsed: number;
  /** 当前策略下观众看到的等效线宽（参考像素） */
  wEff: number;
}

export interface RuleReport {
  id: string;
  label: string;
  kind: 'h' | 'v' | 'caption';
  samples: WidthSample[];
  devRawPct: number;
  devEffPct: number;
  visRatio: number;
}

export interface MarginSet {
  /** 夹点/幕边余量（米，正=在夹点框内） */
  clamp: number;
  /** 应变余量（小数，正=低于上限） */
  strain: number;
  /** 可见性余量（0..1，正） */
  occlusion: number;
  /** 校正量程余量（倍率空间，正=可补偿） */
  correction: number;
}

export interface Bottleneck {
  /** 最窄断面所在 v */
  v: number;
  u: number;
  point: Vec3;
  stationId: string;
  /** 该断面幕宽（米） */
  rowWidth: number;
  margins: MarginSet;
  binding: BindingId;
  reason: string;
}

export interface SweepPoint {
  T: number;
  maxStrain: number;
  dev: number;
  visMin: number;
  clampMin: number;
  playable: number;
  feasible: boolean;
  binding: BindingId;
}

export interface AlignError {
  id: LockId;
  label: string;
  mm: number;
}

export interface ClothAnalysis {
  mesh: ClothMesh;
  samples: WidthSample[];
  rules: RuleReport[];
  devRawPct: number;
  devEffPct: number;
  tolPct: number;
  pass: boolean;
  maxStrain: number;
  strainLimit: number;
  strainPass: boolean;
  playableFraction: number;
  playableM2: number;
  cellStatus: Uint8Array;
  cellStrain: Float32Array;
  narrowestV: number;
  narrowestWidth: number;
  bottleneck: Bottleneck;
  binding: BindingId;
  reason: string;
  align: AlignError[];
  maxAlignMm: number;
  seamIndex: number;
  seamRisk: 'low' | 'mid' | 'high';
  sweep: SweepPoint[];
  feasibleRange: [number, number] | null;
  recommendedT: number | null;
  computeMs: number;
}

export interface ClothMesh {
  nx: number;
  ny: number;
  cols: number;
  rows: number;
  /** pos[j][i] */
  pos: Vec3[][];
  normal: Vec3[][];
  strainU: number[][];
  strainV: number[][];
  strain: number[][];
}

export interface ConfirmedSnapshot {
  id: string;
  at: number;
  label: string;
  setup: ClothSetup;
}
