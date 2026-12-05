import { useMemo, useState } from 'react';
import type {
  ClothSetup, ClothState, ConfirmedSnapshot, LockId, ProjectorRig, SeatRig,
} from '../model/types';
import { createDefaultSetup, createDefaultState } from '../model/defaults';
import { materialById } from '../model/rig';
import { LOCK_ANCHORS } from '../model/pattern';
import { analyzeCloth } from '../lib/analyze';
import { projectorHomography } from '../lib/projector';
import { applyH } from '../lib/homography';
import { buildMesh, samplePos } from '../lib/mesh';
import { bindingLabel } from '../lib/renderCloth';

const PROJECTOR_LIMITS = { yaw: [-25, 25], pitch: [-12, 18], offsetX: [-1.6, 1.6] } as const;

function pickSetup(state: ClothState): ClothSetup {
  return {
    materialId: state.materialId,
    tension: { ...state.tension },
    presetId: state.presetId,
    strategy: state.strategy,
    alpha: state.alpha,
    brightness: state.brightness,
    tol: state.tol,
    projector: { ...state.projector },
    locks: state.locks.map(l => ({ ...l, uv: { ...l.uv } })),
  };
}

/** 坐标下降搜索投影机位，使锁定元素的源锚点映射到用户锁定的幕面 UV */
function alignProjectorToLocks(setup: ClothSetup): { rig: ProjectorRig; meanMm: number } {
  const material = materialById(setup.materialId);
  const mesh = buildMesh(material, setup.tension);
  const locked = setup.locks.filter(l => l.locked);
  const evalRig = (rig: ProjectorRig): number => {
    const H = projectorHomography(rig);
    let sum = 0;
    for (const lock of locked) {
      const t = LOCK_ANCHORS[lock.id];
      const uvA = applyH(H, t);
      const pa = samplePos(mesh, uvA.u, uvA.v);
      const pl = samplePos(mesh, lock.uv.u, lock.uv.v);
      sum += Math.hypot(pa.x - pl.x, pa.y - pl.y, pa.z - pl.z);
    }
    return sum;
  };
  let rig: ProjectorRig = { ...setup.projector };
  let best = evalRig(rig);
  const rounds = [
    { yaw: 6, pitch: 5, offsetX: 0.5 },
    { yaw: 2.2, pitch: 1.8, offsetX: 0.18 },
    { yaw: 0.8, pitch: 0.7, offsetX: 0.06 },
  ];
  for (const step of rounds) {
    let improved = true;
    let guard = 0;
    while (improved && guard++ < 40) {
      improved = false;
      for (const key of ['yaw', 'pitch', 'offsetX'] as const) {
        for (const dir of [-1, 1]) {
          const [lo, hi] = PROJECTOR_LIMITS[key];
          const value = Math.max(lo, Math.min(hi, rig[key] + dir * step[key]));
          const cand = { ...rig, [key]: value };
          const error = evalRig(cand);
          if (error < best - 1e-7) {
            best = error;
            rig = cand;
            improved = true;
          }
        }
      }
    }
  }
  return { rig, meanMm: (best / Math.max(1, locked.length)) * 1000 };
}

export interface StageBase {
  setup: ClothSetup;
  analysis: ReturnType<typeof analyzeCloth>;
  kind: 'confirmed' | 'trial';
}

