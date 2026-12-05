import { Gauge } from 'lucide-react';
import type { ClothState } from '../model/types';
import { TENSION_PRESETS, TENSION_RANGE, materialById, nominalStrain } from '../model/rig';
import { Panel, RangeRow } from './controls';

export function TensionPanel({ state, onPreset, onAxis }: {
  state: ClothState;
  onPreset: (id: ClothState['presetId'], tension: ClothState['tension'], name: string) => void;
  onAxis: (axis: 'warp' | 'weft', value: number) => void;
}) {
  const material = materialById(state.materialId);
  const eps = nominalStrain(material, state.tension);
  return (
    <Panel title="可改张力组" icon={<Gauge size={15} />}
      action={<span className="panel-action-text">N/m</span>}>
      <div className="preset-grid">
        {TENSION_PRESETS.map(p => (
          <button
            key={p.id}
            type="button"
            className={'preset-btn' + (state.presetId === p.id ? ' is-active' : '')}
            aria-pressed={state.presetId === p.id}
            onClick={() => onPreset(p.id, p.tension, p.name)}
          >
            <strong>{p.name}</strong>
            <span>{p.tension.warp}/{p.tension.weft}</span>
            <em>{p.hint}</em>
          </button>
        ))}
      </div>
      <div className="range-stack">
        <RangeRow
          label="经向张力（沿字行）"
          value={state.tension.warp}
          min={TENSION_RANGE.min} max={TENSION_RANGE.max} step={TENSION_RANGE.step} unit=" N/m"
          display={`${state.tension.warp} · ε ${(eps.warp * 100).toFixed(2)}%`}
          onChange={v => onAxis('warp', v)}
        />
        <RangeRow
          label="纬向张力（跨行）"
          value={state.tension.weft}
          min={TENSION_RANGE.min} max={TENSION_RANGE.max} step={TENSION_RANGE.step} unit=" N/m"
          display={`${state.tension.weft} · ε ${(eps.weft * 100).toFixed(2)}%`}
          onChange={v => onAxis('weft', v)}
        />
      </div>
      <p className="panel-note">
        张力同时改变名义伸长与褶幅：张力越高布越平、线宽映射越均匀，但局部应变逼近布面上限。
        {state.presetId === 'custom' && <strong className="custom-tag">自定义档位</strong>}
      </p>
    </Panel>
  );
}
