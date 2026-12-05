import { Activity, Crosshair, Map as MapIcon, Ruler, Sparkles, TrendingUp } from 'lucide-react';
import { useClothLab } from './useClothLab';
import { ClothStage } from './ClothStage';
import { MaterialPanel } from './MaterialPanel';
import { TensionPanel } from './TensionPanel';
import { LockPanel } from './LockPanel';
import { MatchPanel } from './MatchPanel';
import { ViewPanel } from './ViewPanel';
import { PlayableMap } from './PlayableMap';
import { TensionChart } from './TensionChart';
import { Panel } from './controls';
import type { ClothAnalysis } from '../model/types';

function MetricChip({ icon, label, value, sub, tone }: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  tone: 'good' | 'bad' | 'warn' | 'plain';
}) {
  return (
    <div className={'metric-chip tone-' + tone}>
      <span className="metric-ic">{icon}</span>
      <span className="metric-body">
        <span className="metric-label">{label}</span>
        <strong className="metric-value">{value}</strong>
        <em className="metric-sub">{sub}</em>
      </span>
    </div>
  );
}

function MetricStrip({ analysis }: { analysis: ClothAnalysis }) {
  const alignTone = analysis.maxAlignMm > 20 ? 'bad' : analysis.maxAlignMm > 5 ? 'warn' : 'good';
  const seamTone = analysis.seamRisk === 'high' ? 'bad' : analysis.seamRisk === 'mid' ? 'warn' : 'good';
  return (
    <div className="metric-strip">
      <MetricChip
        icon={<Ruler size={16} />}
        label="观众席线宽均匀度"
        value={'±' + analysis.devEffPct.toFixed(1) + '%'}
        sub={'原始等像素 ±' + analysis.devRawPct.toFixed(1) + '% · 容差 ±' + analysis.tolPct.toFixed(0) + '%'}
        tone={analysis.pass ? 'good' : 'bad'}
      />
      <MetricChip
        icon={<Activity size={16} />}
        label="布面峰值局部应变"
        value={(analysis.maxStrain * 100).toFixed(2) + '%'}
        sub={'上限 ' + (analysis.strainLimit * 100).toFixed(1) + '% · ' + (analysis.strainPass ? '未超限' : '已超限')}
        tone={analysis.strainPass ? 'good' : 'bad'}
      />
      <MetricChip
        icon={<MapIcon size={16} />}
        label="真实可播放区域"
        value={(analysis.playableFraction * 100).toFixed(0) + '%'}
        sub={analysis.playableM2.toFixed(1) + ' m² · 最窄断面 ' + analysis.narrowestWidth.toFixed(2) + ' m'}
        tone="plain"
      />
      <MetricChip
        icon={<Crosshair size={16} />}
        label="锁定端点对齐误差"
        value={analysis.maxAlignMm.toFixed(0) + ' mm'}
        sub={analysis.align.map(a => a.label + ' ' + a.mm.toFixed(0)).join(' · ')}
        tone={alignTone}
      />
      <MetricChip
        icon={<Sparkles size={16} />}
        label="亮度补偿错边风险"
        value={analysis.seamRisk === 'high' ? '高' : analysis.seamRisk === 'mid' ? '中' : '低'}
        sub={'褶背亮度梯度 ' + analysis.seamIndex.toFixed(2)}
        tone={seamTone}
      />
      <MetricChip
        icon={<TrendingUp size={16} />}
        label="可匹配张力区间"
        value={analysis.feasibleRange ? analysis.feasibleRange[0] + '–' + analysis.feasibleRange[1] : '无解'}
        sub={analysis.feasibleRange ? 'N/m · 推荐 ' + analysis.recommendedT + ' N/m' : '见最窄处约束诊断'}
        tone={analysis.feasibleRange ? 'good' : 'bad'}
      />
    </div>
  );
}

export function ClothLab() {
  const lab = useClothLab();
  const { state, analysis } = lab;
  return (
    <div className="cloth-console">
      <div className="cloth-left">
        <MaterialPanel state={state} onMaterial={lab.setMaterial} />
        <TensionPanel state={state} onPreset={lab.applyPreset} onAxis={lab.setTensionAxis} />
      </div>

      <div className="cloth-center">
        <MetricStrip analysis={analysis} />
        <ClothStage
          base={lab.stageBase}
          diff={lab.stageDiff}
          seat={state.seat}
          toggles={state.toggles}
          selectedLock={state.selectedLock}
          trialAnalysis={analysis}
          fallback={lab.fallback}
          baseKind={lab.stageBase.kind}
        />
        <div className="cloth-charts">
          <Panel title="真实可播放区域 · 布面 UV 图" icon={<MapIcon size={15} />} className="chart-panel">
            <PlayableMap
              analysis={analysis}
              setup={state}
              selectedLock={state.selectedLock}
              onPick={lab.pickUV}
            />
          </Panel>
          <Panel title="张力与线宽匹配范围" icon={<TrendingUp size={15} />} className="chart-panel">
            <TensionChart
              points={analysis.sweep}
              strainLimitPct={analysis.strainLimit * 100}
              tolPct={analysis.tolPct}
              currentT={state.tension.warp}
              feasibleRange={analysis.feasibleRange}
              onPick={lab.applyTensionT}
            />
          </Panel>
        </div>
      </div>

      <div className="cloth-right">
        <MatchPanel
          state={state}
          analysis={analysis}
          onStrategy={s => lab.patchSetup({ strategy: s })}
          onAlpha={v => lab.patchSetup({ alpha: v })}
          onBrightness={v => lab.patchSetup({ brightness: v })}
          onTol={v => lab.patchSetup({ tol: v })}
          onSolve={lab.runSolve}
          onRecommend={lab.applyRecommended}
        />
        <LockPanel
          state={state}
          analysis={analysis}
          onToggle={lab.toggleLock}
          onSelect={lab.selectLock}
          onUV={lab.setLockUV}
          onAlign={lab.alignProjector}
        />
        <ViewPanel
          state={state}
          onSeat={lab.setSeat}
          onProjector={lab.setProjector}
          onToggle={(key, value) => lab.patch({ toggles: { ...state.toggles, [key]: value } })}
          onViewMode={mode => lab.patch({ viewMode: mode })}
          onConfirm={lab.confirmCloth}
          onResetTrial={lab.resetTrial}
          onResetAll={lab.resetAll}
        />
      </div>

      <p className="status cloth-status" role="status">{lab.message}</p>
    </div>
  );
}
