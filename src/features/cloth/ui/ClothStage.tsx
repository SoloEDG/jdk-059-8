import { useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Layers } from 'lucide-react';
import type { ClothAnalysis, SeatRig, ViewToggles, LockId } from '../model/types';
import { paintClothScene, bindingColor, bindingLabel, type ClothRenderBase } from '../lib/renderCloth';
import { paintTestPattern, adjustFromSamples } from '../model/pattern';

export function ClothStage({ base, diff, seat, toggles, selectedLock, trialAnalysis, fallback, baseKind }: {
  base: ClothRenderBase;
  diff: ClothRenderBase | null;
  seat: SeatRig;
  toggles: ViewToggles;
  selectedLock: LockId;
  trialAnalysis: ClothAnalysis;
  fallback: boolean;
  baseKind: 'confirmed' | 'trial';
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const patternRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const resize = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect();
      setSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = canvasRef.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx || size.w === 0 || size.h === 0) return;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(size.w * scale);
    const height = Math.round(size.h * scale);
    if (el.width !== width || el.height !== height) {
      el.width = width;
      el.height = height;
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    patternRef.current ??= document.createElement('canvas');
    paintTestPattern(patternRef.current, adjustFromSamples(base.analysis.samples));
    paintClothScene(ctx, {
      width: size.w, height: size.h, base, diff, seat, toggles,
      selectedLock, pattern: patternRef.current,
    });
  }, [size, base, diff, seat, toggles, selectedLock]);

  const blocked = trialAnalysis.binding !== 'none';
  const bc = bindingColor(trialAnalysis.binding);

  return (
    <section className="cloth-stage" aria-label="布幕席位预演">
      <canvas ref={canvasRef} aria-label="张紧布幕与投影线宽席位视图" />
      <div className="cloth-hud cloth-hud-top">
        <span className="cloth-hud-chip"><i className="dot" style={{ background: blocked ? bc : '#7ee0c0' }} />
          席位视图 · 方位 {seat.angle}° · 俯仰 {seat.elevation}° · 视距 {seat.distance} m
        </span>
        <span className="cloth-hud-chip">
          <Layers size={12} />
          {fallback
            ? '无解保护：实体为已确认布面'
            : baseKind === 'confirmed'
              ? (diff ? '实体：已确认布面 · 叠加试排差异' : '实体：已确认布面基线')
              : '实体：当前试排布面'}
        </span>
      </div>
      <div className="cloth-legend">
        <span><i className="lg-solid" />已确认布面 / 投影</span>
        {diff && toggles.diff && <>
          <span><i className="lg-dash cyan" />试排网格</span>
          <span><i className="lg-dash rose" />试排基准线</span>
          <span><i className="lg-diamond" />试排锁定点</span>
        </>}
      </div>
      <div className="cloth-hud cloth-hud-bottom">
        <span>布形 · 应变 · 投影 · 席位共用同一状态</span>
        <span>求解耗时 {trialAnalysis.computeMs} ms · 网格 {trialAnalysis.mesh.nx}×{trialAnalysis.mesh.ny}</span>
      </div>
      {blocked && (
        <div className="cloth-diagnosis" style={{ borderColor: bc }} role="alert">
          <div className="cloth-diagnosis-head" style={{ color: bc }}>
            <AlertTriangle size={15} />
            <strong>罩幕最窄处无匹配解 · {bindingLabel(trialAnalysis.binding)}</strong>
            {fallback && <span className="cloth-fallback-tag">预览保留已确认布面</span>}
          </div>
          <p>{trialAnalysis.reason}</p>
          <div className="cloth-margins">
            <span>夹点余量 <b style={{ color: trialAnalysis.bottleneck.margins.clamp < 0 ? '#ff6b6b' : '#7ee0c0' }}>{trialAnalysis.bottleneck.margins.clamp >= 0 ? '+' : ''}{trialAnalysis.bottleneck.margins.clamp.toFixed(2)} m</b></span>
            <span>应变余量 <b style={{ color: trialAnalysis.bottleneck.margins.strain < 0 ? '#ff6b6b' : '#7ee0c0' }}>{(trialAnalysis.bottleneck.margins.strain * 100).toFixed(1)} pt</b></span>
            <span>断面可见率 <b style={{ color: trialAnalysis.bottleneck.margins.occlusion < 0.6 ? '#b794f6' : '#7ee0c0' }}>{Math.round(trialAnalysis.bottleneck.margins.occlusion * 100)}%</b></span>
            <span>最窄断面 <b>{trialAnalysis.narrowestWidth.toFixed(2)} m @ v={trialAnalysis.narrowestV.toFixed(2)}</b></span>
          </div>
        </div>
      )}
      {!blocked && trialAnalysis.pass && (
        <div className="cloth-ok-badge">
          <CheckCircle2 size={14} />
          线宽均匀度 ±{trialAnalysis.devEffPct.toFixed(1)}%（容差 ±{trialAnalysis.tolPct.toFixed(0)}%）已达标
        </div>
      )}
    </section>
  );
}
