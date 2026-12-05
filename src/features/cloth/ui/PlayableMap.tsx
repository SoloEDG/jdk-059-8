import { useLayoutEffect, useRef, useState } from 'react';
import type { ClothAnalysis, ClothSetup, LockId, Vec2 } from '../model/types';
import { CELL } from '../model/types';
import { CLAMPS } from '../model/rig';
import { applyH, invertH } from '../lib/homography';
import { projectorHomography } from '../lib/projector';
import { LOCK_ANCHORS } from '../model/pattern';

const STATUS_COLOR = ['rgba(72,187,142,.55)', 'rgba(28,25,34,.85)', 'rgba(229,72,77,.6)', 'rgba(150,110,230,.6)'];
const STATUS_LABEL = ['可播放', '投影外/幕外', '应变超限', '褶背遮挡'];

interface PlotGeom {
  padL: number; padR: number; padT: number; padB: number;
  w: number; h: number;
  x: (u: number) => number;
  y: (v: number) => number;
  invert: (px: number, py: number) => Vec2;
}

function plotGeom(w: number, h: number): PlotGeom {
  const padL = 34, padR = 12, padT = 12, padB = 26;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  return {
    padL, padR, padT, padB, w, h,
    x: (u) => padL + u * pw,
    y: (v) => padT + (1 - v) * ph,
    invert: (px, py) => ({ u: (px - padL) / pw, v: 1 - (py - padT) / ph }),
  };
}

