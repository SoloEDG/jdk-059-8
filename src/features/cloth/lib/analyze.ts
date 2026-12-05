import type {
  AlignError, BindingId, Bottleneck, ClothAnalysis, ClothSetup, LockId,
  MarginSet, RuleReport, SeatRig, SweepPoint, WidthSample, Vec2,
} from '../model/types';
import { CELL } from '../model/types';
import {
  CORRECT_MAX, CORRECT_MIN, FRAME_H, FRAME_W, GRID_NX, GRID_NY, MEAS_H, MEAS_W, SEAT_FOV_V,
  SWEEP_NX, SWEEP_NY, TENSION_RANGE, materialById,
} from '../model/rig';
import { CAP_PROBE_PX, LOCK_ANCHORS, PATTERN_H, PATTERN_W, RULES, type RuleSpec } from '../model/pattern';
import { applyH, invertH, type HMat } from './homography';
import { projectCam, seatCamera, type Camera } from './camera';
import { projectorShade, projectorHomography } from './projector';
import { buildMesh, meshOccludes, sampleNormal, samplePos, sampleStrain } from './mesh';

const median = (xs: number[]): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const dist3 = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

interface SampleDesc {
  rule: RuleSpec;
  frac: number;
  tC: Vec2;
  thicknessAxis: 'u' | 'v';
  px: number;
  kind: WidthSample['kind'];
}

function buildDescriptors(): SampleDesc[] {
  const out: SampleDesc[] = [];
  for (const rule of RULES) {
    if (rule.kind === 'h') {
      const n = 9;
      for (let k = 0; k < n; k++) {
        const frac = k / (n - 1);
        out.push({
          rule, frac, kind: 'h', thicknessAxis: 'v', px: rule.px,
          tC: { u: (rule.x0! + (rule.x1! - rule.x0!) * frac) / PATTERN_W, v: rule.y! / PATTERN_H },
        });
      }
    } else if (rule.kind === 'v') {
      const n = 9;
      for (let k = 0; k < n; k++) {
        const frac = k / (n - 1);
        out.push({
          rule, frac, kind: 'v', thicknessAxis: 'u', px: rule.px,
          tC: { u: rule.x! / PATTERN_W, v: (rule.y0! + (rule.y1! - rule.y0!) * frac) / PATTERN_H },
        });
      }
    } else {
      const n = 5;
      for (let k = 0; k < n; k++) {
        const frac = k / (n - 1);
        out.push({
          rule, frac, kind: 'caption', thicknessAxis: 'v', px: CAP_PROBE_PX,
          tC: { u: (rule.x0! + (rule.x1! - rule.x0!) * frac) / PATTERN_W, v: rule.y! / PATTERN_H },
        });
      }
    }
  }
  return out;
}

const DESCRIPTORS = buildDescriptors();

interface RawSample {
  desc: SampleDesc;
  uv: Vec2;
  wRaw: number;
  wWorld: number;
  wMat: number;
  visible: boolean;
  shade: number;
  strain: number;
  cOpt: number;
  cClamp: number;
  wGeo: number;
}

/** 把一条源线（中心 tC，厚度沿 thicknessAxis，源像素宽 px*factor）映射到席位线宽 */
function measureWidthAtFactor(
  mesh: ReturnType<typeof buildMesh>, H: HMat, cam: Camera, desc: SampleDesc, factor: number,
): number {
  const halfNorm = ((desc.px / 2) * factor) / (desc.thicknessAxis === 'u' ? PATTERN_W : PATTERN_H);
  const tA: Vec2 = desc.thicknessAxis === 'u'
    ? { u: desc.tC.u - halfNorm, v: desc.tC.v }
    : { u: desc.tC.u, v: desc.tC.v - halfNorm };
  const tB: Vec2 = desc.thicknessAxis === 'u'
    ? { u: desc.tC.u + halfNorm, v: desc.tC.v }
    : { u: desc.tC.u, v: desc.tC.v + halfNorm };
  const uvA = applyH(H, tA);
  const uvB = applyH(H, tB);
  const pA = projectCam(cam, samplePos(mesh, uvA.u, uvA.v));
  const pB = projectCam(cam, samplePos(mesh, uvB.u, uvB.v));
  return Math.hypot(pA.x - pB.x, pA.y - pB.y);
}

