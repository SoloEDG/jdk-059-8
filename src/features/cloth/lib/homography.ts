import type { Vec2 } from '../model/types';

/** 3x3 行主序单应矩阵 */
export type HMat = number[];

export function homography(src: Vec2[], dst: Vec2[]): HMat {
  // 8 点对应：x' = (h0 x + h1 y + h2) / (h6 x + h7 y + 1)
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { u: x, v: y } = src[i];
    const { u: X, v: Y } = dst[i];
    a.push([x, y, 1, 0, 0, 0, -X * x, -X * y]);
    b.push(X);
    a.push([0, 0, 0, x, y, 1, -Y * x, -Y * y]);
    b.push(Y);
  }
  const h = gaussSolve(a, b);
  if (!h) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

function gaussSolve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-12) return null;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    const pv = m[col][col];
    for (let c = col; c <= n; c++) m[col][c] /= pv;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = m[r][col];
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) m[r][c] -= factor * m[col][c];
    }
  }
  return m.map(row => row[n]);
}

export function applyH(h: HMat, p: Vec2): Vec2 {
  const den = h[6] * p.u + h[7] * p.v + h[8];
  const d = Math.abs(den) < 1e-12 ? 1e-12 : den;
  return {
    u: (h[0] * p.u + h[1] * p.v + h[2]) / d,
    v: (h[3] * p.u + h[4] * p.v + h[5]) / d,
  };
}

export function invertH(h: HMat): HMat {
  const [a, b, c, d, e, f, g, hh, i] = h;
  const A = e * i - f * hh;
  const B = -(d * i - f * g);
  const C = d * hh - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const inv = 1 / det;
  return [
    (e * i - f * hh) * inv, (c * hh - b * i) * inv, (b * f - c * e) * inv,
    (f * g - d * i) * inv, (a * i - c * g) * inv, (c * d - a * f) * inv,
    (d * hh - e * g) * inv, (b * g - a * hh) * inv, (a * e - b * d) * inv,
  ];
}
