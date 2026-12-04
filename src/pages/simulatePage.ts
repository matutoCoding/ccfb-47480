import type { ControlCommand, SimRequest, SimResult } from '../core/types';
import { store } from '../state/store';
import { simClient } from '../state/simClientSingleton';
import { card, el, fmt, pageFrame, toast } from '../ui/dom';
import { CommandEditor } from '../ui/CommandEditor';
import { profileChart, trackMapSvg, endReasonText } from '../ui/charts';
import { simulateActual, compareTracks } from '../core/trackCompare';
import { makeLogId } from '../db/storage';

const DT = 1; // 固定 1s 积分步长 —— 可复现的关键之一
const MAX_DURATION = 3600; // 一小时航程

export function renderSimulatePage(root: HTMLElement): void {
  const { root: frame, body } = pageFrame(
    '航迹预演',
    '定步长 1s 积分在 Web Worker 中运行；同气象同指令逐位复现，一小时航程目标 5 秒内出结果',
  );
  root.append(frame);
  const s = store.get();
  const weather = s.weatherList.find((w) => w.id === s.selectedWeatherId) ?? s.weatherList[0];

  let commands: ControlCommand[] = [
    { tStart: 0, tEnd: 150, burner: true, vent: false },
    { tStart: 1200, tEnd: 1240, burner: true, vent: false },
    { tStart: 2400, tEnd: 2430, burner: true, vent: false },
  ];
  let result: SimResult | null = null;

  // 配置区
  const configCard = card('推演配置');
  const cfgRow = el('div', { class: 'grid-2' });
  const wxPill = el('div', { class: 'kv' },
    el('span', { class: 'k' }, '当前气象'), el('span', {}, weather.label),
    el('span', { class: 'k' }, '球体容积'), el('span', {}, `${s.balloon!.volume} m³，载客 ${s.balloon!.passengers} 人`),
    el('span', { class: 'k' }, '积分步长 / 时长'), el('span', {}, `${DT} s / ${MAX_DURATION} s（一小时）`),
  );
  const editorHost = el('div');
  const editor = new CommandEditor(commands, MAX_DURATION, (c) => {
    commands = c;
  });
  editorHost.append(editor.element);
  cfgRow.append(wxPill, editorHost);
  configCard.append(cfgRow);

  const runBtn = el('button', { class: 'btn' }, '▶ 开始 Worker 推演');
  const rerunBtn = el('button', { class: 'btn btn-secondary', disabled: 'true' }, '↻ 同输入再推一次（验证可复现）');
  const saveBtn = el('button', { class: 'btn btn-secondary', disabled: 'true' }, '📒 存入飞行日志');
  const btnRow = el('div', { class: 'btn-row', style: 'margin-top:14px' }, runBtn, rerunBtn, saveBtn);
  configCard.append(btnRow);
  body.append(configCard);

  // 结果区
  const statsCard = card('推演结果');
  const statsGrid = el('div', { class: 'grid-3' });
  statsCard.append(statsGrid);
  const chartsCard = card('高度 / 垂直速度 / 球内温度剖面', el('div', { id: 'sim-charts' }));
  const mapCard = card('平面航迹（蓝=预演，起终点与禁落区）', el('div', { id: 'sim-map' }));
  body.append(statsCard, chartsCard, mapCard);

  const baseReq = (cmds: ControlCommand[]): SimRequest => ({
    balloon: s.balloon!,
    weather,
    terrain: s.site!.terrain,
    launch: s.site!.launch,
    noFlyZones: s.site!.noFlyZones,
    landingSites: s.site!.landingSites,
    dt: DT,
    maxDuration: MAX_DURATION,
    commands: cmds,
    stride: 10,
  });

  const renderStats = (r: SimResult, elapsed: number): void => {
    statsGrid.innerHTML = '';
    const end = r.endPosition;
    const maxAlt = Math.max(...r.points.map((p) => p.z));
    const flightTime = r.points[r.points.length - 1]?.t ?? 0;
    const items: Array<[string, string]> = [
      ['结束原因', endReasonText(r.endReason)],
      ['飞行时长', `${fmt(flightTime / 60, 1)} min`],
      ['最大离地高度', `${fmt(maxAlt, 0)} m`],
      ['落点坐标', `(${fmt(end.x, 0)}, ${fmt(end.y, 0)})`],
      ['落点状态', r.inNoFlyZone ? '⚠ 禁落区内（需赔偿）' : r.landingSiteId ? `✓ 命中降落场 ${r.landingSiteId}` : '开阔地'],
      ['剩余燃料', `${fmt(r.fuelLeft, 1)} kg`],
      ['Worker 耗时', `${fmt(elapsed, 1)} ms ${elapsed < 5000 ? '✓ <5s' : '✗ 超 5s'}`],
      ['积分步数', String(r.steps)],
      ['航迹采样点', String(r.points.length)],
    ];
    for (const [k, v] of items) {
      statsGrid.append(el('div', { class: 'stat' }, el('div', { class: 'k' }, k), el('div', { class: 'v', style: 'font-size:16px' }, v)));
    }
    store.set({ lastSimMs: elapsed });
  };

  const run = async (): Promise<void> => {
    runBtn.disabled = true;
    runBtn.textContent = '推演中…';
    try {
      const req = baseReq(commands);
      const r = await simClient.simulate(req);
      result = r;
      renderStats(r, r.elapsedMs);
      document.getElementById('sim-charts')!.replaceChildren(profileChart(r));
      document.getElementById('sim-map')!.replaceChildren(trackMapSvg(r, s.site!));
      rerunBtn.disabled = false;
      saveBtn.disabled = false;
      toast(`推演完成：${endReasonText(r.endReason)}，耗时 ${r.elapsedMs.toFixed(1)} ms`, r.inNoFlyZone ? 'error' : 'ok');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      runBtn.disabled = false;
      runBtn.textContent = '▶ 开始 Worker 推演';
    }
  };
  runBtn.addEventListener('click', () => void run());

  // 同输入再推一次：逐点比对两次结果，验证可复现
  rerunBtn.addEventListener('click', () => {
    void simClient.simulate(baseReq(commands)).then((r2) => {
      if (!result) return;
      const same =
        r2.points.length === result.points.length &&
        r2.points.every((p, i) => p.t === result!.points[i].t && p.x === result!.points[i].x && p.z === result!.points[i].z);
      toast(same ? '可复现验证通过：两次航迹逐点完全一致' : '警告：两次结果存在差异', same ? 'ok' : 'error');
    });
  });

  // 存日志：实际航迹在 Worker 外仍由同一纯函数生成（确定性阵风）
  saveBtn.addEventListener('click', () => {
    if (!result) return;
    const req = baseReq(commands);
    const actual = simulateActual(req, `${weather.id}-${store.get().logs.length}`);
    const comparison = compareTracks(result, actual);
    const log = {
      id: makeLogId(`${weather.date}-${store.get().logs.length}`),
      createdAt: Date.now(),
      title: `${weather.date} 清晨训练飞行`,
      date: weather.date,
      weatherId: weather.id,
      balloon: { ...s.balloon! },
      plannedCommands: commands.map((c) => ({ ...c })),
      planned: result,
      actual,
      comparison,
    };
    store.addLog(log);
    toast('飞行日志已存入 IndexedDB（含实际航迹对比）', 'ok');
  });
}
