/**
 * 热气球浮力-热力-风漂积分器。
 *
 * 设计要点：
 *  - 纯函数 + 定步长半隐式欧拉，除 arithmetic 外无任何不确定来源，
 *    同输入（含指令序列）必然逐位复现；Worker 与 Node 测试共用本文件。
 *  - 垂直方向：阿基米德浮力 − 重力（含球内热空气质量）− 气动阻力。
 *  - 热力：燃烧器定功率注入 + 球皮指数散热（排气阀并联更小时间常数）。
 *  - 水平：对地风的一阶松弛跟随（tau 越小越贴风），体现球体惯性。
 */
import type {
  BalloonSpec,
  ControlCommand,
  SimPoint,
  SimRequest,
  SimResult,
  Vec3,
} from './types';
import { clamp } from './random';
import { buildAtmosphere } from './atmosphere';
import { isInsideTerrain, terrainHeightAt } from './terrain';

const G = 9.80665;
const R_AIR = 287.05;
const CP_AIR = 1005; // 空气定压比热 J/(kg·K)

/** 求满足“起飞富余升力”的初始球内温度 K */
export function initialInternalTemp(
  balloon: BalloonSpec,
  ambientTempK: number,
  ambientDensity: number,
  surfacePressure: number,
): number {
  const mDry = balloon.emptyMass + balloon.passengers * balloon.massPerPerson;
  const mTotal = mDry + balloon.initialFuel;
  // V*g*(rho_amb - rho_in) = (1+margin) * mTotal * g
  const rhoIn = ambientDensity - ((1 + balloon.takeoffLiftMargin) * mTotal) / balloon.volume;
  if (!(rhoIn > 0.05)) {
    throw new Error('球体容积不足：在该气象条件下无法提供要求的起飞富余升力');
  }
  const t = surfacePressure / (R_AIR * rhoIn);
  return clamp(t, ambientTempK + 0.5, ambientTempK + 130);
}

/** 查询某通道在 t 时刻是否开启（区间可重叠，两条通道独立） */
function channelActive(
  commands: ReadonlyArray<ControlCommand>,
  t: number,
  key: 'burner' | 'vent',
): boolean {
  for (const c of commands) {
    if (c[key] && t >= c.tStart && t < c.tEnd) return true;
  }
  return false;
}

export interface SimRuntimeOptions {
  /** 确定性阵风（仅“实际航迹”使用；预演不传，保持完全干净） */
  gust?: {
    seed: number;
    /** 阵风标准差 m/s */
    sigma: number;
    /** 阵风相关时间 s */
    tau: number;
    /** 环境温度系统性偏差 K（预报误差） */
    tempBias: number;
  };
}

/** 轻量确定性 PRNG（与 core/random 的 mulberry32 同算法，避免 Worker 循环依赖问题） */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const nowMs = (): number =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

