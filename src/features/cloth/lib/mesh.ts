import type { ClothMaterial, ClothMesh, Tension, Vec3 } from '../model/types';
import { CLAMPS, FRAME_H, FRAME_W } from '../model/rig';

export interface MeshBuildOptions {
  nx?: number;
  ny?: number;
  /** 兼容旧调用；当前模型为解析场，不使用迭代次数 */
  passes?: number;
}

/** 确定性伪随机（同一种布面每次得到同一组褶棱） */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Fold {
  a: number;
  b: number;
  c: number;
  w: number;
  amp: number;
  sharp?: boolean;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * 张紧布面的统一状态（布形 / 应变 / 投影 / 席位共用）。
 *
 * 简化膜-褶模型（设计校验用，非有限元认证）：
 *  - 平面布形由 8 个固定夹点构成的夹点框参数化：P_xy(u,v)=((u-.5)·FRAME_W,(v-.5)·FRAME_H)，
 *    夹点 UV 与世界坐标严格一致，夹点不随张力移动；
 *  - 张力 T 经 Hooke 关系给出预应变 εT=T/K，并以指数关系收窄褶幅（张力越高布越平）；
 *  - 褶皱是材料种子决定的解析高度场 z(u,v)，参与投影映射、法线光照与射线遮挡；
 *    褶皱的弯曲路径不计入膜拉伸应变；
 *  - 膜应变场 = 安装应变（夹点框/裁片）+ 张力预应变 + 夹点附近应力集中项，
 *    用于应变上限校验与热力图。
 */
export function buildMesh(material: ClothMaterial, tension: Tension, options: MeshBuildOptions = {}): ClothMesh {
  const nx = options.nx ?? 64;
  const ny = options.ny ?? 36;
  const cols = nx + 1;
  const rows = ny + 1;

  const epsW = tension.warp / material.kw;
  const epsF = tension.weft / material.kf;
  const mountW = FRAME_W / material.cutW - 1;
  const mountF = FRAME_H / material.cutH - 1;
  const tAvg = (tension.warp + tension.weft) / 2;
  const tautFactor = 0.12 + 0.88 * Math.exp(-tAvg / 220);
  const amp = material.wrinkleAmp * tautFactor;

  const rnd = mulberry32(material.foldSeed);
  // 宽缓褶垄
  const folds: Fold[] = Array.from({ length: 5 }, () => {
    const ang = rnd() * Math.PI;
    return {
      a: Math.cos(ang),
      b: Math.sin(ang),
      c: 0.22 + rnd() * 0.56,
      w: 0.16 + rnd() * 0.14,
      amp: (0.55 + rnd() * 0.7) * amp,
    };
  });
  // 尖锐褶棱（帐篷剖面，褶背可造成视线/投影遮挡与亮度错边）
  const creases: Fold[] = Array.from({ length: 4 }, () => {
    const ang = rnd() * Math.PI;
    return {
      a: Math.cos(ang),
      b: Math.sin(ang),
      c: 0.18 + rnd() * 0.64,
      w: 0.07 + rnd() * 0.07,
      amp: (0.5 + rnd() * 0.7) * amp * 1.3,
      sharp: true,
    };
  });

  function wrinkleZ(u: number, v: number): number {
    let z = amp * 0.34 * Math.sin(2 * Math.PI * (2.7 * u + 0.35 * v) + material.foldSeed * 0.01);
    z += amp * 0.26 * Math.sin(2 * Math.PI * (4.1 * v - 0.9 * u) + material.foldSeed * 0.02);
    for (const f of folds) {
      // uv 距离折算到米量级（幕宽约 6.2m、高约 3.3m）
      const d = (f.a * u + f.b * v - f.c) * 3.4;
      const ridge = Math.exp(-(d * d) / (f.w * f.w)) - 0.45 * Math.exp(-(d * d) / (2.6 * f.w * f.w));
      z += f.amp * ridge;
    }
    for (const f of creases) {
      const d = (f.a * u + f.b * v - f.c) * 3.4;
      // 指数帐篷棱 + 相邻 trough，形成锐利褶脊与背坡
      const ridge = Math.exp(-Math.abs(d) / f.w) - 0.5 * Math.exp(-Math.abs(d) / (2.4 * f.w));
      z += f.amp * ridge;
    }
    const edgeFade = Math.min(1, Math.min(u, 1 - u, v, 1 - v) / 0.07);
    z *= 0.3 + 0.7 * edgeFade;
    z += -0.05 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v); // 中部轻微后弓
    return z;
  }

  // 夹点应力集中权重（距最近夹点的米距离 → 局部附加应变）
  const clampConc = (u: number, v: number): number => {
    let conc = 0;
    for (const clamp of CLAMPS) {
      const dx = (u - clamp.uv.u) * FRAME_W;
      const dy = (v - clamp.uv.v) * FRAME_H;
      const d = Math.hypot(dx, dy);
      conc += 0.006 * Math.exp(-d / 0.4);
    }
    return Math.min(conc, 0.012);
  };

  const pos: Vec3[][] = [];
  const normal: Vec3[][] = [];
  const strainU: number[][] = [];
  const strainV: number[][] = [];
  const strain: number[][] = [];

  for (let j = 0; j < rows; j++) {
    const v = j / ny;
    const pRow: Vec3[] = [];
    const nRow: Vec3[] = [];
    const suRow: number[] = [];
    const svRow: number[] = [];
    const sRow: number[] = [];
    for (let i = 0; i < cols; i++) {
      const u = i / nx;
      pRow.push({
        x: (u - 0.5) * FRAME_W,
        y: (v - 0.5) * FRAME_H,
        z: wrinkleZ(u, v),
      });
      const conc = clampConc(u, v);
      const su = mountW + epsW + conc * 0.8;
      const sv = mountF + epsF + conc;
      suRow.push(su);
      svRow.push(sv);
      sRow.push(Math.max(su, sv));
    }
    pos.push(pRow);
    strainU.push(suRow);
    strainV.push(svRow);
    strain.push(sRow);
  }

  // 由网格有限差分计算法线（含褶形斜率）
  for (let j = 0; j < rows; j++) {
    const nRow: Vec3[] = [];
    for (let i = 0; i < cols; i++) {
      const iL = Math.max(0, i - 1);
      const iR = Math.min(nx, i + 1);
      const jD = Math.max(0, j - 1);
      const jU = Math.min(ny, j + 1);
      const tu = {
        x: pos[j][iR].x - pos[j][iL].x,
        y: pos[j][iR].y - pos[j][iL].y,
        z: pos[j][iR].z - pos[j][iL].z,
      };
      const tv = {
        x: pos[jU][i].x - pos[jD][i].x,
        y: pos[jU][i].y - pos[jD][i].y,
        z: pos[jU][i].z - pos[jD][i].z,
      };
      let n: Vec3 = {
        x: tu.y * tv.z - tu.z * tv.y,
        y: tu.z * tv.x - tu.x * tv.z,
        z: tu.x * tv.y - tu.y * tv.x,
      };
      const nl = Math.hypot(n.x, n.y, n.z) || 1;
      n = { x: n.x / nl, y: n.y / nl, z: n.z / nl };
      if (n.z < 0) n = { x: -n.x, y: -n.y, z: -n.z };
      nRow.push(n);
    }
    normal.push(nRow);
  }

  return { nx, ny, cols, rows, pos, normal, strainU, strainV, strain };
}

