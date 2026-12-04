/**
 * 降落场自动推荐（页面 7 的算法内核，Worker 内调用）。
 *
 * 策略：对每个候选场枚举确定性的“初始爬升 → 周期维持燃烧 → 末端排气下降”
 * 操作计划网格，逐一用同一套 runSimulation 完整积分，
 * 按落点误差/场地类型/下沉率/燃料/时长综合打分。
 * 全程无随机 —— 同气象同球体给出的推荐序列完全一致。
 */
import type {
  ControlCommand,
  LandingPlan,
  LandingSite,
  SimRequest,
  SimResult,
} from './types';
import { runSimulation } from './physics';

export interface PlannerInput {
  base: Omit<SimRequest, 'commands' | 'maxDuration'>;
  maxDuration: number;
}

const KIND_PENALTY: Record<LandingSite['kind'], number> = {
  grass: 0.3,
  farmland: 1.0, // 落地赔偿
  hard: 1.6,
};

/** 触地瞬间下沉率 m/s（取末两点差分） */
export function touchdownSinkRate(r: SimResult): number {
  const n = r.points.length;
  if (n < 2) return 0;
  const a = r.points[n - 2];
  const b = r.points[n - 1];
  const dt = b.t - a.t;
  return dt > 0 ? Math.max(0, -(b.altMsl - a.altMsl) / dt) : 0;
}

function distanceToSite(r: SimResult, site: LandingSite): number {
  return Math.hypot(r.endPosition.x - site.position.x, r.endPosition.y - site.position.y);
}

/**
 * 操作计划：0..tClimb 爬升燃烧；之后每 interval 秒补烧 dur 秒；
 * tDescend 起停止一切补燃并开启排气阀主动下降。
 */
function candidateCommands(
  tClimb: number,
  interval: number,
  dur: number,
  tDescend: number,
): ControlCommand[] {
  const cmds: ControlCommand[] = [];
  if (tClimb > 0) cmds.push({ tStart: 0, tEnd: tClimb, burner: true, vent: false });
  for (let t = tClimb + interval; t + dur <= tDescend; t += interval) {
    cmds.push({ tStart: t, tEnd: t + dur, burner: true, vent: false });
  }
  cmds.push({ tStart: tDescend, tEnd: 1e9, burner: false, vent: true });
  return cmds;
}

export function planLandings(input: PlannerInput): LandingPlan[] {
  const { base, maxDuration } = input;

  // 3 档爬升 × 3 档维持周期 × 3 档补燃时长 × 10 个下降时刻 = 270 计划/场
  // 占空比覆盖 ~18%–36%，对准稳态热平衡所需的 ~26%
  const climbGrid = [70, 110, 150];
  const intervalGrid = [80, 100, 130];
  const durGrid = [18, 26, 34];
  const descendGrid = [240, 360, 480, 600, 780, 960, 1200, 1500, 1900, 2400].filter(
    (t) => t < maxDuration,
  );

  const plans: LandingPlan[] = [];

  for (const site of base.landingSites ?? []) {
    let best: LandingPlan | null = null;
    let bestAny: { result: SimResult; commands: ControlCommand[]; miss: number } | null = null;

    for (const tClimb of climbGrid) {
      for (const interval of intervalGrid) {
        for (const dur of durGrid) {
          for (const tDescend of descendGrid) {
            const commands = candidateCommands(tClimb, interval, dur, tDescend);
            const result = runSimulation({ ...base, commands, maxDuration });
            const miss = distanceToSite(result, site);
            if (!bestAny || miss < bestAny.miss) {
              bestAny = { result, commands, miss };
            }
            const hits = miss <= site.radius && !result.inNoFlyZone;
            if (!hits) continue;

            const sink = touchdownSinkRate(result);
            const kindPenalty = KIND_PENALTY[site.kind];
            const missPenalty = (miss / site.radius) * 1.2;
            const sinkPenalty = Math.min(2, sink / 2.5);
            const fuelPenalty = Math.max(0, 1 - result.fuelLeft / 12) * 0.8;
            const flightTime = result.points[result.points.length - 1]?.t ?? 0;
            const timePenalty = (flightTime / maxDuration) * 0.25;
            const score =
              kindPenalty + missPenalty + sinkPenalty + fuelPenalty + timePenalty;

            if (!best || score < best.score) {
              best = {
                site,
                reachable: true,
                score,
                commands,
                result,
                missDistance: miss,
                breakdown: { kindPenalty, missPenalty, sinkPenalty, fuelPenalty, timePenalty },
              };
            }
          }
        }
      }
    }

    if (best) {
      plans.push(best);
    } else if (bestAny) {
      plans.push({
        site,
        reachable: false,
        score: Infinity,
        commands: bestAny.commands,
        result: bestAny.result,
        missDistance: bestAny.miss,
        breakdown: { kindPenalty: 0, missPenalty: 0, sinkPenalty: 0, fuelPenalty: 0, timePenalty: 0 },
      });
    }
  }

  plans.sort((a, b) => {
    if (a.reachable !== b.reachable) return a.reachable ? -1 : 1;
    return a.score - b.score;
  });
  return plans;
}