function ruleCenterPattern(rule: RuleSpec, frac: number): Vec2 {
  if (rule.kind === 'h') {
    return { u: (rule.x0! + (rule.x1! - rule.x0!) * frac) / PATTERN_W, v: rule.y! / PATTERN_H };
  }
  if (rule.kind === 'v') {
    return { u: rule.x! / PATTERN_W, v: (rule.y0! + (rule.y1! - rule.y0!) * frac) / PATTERN_H };
  }
  return { u: (rule.x0! + (rule.x1! - rule.x0!) * frac) / PATTERN_W, v: rule.y! / PATTERN_H };
}

function measureField(mesh: ReturnType<typeof buildMesh>, H: HMat, cam: Camera, setup: ClothSetup, denseVis = false) {
  const material = materialById(setup.materialId);
  const raw: RawSample[] = DESCRIPTORS.map(desc => {
    const uv = applyH(H, desc.tC);
    const center = samplePos(mesh, uv.u, uv.v);
    const normal = sampleNormal(mesh, uv.u, uv.v);
    const wRaw = measureWidthAtFactor(mesh, H, cam, desc, 1);
    const edgeA = (factor: number) => {
      const halfNorm = ((desc.px / 2) * factor) / (desc.thicknessAxis === 'u' ? PATTERN_W : PATTERN_H);
      const t = desc.thicknessAxis === 'u'
        ? { u: desc.tC.u + halfNorm, v: desc.tC.v }
        : { u: desc.tC.u, v: desc.tC.v + halfNorm };
      const euv = applyH(H, t);
      return samplePos(mesh, euv.u, euv.v);
    };
    const pA = edgeA(1);
    const wWorld = dist3(pA, center); // 半厚到中心，乘 2 得全宽
    const uvEdge = applyH(H, desc.thicknessAxis === 'u'
      ? { u: desc.tC.u + (desc.px / 2) / PATTERN_W, v: desc.tC.v }
      : { u: desc.tC.u, v: desc.tC.v + (desc.px / 2) / PATTERN_H });
    const wMat = Math.hypot((uvEdge.u - uv.u) * material.cutW, (uvEdge.v - uv.v) * material.cutH) * 2;
    const visible = (() => {
      if (meshOccludes(mesh, cam.eye, center)) return false;
      // 褶背/背向席位的 flank 视为不可直接读到笔画边缘
      const toEye = { x: cam.eye.x - center.x, y: cam.eye.y - center.y, z: cam.eye.z - center.z };
      const el = Math.hypot(toEye.x, toEye.y, toEye.z) || 1;
      const facing = (normal.x * toEye.x + normal.y * toEye.y + normal.z * toEye.z) / el;
      return facing > 0.12;
    })();
    const shade = projectorShade(normal, center, setup.projector);
    const strain = sampleStrain(mesh, uv.u, uv.v);
    return { desc, uv, wRaw, wWorld: wWorld * 2, wMat, visible, shade, strain, cOpt: 1, cClamp: 1, wGeo: wRaw };
  });

  const calib = raw.filter(r => r.desc.kind !== 'caption');
  const refRaw = median(calib.map(r => r.wRaw));
  for (const r of raw) {
    r.cOpt = refRaw / Math.max(1e-6, r.wRaw);
    r.cClamp = clamp(r.cOpt, CORRECT_MIN, CORRECT_MAX);
    r.wGeo = r.desc.kind === 'caption' ? r.wRaw : measureWidthAtFactor(mesh, H, cam, r.desc, r.cClamp);
  }
  const refGeo = median(calib.map(r => r.wGeo));
  const devRawPct = (Math.max(...calib.map(r => Math.abs(r.wRaw - refRaw) / refRaw)) * 100);
  const devGeoPct = (Math.max(...calib.map(r => Math.abs(r.wGeo - refGeo) / refGeo)) * 100);
  const rangeOk = calib.every(r => r.cOpt >= CORRECT_MIN && r.cOpt <= CORRECT_MAX);

  // 字卡内容四角 + 整个投影画面四角相对固定夹点框的余量（米）。
  // H 的 UV 定义自投影机射线与 z=0 夹点框平面的交点，故用名义框坐标判夹点边界。
  const clearanceToFrame = (t: Vec2): number => {
    const uv = applyH(H, t);
    const qx = (uv.u - 0.5) * FRAME_W;
    const qy = (uv.v - 0.5) * FRAME_H;
    return Math.min(FRAME_W / 2 - Math.abs(qx), FRAME_H / 2 - Math.abs(qy));
  };
  const contentCorners: Vec2[] = [
    { u: RULES[0].x0! / PATTERN_W, v: RULES[0].y! / PATTERN_H },
    { u: RULES[0].x1! / PATTERN_W, v: RULES[0].y! / PATTERN_H },
    { u: RULES[5].x1! / PATTERN_W, v: RULES[5].y! / PATTERN_H },
    { u: RULES[5].x0! / PATTERN_W, v: RULES[5].y! / PATTERN_H },
  ];
  const imageCorners: Vec2[] = [
    { u: 0, v: 0 }, { u: 1, v: 0 }, { u: 1, v: 1 }, { u: 0, v: 1 },
  ];
  const clampMargin = Math.min(
    ...contentCorners.map(clearanceToFrame),
    ...imageCorners.map(clearanceToFrame),
  );

  const ruleVis = new Map<string, { vis: number; total: number }>();
  for (const r of raw) {
    const entry = ruleVis.get(r.desc.rule.id) ?? { vis: 0, total: 0 };
    entry.total += 1;
    if (r.visible) entry.vis += 1;
    ruleVis.set(r.desc.rule.id, entry);
  }
  const stationWorst = Math.min(...RULES.filter(r => r.kind !== 'caption').map(r => {
    const e = ruleVis.get(r.id)!;
    return e.vis / e.total;
  }));

  // 密采样可见率：沿每条基准线 25 个中心点做射线 + 褶背朝向判定，
  // 褶棱只需遮住线段一段就会拉低该线可见率。
  const denseVisibility: Record<string, number> = {};
  if (denseVis) {
    for (const rule of RULES.filter(r => r.kind !== 'caption')) {
      let vis = 0;
      const N = 25;
      for (let k = 0; k < N; k++) {
        const t = ruleCenterPattern(rule, k / (N - 1));
        const uv = applyH(H, t);
        const p = samplePos(mesh, uv.u, uv.v);
        const n = sampleNormal(mesh, uv.u, uv.v);
        let ok = !meshOccludes(mesh, cam.eye, p);
        if (ok) {
          const ex = cam.eye.x - p.x, ey = cam.eye.y - p.y, ez = cam.eye.z - p.z;
          const el = Math.hypot(ex, ey, ez) || 1;
          const facing = (n.x * ex + n.y * ey + n.z * ez) / el;
          ok = facing > 0.12;
        }
        if (ok) vis += 1;
      }
      denseVisibility[rule.id] = vis / N;
    }
  }
  const worstVis = denseVis ? Math.min(...Object.values(denseVisibility)) : stationWorst;
  const maxStrain = Math.max(...mesh.strain.map(row => Math.max(...row)));

  return { raw, devRawPct, devGeoPct, rangeOk, clampMargin, worstVis, maxStrain, denseVis: denseVisibility };
}