export function PlayableMap({ analysis, setup, selectedLock, onPick }: {
  analysis: ClothAnalysis;
  setup: ClothSetup;
  selectedLock: LockId;
  onPick: (uv: Vec2) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const dragRef = useRef(false);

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
    if (!el || !ctx || size.w === 0) return;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    el.width = Math.round(size.w * scale);
    el.height = Math.round(size.h * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const g = plotGeom(size.w, size.h);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.fillStyle = '#17141c';
    ctx.fillRect(0, 0, size.w, size.h);

    // 单元状态
    const cw = (g.w - g.padL - g.padR) / analysis.mesh.nx;
    const ch = (g.h - g.padT - g.padB) / analysis.mesh.ny;
    for (let j = 0; j < analysis.mesh.ny; j++) {
      for (let i = 0; i < analysis.mesh.nx; i++) {
        const code = analysis.cellStatus[j * analysis.mesh.nx + i];
        ctx.fillStyle = STATUS_COLOR[code];
        ctx.fillRect(g.padL + i * cw, g.padT + j * ch, cw + 0.6, ch + 0.6);
      }
    }

    // UV 网格与刻度
    ctx.strokeStyle = 'rgba(255,255,255,.08)';
    ctx.lineWidth = 1;
    ctx.font = '9px "Space Mono",monospace';
    ctx.fillStyle = '#a99ba0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const t of [0, 0.5, 1]) {
      ctx.beginPath(); ctx.moveTo(g.x(t), g.padT); ctx.lineTo(g.x(t), g.padT + (g.h - g.padT - g.padB)); ctx.stroke();
      ctx.fillText(t.toFixed(1), g.x(t), g.h - g.padB + 7);
      ctx.beginPath(); ctx.moveTo(g.padL, g.y(t)); ctx.lineTo(g.padL + (g.w - g.padL - g.padR), g.y(t)); ctx.stroke();
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.toFixed(1), g.padL - 5, g.y(t));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
    }
    ctx.fillStyle = '#cbb3a6';
    ctx.font = '10px "PingFang SC",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('u 经向 →', g.padL + (g.w - g.padL - g.padR) / 2, g.h - 10);
    ctx.save();
    ctx.translate(11, g.padT + (g.h - g.padT - g.padB) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('v 纬向 ↑', 0, 0);
    ctx.restore();

    // 投影机覆盖四边形（字卡单位方 → 布面 UV）
    const H = projectorHomography(setup.projector);
    const quad: Vec2[] = [{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 1, v: 1 }, { u: 0, v: 1 }].map(t => applyH(H, t));
    ctx.beginPath();
    quad.forEach((p, i) => (i === 0 ? ctx.moveTo(g.x(p.u), g.y(p.v)) : ctx.lineTo(g.x(p.u), g.y(p.v))));
    ctx.closePath();
    ctx.strokeStyle = '#ffcf8a';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 基准线在 UV 域的轨迹
    for (const rule of analysis.rules) {
      if (rule.kind === 'caption') continue;
      const pts = rule.samples.slice().sort((a, b) => a.frac - b.frac);
      ctx.beginPath();
      pts.forEach((s, i) => (i === 0 ? ctx.moveTo(g.x(s.uv.u), g.y(s.uv.v)) : ctx.lineTo(g.x(s.uv.u), g.y(s.uv.v))));
      ctx.strokeStyle = rule.kind === 'h' ? 'rgba(255,233,210,.9)' : 'rgba(200,218,255,.9)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // 最窄断面
    const nv = analysis.narrowestV;
    ctx.beginPath();
    ctx.moveTo(g.padL, g.y(nv));
    ctx.lineTo(g.padL + (g.w - g.padL - g.padR), g.y(nv));
    ctx.strokeStyle = '#ff6b6b';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ff9d9d';
    ctx.font = '600 10px "PingFang SC",sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('最窄断面 v=' + nv.toFixed(2) + ' · ' + analysis.narrowestWidth.toFixed(2) + 'm', g.padL + 4, g.y(nv) - 3);

    // 固定夹点
    for (const clamp of CLAMPS) {
      const x = g.x(clamp.uv.u), y = g.y(clamp.uv.v);
      ctx.fillStyle = '#ffb37e';
      ctx.strokeStyle = '#2a1d18';
      ctx.lineWidth = 1;
      ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
      ctx.strokeRect(x - 3.5, y - 3.5, 7, 7);
    }

    // 锁定点
    for (const lock of setup.locks) {
      const x = g.x(lock.uv.u), y = g.y(lock.uv.v);
      const active = lock.id === selectedLock;
      ctx.beginPath();
      ctx.arc(x, y, active ? 8 : 6, 0, Math.PI * 2);
      ctx.fillStyle = lock.locked ? 'rgba(255,179,126,.3)' : 'rgba(138,131,144,.2)';
      ctx.fill();
      ctx.strokeStyle = lock.locked ? '#ffd1a8' : '#8a8390';
      ctx.lineWidth = active ? 2.2 : 1.5;
      ctx.stroke();
      ctx.fillStyle = '#ffe3cc';
      ctx.font = '600 10px "PingFang SC",sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(lock.label, x + 9, y - 6);
    }

    // 锁定锚点（字卡应到达的 UV，来自当前投影机）
    const Hinv = invertH(H);
    void Hinv;
    for (const id of Object.keys(LOCK_ANCHORS) as LockId[]) {
      const uv = applyH(H, LOCK_ANCHORS[id]);
      const x = g.x(uv.u), y = g.y(uv.v);
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(126,224,192,.9)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }, [size, analysis, setup, selectedLock]);

  function pick(event: React.PointerEvent<HTMLCanvasElement>) {
    const el = canvasRef.current;
    if (!el || size.w === 0) return;
    const rect = el.getBoundingClientRect();
    const g = plotGeom(size.w, size.h);
    const uv = g.invert(event.clientX - rect.left, event.clientY - rect.top);
    if (uv.u < -0.02 || uv.u > 1.02 || uv.v < -0.02 || uv.v > 1.02) return;
    onPick({ u: Math.max(0, Math.min(1, uv.u)), v: Math.max(0, Math.min(1, uv.v)) });
  }

  return (
    <div className="map-wrap">
      <canvas
        ref={canvasRef}
        className="map-canvas"
        aria-label="布面可播放域与锁定点地图，点击可放置当前锁定点"
        onPointerDown={e => { dragRef.current = true; e.currentTarget.setPointerCapture(e.pointerId); pick(e); }}
        onPointerMove={e => { if (dragRef.current) pick(e); }}
        onPointerUp={() => { dragRef.current = false; }}
      />
      <div className="map-legend">
        {STATUS_LABEL.map((label, i) => (
          <span key={label}><i style={{ background: STATUS_COLOR[i] }} />{label}</span>
        ))}
        <span><i className="lg-line amber" />投影覆盖</span>
        <span><i className="lg-dot mint" />字卡锚点</span>
      </div>
    </div>
  );
}
