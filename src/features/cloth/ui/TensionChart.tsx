import { useLayoutEffect, useRef, useState } from 'react';
import type { SweepPoint } from '../model/types';
import { TENSION_RANGE } from '../model/rig';
import { bindingColor } from '../lib/renderCloth';

const BINDING_FILL: Record<string, string> = {
  none: 'rgba(126,224,192,.16)',
  clamp: 'rgba(251,191,36,.16)',
  strain: 'rgba(255,107,107,.18)',
  occlusion: 'rgba(183,148,246,.18)',
  range: 'rgba(148,163,184,.16)',
};

export function TensionChart({ points, strainLimitPct, tolPct, currentT, feasibleRange, onPick }: {
  points: SweepPoint[];
  strainLimitPct: number;
  tolPct: number;
  currentT: number;
  feasibleRange: [number, number] | null;
  onPick: (t: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const dragging = useRef(false);

  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect();
      setSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = canvasRef.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx || size.w === 0 || points.length === 0) return;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    el.width = Math.round(size.w * scale);
    el.height = Math.round(size.h * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const W = size.w, H = size.h;
    const padL = 40, padR = 12, padT = 16, padB = 26;
    const pw = W - padL - padR;
    const ph = H - padT - padB;
    const tMin = TENSION_RANGE.min, tMax = TENSION_RANGE.max;
    const yMax = Math.max(12, strainLimitPct * 1.35, ...points.map(p => p.maxStrain * 100), ...points.map(p => p.dev));
    const x = (t: number) => padL + ((t - tMin) / (tMax - tMin)) * pw;
    const y = (v: number) => padT + ph - Math.min(yMax, v) / yMax * ph;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#17141c';
    ctx.fillRect(0, 0, W, H);

    // 约束着色带
    const stepT = (tMax - tMin) / (points.length - 1);
    for (const p of points) {
      ctx.fillStyle = BINDING_FILL[p.binding] ?? BINDING_FILL.range;
      ctx.fillRect(x(p.T - stepT / 2), padT, x(p.T + stepT / 2) - x(p.T - stepT / 2) + 1, ph);
    }

    // 网格与 y 轴
    ctx.font = '9px "Space Mono",monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const ticks = 4;
    for (let k = 0; k <= ticks; k++) {
      const v = (yMax * k) / ticks;
      const yy = y(v);
      ctx.strokeStyle = 'rgba(255,255,255,.07)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W - padR, yy); ctx.stroke();
      ctx.fillStyle = '#a99ba0';
      ctx.fillText(v.toFixed(0) + '%', padL - 6, yy);
    }
    // x 轴刻度
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const t of [100, 200, 300, 400, 500, 600, 700]) {
      ctx.fillStyle = '#a99ba0';
      ctx.fillText(String(t), x(t), H - padB + 7);
    }
    ctx.fillStyle = '#cbb3a6';
    ctx.font = '10px "PingFang SC",sans-serif';
    ctx.fillText('张力 T (N/m，经向，纬向按比例联动) →', padL + pw / 2, H - 8);

    // 应变上限线
    ctx.strokeStyle = '#ff6b6b';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(padL, y(strainLimitPct)); ctx.lineTo(W - padR, y(strainLimitPct)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ff9d9d';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.font = '600 10px "PingFang SC",sans-serif';
    ctx.fillText('应变上限 ' + strainLimitPct.toFixed(1) + '%', padL + 4, y(strainLimitPct) - 2);

    // 容差线
    ctx.strokeStyle = 'rgba(126,224,192,.8)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(padL, y(tolPct)); ctx.lineTo(W - padR, y(tolPct)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#7ee0c0';
    ctx.textAlign = 'right';
    ctx.fillText('线宽容差 ±' + tolPct.toFixed(0) + '%', W - padR - 4, y(tolPct) - 2);

    // 曲线
    const drawCurve = (value: (p: SweepPoint) => number, color: string, width: number) => {
      ctx.beginPath();
      points.forEach((p, i) => {
        const px = x(p.T), py = y(value(p));
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    drawCurve(p => p.maxStrain * 100, '#ff9d6c', 2);
    drawCurve(p => p.dev, '#7dd3fc', 1.8);
    for (const p of points) {
      ctx.beginPath();
      ctx.arc(x(p.T), y(p.maxStrain * 100), 2.4, 0, Math.PI * 2);
      ctx.fillStyle = bindingColor(p.binding);
      ctx.fill();
    }

    // 可行区间条
    if (feasibleRange) {
      const [a, b] = feasibleRange;
      const yy = padT + 6;
      ctx.strokeStyle = '#7ee0c0';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x(a), yy); ctx.lineTo(x(b), yy); ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.fillStyle = '#0f1a16';
      ctx.font = '600 10px "PingFang SC",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('可匹配张力区间 ' + a + '–' + b + ' N/m', (x(a) + x(b)) / 2, yy);
    }

    // 当前张力游标
    const cx = x(Math.max(tMin, Math.min(tMax, currentT)));
    ctx.strokeStyle = '#ffd1ad';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + ph); ctx.stroke();
    ctx.fillStyle = '#ffd1ad';
    ctx.beginPath();
    ctx.moveTo(cx, padT); ctx.lineTo(cx - 5, padT - 6); ctx.lineTo(cx + 5, padT - 6);
    ctx.closePath(); ctx.fill();
  }, [size, points, strainLimitPct, tolPct, currentT, feasibleRange]);

  function pick(event: React.PointerEvent<HTMLCanvasElement>) {
    const el = canvasRef.current;
    if (!el || size.w === 0) return;
    const rect = el.getBoundingClientRect();
    const padL = 40, padR = 12;
    const pw = size.w - padL - padR;
    const px = event.clientX - rect.left;
    const t = TENSION_RANGE.min + ((px - padL) / pw) * (TENSION_RANGE.max - TENSION_RANGE.min);
    if (t < TENSION_RANGE.min - 20 || t > TENSION_RANGE.max + 20) return;
    onPick(Math.max(TENSION_RANGE.min, Math.min(TENSION_RANGE.max, Math.round(t))));
  }

  return (
    <div className="chart-wrap">
      <canvas
        ref={canvasRef}
        className="chart-canvas"
        aria-label="张力扫描与线宽匹配可行性曲线，点击可选择张力"
        onPointerDown={e => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); pick(e); }}
        onPointerMove={e => { if (dragging.current) pick(e); }}
        onPointerUp={() => { dragging.current = false; }}
      />
      <div className="chart-legend">
        <span><i className="lg-line orange" />峰值应变</span>
        <span><i className="lg-line sky" />校正后线宽偏差</span>
        <span><i className="lg-swatch" style={{ background: BINDING_FILL.none }} />可行</span>
        <span><i className="lg-swatch" style={{ background: BINDING_FILL.strain }} />应变</span>
        <span><i className="lg-swatch" style={{ background: BINDING_FILL.occlusion }} />遮挡</span>
        <span><i className="lg-swatch" style={{ background: BINDING_FILL.clamp }} />夹点</span>
      </div>
    </div>
  );
}