function computeCellStats(mesh: ReturnType<typeof buildMesh>, H: HMat, cam: Camera, strainLimit: number, areaM2: number) {
  const inv = invertH(H);
  const n = mesh.nx * mesh.ny;
  const status = new Uint8Array(n);
  const strainCells = new Float32Array(n);
  let playable = 0;
  for (let j = 0; j < mesh.ny; j++) {
    for (let i = 0; i < mesh.nx; i++) {
      const idx = j * mesh.nx + i;
      const uc = (i + 0.5) / mesh.nx;
      const vc = (j + 0.5) / mesh.ny;
      const s = Math.max(
        mesh.strain[j][i], mesh.strain[j][i + 1],
        mesh.strain[j + 1][i], mesh.strain[j + 1][i + 1],
      );
      strainCells[idx] = s;
      const t = applyH(inv, { u: uc, v: vc });
      const inside = t.u >= -0.001 && t.u <= 1.001 && t.v >= -0.001 && t.v <= 1.001;
      const p = samplePos(mesh, uc, vc);
      const nrm = sampleNormal(mesh, uc, vc);
      const toEye = { x: cam.eye.x - p.x, y: cam.eye.y - p.y, z: cam.eye.z - p.z };
      const l = Math.hypot(toEye.x, toEye.y, toEye.z) || 1;
      const facing = (nrm.x * toEye.x + nrm.y * toEye.y + nrm.z * toEye.z) / l;
      let code: number = CELL.playable;
      if (!inside) code = CELL.outside;
      else if (s > strainLimit) code = CELL.strain;
      else if (facing < 0.1) code = CELL.occluded;
      status[idx] = code;
      if (code === CELL.playable) playable += 1;
    }
  }
  return { status, strainCells, playableFraction: playable / n, playableM2: (playable / n) * areaM2 };
}