function bilinearVec(grid: Vec3[][], u: number, v: number, nx: number, ny: number): Vec3 {
  const x = clamp01(u) * nx;
  const y = clamp01(v) * ny;
  const i = Math.min(Math.floor(x), nx - 1);
  const j = Math.min(Math.floor(y), ny - 1);
  const i1 = i + 1;
  const j1 = j + 1;
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const p00 = grid[j][i];
  const p10 = grid[j][i1];
  const p01 = grid[j1][i];
  const p11 = grid[j1][i1];
  const lx = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
  return lx(lx(p00, p10, fx), lx(p01, p11, fx), fy);
}

export function samplePos(mesh: ClothMesh, u: number, v: number): Vec3 {
  return bilinearVec(mesh.pos, u, v, mesh.nx, mesh.ny);
}

export function sampleNormal(mesh: ClothMesh, u: number, v: number): Vec3 {
  const n = bilinearVec(mesh.normal, u, v, mesh.nx, mesh.ny);
  const l = Math.hypot(n.x, n.y, n.z) || 1;
  return { x: n.x / l, y: n.y / l, z: n.z / l };
}

export function bilinearScalar(grid: number[][], u: number, v: number, nx: number, ny: number): number {
  const x = clamp01(u) * nx;
  const y = clamp01(v) * ny;
  const i = Math.min(Math.floor(x), nx - 1);
  const j = Math.min(Math.floor(y), ny - 1);
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const p00 = grid[j][i];
  const p10 = grid[j][i + 1];
  const p01 = grid[j + 1][i];
  const p11 = grid[j + 1][i + 1];
  const bottom = p00 + (p10 - p00) * fx;
  const top = p01 + (p11 - p01) * fx;
  return bottom + (top - bottom) * fy;
}

export function sampleStrain(mesh: ClothMesh, u: number, v: number): number {
  return bilinearScalar(mesh.strain, u, v, mesh.nx, mesh.ny);
}

/** Möller–Trumbore 射线与网格求交：目标点之前 2cm 以上存在三角面即判定遮挡 */
export function meshOccludes(mesh: ClothMesh, origin: Vec3, target: Vec3, clearance = 0.02): boolean {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;
  const tTarget = Math.hypot(dx, dy, dz) || 1;
  const dir = { x: dx / tTarget, y: dy / tTarget, z: dz / tTarget };
  const eps = 1e-7;
  for (let j = 0; j < mesh.ny; j++) {
    for (let i = 0; i < mesh.nx; i++) {
      const tris: [Vec3, Vec3, Vec3][] = [
        [mesh.pos[j][i], mesh.pos[j][i + 1], mesh.pos[j + 1][i + 1]],
        [mesh.pos[j][i], mesh.pos[j + 1][i + 1], mesh.pos[j + 1][i]],
      ];
      for (const [v0, v1, v2] of tris) {
        const e1x = v1.x - v0.x, e1y = v1.y - v0.y, e1z = v1.z - v0.z;
        const e2x = v2.x - v0.x, e2y = v2.y - v0.y, e2z = v2.z - v0.z;
        const px = dir.y * e2z - dir.z * e2y;
        const py = dir.z * e2x - dir.x * e2z;
        const pz = dir.x * e2y - dir.y * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < eps) continue;
        const invDet = 1 / det;
        const tx = origin.x - v0.x, ty = origin.y - v0.y, tz = origin.z - v0.z;
        const u = (tx * px + ty * py + tz * pz) * invDet;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y;
        const qy = tz * e1x - tx * e1z;
        const qz = tx * e1y - ty * e1x;
        const v = (dir.x * qx + dir.y * qy + dir.z * qz) * invDet;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
        if (t > 0.005 && t < tTarget - clearance) return true;
      }
    }
  }
  return false;
}
