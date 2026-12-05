import type { ClothAnalysis, ClothSetup, LockId, SeatRig, ViewToggles, Vec3 } from '../model/types';
import { CLAMPS, MATERIALS } from '../model/rig';
import { PATTERN_H, PATTERN_W } from '../model/pattern';
import { applyH, invertH } from './homography';
import { projectCam, seatCamera, type Camera, type ScreenPoint } from './camera';
import { projectorHomography, projectorShade } from './projector';
import { samplePos } from './mesh';

export interface ClothRenderBase {
  setup: ClothSetup;
  analysis: ClothAnalysis;
}
export interface ClothRenderInput {
  width: number;
  height: number;
  base: ClothRenderBase;
  diff?: ClothRenderBase | null;
  seat: SeatRig;
  toggles: ViewToggles;
  selectedLock: LockId;
  pattern: HTMLCanvasElement;
}

type GridCoord = { i: number; j: number };
type Tri = {
  a: Vec3; b: Vec3; c: Vec3;
  na: Vec3; nb: Vec3; nc: Vec3;
  depth: number;
  cell: number;
  grid: [GridCoord, GridCoord, GridCoord];
};

function heatColor(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  const stops: [number, [number, number, number]][] = [
    [0, [38, 64, 96]],
    [0.4, [47, 158, 143]],
    [0.72, [224, 179, 65]],
    [1, [229, 72, 77]],
  ];
  for (let k = 0; k < stops.length - 1; k++) {
    const [t0, c0] = stops[k];
    const [t1, c1] = stops[k + 1];
    if (x <= t1) {
      const f = (x - t0) / (t1 - t0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f),
      ];
    }
  }
  return stops[stops.length - 1][1];
}

function drawTexturedTri(
  ctx: CanvasRenderingContext2D, image: HTMLCanvasElement,
  src: [ScreenPoint, ScreenPoint, ScreenPoint], dst: [ScreenPoint, ScreenPoint, ScreenPoint],
) {
  const [s0, s1, s2] = src;
  const [p0, p1, p2] = dst;
  const a = s1.x - s0.x, b = s2.x - s0.x, c = s1.y - s0.y, d = s2.y - s0.y;
  const ux = p1.x - p0.x, vx = p2.x - p0.x, uy = p1.y - p0.y, vy = p2.y - p0.y;
  const q = a * d - b * c;
  if (Math.abs(q) < 1e-6) return;
  const m11 = (ux * d - vx * c) / q;
  const m12 = (vx * a - ux * b) / q;
  const m21 = (uy * d - vy * c) / q;
  const m22 = (vy * a - uy * b) / q;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(m11, m21, m12, m22, p0.x - m11 * s0.x - m12 * s0.y, p0.y - m21 * s0.x - m22 * s0.y);
  ctx.drawImage(image, 0, 0);
  ctx.restore();
}

function pathPolyline(ctx: CanvasRenderingContext2D, pts: ScreenPoint[]) {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
}

const BINDING_COLOR: Record<string, string> = {
  none: '#7ee0c0', clamp: '#fbbf24', strain: '#ff6b6b', occlusion: '#b794f6', range: '#94a3b8',
};
export const bindingColor = (b: string) => BINDING_COLOR[b] ?? '#ffaf82';
export const bindingLabel = (b: string) => ({
  none: '存在匹配解', clamp: '夹点约束', strain: '应变约束', occlusion: '表面遮挡', range: '校正量程',
}[b] ?? b);