/** 张力扫描：每个 T 建粗网格，评估几何可匹配性与三类约束 */
function sweepTension(setup: ClothSetup, seat: SeatRig): { points: SweepPoint[]; range: [number, number] | null; recommended: number | null } {
  const material = materialById(setup.materialId);
  const cam = seatCamera(seat, MEAS_W, MEAS_H, SEAT_FOV_V);
  const H = projectorHomography(setup.projector);
  const ratio = setup.tension.weft / Math.max(1, setup.tension.warp);
  const count = 25;
  const points: SweepPoint[] = [];
  for (let k = 0; k < count; k++) {
    const T = TENSION_RANGE.min + ((TENSION_RANGE.max - TENSION_RANGE.min) * k) / (count - 1);
    const mesh = buildMesh(material, { warp: T, weft: T * ratio }, { nx: SWEEP_NX, ny: SWEEP_NY, passes: 22 });
    const field = measureField(mesh, H, cam, setup);
    const cells = computeCellStats(mesh, H, cam, material.strainLimit, material.cutW * material.cutH);
    let binding: BindingId = 'none';
    if (field.maxStrain > material.strainLimit + 1e-4) binding = 'strain';
    else if (field.worstVis < 0.65) binding = 'occlusion';
    else if (field.clampMargin < -0.02) binding = 'clamp';
    else if (!field.rangeOk || field.devGeoPct > setup.tol * 100 + 0.5) binding = 'range';
    points.push({
      T: Math.round(T),
      maxStrain: field.maxStrain,
      dev: field.devGeoPct,
      visMin: field.worstVis,
      clampMin: field.clampMargin,
      playable: cells.playableFraction,
      feasible: binding === 'none',
      binding,
    });
  }
  const feasibleTs = points.filter(p => p.feasible).map(p => p.T);
  let range: [number, number] | null = null;
  let recommended: number | null = null;
  if (feasibleTs.length > 0) {
    range = [Math.min(...feasibleTs), Math.max(...feasibleTs)];
    // 推荐区间中点附近的扫描档：在应变余量与褶幅之间取平衡
    const mid = (range[0] + range[1]) / 2;
    const feasiblePoints = points.filter(p => p.feasible);
    recommended = feasiblePoints.reduce((best, p) =>
      Math.abs(p.T - mid) < Math.abs(best.T - mid) ? p : best, feasiblePoints[0]).T;
  }
  return { points, range, recommended };
}

function bindingReason(binding: BindingId, b: Pick<Bottleneck, 'v' | 'margins'>, materialName: string, limitPct: number): string {
  switch (binding) {
    case 'strain': {
      const strainPct = limitPct - b.margins.strain * 100;
      return `最窄断面（v=${b.v.toFixed(2)}）所在紧张区峰值应变约 ${strainPct.toFixed(2)}%，已超过${materialName}上限 ${limitPct.toFixed(1)}%：约束来自布面应变，继续加张力会损伤织纹。`;
    }
    case 'occlusion':
      return `最窄断面所在基准线仅 ${Math.round(b.margins.occlusion * 100)}% 测点对席位可见，褶背/褶棱截断视线：约束来自表面遮挡，几何预畸变补不回被挡住的笔画边缘。`;
    case 'clamp':
      return `字卡端点越过固定夹点框（余量 ${b.margins.clamp.toFixed(2)} m）：约束来自夹点与幕边，需回收投影机位或把锁定点移回夹点框内。`;
    case 'range':
      return `最窄处所需线宽倍率超出预畸变量程 [${CORRECT_MIN}, ${CORRECT_MAX}]，校正后最大偏差仍超容差：需调整张力或更换布面。`;
    default:
      return `最窄断面 v=${b.v.toFixed(2)} 处夹点、应变、遮挡均有余量；几何匹配后最大线宽偏差在容差内，该张力区间存在解。`;
  }
}

function sampleFieldNumber(list: WidthSample[], frac: number, pick: (s: WidthSample) => number): number {
  if (list.length === 0) return 1;
  if (frac <= list[0].frac) return pick(list[0]);
  const last = list[list.length - 1];
  if (frac >= last.frac) return pick(last);
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i];
    const b = list[i + 1];
    if (frac >= a.frac && frac <= b.frac) {
      const t = (frac - a.frac) / Math.max(1e-6, b.frac - a.frac);
      return pick(a) + (pick(b) - pick(a)) * t;
    }
  }
  return pick(last);
}

