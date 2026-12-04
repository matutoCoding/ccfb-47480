/**
 * 内置测试数据：一处虚构山谷飞行区 + 连续 30 个清晨的气象廓线。
 * 所有数据由字符串/日期哈希驱动的 mulberry32 生成 —— 同版本同输入逐字节一致，
 * 不使用 Math.random / Date.now。
 */
import type {
  BalloonSpec,
  LandingSite,
  NoFlyZone,
  SiteData,
  TempLevel,
  Terrain,
  WeatherProfile,
  WindLevel,
} from './types';
import { hashSeed, makeRng, range } from './random';

export const DEFAULT_BALLOON: BalloonSpec = {
  volume: 3000,
  emptyMass: 320,
  passengers: 4,
  massPerPerson: 75,
  burnerPower: 4.2e6,
  fuelFlow: 0.06,
  initialFuel: 90,
  envelopeCoolingTau: 180,
  ventCoolingTau: 25,
  dragArea: 130,
  windRelaxTau: 3,
  takeoffLiftMargin: 0.04,
};

/** 场地平面布局（局部坐标 m，原点为场心） */
export const SITE_LAYOUT = {
  n: 112,
  spacing: 180,
  launch: { x: -3200, y: -2600 },
  noFlyZones: [
    { id: 'nfz-1', name: '南湖水域', minX: 900, maxX: 3600, minY: 1400, maxY: 3900 },
    { id: 'nfz-2', name: '工业园', minX: -4400, maxX: -1500, minY: 2200, maxY: 4600 },
    { id: 'nfz-3', name: '高压走廊', minX: -5400, maxX: 5400, minY: -480, maxY: -120 },
  ] satisfies NoFlyZone[],
  landingSites: [
    { id: 'ls-1', name: '东郊草场', x: 4200, y: -2100, radius: 480, kind: 'grass', note: '平整草地，无电线' },
    { id: 'ls-2', name: '北坡麦田', x: 600, y: 3000, radius: 420, kind: 'farmland', note: '冬小麦，落地需赔付' },
    { id: 'ls-3', name: '河谷停机坪', x: -2300, y: 1800, radius: 360, kind: 'hard', note: '硬化地面，侧风注意' },
    { id: 'ls-4', name: '西村晒场', x: -4600, y: 300, radius: 400, kind: 'grass', note: '村庄南侧草坪' },
    { id: 'ls-5', name: '南坝农田', x: 1500, y: -3400, radius: 460, kind: 'farmland', note: '油菜地，赔偿价高' },
    { id: 'ls-6', name: '旧道班草地', x: 5400, y: 1100, radius: 440, kind: 'grass', note: '废弃公路道班周边' },
    { id: 'ls-7', name: '南风井草场', x: -1200, y: -4400, radius: 420, kind: 'grass', note: '南风走廊主降场' },
    { id: 'ls-8', name: '东坡果园', x: 3400, y: 2600, radius: 380, kind: 'farmland', note: '果树间隙空地，注意枝条' },
    { id: 'ls-9', name: '西北坳草地', x: -4200, y: -2400, radius: 400, kind: 'grass', note: '山坳背风草坪' },
    { id: 'ls-10', name: '东南圩田', x: 4800, y: -3800, radius: 420, kind: 'farmland', note: '圩田硬茬，赔偿中等' },
    { id: 'ls-11', name: '南岭草场', x: -2100, y: -4700, radius: 460, kind: 'grass', note: '南风走廊南端备用草场' },
    { id: 'ls-12', name: '西南坡地', x: -3600, y: -4200, radius: 400, kind: 'farmland', note: '梯田边缘，注意坡度' },
  ] satisfies Array<Omit<LandingSite, 'position'> & { x: number; y: number }>,
};

/** 确定性值噪声（格点随机 + 双线性 + 多倍频） */
function valueNoise2D(
  n: number,
  rng: () => number,
  octaves: Array<{ freq: number; amp: number }>,
): Float32Array {
  const out = new Float32Array(n * n);
  for (const { freq, amp } of octaves) {
    const grid: number[] = [];
    const cells = freq + 1;
    for (let i = 0; i < cells * cells; i++) grid.push(rng() * 2 - 1);
    for (let iy = 0; iy < n; iy++) {
      const fy = (iy / (n - 1)) * freq;
      const gy = Math.floor(fy);
      const ty = fy - gy;
      for (let ix = 0; ix < n; ix++) {
        const fx = (ix / (n - 1)) * freq;
        const gx0 = Math.min(Math.floor(fx), freq - 1);
        const gx1 = gx0 + 1;
        const tx = fx - Math.floor(fx);
        const gy0 = Math.min(gy, freq - 1);
        const gy1 = gy0 + 1;
        const v00 = grid[gy0 * cells + gx0];
        const v10 = grid[gy0 * cells + gx1];
        const v01 = grid[gy1 * cells + gx0];
        const v11 = grid[gy1 * cells + gx1];
        const sx = tx * tx * (3 - 2 * tx);
        const sy = ty * ty * (3 - 2 * ty);
        const v =
          v00 * (1 - sx) * (1 - sy) +
          v10 * sx * (1 - sy) +
          v01 * (1 - sx) * sy +
          v11 * sx * sy;
        out[iy * n + ix] += v * amp;
      }
    }
  }
  return out;
}

