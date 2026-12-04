/**
 * 大气廓线查询：分层风（速度/方向 -> ENU 分量）与温度线性插值，纯函数、零随机。
 */
import type { WeatherProfile, WindLevel } from './types';
import { interpXY } from './random';

const D2R = Math.PI / 180;

/**
 * 气象风向约定：directionDeg = 来风方向（0=北风，自北向南吹；90=东风）。
 * 转为运动分量：东向 u = speed * sin(dir)，北向 v = -speed * cos(dir)。
 */
export function windToComponents(level: WindLevel): { u: number; v: number } {
  const d = level.directionDeg * D2R;
  return { u: level.speed * Math.sin(d), v: -level.speed * Math.cos(d) };
}

export interface Atmosphere {
  /** 该高度环境温度 K */
  tempAt(altAgl: number): number;
  /** 该高度环境空气密度 kg/m^3（由地面气压与温度廓线按理想气体推算） */
  densityAt(altAgl: number): number;
  /** 该高度当地气压 Pa（球囊开口与外界同压，球内密度须用当地气压） */
  pressureAt(altAgl: number): number;
  /** 该高度风的东向/北向分量 m/s */
  windAt(altAgl: number): { u: number; v: number };
}

const R_AIR = 287.05; // 干空气气体常数 J/(kg·K)
const G = 9.80665;

export function buildAtmosphere(weather: WeatherProfile): Atmosphere {
  const wind = [...weather.wind].sort((a, b) => a.alt - b.alt);
  const temp = [...weather.temperature].sort((a, b) => a.alt - b.alt);
  const uTable = wind.map((w) => ({ x: w.alt, y: windToComponents(w).u }));
  const vTable = wind.map((w) => ({ x: w.alt, y: windToComponents(w).v }));
  const tTable = temp.map((t) => ({ x: t.alt, y: t.tempK }));
  const p0 = weather.surfacePressure;
  const t0 = tTable.length ? tTable[0].y : 288.15;

  const pressureAt = (altAgl: number): number => {
    const t = interpXY(tTable, altAgl);
    const tAvg = (t0 + t) / 2;
    return p0 * Math.exp((-G * altAgl) / (R_AIR * tAvg));
  };

  return {
    tempAt(altAgl) {
      return interpXY(tTable, altAgl);
    },
    pressureAt,
    densityAt(altAgl) {
      const t = interpXY(tTable, altAgl);
      return pressureAt(altAgl) / (R_AIR * t);
    },
    windAt(altAgl) {
      return { u: interpXY(uTable, altAgl), v: interpXY(vTable, altAgl) };
    },
  };
}
