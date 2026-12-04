import type { WeatherProfile } from '../core/types';
import { store } from '../state/store';
import { card, el, fmt, pageFrame, toast } from '../ui/dom';
import { windToComponents } from '../core/atmosphere';
import { downloadJson, readUploadedJson } from '../ui/dom';

function profileSvg(w: WeatherProfile): { wind: SVGSVGElement; temp: SVGSVGElement } {
  const W = 320;
  const H = 220;
  const PAD = 38;

  const make = (title: string): SVGSVGElement => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'mini-chart');
    svg.innerHTML = `<text x="${PAD}" y="16" fill="#93a4b8" font-size="12">${title}</text>`;
    return svg;
  };
  const line = (svg: SVGSVGElement, pts: Array<[number, number]>, color: string): void => {
    const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    pl.setAttribute('points', pts.map((p) => p.join(',')).join(' '));
    pl.setAttribute('fill', 'none');
    pl.setAttribute('stroke', color);
    pl.setAttribute('stroke-width', '2.5');
    svg.append(pl);
  };

  // 风廓线：x=风速，y=高度
  const windSvg = make('风速随高度 (m/s →，高度 m ↑)');
  const maxSpd = Math.max(...w.wind.map((x) => x.speed)) * 1.15;
  const maxAltW = w.wind[w.wind.length - 1].alt;
  const px = (v: number): number => PAD + (v / maxSpd) * (W - PAD - 10);
  const py = (a: number): number => H - PAD - (a / maxAltW) * (H - PAD - 24);
  line(windSvg, w.wind.map((l) => [px(l.speed), py(l.alt)]), '#4f9cf9');
  for (const l of w.wind) {
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', String(px(l.speed)));
    c.setAttribute('cy', String(py(l.alt)));
    c.setAttribute('r', '3');
    c.setAttribute('fill', '#cfe0f5');
    windSvg.append(c);
  }

  // 温廓线
  const tempSvg = make('温度随高度 (°C →，高度 m ↑)');
  const tempsC = w.temperature.map((l) => l.tempK - 273.15);
  const tMin = Math.min(...tempsC) - 2;
  const tMax = Math.max(...tempsC) + 2;
  const maxAltT = w.temperature[w.temperature.length - 1].alt;
  const tx = (v: number): number => PAD + ((v - tMin) / (tMax - tMin)) * (W - PAD - 10);
  const ty = (a: number): number => H - PAD - (a / maxAltT) * (H - PAD - 24);
  line(tempSvg, w.temperature.map((l, i) => [tx(tempsC[i]), ty(l.alt)]), '#ffb020');

  for (const svg of [windSvg, tempSvg]) {
    const axis = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    axis.setAttribute('x1', String(PAD));
    axis.setAttribute('y1', String(H - PAD));
    axis.setAttribute('x2', String(W - 8));
    axis.setAttribute('y2', String(H - PAD));
    axis.setAttribute('stroke', '#2b3b52');
    svg.append(axis);
    const yAxis = axis.cloneNode() as SVGLineElement;
    yAxis.setAttribute('x2', String(PAD));
    yAxis.setAttribute('y2', '20');
    svg.append(yAxis);
  }
  return { wind: windSvg, temp: tempSvg };
}

export function renderWeatherPage(root: HTMLElement): void {
  const { root: frame, body } = pageFrame('分层气象', '内置连续 30 个清晨的风廓线与温度廓线，全部由日期哈希确定性生成') ;
  root.append(frame);
  const s = store.get();

  const toolbar = el('div', { class: 'btn-row' });
  const exp = el('button', { class: 'btn btn-secondary' }, '导出全部气象 JSON');
  exp.addEventListener('click', () => downloadJson('weather-month.json', s.weatherList));
  const impLabel = el('label', { class: 'btn btn-secondary', style: 'cursor:pointer' }, '导入气象 JSON');
  const file = el('input', { type: 'file', accept: 'application/json', style: 'display:none' }) as HTMLInputElement;
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    if (!f) return;
    readUploadedJson(f)
      .then((raw) => {
        const list = (Array.isArray(raw) ? raw : [raw]) as WeatherProfile[];
        store.setWeatherList(list, s.selectedWeatherId ?? undefined);
        toast(`已导入 ${list.length} 条气象廓线`, 'ok');
        rerender();
      })
      .catch(() => toast('气象 JSON 解析失败', 'error'));
  });
  impLabel.append(file);
  toolbar.append(exp, impLabel);
  body.append(card('气象数据交换', toolbar));

  const selected = s.weatherList.find((w) => w.id === s.selectedWeatherId) ?? s.weatherList[0];

  // 选中日详情
  const detail = card(`廓线详情 · ${selected.label}`);
  const charts = el('div', { class: 'grid-2' });
  const svgs = profileSvg(selected);
  charts.append(
    el('div', {}, svgs.wind),
    el('div', {}, svgs.temp),
  );
  detail.append(charts);

  const tableWrap = el('div', { class: 'table-wrap', style: 'max-height:260px;margin-top:12px' });
  const table = el('table', { class: 'data' });
  table.innerHTML = `<thead><tr><th>高度 m</th><th>风速 m/s</th><th>风向 °</th><th>东向 u</th><th>北向 v</th><th>温度 °C</th></tr></thead>`;
  const tb = el('tbody');
  for (const lvl of selected.wind) {
    const { u, v } = windToComponents(lvl);
    const t = selected.temperature.reduce((best, t2) =>
      Math.abs(t2.alt - lvl.alt) < Math.abs(best.alt - lvl.alt) ? t2 : best,
    );
    tb.append(
      el('tr', {},
        el('td', {}, String(lvl.alt)),
        el('td', {}, fmt(lvl.speed, 2)),
        el('td', {}, fmt(lvl.directionDeg, 0)),
        el('td', {}, fmt(u, 2)),
        el('td', {}, fmt(v, 2)),
        el('td', {}, fmt(t.tempK - 273.15, 2)),
      ),
    );
  }
  table.append(tb);
  tableWrap.append(table);
  detail.append(tableWrap);
  body.append(detail);

  // 30 天选择
  const listCard = card('一个月的清晨（点击切换当前气象）');
  const pills = el('div', { class: 'pill-list' });
  for (const w of s.weatherList) {
    const pill = el('button', { class: `pill ${w.id === selected.id ? 'active' : ''}` }, w.date.slice(5));
    pill.title = w.label;
    pill.addEventListener('click', () => {
      store.selectWeather(w.id);
      rerender();
    });
    pills.append(pill);
  }
  listCard.append(pills);
  body.append(listCard);

  function rerender(): void {
    root.innerHTML = '';
    renderWeatherPage(root);
  }
}