function flattenAround(heights: Float32Array, n: number, spacing: number, cx: number, cy: number, radius: number, level: number): void {
  const half = ((n - 1) / 2) * spacing;
  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) {
      const x = ix * spacing - half;
      const y = iy * spacing - half;
      const d = Math.hypot(x - cx, y - cy);
      if (d < radius) {
        const t = d / radius;
        const blend = t * t * (3 - 2 * t); // 中心完全平整
        heights[iy * n + ix] = heights[iy * n + ix] * blend + level * (1 - blend);
      }
    }
  }
}

export function generateTerrain(seedText = 'valley-flight-area'): Terrain {
  const rng = makeRng(hashSeed(seedText));
  const { n, spacing } = SITE_LAYOUT;
  const noise = valueNoise2D(n, rng, [
    { freq: 3, amp: 150 },
    { freq: 6, amp: 55 },
    { freq: 12, amp: 18 },
  ]);
  const heights = new Float32Array(n * n);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = 420 + noise[i]; // 基准海拔 420m 的起伏山地
  }
  // 起飞点与各降落场压平，湖区下沉成盆地水域
  flattenAround(heights, n, spacing, SITE_LAYOUT.launch.x, SITE_LAYOUT.launch.y, 420, 408);
  for (const s of SITE_LAYOUT.landingSites) {
    flattenAround(heights, n, spacing, s.x, s.y, s.radius + 120, 405 + (s.id.charCodeAt(3) % 5) * 4);
  }
  const lake = SITE_LAYOUT.noFlyZones[0];
  flattenAround(
    heights,
    n,
    spacing,
    (lake.minX + lake.maxX) / 2,
    (lake.minY + lake.maxY) / 2,
    1100,
    372,
  );
  return { n, spacing, heights };
}

export function generateSite(): SiteData {
  const terrain = generateTerrain();
  return {
    name: '青峦山谷热气球飞行区（演示）',
    terrain,
    launch: { id: 'launch-1', name: '主峰营地起飞场', position: { ...SITE_LAYOUT.launch } },
    noFlyZones: SITE_LAYOUT.noFlyZones.map((z) => ({ ...z })),
    landingSites: SITE_LAYOUT.landingSites.map((s) => ({
      id: s.id,
      name: s.name,
      position: { x: s.x, y: s.y },
      radius: s.radius,
      kind: s.kind,
      note: s.note,
    })),
    createdAt: 0, // 演示数据固定时间戳，保持可复现
  };
}

const WIND_ALTS = [0, 150, 300, 600, 900, 1200, 1800];
const TEMP_ALTS = [0, 300, 600, 900, 1500, 2100];

/** 生成 dayIndex（0..29）对应的清晨气象，种子含日期 -> 逐日确定且可复现 */
export function generateWeather(dayIndex: number, startDate = '2026-11-02'): WeatherProfile {
  const date = addDays(startDate, dayIndex);
  const rng = makeRng(hashSeed(`weather-${date}`));

  // 大尺度天气型：每隔几天换一次主导风向与风速档
  const regime = Math.floor(dayIndex / 4);
  const baseDir = [20, 75, 130, 200, 250, 310, 30, 95][regime % 8] + range(rng, -12, 12);
  const baseSpeed = 2.5 + (regime % 3) * 1.6 + range(rng, -0.6, 0.6);
  const groundTemp = 279.15 + range(rng, -4, 6); // 清晨 2~12°C
  const lapse = range(rng, 0.0055, 0.0078); // 递减率 K/m
  const inversionStrength = rng() > 0.45 ? range(rng, 1.5, 4.5) : 0; // 低空逆温
  const pressure = 101325 + range(rng, -900, 700);

  const wind: WindLevel[] = WIND_ALTS.map((alt, i) => {
    const shear = rng() * 2 - 1;
    const veer = range(rng, -14, 20) * (i / WIND_ALTS.length); // 随高度顺转
    return {
      alt,
      // 真实清晨低空风弱、高空缓慢增强，乘子由 0.16 收敛到 0.07
      speed: Math.max(0.4, baseSpeed * (1 + 0.07 * i) + range(rng, -0.4, 0.4) + shear * 0.3),
      directionDeg: (baseDir + veer + 360) % 360,
    };
  });

  const temperature: TempLevel[] = TEMP_ALTS.map((alt) => ({
    alt,
    tempK:
      groundTemp -
      lapse * alt +
      (alt < 350 ? inversionStrength * (1 - alt / 350) : 0),
  }));

  return {
    id: `wx-${date}`,
    date,
    label: `${date} 清晨（地面风 ${wind[0].speed.toFixed(1)}m/s, ${wind[0].directionDeg.toFixed(0)}°）`,
    surfacePressure: pressure,
    wind,
    temperature,
  };
}

export function generateWeatherMonth(startDate = '2026-11-02'): WeatherProfile[] {
  return Array.from({ length: 30 }, (_, i) => generateWeather(i, startDate));
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}