/** 亮度补偿在褶背产生的错边强度：用亮度路线的补偿增益 × 褶面光照，在细采样上取最大跳变 */
function computeSeamIndex(
  samples: WidthSample[],
  H: HMat,
  mesh: ReturnType<typeof buildMesh>,
  setup: ClothSetup,
): number {
  let seam = 0;
  for (const rule of RULES.filter(r => r.kind === 'h' && r.x0 !== undefined && r.x1 !== undefined && r.y !== undefined)) {
    const list = samples.filter(s => s.ruleId === rule.id).sort((a, b) => a.frac - b.frac);
    const gainAt = (frac: number): number => {
      // 与 MatchPanel 亮度补偿一致：所需倍率钳到 [0.7,1.7] 后按强度混合
      const cOpt = sampleFieldNumber(list, frac, s => s.cOpt);
      const bGain = clamp(cOpt, 0.7, 1.7);
      return 1 + setup.brightness * (bGain - 1);
    };
    let previous: number | null = null;
    for (let k = 0; k <= 24; k++) {
      const frac = k / 24;
      const tx = (rule.x0! + (rule.x1! - rule.x0!) * frac) / PATTERN_W;
      const t: Vec2 = { u: tx, v: rule.y! / PATTERN_H };
      const uv = applyH(H, t);
      const p = samplePos(mesh, uv.u, uv.v);
      const n = sampleNormal(mesh, uv.u, uv.v);
      const shade = projectorShade(n, p, setup.projector);
      const intensity = gainAt(frac) * (0.35 + 0.65 * shade);
      if (previous !== null) seam = Math.max(seam, Math.abs(intensity - previous));
      previous = intensity;
    }
  }
  return seam;
}

