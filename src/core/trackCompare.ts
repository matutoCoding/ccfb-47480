/**
 * “实际”航迹生成与航迹对比（页面 6/8）。
 *
 * 实际航迹 = 同操作序列 + 确定性阵风/温度偏差重新积分（模拟预报误差与实时湍流），
 * 种子取日志 id 哈希，保证每条日志的实际航迹同样可复现。
 */
import type { FlightLog, SimRequest, SimResult, TrackComparison } from './types';
import { hashSeed } from './random';
import { runSimulation } from './physics';

export function simulateActual(req: SimRequest, logSeedText: string): SimResult {
  return runSimulation(req, {
    gust: {
      seed: hashSeed(`actual-${logSeedText}`),
      sigma: 0.55,
      tau: 22,
      tempBias: ((hashSeed(`bias-${logSeedText}`) % 1000) / 1000 - 0.5) * 1.6,
    },
  });
}

/** 按时间戳对齐两条航迹（线性插值），统计水平/高度偏差 */
export function compareTracks(planned: SimResult, actual: SimResult): TrackComparison {
  const a = planned.points;
  const b = actual.points;
  if (a.length < 2 || b.length < 2) {
    return {
      meanHorizontalError: 0,
      maxHorizontalError: 0,
      meanAltitudeError: 0,
      maxAltitudeError: 0,
      endpointError: 0,
      samples: 0,
    };
  }

  let j = 0;
  let sumH = 0;
  let maxH = 0;
  let sumZ = 0;
  let maxZ = 0;
  let samples = 0;

  const interpB = (t: number) => {
    while (j < b.length - 2 && b[j + 1].t < t) j++;
    const p0 = b[j];
    const p1 = b[Math.min(j + 1, b.length - 1)];
    const k = p1.t > p0.t ? (t - p0.t) / (p1.t - p0.t) : 0;
    return {
      x: p0.x + (p1.x - p0.x) * k,
      y: p0.y + (p1.y - p0.y) * k,
      z: p0.z + (p1.z - p0.z) * k,
    };
  };

  const tMax = Math.min(a[a.length - 1].t, b[b.length - 1].t);
  for (const pa of a) {
    if (pa.t > tMax) break;
    const pb = interpB(pa.t);
    const dh = Math.hypot(pa.x - pb.x, pa.y - pb.y);
    const dz = Math.abs(pa.z - pb.z);
    sumH += dh;
    maxH = Math.max(maxH, dh);
    sumZ += dz;
    maxZ = Math.max(maxZ, dz);
    samples++;
  }

  const ep = Math.hypot(
    planned.endPosition.x - actual.endPosition.x,
    planned.endPosition.y - actual.endPosition.y,
  );

  return {
    meanHorizontalError: samples ? sumH / samples : 0,
    maxHorizontalError: maxH,
    meanAltitudeError: samples ? sumZ / samples : 0,
    maxAltitudeError: maxZ,
    endpointError: ep,
    samples,
  };
}

export function logSummary(log: FlightLog): string {
  const c = log.comparison;
  return [
    `日志 ${log.id}`,
    `水平偏差 均值 ${c.meanHorizontalError.toFixed(1)}m / 最大 ${c.maxHorizontalError.toFixed(1)}m`,
    `高度偏差 均值 ${c.meanAltitudeError.toFixed(1)}m / 最大 ${c.maxAltitudeError.toFixed(1)}m`,
    `落点偏差 ${c.endpointError.toFixed(1)}m`,
  ].join('\n');
}
