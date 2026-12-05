import type { ClothState, ClothSetup, LockPoint, LockId, ProjectorRig, SeatRig } from './types';
import { DEFAULT_PROJECTOR, DEFAULT_SEAT, TENSION_PRESETS } from './rig';
import { LOCK_ANCHORS } from './pattern';
import { projectorHomography } from '../lib/projector';
import { applyH } from '../lib/homography';

export const LOCK_META: Record<LockId, { label: string; kind: LockPoint['kind']; hint: string }> = {
  epL: { label: '段首端点 A', kind: 'endpoint', hint: '主基准线 R3 左端' },
  epR: { label: '段尾端点 B', kind: 'endpoint', hint: '主基准线 R3 右端' },
  caption: { label: '小字基准', kind: 'caption', hint: '底部小字中心' },
};

export function defaultLocks(projector: ProjectorRig): LockPoint[] {
  const H = projectorHomography(projector);
  return (Object.keys(LOCK_ANCHORS) as LockId[]).map(id => {
    const uv = applyH(H, LOCK_ANCHORS[id]);
    const meta = LOCK_META[id];
    return {
      id,
      label: meta.label,
      kind: meta.kind,
      uv: { u: Math.round(uv.u * 1000) / 1000, v: Math.round(uv.v * 1000) / 1000 },
      locked: true,
    };
  });
}

export function createDefaultSetup(): ClothSetup {
  const projector: ProjectorRig = { ...DEFAULT_PROJECTOR };
  return {
    materialId: 'linen',
    tension: { ...TENSION_PRESETS[1].tension }, // 标准 280/220
    presetId: 'standard',
    strategy: 'geometric',
    alpha: 1,
    brightness: 0.85,
    tol: 0.05,
    projector,
    locks: defaultLocks(projector),
  };
}

export function createDefaultState(): ClothState {
  return {
    ...createDefaultSetup(),
    seat: { ...DEFAULT_SEAT },
    viewMode: 'compare',
    toggles: { heat: false, playable: false, grid: true, diff: true },
    selectedLock: 'epL',
  };
}

export const DEFAULT_SEAT_RIG: SeatRig = { ...DEFAULT_SEAT };
