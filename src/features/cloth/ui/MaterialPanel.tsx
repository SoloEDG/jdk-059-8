import { Layers, MapPin } from 'lucide-react';
import type { ClothState } from '../model/types';
import { CLAMPS, MATERIALS, nominalStrain, peakStrainEstimate } from '../model/rig';
import { Panel } from './controls';

export function MaterialPanel({ state, onMaterial }: {
  state: ClothState;
  onMaterial: (id: ClothState['materialId']) => void;
}) {
  const current = MATERIALS.find(m => m.id === state.materialId)!;
  const eps = nominalStrain(current, state.tension);
  return (
    <Panel title="两种布面" icon={<Layers size={15} />}>
      <div className="material-list">
        {MATERIALS.map(m => {
          const active = m.id === state.materialId;
          const e = nominalStrain(m, state.tension);
          const peak = peakStrainEstimate(m, state.tension);
          return (
            <button
              key={m.id}
              type="button"
              className={'material-card' + (active ? ' is-active' : '')}
              aria-pressed={active}
              onClick={() => onMaterial(m.id)}
            >
              <span className="material-swatch" style={{
                background: `repeating-linear-gradient(${m.id === 'linen' ? '45deg' : '0deg'}, rgb(${m.color.join(',')}) 0 3px, rgba(0,0,0,.18) 3px 4px)`,
              }} />
              <span className="material-body">
                <span className="material-name">{m.name}</span>
                <span className="material-tag">{m.tag} · {m.weave}</span>
                <span className="material-spec">
                  裁片 {m.cutW.toFixed(2)}×{m.cutH.toFixed(2)} m · 应变上限 {(m.strainLimit * 100).toFixed(1)}%
                </span>
                <span className="material-strain" style={{ color: peak > m.strainLimit ? '#ff8a8a' : '#7ee0c0' }}>
                  当前总应变 经 {(e.warp * 100).toFixed(1)}% / 纬 {(e.weft * 100).toFixed(1)}%
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="panel-note">{current.limitNote}</p>

      <div className="clamp-head"><MapPin size={13} /><strong>固定夹点 · 8 点</strong><span>坐标不随张力改变</span></div>
      <ul className="clamp-list">
        {CLAMPS.map(c => (
          <li key={c.id}>
            <span className="clamp-dot" data-role={c.role} />
            <span className="clamp-name">{c.name}</span>
            <code>({c.world.x.toFixed(2)}, {c.world.y.toFixed(2)})</code>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
