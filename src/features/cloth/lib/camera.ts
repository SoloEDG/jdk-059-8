import type { SeatRig, Vec3 } from '../model/types';

export interface Camera {
  eye: Vec3;
  right: Vec3;
  up: Vec3;
  forward: Vec3;
  focal: number;
  width: number;
  height: number;
  fovV: number;
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const scale = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};

/** 由方位/俯仰/距离构造绕幕心（原点）的透视相机 */
export function seatCamera(seat: SeatRig, width: number, height: number, fovV = 40): Camera {
  const yaw = rad(seat.angle);
  const pitch = rad(seat.elevation);
  const cp = Math.cos(pitch);
  const eye: Vec3 = {
    x: seat.distance * Math.sin(yaw) * cp,
    y: seat.distance * Math.sin(pitch),
    z: seat.distance * Math.cos(yaw) * cp,
  };
  const forward = norm(sub({ x: 0, y: 0, z: 0 }, eye));
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const right = norm(cross(forward, worldUp));
  const up = cross(right, forward);
  const focal = height / (2 * Math.tan(rad(fovV) / 2));
  return { eye, right, up, forward, focal, width, height, fovV };
}

export interface ScreenPoint {
  x: number;
  y: number;
  /** 相机前向深度（>0 可见） */
  depth: number;
}

export function projectCam(cam: Camera, p: Vec3): ScreenPoint {
  const rel = sub(p, cam.eye);
  const cx = dot(rel, cam.right);
  const cy = dot(rel, cam.up);
  const cz = dot(rel, cam.forward);
  const d = cz > 1e-6 ? cz : 1e-6;
  return {
    x: cam.width / 2 + (cx / d) * cam.focal,
    y: cam.height / 2 - (cy / d) * cam.focal,
    depth: cz,
  };
}

/** 相机射线（用于遮挡检测）：原点 eye，方向指向目标点 */
export function rayTo(cam: Camera, p: Vec3): { origin: Vec3; dir: Vec3; length: number } {
  const d = sub(p, cam.eye);
  const length = Math.hypot(d.x, d.y, d.z) || 1;
  return { origin: cam.eye, dir: scale(d, 1 / length), length };
}

export { add, sub, scale, dot, cross, norm, rad };
