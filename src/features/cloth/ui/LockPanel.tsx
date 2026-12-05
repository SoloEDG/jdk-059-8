import { Crosshair, Lock, LockOpen, ScanSearch } from 'lucide-react';
import type { ClothAnalysis, ClothState, LockId, Vec2 } from '../model/types';
import { LOCK_META } from '../model/defaults';
import { Panel, RangeRow } from './controls';

export function LockPanel({ state, analysis, onToggle, onSelect, onUV, onAlign }: {
  state: ClothState;
  analysis: ClothAnalysis;
  onToggle: (id: LockId) => void;
  onSelect: (id: LockId) => void;
  onUV: (id: LockId, uv: Vec2) => void;
  onAlign: () => void;
}) {
  const selected = state.locks.find(l => l.id === state.selectedLock) ?? state.locks[0];
  const alignOf = (id: LockId) => analysis.align.find(a => a.id === id)?.mm ?? 0;
  return (
    <Panel title="幕面锁定点" icon={<Crosshair size={15} />}
      action={<button type="button" className="subtle-btn" onClick={onAlign}><ScanSearch size={13} />对齐投影</button>}>
      <p className="panel-note compact">必须对齐的端点与小字锁定在实际布面材料坐标上；试排与求解都会保持这些锚点。</p>
      <div className="lock-list">
        {state.locks.map(lock => {
          const active = lock.id === state.selectedLock;
          const mm = alignOf(lock.id);
          return (
            <div key={lock.id} className={'lock-row' + (active ? ' is-active' : '')}>
              <button type="button" className="lock-select" onClick={() => onSelect(lock.id)} aria-pressed={active}>
                {lock.locked ? <Lock size={13} className="lock-ic" /> : <LockOpen size={13} className="lock-ic off" />}
                <span className="lock-text">
                  <strong>{lock.label}</strong>
                  <em>{LOCK_META[lock.id].hint}</em>
                </span>
                <span className={'lock-mm' + (mm > 20 ? ' bad' : mm > 5 ? ' warn' : '')}>{mm.toFixed(0)} mm</span>
              </button>
              <button
                type="button"
                className={'lock-toggle' + (lock.locked ? ' on' : '')}
                aria-label={lock.locked ? `解除${lock.label}锁定` : `锁定${lock.label}`}
                aria-pressed={lock.locked}
                onClick={() => onToggle(lock.id)}
              >{lock.locked ? '已锁' : '未锁'}</button>
            </div>
          );
        })}
      </div>
      <div className="lock-editor">
        <div className="lock-editor-head">
          <strong>编辑 · {selected.label}</strong>
          <span>也可在下方「可播放域」图上点选放置</span>
        </div>
        <RangeRow label="u 经向位置" value={selected.uv.u} min={0} max={1} step={0.005}
          display={selected.uv.u.toFixed(3)} onChange={v => onUV(selected.id, { ...selected.uv, u: v })} />
        <RangeRow label="v 纬向位置" value={selected.uv.v} min={0} max={1} step={0.005}
          display={selected.uv.v.toFixed(3)} onChange={v => onUV(selected.id, { ...selected.uv, v: v })} />
      </div>
    </Panel>
  );
}
