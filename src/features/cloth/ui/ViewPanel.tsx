import { Eye, Projector, CheckCheck, RotateCcw, Trash2 } from 'lucide-react';
import type { ClothState, ProjectorRig, SeatRig, ViewMode } from '../model/types';
import { Panel, RangeRow, Segmented, ToggleRow } from './controls';

export function ViewPanel({ state, onSeat, onProjector, onToggle, onViewMode, onConfirm, onResetTrial, onResetAll }: {
  state: ClothState;
  onSeat: (p: Partial<SeatRig>) => void;
  onProjector: (p: Partial<ProjectorRig>) => void;
  onToggle: (key: keyof ClothState['toggles'], value: boolean) => void;
  onViewMode: (mode: ViewMode) => void;
  onConfirm: () => void;
  onResetTrial: () => void;
  onResetAll: () => void;
}) {
  return (
    <Panel title="席位 · 投影机 · 预览" icon={<Eye size={15} />}>
      <div className="sub-block">
        <div className="sub-block-head"><Eye size={13} /><strong>观众席位视图</strong></div>
        <div className="range-stack">
          <RangeRow label="席位方位角" value={state.seat.angle} min={-60} max={60} step={1} unit="°"
            onChange={v => onSeat({ angle: v })} />
          <RangeRow label="观看俯仰" value={state.seat.elevation} min={-10} max={25} step={0.5} unit="°"
            onChange={v => onSeat({ elevation: v })} />
          <RangeRow label="席位视距" value={state.seat.distance} min={4} max={16} step={0.1} unit=" m"
            display={state.seat.distance.toFixed(1) + ' m'} onChange={v => onSeat({ distance: v })} />
        </div>
      </div>

      <div className="sub-block">
        <div className="sub-block-head"><Projector size={13} /><strong>投影机位（斜拉来源）</strong></div>
        <div className="range-stack">
          <RangeRow label="投影方位偏角" value={state.projector.yaw} min={-25} max={25} step={0.5} unit="°"
            onChange={v => onProjector({ yaw: v })} />
          <RangeRow label="投影俯仰角" value={state.projector.pitch} min={-12} max={18} step={0.5} unit="°"
            onChange={v => onProjector({ pitch: v })} />
          <RangeRow label="投影距离" value={state.projector.distance} min={6} max={14} step={0.1} unit=" m"
            display={state.projector.distance.toFixed(1) + ' m'} onChange={v => onProjector({ distance: v })} />
          <RangeRow label="横向机位偏移" value={state.projector.offsetX} min={-1.6} max={1.6} step={0.05} unit=" m"
            display={state.projector.offsetX.toFixed(2) + ' m'} onChange={v => onProjector({ offsetX: v })} />
        </div>
      </div>

      <div className="toggle-grid">
        <ToggleRow label="应变热力" checked={state.toggles.heat} onChange={v => onToggle('heat', v)} />
        <ToggleRow label="可播放域" checked={state.toggles.playable} onChange={v => onToggle('playable', v)} />
        <ToggleRow label="布面网格" checked={state.toggles.grid} onChange={v => onToggle('grid', v)} />
        <ToggleRow label="试排差异" checked={state.toggles.diff} onChange={v => onToggle('diff', v)} />
      </div>

      <div className="view-mode-block">
        <span className="field-caption">主预览实体</span>
        <Segmented<ViewMode> ariaLabel="预览模式" value={state.viewMode} onChange={onViewMode} options={[
          { value: 'compare', label: '基线+差异' },
          { value: 'trial', label: '只看试排' },
          { value: 'confirmed', label: '只看确认' },
        ]} />
      </div>

      <div className="confirm-actions">
        <button type="button" className="filled-btn" onClick={onConfirm}><CheckCheck size={15} />确认当前布面</button>
        <button type="button" className="subtle-btn" onClick={onResetTrial}><RotateCcw size={14} />重置试排</button>
        <button type="button" className="subtle-btn danger" onClick={onResetAll}><Trash2 size={14} />全部恢复</button>
      </div>
    </Panel>
  );
}
