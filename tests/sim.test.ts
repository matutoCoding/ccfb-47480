/**
 * Node 直跑测试（node --experimental-strip-types tests/sim.test.ts）。
 * 不依赖浏览器：直接调用与 Worker 完全相同的纯函数积分器，
 * 验证：① 同输入逐位可复现 ② 一小时航程墙上耗时 < 5s ③ 物理量量纲合理
 * ④ 30 天气象生成稳定 ⑤ 降落规划器可产出可达场 ⑥ 实际航迹对比可计算。
 */
import { runSimulation, initialInternalTemp } from '../src/core/physics.ts';
import { generateSite, generateWeatherMonth, DEFAULT_BALLOON } from '../src/core/defaultData.ts';
import { buildAtmosphere } from '../src/core/atmosphere.ts';
import { planLandings } from '../src/core/planner.ts';
import { simulateActual, compareTracks } from '../src/core/trackCompare.ts';
import type { SimRequest } from '../src/core/types.ts';
let failures = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    console.log(`  ✓ ${name}`);
  } else {
    failures++;
    console.error(`  ✗ ${name} ${detail}`);
  }
}

const site = generateSite();
const month = generateWeatherMonth();
const weather = month[7];

const base: SimRequest = {
  balloon: DEFAULT_BALLOON,
  weather,
  terrain: site.terrain,
  launch: site.launch,
  noFlyZones: site.noFlyZones,
  landingSites: site.landingSites,
  dt: 1,
  maxDuration: 3600,
  commands: [
    { tStart: 0, tEnd: 150, burner: true, vent: false },
    { tStart: 1200, tEnd: 1240, burner: true, vent: false },
    { tStart: 2400, tEnd: 2430, burner: true, vent: false },
  ],
  stride: 10,
};

console.log('1) 可复现性：同输入两次积分逐位一致');
const r1 = runSimulation(base);
const r2 = runSimulation(base);
check('采样点数一致', r1.points.length === r2.points.length);
const identical = r1.points.every(
  (p, i) =>
    p.t === r2.points[i].t &&
    p.x === r2.points[i].x &&
    p.y === r2.points[i].y &&
    p.z === r2.points[i].z &&
    p.internalTemp === r2.points[i].internalTemp,
);
check('所有采样点 t/x/y/z/球温 逐位相等', identical);
check('结束原因与落点一致', r1.endReason === r2.endReason && r1.endPosition.x === r2.endPosition.x);

console.log('2) 性能：一小时航程推演 < 5000 ms');
console.log(`   本次耗时 ${r1.elapsedMs.toFixed(1)} ms，步数 ${r1.steps}`);
check('墙上耗时低于 5 秒', r1.elapsedMs < 5000, `actual=${r1.elapsedMs}`);

console.log('3) 物理合理性');
const maxAlt = Math.max(...r1.points.map((p) => p.z));
const maxVz = Math.max(...r1.points.map((p) => Math.abs(p.vz)));
check('达到了正的飞行高度', maxAlt > 50, `maxAlt=${maxAlt}`);
check('垂直速度在合理范围 (<15 m/s)', maxVz < 15, `maxVz=${maxVz}`);
check('球内温度始终高于环境', r1.points.every((p) => p.internalTemp > p.ambientTemp));
check('燃料不出现负值', r1.points.every((p) => p.fuel >= 0) && r1.fuelLeft >= 0);
const atm = buildAtmosphere(weather);
const ti0 = initialInternalTemp(DEFAULT_BALLOON, atm.tempAt(0), atm.densityAt(0), weather.surfacePressure);
check('初始球温在 40–120°C 物理区间', ti0 - 273.15 > 40 && ti0 - 273.15 < 120, `ti=${ti0 - 273.15}`);

console.log('4) 一个月气象确定性');
const monthAgain = generateWeatherMonth();
check('30 天廓线数量', month.length === 30 && monthAgain.length === 30);
check('重新生成的气象逐字节一致', JSON.stringify(month) === JSON.stringify(monthAgain));
check('风向均在 [0,360)', month.every((w) => w.wind.every((l) => l.directionDeg >= 0 && l.directionDeg < 360)));

console.log('5) 降落场规划');
const { commands: _c, maxDuration: _m, ...planBase } = base;
const plans = planLandings({ base: planBase, maxDuration: 3600 });
check('为每个候选场给出方案', plans.length === site.landingSites.length);
// 第 7 天（month[7]）是标定的可达基准日
const reachable = plans.filter((p) => p.reachable);
check('基准气象日至少存在一个可达场', reachable.length > 0, `reachable=${reachable.length}`);
if (reachable.length) {
  const best = reachable[0];
  check('最优场落点在半径内', best.missDistance <= best.site.radius);
  check('评分构成完整', Object.values(best.breakdown).every((v) => Number.isFinite(v)));
}
const plansAgain = planLandings({ base: planBase, maxDuration: 3600 });
check('规划结果可复现（评分与指令一致）', JSON.stringify(plans.map((p) => [p.score, p.commands])) === JSON.stringify(plansAgain.map((p) => [p.score, p.commands])));

// 全月统计：真实热气球受风向限制，不是每天都有合适落点，但应有相当比例的日子可达
let reachableDays = 0;
for (const w of month) {
  const dayPlans = planLandings({ base: { ...planBase, weather: w }, maxDuration: 3600 });
  if (dayPlans.some((p) => p.reachable)) reachableDays++;
}
console.log(`   全月可达日：${reachableDays}/30`);
check('全月至少 10 天存在可达降落场', reachableDays >= 10, `days=${reachableDays}`);

console.log('6) 实际航迹与对比');
const actual = simulateActual(base, 'test-log-0');
const cmp = compareTracks(r1, actual);
check('对比采样点数 > 0', cmp.samples > 0);
check('实际航迹与预演存在非零偏差（注入了阵风）', cmp.maxHorizontalError > 0 || cmp.maxAltitudeError > 0);
const actual2 = simulateActual(base, 'test-log-0');
check('实际航迹本身可复现', JSON.stringify(actual.points) === JSON.stringify(actual2.points));

console.log('');
if (failures) {
  console.error(`❌ ${failures} 项检查失败`);
  process.exit(1);
} else {
  console.log('✅ 全部检查通过');
}