export function useClothLab() {
  const [state, setState] = useState<ClothState>(createDefaultState);
  const [confirmed, setConfirmed] = useState<ConfirmedSnapshot>(() => ({
    id: 'confirmed-default',
    at: 0,
    label: '默认已确认布面 · 平纹棉麻 · 280/220 N/m',
    setup: createDefaultSetup(),
  }));
  const [message, setMessage] = useState('默认方案已按「标准张力 + 几何预畸变」求解，可直接拖动张力或切换布面试排。');

  const analysis = useMemo(() => analyzeCloth(state, state.seat), [state]);
  const confirmedAnalysis = useMemo(
    () => analyzeCloth(confirmed.setup, state.seat),
    [confirmed, state.seat],
  );

  const patch = (p: Partial<ClothState>) => setState(s => ({ ...s, ...p }));
  const patchSetup = (p: Partial<ClothSetup>) => setState(s => ({ ...s, ...p }));

  function setSeat(p: Partial<SeatRig>) {
    setState(s => ({ ...s, seat: { ...s.seat, ...p } }));
  }
  function setProjector(p: Partial<ProjectorRig>) {
    setState(s => ({ ...s, projector: { ...s.projector, ...p } }));
  }
  function setMaterial(materialId: ClothState['materialId']) {
    patchSetup({ materialId });
    setMessage('已切换布面；夹点与锁定点保持不变，应变上限与褶形参数已替换。');
  }
  function applyPreset(id: ClothState['presetId'], tension: ClothSetup['tension'], name: string) {
    patchSetup({ presetId: id, tension: { ...tension } });
    setMessage(`已施加张力组「${name}」：经向 ${tension.warp} / 纬向 ${tension.weft} N/m。`);
  }
  function setTensionAxis(axis: 'warp' | 'weft', value: number) {
    setState(s => ({ ...s, presetId: 'custom', tension: { ...s.tension, [axis]: value } }));
  }
  function toggleLock(id: LockId) {
    setState(s => ({
      ...s,
      selectedLock: id,
      locks: s.locks.map(l => (l.id === id ? { ...l, locked: !l.locked } : l)),
    }));
  }
  function selectLock(id: LockId) {
    patch({ selectedLock: id });
  }
  function setLockUV(id: LockId, uv: { u: number; v: number }) {
    setState(s => ({
      ...s,
      selectedLock: id,
      locks: s.locks.map(l => (l.id === id ? { ...l, uv: { u: Math.max(0, Math.min(1, uv.u)), v: Math.max(0, Math.min(1, uv.v)) } } : l)),
    }));
  }
  function pickUV(uv: { u: number; v: number }) {
    setLockUV(state.selectedLock, uv);
  }
  function runSolve() {
    patchSetup({ strategy: 'geometric', alpha: 1 });
    setMessage(
      `线宽匹配求解：几何预畸变已拉满，当前席位最大线宽偏差 ${analysis.devEffPct.toFixed(1)}%（容差 ±${(state.tol * 100).toFixed(0)}%）；` +
      (analysis.binding === 'none'
        ? `张力扫描给出可匹配区间 ${analysis.feasibleRange ? analysis.feasibleRange[0] + '–' + analysis.feasibleRange[1] : '—'} N/m。`
        : `但最窄处仍受「${bindingLabel(analysis.binding)}」约束，预览保留已确认布面并叠加试排差异。`),
    );
  }
  function applyTensionT(T: number, label?: string) {
    const ratio = state.tension.weft / Math.max(1, state.tension.warp);
    patchSetup({ presetId: 'custom', tension: { warp: Math.round(T), weft: Math.round(T * ratio) } });
    setMessage(`已采用${label ?? '扫描点'}张力 ${Math.round(T)} N/m（纬向按当前比例 ${(ratio * 100).toFixed(0)}% 联动）。`);
  }
  function applyRecommended() {
    if (analysis.recommendedT == null) {
      setMessage('当前布面在该席位与投影下没有可行张力区间，请先解除应变/遮挡/夹点约束。');
      return;
    }
    applyTensionT(analysis.recommendedT, '推荐 ');
  }
  function alignProjector() {
    const result = alignProjectorToLocks(state);
    setProjector(result.rig);
    setMessage(`投影机位已按三个锁定点重算，锁定锚点平均对齐误差约 ${result.meanMm.toFixed(1)} mm（受机位量程限制）。`);
  }
  function confirmCloth() {
    const setup = pickSetup(state);
    const material = materialById(setup.materialId);
    setConfirmed({
      id: 'confirmed-' + Date.now(),
      at: Date.now(),
      label: `已确认布面 · ${material.name} · ${setup.tension.warp}/${setup.tension.weft} N/m`,
      setup,
    });
    setMessage('当前布面已确认为基线：主预览以确认布面为实体，试排的形状与线宽差异以虚线/色标叠加。');
  }
  function resetTrial() {
    setState(createDefaultState());
    setMessage('试排已重置为默认方案；已确认基线保留，可继续对比。');
  }
  function resetAll() {
    const fresh = createDefaultState();
    setState(fresh);
    setConfirmed({ id: 'confirmed-default', at: 0, label: '默认已确认布面 · 平纹棉麻 · 280/220 N/m', setup: createDefaultSetup() });
    setMessage('全部恢复默认：棉麻标准张力、几何预畸变、默认席位与投影机位。');
  }

  // 主预览取哪一个实体布面
  const trialBlocked = analysis.binding !== 'none';
  const setupChanged = JSON.stringify(pickSetup(state)) !== JSON.stringify(confirmed.setup);
  let stageBase: StageBase = { setup: state, analysis, kind: 'trial' };
  let stageDiff: StageBase | null = null;
  let fallback = false;
  if (state.viewMode === 'confirmed' && confirmedAnalysis) {
    stageBase = { setup: confirmed.setup, analysis: confirmedAnalysis, kind: 'confirmed' };
  } else if (state.viewMode === 'trial') {
    if (trialBlocked && confirmedAnalysis) {
      stageBase = { setup: confirmed.setup, analysis: confirmedAnalysis, kind: 'confirmed' };
      if (setupChanged) stageDiff = { setup: state, analysis, kind: 'trial' };
      fallback = true;
    }
  } else {
    // compare：默认以已确认布面为实体，试排有实质改动时叠加差异
    if (confirmedAnalysis) {
      stageBase = { setup: confirmed.setup, analysis: confirmedAnalysis, kind: 'confirmed' };
      if (setupChanged) stageDiff = { setup: state, analysis, kind: 'trial' };
      fallback = trialBlocked;
    }
  }

  return {
    state, analysis, confirmed, confirmedAnalysis, message,
    stageBase, stageDiff, fallback,
    patch, patchSetup, setSeat, setProjector, setMaterial, applyPreset, setTensionAxis,
    toggleLock, selectLock, setLockUV, pickUV, runSolve, applyRecommended, applyTensionT,
    alignProjector, confirmCloth, resetTrial, resetAll, setMessage,
  };
}

export type ClothLabApi = ReturnType<typeof useClothLab>;
