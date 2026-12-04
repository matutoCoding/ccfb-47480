import { store } from '../state/store';
import { card, el, fmt, pageFrame, toast } from '../ui/dom';
import { logComparisonSvg, profileChart, trackMapSvg } from '../ui/charts';
import { endReasonText } from '../ui/charts';

export function renderLogsPage(root: HTMLElement): void {
  const { root: frame, body } = pageFrame(
    '飞行日志',
    '日志持久化于 IndexedDB；预演航迹（蓝）与注入确定性阵风后的实际航迹（粉虚）逐点对比',
  );
  root.append(frame);
  const s = store.get();

  if (s.logs.length === 0) {
    body.append(card('暂无日志', el('p', { class: 'muted' }, '前往「航迹预演」页完成一次推演后，点击“存入飞行日志”即可在此对比计划与实际航迹。')));
    return;
  }

  const listCard = card(`日志列表（${s.logs.length} 条）`);
  const wrap = el('div', { class: 'table-wrap' });
  const table = el('table', { class: 'data' });
  table.innerHTML = `<thead><tr><th>标题</th><th>日期</th><th>结束原因</th><th>落点偏差</th><th>水平偏差 均/最大</th><th>高度偏差 均/最大</th><th>操作</th></tr></thead>`;
  const tb = el('tbody');
  for (const log of s.logs) {
    const c = log.comparison;
    const tr = el('tr');
    tr.append(
      el('td', {}, log.title),
      el('td', {}, log.date),
      el('td', {}, endReasonText(log.actual.endReason)),
      el('td', {}, `${fmt(c.endpointError, 1)} m`),
      el('td', {}, `${fmt(c.meanHorizontalError, 1)} / ${fmt(c.maxHorizontalError, 1)} m`),
      el('td', {}, `${fmt(c.meanAltitudeError, 1)} / ${fmt(c.maxAltitudeError, 1)} m`),
    );
    const td = el('td', { class: 'btn-row' });
    const view = el('button', { class: 'btn btn-sm' }, s.selectedLogId === log.id ? '收起' : '查看');
    view.addEventListener('click', () => {
      store.set({ selectedLogId: s.selectedLogId === log.id ? null : log.id });
      rerender();
    });
    const del = el('button', { class: 'btn btn-sm btn-danger' }, '删除');
    del.addEventListener('click', () => {
      store.deleteLog(log.id);
      toast('日志已删除', 'info');
      rerender();
    });
    td.append(view, del);
    tr.append(td);
    tb.append(tr);
  }
  table.append(tb);
  wrap.append(table);
  listCard.append(wrap);
  body.append(listCard);

  const selected = s.logs.find((l) => l.id === s.selectedLogId);
  if (selected && s.site) {
    const detail = card(`日志详情 · ${selected.title}`);
    const c = selected.comparison;
    detail.append(el('div', { class: 'grid-3', style: 'margin-bottom:14px' },
      stat('对齐采样点', String(c.samples)),
      stat('落点偏差', `${fmt(c.endpointError, 1)} m`),
      stat('最大水平偏差', `${fmt(c.maxHorizontalError, 1)} m`),
      stat('平均水平偏差', `${fmt(c.meanHorizontalError, 1)} m`),
      stat('最大高度偏差', `${fmt(c.maxAltitudeError, 1)} m`),
      stat('平均高度偏差', `${fmt(c.meanAltitudeError, 1)} m`),
    ));
    detail.append(el('h3', { style: 'margin:10px 0;font-size:13px;color:var(--muted)' }, '平面航迹对比（蓝=预演，粉虚=实际）'));
    detail.append(logComparisonSvg(selected, s.site));
    detail.append(el('h3', { style: 'margin:16px 0 8px;font-size:13px;color:var(--muted)' }, '剖面对比（粉虚线为实际）'));
    detail.append(profileChart(selected.planned, selected.actual));

    const cmdText = selected.plannedCommands
      .map((cmd) => `${cmd.burner ? '燃烧器' : '排气阀'} ${fmt(cmd.tStart, 0)}–${fmt(cmd.tEnd, 0)}s`)
      .join('；');
    detail.append(el('p', { class: 'field-hint', style: 'margin-top:12px' }, `操作序列：${cmdText || '无指令'}`));
    body.append(detail);

    // 实际航迹落点地图也给一张单独的实际地图，方便查看禁落区
    const actualCard = card('实际航迹落点信息', el('div', { class: 'kv' },
      el('span', { class: 'k' }, '实际结束原因'), el('span', {}, endReasonText(selected.actual.endReason)),
      el('span', { class: 'k' }, '实际落点'), el('span', {}, `(${fmt(selected.actual.endPosition.x, 0)}, ${fmt(selected.actual.endPosition.y, 0)})，离地 ${fmt(selected.actual.endPosition.z, 1)} m`),
      el('span', { class: 'k' }, '是否禁落区'), el('span', {}, selected.actual.inNoFlyZone ? '是 — 预计触发赔偿' : '否'),
      el('span', { class: 'k' }, '命中降落场'), el('span', {}, selected.actual.landingSiteId ?? '未命中任何登记场'),
      el('span', { class: 'k' }, '剩余燃料'), el('span', {}, `${fmt(selected.actual.fuelLeft, 1)} kg`),
    ));
    actualCard.append(el('div', { style: 'margin-top:12px' }, trackMapSvg(selected.actual, s.site)));
    body.append(actualCard);
  }

  function rerender(): void {
    root.innerHTML = '';
    renderLogsPage(root);
  }
}

function stat(k: string, v: string): HTMLElement {
  return el('div', { class: 'stat' }, el('div', { class: 'k' }, k), el('div', { class: 'v', style: 'font-size:17px' }, v));
}
