import type { LandingPlan, SimRequest } from '../core/types';
import { store } from '../state/store';
import { simClient } from '../state/simClientSingleton';
import { card, el, fmt, pageFrame, toast } from '../ui/dom';
import { trackMapSvg } from '../ui/charts';
import { touchdownSinkRate } from '../core/planner';

const DT = 1;
const MAX_DURATION = 3600;

export function renderLandingPage(root: HTMLElement): void {
  const { root: frame, body } = pageFrame(
    '降落场自动推荐',
    '对每个候选场枚举 270 组“爬升 + 周期维持燃烧 + 末端排气下降”操作计划并完整积分，按场地类型/落点误差/下沉率/燃料/时长综合评分',
  );
  root.append(frame);
  const s = store.get();
  const weather = s.weatherList.find((w) => w.id === s.selectedWeatherId) ?? s.weatherList[0];

  const runBtn = el('button', { class: 'btn' }, '🪂 计算可达降落场');
  const hint = el('p', { class: 'muted', style: 'margin:8px 0 0' }, `共 ${s.site!.landingSites.length} 个候选场 × 270 组计划 = ${s.site!.landingSites.length * 270} 次完整积分，全部在 Worker 内完成`);
  body.append(card('规划输入（沿用当前球体与气象）', el('div', { class: 'kv' },
    el('span', { class: 'k' }, '气象'), el('span', {}, weather.label),
    el('span', { class: 'k' }, '起飞点'), el('span', {}, `${s.site!.launch.name} (${s.site!.launch.position.x}, ${s.site!.launch.position.y})`),
  ), el('div', { class: 'btn-row', style: 'margin-top:12px' }, runBtn), hint));

  const resultCard = card('推荐结果');
  const resultBody = el('div');
  resultCard.append(resultBody);
  body.append(resultCard);

  const mapCard = card('最优计划航迹');
  const mapBody = el('div');
  mapCard.append(mapBody);
  body.append(mapCard);

  runBtn.addEventListener('click', () => {
    runBtn.disabled = true;
    runBtn.textContent = '计算中（Worker 批量积分）…';
    const base: Omit<SimRequest, 'commands' | 'maxDuration'> = {
      balloon: s.balloon!,
      weather,
      terrain: s.site!.terrain,
      launch: s.site!.launch,
      noFlyZones: s.site!.noFlyZones,
      landingSites: s.site!.landingSites,
      dt: DT,
      stride: 10,
    };
    const t0 = performance.now();
    simClient
      .plan(base, MAX_DURATION)
      .then((plans) => {
        const wall = performance.now() - t0;
        renderPlans(plans, wall);
      })
      .catch((e) => toast(e instanceof Error ? e.message : String(e), 'error'))
      .finally(() => {
        runBtn.disabled = false;
        runBtn.textContent = '🪂 计算可达降落场';
      });
  });

  const renderPlans = (plans: LandingPlan[], wall: number): void => {
    resultBody.innerHTML = '';
    mapBody.innerHTML = '';
    const reachable = plans.filter((p) => p.reachable);
    const head = el('div', { class: 'grid-3', style: 'margin-bottom:14px' },
      stat('候选场', String(plans.length)),
      stat('可达场', String(reachable.length)),
      stat('批量积分墙上耗时', `${fmt(wall, 0)} ms`),
    );
    resultBody.append(head);

    const wrap = el('div', { class: 'table-wrap' });
    const table = el('table', { class: 'data' });
    table.innerHTML = `<thead><tr>
      <th>排名</th><th>降落场</th><th>类型</th><th>可达</th><th>综合评分</th>
      <th>落点误差</th><th>触地下沉率</th><th>剩余燃料</th><th>推荐操作</th>
    </tr></thead>`;
    const tb = el('tbody');
    plans.forEach((p, i) => {
      const tr = el('tr');
      const sink = touchdownSinkRate(p.result);
      const cmds = p.commands
        .map((c) => `${c.burner ? '燃烧' : '排气'} ${fmt(c.tStart)}–${fmt(c.tEnd)}s`)
        .join('；');
      tr.append(
        el('td', {}, p.reachable ? `#${i + 1}` : '—'),
        el('td', {}, p.site.name),
        el('td', {}, el('span', { class: `tag tag-${p.site.kind}` }, p.site.kind === 'grass' ? '草地' : p.site.kind === 'farmland' ? '农田(赔)' : '硬地')),
        el('td', {}, el('span', { class: `tag ${p.reachable ? 'tag-ok' : 'tag-danger'}` }, p.reachable ? '可达' : '不可达')),
        el('td', {}, p.reachable ? fmt(p.score, 2) : '∞'),
        el('td', {}, `${fmt(p.missDistance, 0)} m / 半径 ${p.site.radius} m`),
        el('td', {}, `${fmt(sink, 2)} m/s`),
        el('td', {}, `${fmt(p.result.fuelLeft, 1)} kg`),
        el('td', {}, cmds || '自由滑翔'),
      );
      tb.append(tr);
    });
    table.append(tb);
    wrap.append(table);
    resultBody.append(wrap);

    const best = plans.find((p) => p.reachable);
    if (best) {
      mapBody.append(trackMapSvg(best.result, s.site!));
      const bd = best.breakdown;
      mapBody.append(el('p', { class: 'field-hint', style: 'margin-top:8px' },
        `评分构成 — 类型罚分 ${fmt(bd.kindPenalty, 2)}，落点 ${fmt(bd.missPenalty, 2)}，下沉率 ${fmt(bd.sinkPenalty, 2)}，燃料 ${fmt(bd.fuelPenalty, 2)}，时长 ${fmt(bd.timePenalty, 2)}`,
      ));
      toast(`推荐：${best.site.name}（评分 ${best.score.toFixed(2)}）`, 'ok');
    } else {
      mapBody.append(el('p', { class: 'muted' }, '当前气象下所有候选场均不可达，请考虑调整起飞时机或球体配置。'));
      toast('无可达降落场', 'error');
    }
  };
}

function stat(k: string, v: string): HTMLElement {
  return el('div', { class: 'stat' }, el('div', { class: 'k' }, k), el('div', { class: 'v', style: 'font-size:18px' }, v));
}
