/**
 * 确定性工具：可复现性的根基。
 * 全部“随机”数据（地形、30 天气象、实际航迹扰动）都走 mulberry32 ——
 * 同种子同调用顺序必然产生同序列，不依赖 Math.random / Date.now。
 */

/** mulberry32 伪随机数发生器，返回 [0,1) 双精度浮点 */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 由字符串生成 32 位整数种子（djb2） */
export function hashSeed(text: string): number {
  let h = 5381;
  for (let i = 0; i < text.length; i++) {
    h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  }
  return h >>> 0;
}

/** [min,max) 均匀采样 */
export function range(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

/** 按均值/标准差做近似正态采样（Irwin–Hall，12 段均匀分布之和） */
export function gaussian(rng: () => number, mean: number, std: number): number {
  let s = 0;
  for (let i = 0; i < 12; i++) s += rng();
  return mean + (s - 6) * std;
}

/** 线性插值 */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** t 夹到 [0,1] 后插值 */
export function clampLerp(a: number, b: number, t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return a + (b - a) * c;
}

/** 单调点表插值（x 须递增；表外按端点值常数外推） */
export function interpXY(points: ReadonlyArray<{ x: number; y: number }>, x: number): number {
  if (points.length === 0) return 0;
  if (x <= points[0].x) return points[0].y;
  const last = points.length - 1;
  if (x >= points[last].x) return points[last].y;
  for (let i = 0; i < last; i++) {
    const lo = points[i];
    const hi = points[i + 1];
    if (x >= lo.x && x <= hi.x) {
      const t = (x - lo.x) / (hi.x - lo.x);
      return lerp(lo.y, hi.y, t);
    }
  }
  return points[last].y;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
