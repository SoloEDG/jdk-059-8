import type { ProjectorRig, Vec2, Vec3 } from '../model/types';
import { FRAME_H, FRAME_W } from '../model/rig';
import { PATTERN_H, PATTERN_W } from '../model/pattern';
import { homography, type HMat } from './homography';
import { cross, dot, norm, rad, sub } from './camera';

const ASPECT = PATTERN_W / PATTERN_H;
/** 投影机水平半视场角正切（水平 FOV ≈ 34°） */
const HALF_TAN_H = Math.tan(rad(17));

export interface ProjectorCam {
  eye: Vec3;
  right: Vec3;
  up: Vec3;
  forward: Vec3;
}

export function projectorCamera(rig: ProjectorRig): ProjectorCam {
  const yaw = rad(rig.yaw);
  const pitch = rad(rig.pitch);
  const cp = Math.cos(pitch);
  const eye: Vec3 = {
    x: rig.offsetX + rig.distance * Math.sin(yaw) * cp,
    y: rig.distance * Math.sin(pitch),
    z: rig.distance * Math.cos(yaw) * cp,
  };
  const forward = norm(sub({ x: 0, y: 0, z: 0 }, eye));
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const right = norm(cross(forward, worldUp));
  const up = cross(right, forward);
  return { eye, right, up, forward };
}

/**
 * 投影机源画面归一化坐标（u 向右、v 向下，与 canvas 一致）
 * → 布面材料 UV（u 向右、v 向上）的单应。
 * 做法：投影机针孔相机的四个画面角射线与幕面基准平面 z=0 求交，
 * 再按固定夹点框映射到 UV；褶皱与应变由网格后续承担。
 */
export function projectorHomography(rig: ProjectorRig): HMat {
  const cam = projectorCamera(rig);
  const halfTanV = HALF_TAN_H / ASPECT;
  const corners: Vec2[] = [
    { u: 0, v: 0 }, { u: 1, v: 0 }, { u: 1, v: 1 }, { u: 0, v: 1 },
  ];
  const dst: Vec2[] = corners.map(t => {
    const sx = (t.u - 0.5) * 2 * HALF_TAN_H;
    const sy = (0.5 - t.v) * 2 * halfTanV; // canvas 顶部对应相机上方
    const dir = norm({
      x: cam.forward.x + cam.right.x * sx + cam.up.x * sy,
      y: cam.forward.y + cam.right.y * sx + cam.up.y * sy,
      z: cam.forward.z + cam.right.z * sx + cam.up.z * sy,
    });
    // 与 z = 0 平面求交
    const tRay = Math.abs(dir.z) < 1e-6 ? 1 : -cam.eye.z / dir.z;
    const q: Vec3 = {
      x: cam.eye.x + dir.x * tRay,
      y: cam.eye.y + dir.y * tRay,
      z: 0,
    };
    return { u: q.x / FRAME_W + 0.5, v: q.y / FRAME_H + 0.5 };
  });
  return homography(corners, dst);
}

/** 投影入射角系数 0..1（网格法线与投影机方向） */
export function projectorShade(normal: Vec3, point: Vec3, rig: ProjectorRig): number {
  const cam = projectorCamera(rig);
  const toProj = norm(sub(cam.eye, point));
  return Math.max(0, dot(normal, toProj));
}