export function runSimulation(req: SimRequest, opts: SimRuntimeOptions = {}): SimResult {
  const t0 = nowMs();

  const { balloon, weather, terrain, launch, dt } = req;
  const stride = req.stride ?? 10;
  const atm = buildAtmosphere(weather);

  const mDry = balloon.emptyMass + balloon.passengers * balloon.massPerPerson;
  const ground0 = terrainHeightAt(terrain, launch.position.x, launch.position.y);

  const ta0 = atm.tempAt(0);
  const rho0 = atm.densityAt(0);
  let ti = initialInternalTemp(balloon, ta0, rho0, weather.surfacePressure);
  let fuel = balloon.initialFuel;
  let mDryWithFuel = mDry + fuel;

  // 运动状态
  let x = launch.position.x;
  let y = launch.position.y;
  let z = ground0; //  datum 面以上的绝对垂直坐标
  let vx = 0;
  let vy = 0;
  let vz = 0;

  // 阵风 AR(1) 状态（确定性）
  const gust = opts.gust;
  const rng = gust ? mulberry32(gust.seed) : null;
  let gu = 0;
  let gv = 0;
  const gustDecay = gust ? Math.exp(-dt / gust.tau) : 0;
  const gustKick = gust ? gust.sigma * Math.sqrt(1 - gustDecay * gustDecay) : 0;

  const points: SimPoint[] = [];
  let endReason: SimResult['endReason'] = 'max-duration';
  let landingSiteId: string | null = null;
  let inNoFlyZone = false;
  let steps = 0;
  const maxSteps = Math.round(req.maxDuration / dt);

  const pushPoint = (t: number, burner: boolean, vent: boolean, lift: number, weight: number) => {
    const ground = terrainHeightAt(terrain, x, y);
    const ta = atm.tempAt(Math.max(0, z - ground)) + (gust ? gust.tempBias : 0);
    points.push({
      t,
      x,
      y,
      z: z - ground,
      altMsl: z,
      vz,
      vx,
      vy,
      internalTemp: ti,
      ambientTemp: ta,
      lift,
      weight,
      fuel,
      burner,
      vent,
    });
  };

  pushPoint(0, false, false, 0, 0);

  for (let step = 1; step <= maxSteps; step++) {
    steps = step;
    const t = step * dt;
    const ground = terrainHeightAt(terrain, x, y);
    const altAgl = Math.max(0, z - ground);
    const ta = atm.tempAt(altAgl) + (gust ? gust.tempBias : 0);
    const rhoAmb = atm.densityAt(altAgl);
    const w = atm.windAt(altAgl);

    // 确定性阵风演进（Ornstein–Uhlenbeck 离散化）
    if (gust && rng) {
      gu = gu * gustDecay + gustKick * (rng() * 2 - 1);
      gv = gv * gustDecay + gustKick * (rng() * 2 - 1);
    }
    const u = w.u + gu;
    const v = w.v + gv;

    const burnerOn = channelActive(req.commands, t, 'burner') && fuel > 0;
    const ventOn = channelActive(req.commands, t, 'vent');

    // --- 热力平衡 ---
    // 球囊开口与外界同压：球内热空气密度须用当地气压，而非地面气压
    const pLocal = atm.pressureAt(altAgl);
    const rhoIn = pLocal / (R_AIR * ti);
    const mAir = rhoIn * balloon.volume;
    // 散热：自然松弛与排气阀松弛并联（1/tau = 1/tauEnv + 1/tauVent）
    const invTau =
      1 / balloon.envelopeCoolingTau + (ventOn ? 1 / balloon.ventCoolingTau : 0);
    const qLoss = mAir * CP_AIR * (ti - ta) * invTau;
    const qBurn = burnerOn ? balloon.burnerPower : 0;
    let dTi = (dt * (qBurn - qLoss)) / (mAir * CP_AIR);

    // 球口溢热自稳定：球内温度超过“当前载重平衡温度”时，多余热空气从球口
    // 持续溢出并带走热量，产生把球拉回平衡高度的负反馈（真实气球的核心稳定机制）。
    const rhoEquil = rhoAmb - mDryWithFuel / balloon.volume;
    if (rhoEquil > 0.05) {
      const tEquil = pLocal / (R_AIR * rhoEquil);
      if (ti > tEquil) {
        dTi -= ((ti - tEquil) / balloon.envelopeCoolingTau) * dt * 3.0;
      }
    }
    ti = clamp(ti + dTi, ta + 0.2, ta + 140);
    if (burnerOn) {
      fuel = Math.max(0, fuel - balloon.fuelFlow * dt);
      mDryWithFuel = mDry + fuel;
    }

    // --- 垂直受力 ---
    const rhoInNow = pLocal / (R_AIR * ti);
    const mTotal = mDry + fuel + rhoInNow * balloon.volume;
    const lift = rhoAmb * balloon.volume * G;
    const weight = mTotal * G;
    const drag = 0.5 * rhoAmb * balloon.dragArea * vz * Math.abs(vz);
    const az = (lift - weight - drag) / mTotal;
    vz += az * dt;
    z += vz * dt;

    // --- 水平风跟随（一阶松弛） ---
    const k = 1 - Math.exp(-dt / balloon.windRelaxTau);
    vx += (u - vx) * k;
    vy += (v - vy) * k;
    x += vx * dt;
    y += vy * dt;

    if (step % stride === 0) {
      pushPoint(t, burnerOn, ventOn, lift, weight);
    }

    // --- 终止判定 ---
    const groundNow = terrainHeightAt(terrain, x, y);
    if (!isInsideTerrain(terrain, x, y)) {
      endReason = 'terrain-bounds';
      break;
    }
    if (z <= groundNow && vz <= 0) {
      z = groundNow;
      endReason = fuel <= 0 ? 'out-of-fuel' : 'landed';
      break;
    }
  }

  // 末点必收
  const tEnd = steps * dt;
  pushPoint(
    tEnd,
    channelActive(req.commands, tEnd, 'burner') && fuel > 0,
    channelActive(req.commands, tEnd, 'vent'),
    0,
    0,
  );

  const endGround = terrainHeightAt(terrain, x, y);
  const endPosition: Vec3 = { x, y, z: z - endGround };

  for (const zf of req.noFlyZones ?? []) {
    if (x >= zf.minX && x <= zf.maxX && y >= zf.minY && y <= zf.maxY) {
      inNoFlyZone = true;
      break;
    }
  }
  for (const site of req.landingSites ?? []) {
    const dx = x - site.position.x;
    const dy = y - site.position.y;
    if (Math.hypot(dx, dy) <= site.radius) {
      landingSiteId = site.id;
      break;
    }
  }

  const t1 = nowMs();

  return {
    points,
    endReason,
    endPosition,
    steps,
    elapsedMs: t1 - t0,
    inNoFlyZone,
    landingSiteId,
    fuelLeft: fuel,
  };
}