export function analyzeCloth(setup: ClothSetup, seat: SeatRig): ClothAnalysis {
  const started = (globalThis as { performance?: { now: () => number } }).performance?.now?.() ?? Date.now();
  const material = materialById(setup.materialId);
  const mesh = buildMesh(material, setup.tension, { nx: GRID_NX, ny: GRID_NY, passes: 42 });
  const H = projectorHomography(setup.projector);
  const cam = seatCamera(seat, MEAS_W, MEAS_H, SEAT_FOV_V);
  const field = measureField(mesh, H, cam, setup, true);
  const cells = computeCellStats(mesh, H, cam, material.strainLimit, material.cutW * material.cutH);

  // 应用当前策略，组装测点
  const samples: WidthSample[] = field.raw.map(r => {
    let cEff = 1;
    let bUsed = 1;
    let wEff = r.wRaw;
    if (r.desc.kind !== 'caption') {
      if (setup.strategy === 'geometric') {
        cEff = 1 + setup.alpha * (r.cClamp - 1);
        wEff = measureWidthAtFactor(mesh, H, cam, r.desc, cEff);
      } else if (setup.strategy === 'brightness') {
        const bGain = clamp(r.cOpt, 0.7, 1.7);
        bUsed = 1 + setup.brightness * (bGain - 1);
        wEff = r.wRaw * (1 + 0.18 * setup.brightness * Math.max(0, bGain - 1));
      }
    }
    return {
      ruleId: r.desc.rule.id, label: r.desc.rule.label, kind: r.desc.kind, frac: r.desc.frac,
      uv: r.uv, wSeatRaw: r.wRaw, wWorld: r.wWorld, wMat: r.wMat, visible: r.visible,
      shade: r.shade, strain: r.strain, cOpt: r.cOpt, cClamp: r.cClamp, cEff, bUsed, wEff,
    };
  });

  // 规则报告
  const rules: RuleReport[] = RULES.map(rule => {
    const list = samples.filter(s => s.ruleId === rule.id);
    const rawMed = median(list.map(s => s.wSeatRaw));
    const effMed = median(list.map(s => s.wEff));
    const devRaw = list.length ? Math.max(...list.map(s => Math.abs(s.wSeatRaw - rawMed) / rawMed * 100)) : 0;
    const devEff = list.length ? Math.max(...list.map(s => Math.abs(s.wEff - effMed) / effMed * 100)) : 0;
    return {
      id: rule.id, label: rule.label, kind: rule.kind, samples: list,
      devRawPct: devRaw, devEffPct: devEff,
      visRatio: field.denseVis[rule.id] ?? (list.length ? list.filter(s => s.visible).length / list.length : 1),
    };
  });

  const calibEff = samples.filter(s => s.kind !== 'caption').map(s => s.wEff);
  const effRef = median(calibEff);
  const devEffPct = Math.max(...calibEff.map(w => Math.abs(w - effRef) / effRef * 100));
  const pass = devEffPct <= setup.tol * 100;

  // 亮度错边指数：沿每条水平基准线做 25 个细采样，
  // 计算「补偿增益 × 褶面投影光照」的最大相邻跳变（褶背处最明显）。
  const seamIndex = computeSeamIndex(samples, H, mesh, setup);
  const seamRisk: ClothAnalysis['seamRisk'] = seamIndex >= 0.22 ? 'high' : seamIndex >= 0.11 ? 'mid' : 'low';

  // 锁定点对齐误差
  const align: AlignError[] = (Object.keys(LOCK_ANCHORS) as LockId[]).map(id => {
    const lock = setup.locks.find(l => l.id === id)!;
    const anchorUV = applyH(H, LOCK_ANCHORS[id]);
    const pa = samplePos(mesh, anchorUV.u, anchorUV.v);
    const pl = samplePos(mesh, lock.uv.u, lock.uv.v);
    return { id, label: lock.label, mm: dist3(pa, pl) * 1000 };
  });
  const maxAlignMm = Math.max(...align.map(a => a.mm));

  // 最窄断面：字卡 v 带内每行幕宽
  const bandVs = [RULES[0].y!, RULES[5].y!].map(y => applyH(H, { u: 0.5, v: y / PATTERN_H }).v);
  const vLo = Math.min(...bandVs) - 0.02;
  const vHi = Math.max(...bandVs) + 0.02;
  let narrowJ = Math.round(((vLo + vHi) / 2) * mesh.ny);
  let narrowWidth = Infinity;
  for (let j = 0; j < mesh.ny; j++) {
    const v = j / mesh.ny;
    if (v < vLo || v > vHi) continue;
    const w = dist3(mesh.pos[j][0], mesh.pos[j][mesh.nx]);
    if (w < narrowWidth) { narrowWidth = w; narrowJ = j; }
  }
  const narrowestV = narrowJ / mesh.ny;
  const nearest = samples
    .filter(s => s.kind !== 'caption')
    .sort((a, b) => Math.abs(a.uv.v - narrowestV) - Math.abs(b.uv.v - narrowestV))[0];

  const margins: MarginSet = {
    clamp: field.clampMargin,
    strain: material.strainLimit - field.maxStrain,
    occlusion: field.worstVis,
    correction: Math.min(...samples.filter(s => s.kind !== 'caption').map(s =>
      Math.min(s.cOpt - CORRECT_MIN, CORRECT_MAX - s.cOpt))),
  };

  let binding: BindingId = 'none';
  if (field.maxStrain > material.strainLimit + 1e-4) binding = 'strain';
  else if (field.worstVis < 0.6) binding = 'occlusion';
  else if (field.clampMargin < -0.02) binding = 'clamp';
  else if (!field.rangeOk || field.devGeoPct > setup.tol * 100 + 0.5) binding = 'range';

  const bottleneck: Bottleneck = {
    v: narrowestV,
    u: nearest.uv.u,
    point: samplePos(mesh, nearest.uv.u, nearest.uv.v),
    stationId: nearest.ruleId + ' · ' + nearest.label + ' @' + nearest.frac.toFixed(2),
    rowWidth: narrowWidth,
    margins,
    binding,
    reason: bindingReason(binding, { v: narrowestV, margins }, material.name, material.strainLimit * 100),
  };

  const sweep = sweepTension(setup, seat);

  const ended = (globalThis as { performance?: { now: () => number } }).performance?.now?.() ?? Date.now();
  return {
    mesh,
    samples,
    rules,
    devRawPct: field.devRawPct,
    devEffPct: devEffPct,
    tolPct: setup.tol * 100,
    pass,
    maxStrain: field.maxStrain,
    strainLimit: material.strainLimit,
    strainPass: field.maxStrain <= material.strainLimit,
    playableFraction: cells.playableFraction,
    playableM2: cells.playableM2,
    cellStatus: cells.status,
    cellStrain: cells.strainCells,
    narrowestV,
    narrowestWidth: narrowWidth,
    bottleneck,
    binding,
    reason: bottleneck.reason,
    align,
    maxAlignMm,
    seamIndex,
    seamRisk,
    sweep: sweep.points,
    feasibleRange: sweep.range,
    recommendedT: sweep.recommended,
    computeMs: Math.round(ended - started),
  };
}