export function paintClothScene(ctx: CanvasRenderingContext2D, input: ClothRenderInput): Camera {
  const { width: W, height: H, base, diff, seat, toggles, selectedLock, pattern } = input;
  const cam = seatCamera(seat, W, H, 40);
  const analysis = base.analysis;
  const mesh = analysis.mesh;
  const material = MATERIALS.find(m => m.id === base.setup.materialId) ?? MATERIALS[0];
  const Hmat = projectorHomography(base.setup.projector);
  const Hinv = invertH(Hmat);

  // ---- 场馆背景 ----
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0d0e15');
  bg.addColorStop(0.62, '#1a1520');
  bg.addColorStop(1, '#100e14');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.5, H * 0.46, 10, W * 0.5, H * 0.46, Math.max(W, H) * 0.62);
  glow.addColorStop(0, 'rgba(255,170,110,.10)');
  glow.addColorStop(1, 'rgba(255,170,110,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(190,160,150,.10)';
  ctx.lineWidth = 1;
  for (let i = -6; i <= 6; i++) {
    ctx.beginPath();
    ctx.moveTo(W / 2 + i * W * 0.05, H * 0.74);
    ctx.lineTo(W / 2 + i * W * 0.16, H);
    ctx.stroke();
  }

  // ---- 收集三角并按深度排序（远→近） ----
  const triangles: Tri[] = [];
  for (let j = 0; j < mesh.ny; j++) {
    for (let i = 0; i < mesh.nx; i++) {
      const cell = j * mesh.nx + i;
      const push = (
        a: Vec3, b: Vec3, c: Vec3,
        na: Vec3, nb: Vec3, nc: Vec3,
        grid: [GridCoord, GridCoord, GridCoord],
      ) => {
        const sa = projectCam(cam, a);
        const sb = projectCam(cam, b);
        const sc = projectCam(cam, c);
        if (sa.depth <= 0.2 || sb.depth <= 0.2 || sc.depth <= 0.2) return;
        triangles.push({
          a, b, c, na, nb, nc,
          depth: (sa.depth + sb.depth + sc.depth) / 3, cell, grid,
        });
      };
      // 三角 A：(j,i) (j,i+1) (j+1,i+1)
      push(
        mesh.pos[j][i], mesh.pos[j][i + 1], mesh.pos[j + 1][i + 1],
        mesh.normal[j][i], mesh.normal[j][i + 1], mesh.normal[j + 1][i + 1],
        [{ i, j }, { i: i + 1, j }, { i: i + 1, j: j + 1 }],
      );
      // 三角 B：(j,i) (j+1,i+1) (j+1,i)
      push(
        mesh.pos[j][i], mesh.pos[j + 1][i + 1], mesh.pos[j + 1][i],
        mesh.normal[j][i], mesh.normal[j + 1][i + 1], mesh.normal[j + 1][i],
        [{ i, j }, { i: i + 1, j: j + 1 }, { i, j: j + 1 }],
      );
    }
  }
  triangles.sort((p, q) => q.depth - p.depth);

  const keyLight: Vec3 = { x: -0.35, y: 0.55, z: 0.76 };
  const lightLen = Math.hypot(keyLight.x, keyLight.y, keyLight.z);
  keyLight.x /= lightLen; keyLight.y /= lightLen; keyLight.z /= lightLen;

  for (const tri of triangles) {
    const pts = [projectCam(cam, tri.a), projectCam(cam, tri.b), projectCam(cam, tri.c)];
    const nAvg = {
      x: (tri.na.x + tri.nb.x + tri.nc.x) / 3,
      y: (tri.na.y + tri.nb.y + tri.nc.y) / 3,
      z: (tri.na.z + tri.nb.z + tri.nc.z) / 3,
    };
    const nl = Math.hypot(nAvg.x, nAvg.y, nAvg.z) || 1;
    const ndl = Math.max(0, (nAvg.x * keyLight.x + nAvg.y * keyLight.y + nAvg.z * keyLight.z) / nl);
    const shadeK = 0.4 + 0.6 * ndl;
    let fill: string;
    if (toggles.heat) {
      const t = Math.min(1.4, analysis.cellStrain[tri.cell] / base.analysis.strainLimit);
      const [r, g, b] = heatColor(t);
      fill = `rgb(${r},${g},${b})`;
    } else {
      const [r, g, b] = material.color;
      fill = `rgb(${Math.round(r * shadeK)},${Math.round(g * shadeK)},${Math.round(b * shadeK)})`;
    }
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = fill;
    ctx.lineWidth = 1;
    ctx.stroke();

    if (toggles.playable && !toggles.heat) {
      const code = analysis.cellStatus[tri.cell];
      const tint = code === 0 ? 'rgba(72,187,142,.5)'
        : code === 2 ? 'rgba(229,72,77,.55)'
          : code === 3 ? 'rgba(150,110,230,.5)'
            : 'rgba(20,18,26,.62)';
      ctx.fillStyle = tint;
      ctx.fill();
    }

    // 投影字卡：网格顶点 UV → 投影机逆单应 → 字卡像素
    const srcTri: [ScreenPoint, ScreenPoint, ScreenPoint] = tri.grid.map(g => {
      const t = applyH(Hinv, { u: g.i / mesh.nx, v: g.j / mesh.ny });
      return { x: t.u * PATTERN_W, y: t.v * PATTERN_H, depth: 0 };
    }) as [ScreenPoint, ScreenPoint, ScreenPoint];
    drawTexturedTri(ctx, pattern, srcTri, pts as [ScreenPoint, ScreenPoint, ScreenPoint]);

    // 褶面入射明暗（投影机方向），褶皱背面被压暗
    const centroid: Vec3 = {
      x: (tri.a.x + tri.b.x + tri.c.x) / 3,
      y: (tri.a.y + tri.b.y + tri.c.y) / 3,
      z: (tri.a.z + tri.b.z + tri.c.z) / 3,
    };
    const ps = projectorShade(nAvg, centroid, base.setup.projector);
    const pk = 0.32 + 0.68 * ps;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.closePath();
    ctx.clip();
    ctx.globalCompositeOperation = 'multiply';
    const gray = Math.round(255 * pk);
    ctx.fillStyle = `rgb(${gray},${gray},${gray})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // ---- UV 网格线与幕面周界 ----
  if (toggles.grid) {
    ctx.strokeStyle = 'rgba(255,231,214,.07)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= mesh.nx; i += 4) {
      const pts: ScreenPoint[] = [];
      for (let j = 0; j <= mesh.ny; j++) pts.push(projectCam(cam, mesh.pos[j][i]));
      pathPolyline(ctx, pts);
      ctx.stroke();
    }
    for (let j = 0; j <= mesh.ny; j += 4) {
      const pts: ScreenPoint[] = [];
      for (let i = 0; i <= mesh.nx; i++) pts.push(projectCam(cam, mesh.pos[j][i]));
      pathPolyline(ctx, pts);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,214,180,.28)';
    ctx.lineWidth = 1.4;
    const perimeter: ScreenPoint[] = [];
    for (let i = 0; i <= mesh.nx; i++) perimeter.push(projectCam(cam, mesh.pos[0][i]));
    for (let j = 1; j <= mesh.ny; j++) perimeter.push(projectCam(cam, mesh.pos[j][mesh.nx]));
    for (let i = mesh.nx - 1; i >= 0; i--) perimeter.push(projectCam(cam, mesh.pos[mesh.ny][i]));
    for (let j = mesh.ny - 1; j >= 1; j--) perimeter.push(projectCam(cam, mesh.pos[j][0]));
    perimeter.push(perimeter[0]);
    pathPolyline(ctx, perimeter);
    ctx.stroke();
  }

  // ---- 固定夹点 ----
  for (const clamp of CLAMPS) {
    const p = projectCam(cam, clamp.world);
    if (p.depth <= 0) continue;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = '#ffb37e';
    ctx.strokeStyle = '#2a1d18';
    ctx.lineWidth = 1.5;
    ctx.fillRect(-4.5, -4.5, 9, 9);
    ctx.strokeRect(-4.5, -4.5, 9, 9);
    ctx.restore();
    ctx.font = '9px "Space Mono",monospace';
    ctx.fillStyle = 'rgba(255,205,170,.85)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(clamp.id.replace('clamp-', '').toUpperCase(), p.x + 8, p.y - 7);
  }

  // ---- 基线布面的锁定点 ----
  for (const lock of base.setup.locks) {
    const p = projectCam(cam, samplePos(mesh, lock.uv.u, lock.uv.v));
    const active = lock.id === selectedLock;
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, active ? 8 : 6, 0, Math.PI * 2);
    ctx.fillStyle = lock.locked ? 'rgba(255,179,126,.25)' : 'rgba(138,131,144,.18)';
    ctx.fill();
    ctx.lineWidth = active ? 2.2 : 1.6;
    ctx.strokeStyle = lock.locked ? '#ffb37e' : '#8a8390';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = lock.locked ? '#ffd9b8' : '#a79fb0';
    ctx.fill();
    ctx.font = '600 11px "PingFang SC",sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = lock.locked ? '#ffd9c2' : '#b3aab8';
    ctx.fillText(lock.label, p.x + 11, p.y - 10);
    ctx.restore();
  }

  // ---- 试排差异叠层 ----
  if (diff && toggles.diff) {
    const dm = diff.analysis.mesh;
    ctx.save();
    ctx.strokeStyle = 'rgba(103,232,249,.55)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([5, 5]);
    for (let i = 0; i <= dm.nx; i += 6) {
      const pts: ScreenPoint[] = [];
      for (let j = 0; j <= dm.ny; j++) pts.push(projectCam(cam, dm.pos[j][i]));
      pathPolyline(ctx, pts);
      ctx.stroke();
    }
    for (let j = 0; j <= dm.ny; j += 6) {
      const pts: ScreenPoint[] = [];
      for (let i = 0; i <= dm.nx; i++) pts.push(projectCam(cam, dm.pos[j][i]));
      pathPolyline(ctx, pts);
      ctx.stroke();
    }
    for (const rule of diff.analysis.rules) {
      if (rule.kind === 'caption') continue;
      const pts = rule.samples.slice().sort((a, b) => a.frac - b.frac)
        .map(s => projectCam(cam, samplePos(dm, s.uv.u, s.uv.v)));
      ctx.strokeStyle = 'rgba(255,122,144,.95)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([7, 4]);
      pathPolyline(ctx, pts);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const lock of diff.setup.locks) {
      const p = projectCam(cam, samplePos(dm, lock.uv.u, lock.uv.v));
      const baseLock = base.setup.locks.find(l => l.id === lock.id);
      if (baseLock) {
        const bp2 = projectCam(cam, samplePos(mesh, baseLock.uv.u, baseLock.uv.v));
        ctx.strokeStyle = 'rgba(255,209,102,.7)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(bp2.x, bp2.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(-5, -5, 10, 10);
      ctx.restore();
    }
    ctx.restore();
  }

  // ---- 最窄断面标记：有试排叠加时标注试排（被诊断对象）的瓶颈 ----
  const markerBn = (diff ? diff.analysis : analysis).bottleneck;
  const mp = projectCam(cam, markerBn.point);
  const mc = bindingColor(markerBn.binding);
  ctx.save();
  ctx.strokeStyle = mc;
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.arc(mp.x, mp.y, 13, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(mp.x - 18, mp.y); ctx.lineTo(mp.x - 8, mp.y);
  ctx.moveTo(mp.x + 8, mp.y); ctx.lineTo(mp.x + 18, mp.y);
  ctx.moveTo(mp.x, mp.y - 18); ctx.lineTo(mp.x, mp.y - 8);
  ctx.moveTo(mp.x, mp.y + 8); ctx.lineTo(mp.x, mp.y + 18);
  ctx.stroke();
  ctx.font = '600 11px "PingFang SC","Microsoft YaHei",sans-serif';
  const bnLabel = '罩幕最窄处 · ' + bindingLabel(markerBn.binding);
  const tw = ctx.measureText(bnLabel).width;
  const labelAbove = mp.y > H * 0.6;
  const ly = labelAbove ? mp.y - 26 : mp.y + 30;
  const pillW = tw + 16;
  const pillH = 19;
  const px = mp.x - pillW / 2;
  const py = ly - pillH / 2;
  ctx.fillStyle = 'rgba(12,10,15,.82)';
  ctx.strokeStyle = mc;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(px, py, pillW, pillH, 9);
  ctx.fill();
  ctx.globalAlpha = 0.55;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = mc;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(bnLabel, mp.x, ly + 0.5);
  ctx.restore();

  // ---- 暗角 ----
  const vig = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,.38)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  return cam;
}
