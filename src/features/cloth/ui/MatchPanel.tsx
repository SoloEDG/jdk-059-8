import { Wand2, Sparkles, Minus, ArrowRight } from 'lucide-react';
import type { ClothAnalysis, ClothState, StrategyId } from '../model/types';
import { Panel, RangeRow, Segmented } from './controls';
import { bindingLabel } from '../lib/renderCloth';

const STRATEGY_OPTIONS: { value: StrategyId; label: string; hint: string }[] = [
  { value: 'geometric', label: '几何预畸变', hint: '按实测线宽场反向改变源线宽，不依赖亮度' },
  { value: 'brightness', label: '亮度弥补', hint: '用增益/辉光补偿观感线宽，褶背可能出现亮度错边' },
  { value: 'none', label: '原始等像素', hint: '不做补偿，保留投影机等宽像素' },
];

export function MatchPanel({ state, analysis, onStrategy, onAlpha, onBrightness, onTol, onSolve, onRecommend }: {
  state: ClothState;
  analysis: ClothAnalysis;
  onStrategy: (s: StrategyId) => void;
  onAlpha: (v: number) => void;
  onBrightness: (v: number) => void;
  onTol: (v: number) => void;
  onSolve: () => void;
  onRecommend: () => void;
}) {
  const seamColor = analysis.seamRisk === 'high' ? '#ff6b6b' : analysis.seamRisk === 'mid' ? '#fbbf24' : '#7ee0c0';
  return (
    <Panel title="线宽匹配求解" icon={<Wand2 size={15} />}>
      <Segmented ariaLabel="线宽补偿策略" options={STRATEGY_OPTIONS} value={state.strategy} onChange={onStrategy} />
      <p className="panel-note compact strategy-hint">
        {STRATEGY_OPTIONS.find(o => o.value === state.strategy)?.hint}
      </p>
      <div className="range-stack">
        <RangeRow label="均匀容差" value={Math.round(state.tol * 100)} min={3} max={10} step={0.5}
          display={'±' + (state.tol * 100).toFixed(1) + '%'}
          onChange={v => onTol(v / 100)} />
        <RangeRow label="几何预畸变强度" value={Math.round(state.alpha * 100)} min={0} max={100}
          display={Math.round(state.alpha * 100) + '%'} disabled={state.strategy !== 'geometric'}
          onChange={v => onAlpha(v / 100)} />
        <RangeRow label="亮度/加粗补偿强度" value={Math.round(state.brightness * 100)} min={0} max={100}
          display={Math.round(state.brightness * 100) + '%'} disabled={state.strategy !== 'brightness'}
          onChange={v => onBrightness(v / 100)} />
      </div>

      <button type="button" className="filled-btn solve-btn" onClick={onSolve}>
        <Sparkles size={15} /> 求解并施加预畸变
      </button>

      <div className="match-results">
        <div className="result-row">
          <span>原始等像素偏差</span>
          <b className={analysis.devRawPct > state.tol * 100 ? 'bad' : 'good'}>±{analysis.devRawPct.toFixed(1)}%</b>
        </div>
        <div className="result-row">
          <span>当前策略后偏差</span>
          <b className={analysis.pass ? 'good' : 'bad'}>±{analysis.devEffPct.toFixed(1)}%</b>
        </div>
        <div className="result-row">
          <span>求解状态</span>
          <b style={{ color: analysis.binding === 'none' ? '#7ee0c0' : bindingColorHex(analysis.binding) }}>
            {analysis.binding === 'none' ? '存在匹配解' : bindingLabel(analysis.binding) + '约束'}
          </b>
        </div>
        <div className="result-row">
          <span>褶皱背面亮度错边</span>
          <b style={{ color: seamColor }}>
            {analysis.seamRisk === 'high' ? '高风险' : analysis.seamRisk === 'mid' ? '中风险' : '低风险'}
            <em>（梯度 {analysis.seamIndex.toFixed(2)}）</em>
          </b>
        </div>
      </div>

      <div className="range-compare">
        <div className="range-compare-head">
          <span>可匹配张力 / 变形范围</span>
          {analysis.feasibleRange
            ? <b className="good">{analysis.feasibleRange[0]}–{analysis.feasibleRange[1]} N/m</b>
            : <b className="bad">无可行区间</b>}
        </div>
        <button type="button" className="subtle-btn wide" onClick={onRecommend} disabled={analysis.recommendedT == null}>
          采用推荐张力 {analysis.recommendedT ?? '—'} N/m <ArrowRight size={13} />
        </button>
        <p className="panel-note compact">
          扫描 60–700 N/m（25 档，粗网格），逐档检查应变上限、断面可见率、夹点框余量与校正量程；
          下方曲线图可直接点选任意张力。
        </p>
        {state.strategy === 'brightness' && (
          <p className="warn-note"><Minus size={12} /> 亮度补偿会放大褶背明暗跳变，建议改用几何预畸变。</p>
        )}
      </div>
    </Panel>
  );
}

function bindingColorHex(b: string): string {
  return ({ clamp: '#fbbf24', strain: '#ff6b6b', occlusion: '#b794f6', range: '#94a3b8', none: '#7ee0c0' } as Record<string, string>)[b] ?? '#ffaf82';
}
