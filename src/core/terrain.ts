/**
 * 规则栅格地形查询。格网以原点为中心：
 * 格点 (ix,iy) 的平面坐标为 ((ix-(n-1)/2)*spacing, (iy-(n-1)/2)*spacing)。
 */
import type { Terrain, Vec2 } from './types';
import { clamp, lerp } from './random';

export function terrainHalfSize(t: Terrain): number {
  return ((t.n - 1) / 2) * t.spacing;
}

export function isInsideTerrain(t: Terrain, x: number, y: number): boolean {
  const h = terrainHalfSize(t);
  return x >= -h && x <= h && y >= -h && y <= h;
}

/** 双线性插值取地形高（AGL 基准面以上的高程，m）；越界按边缘格点钳制 */
export function terrainHeightAt(t: Terrain, x: number, y: number): number {
  const fx = x / t.spacing + (t.n - 1) / 2;
  const fy = y / t.spacing + (t.n - 1) / 2;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const x0 = clamp(ix, 0, t.n - 1);
  const y0 = clamp(iy, 0, t.n - 1);
  const x1 = clamp(ix + 1, 0, t.n - 1);
  const y1 = clamp(iy + 1, 0, t.n - 1);
  const tx = clamp(fx - ix, 0, 1);
  const ty = clamp(fy - iy, 0, 1);
  const h00 = t.heights[y0 * t.n + x0];
  const h10 = t.heights[y0 * t.n + x1];
  const h01 = t.heights[y1 * t.n + x0];
  const h11 = t.heights[y1 * t.n + x1];
  return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), ty);
}

export function terrainCenterToGrid(t: Terrain, p: Vec2): { ix: number; iy: number } {
  return {
    ix: Math.round(p.x / t.spacing + (t.n - 1) / 2),
    iy: Math.round(p.y / t.spacing + (t.n - 1) / 2),
  };
}
