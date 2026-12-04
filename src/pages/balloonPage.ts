import type { BalloonSpec } from '../core/types';
import { store } from '../state/store';
import { card, el, fmt, numberForm, pageFrame, toast } from '../ui/dom';
import { initialInternalTemp } from '../core/physics';
import { buildAtmosphere } from '../core/atmosphere';

export function renderBalloonPage(root: HTMLElement): void {
  const { root: frame, body } = pageFrame('球体参数', '录入容积、自重与载客，系统据此反解起飞球内温度并校验浮力余量');
  root.append(frame);
  const s = store.get();
  const balloon = s.balloon!;
  const weather = s.weatherList.find((w) => w.id === s.selectedWeatherId) ?? s.weatherList[0];

  const fields: Parameters<typeof numberForm<BalloonSpec>>[0] = [    { key: 'volume', label: '球囊容积', unit: 'm³', step: 50, min: 200, hint: '常见 AX-7 级约 2500–3000 m³' },
    { key: 'emptyMass', label: '自重（球皮+吊篮+燃烧器）', unit: 'kg', step: 5, min: 50 },
    { key: 'passengers', label: '载客人数', unit: '人', step: 1, min: 0, max: 16 },
    { key: 'massPerPerson', label: '人均质量', unit: 'kg', step: 1, min: 40 },
    { key: 'burnerPower', label: '燃烧器额定功率', unit: 'W', step: 50000, min: 100000 },
    { key: 'fuelFlow', label: '丙烷流量', unit: 'kg/s', step: 0.005, min: 0.01 },
    { key: 'initialFuel', label: '初始燃料', unit: 'kg', step: 1, min: 0 },
    { key: 'envelopeCoolingTau', label: '球皮散热时间常数', unit: 's', step: 5, min: 30 },
    { key: 'ventCoolingTau', label: '排气散热时间常数', unit: 's', step: 1, min: 5 },
    { key: 'dragArea', label: '阻力面积 Cd·A', unit: 'm²', step: 1, min: 1 },
    { key: 'windRelaxTau', label: '风跟随时间常数', unit: 's', step: 0.5, min: 0.5 },
    { key: 'takeoffLiftMargin', label: '起飞富余升力比例', step: 0.005, min: 0, max: 0.3 },
  ];

  const statsWrap = el('div', { class: 'grid-3' });
  const renderStats = (b: BalloonSpec): void => {
    const atm = buildAtmosphere(weather);
    const rho = atm.densityAt(0);
    const ta = atm.tempAt(0);
    const mTotal = b.emptyMass + b.passengers * b.massPerPerson + b.initialFuel;
    let ti = NaN;
    let ok = true;
    try {
      ti = initialInternalTemp(b, ta, rho, weather.surfacePressure);
    } catch {
      ok = false;
    }
    const grossLift = b.volume * rho * 9.80665;
    const burnSeconds = b.fuelFlow > 0 ? b.initialFuel / b.fuelFlow : 0;
    statsWrap.innerHTML = '';
    const items: Array<[string, string, string]> = [
      ['总质量', `${fmt(mTotal, 0)}`, 'kg（含燃料与球内热空气另计）'],
      ['冷态最大浮力', `${fmt(grossLift / 9.80665, 0)}`, 'kg 等效排空气质量'],
      ['起飞球内温度', ok ? `${fmt(ti - 273.15, 1)}` : '不可行', '°C，由富余升力反解'],
      ['燃料可燃烧时长', `${fmt(burnSeconds / 60, 1)}`, '分钟（持续全开）'],
      ['单位容积载荷', `${fmt(mTotal / b.volume, 3)}`, 'kg/m³，越低越灵活'],
      ['当前气象', weather.date, weather.label.slice(11)],
    ];
    for (const [k, v, sub] of items) {
      statsWrap.append(
        el('div', { class: 'stat' }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, v), el('div', { class: 'field-hint' }, sub)),
      );
    }
  };
  renderStats(balloon);

  const form = numberForm(fields, balloon, (patch) => {
    store.updateBalloon(patch);
    renderStats(store.get().balloon!);
  });

  const btnRow = el('div', { class: 'btn-row' },
    (() => {
      const btn = el('button', { class: 'btn btn-secondary' }, '导出球体参数 JSON');
      btn.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(store.get().balloon, null, 2)], { type: 'application/json' });
        const a = el('a', { href: URL.createObjectURL(blob), download: 'balloon-spec.json' });
        a.click();
        URL.revokeObjectURL(a.getAttribute('href')!);
      });
      return btn;
    })(),
    (() => {
      const label = el('label', { class: 'btn btn-secondary', style: 'cursor:pointer' }, '导入参数');
      const input = el('input', { type: 'file', accept: 'application/json', style: 'display:none' }) as HTMLInputElement;
      input.addEventListener('change', () => {
        const f = input.files?.[0];
        if (!f) return;
        f.text().then((txt) => {
          const parsed = JSON.parse(txt) as BalloonSpec;
          store.updateBalloon(parsed);
          toast('球体参数已导入', 'ok');
          renderStats(store.get().balloon!);
        }).catch(() => toast('JSON 解析失败', 'error'));
      });
      label.append(input);
      return label;
    })(),
  );

  body.append(
    card('参数录入', form, el('div', { style: 'height:14px' }), btnRow),
    card('实时派生指标', statsWrap),
    card(
      '浮力-热力模型说明',
      el('div', { class: 'kv' },
        el('span', { class: 'k' }, '垂直运动'), el('span', {}, '阿基米德浮力 − 总重力 − 气动阻力，定步长半隐式欧拉积分'),
        el('span', { class: 'k' }, '球内温度'), el('span', {}, '燃烧器定功率加热，球皮按时间常数指数散热；排气阀并联更快散热通道'),
        el('span', { class: 'k' }, '水平漂移'), el('span', {}, '对分层风做一阶松弛跟随，体现球体惯性，高度切换风层即变向'),
        el('span', { class: 'k' }, '可复现'), el('span', {}, '积分器为纯函数，同气象同指令逐位复现，Worker 与 Node 测试共用同一实现'),
      ),
    ),
  );
}
